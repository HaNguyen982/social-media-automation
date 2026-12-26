"""Exercise draft update with a mock HTTP connection in place of n8n."""

from contextlib import redirect_stdout
from copy import deepcopy
import hashlib
import io
import json
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch

import phase03_1_workflow_sync as sync


TEST_KEY = "fixture-key-never-persisted"
NEW_REVISION = "91dfd4ed-8c4b-4b94-88f9-05655de6f7be"


class DraftUpdateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        exports, cls.baseline = sync.load_exports()
        cls.reviewed = exports["WF03"]

    def setUp(self):
        self.runtime = sync.fixture_runtime(self.baseline)
        self.calls = []
        self.snapshots = []
        self.reads = 0
        self.before_second_get = lambda: None
        self.after_put = lambda: None
        self.on_confirm = lambda: None
        self.fail_put_after_commit = False
        self.put_rejection = None
        self.confirmed = True
        self.directory = self.enterContext(tempfile.TemporaryDirectory(dir="/tmp"))
        self.path = Path(self.directory) / "wf03.draft.put.json"
        self.payload = sync.merge_wf03(self.runtime, self.baseline, self.reviewed)
        self.set_candidate(self.payload)

        fields = {key: {} for key in self.payload}
        fields["settings"] = {}
        fields["nodes"] = {"items": {}}
        self.schema = {"properties": fields, "required": ["name", "nodes", "connections", "settings"],
                       "additionalProperties": False}
        self.output = self.enterContext(redirect_stdout(io.StringIO()))
        self.enterContext(patch.object(sync, "HTTPConnection", side_effect=self.connection))
        write_protected = sync.write_protected

        def capture(data, *args):
            path, digest = write_protected(data, *args)
            self.snapshots.append(path)
            self.addCleanup(path.parent.rmdir)
            self.addCleanup(path.unlink)
            return path, digest

        self.enterContext(patch.object(sync, "write_protected", side_effect=capture))

    def set_candidate(self, payload):
        data = json.dumps(payload).encode()
        self.path.write_bytes(data)
        self.path.chmod(0o600)
        self.digest = hashlib.sha256(data).hexdigest()

    def swagger(self):
        update = {"parameters": [{"name": "publishIfActive", "schema": {"enum": ["true", "false"]}}],
                  "requestBody": {"content": {"application/json": {"schema": self.schema}}}}
        doc = {"info": {"version": "fixture"}, "paths": {
            "/workflows/{workflowId}": {"get": {}, "put": update},
            "/workflows/{workflowId}/versions/{workflowVersionId}": {"get": {}},
        }}
        return json.dumps({"swaggerDoc": doc}).encode()

    def connection(self, host, port, timeout):
        self.assertEqual((host, port), ("127.0.0.1", 15678))
        test = self

        class Connection:
            def request(self, method, path, body, headers):
                test.calls.append((method, path))
                self.status = 200
                if path == sync.SWAGGER:
                    test.assertEqual((method, body, headers), ("GET", None, {}))
                    self.data = test.swagger()
                elif (method, path) == ("GET", sync.WF03_PATH):
                    test.assertEqual(headers["X-N8N-API-KEY"], TEST_KEY)
                    test.reads += 1
                    if test.reads == 2:
                        test.before_second_get()
                    self.data = json.dumps(test.runtime).encode()
                elif (method, path) == ("PUT", sync.WF03_UPDATE_PATH):
                    test.assertEqual(headers["X-N8N-API-KEY"], TEST_KEY)
                    test.assertEqual(headers["Content-Type"], "application/json")
                    test.assertTrue(test.confirmed)
                    test.assertEqual(len(test.snapshots), 1)
                    original = test.snapshots[0]
                    test.assertEqual(json.loads(original.read_bytes()), test.runtime)
                    test.assertEqual(stat.S_IMODE(original.stat().st_mode), 0o600)
                    test.assertEqual(stat.S_IMODE(original.parent.stat().st_mode), 0o700)
                    test.assertNotIn(TEST_KEY, original.read_text())
                    test.assertEqual(hashlib.sha256(body).hexdigest(), test.digest)
                    if test.put_rejection:
                        self.status, details = test.put_rejection
                        self.data = json.dumps(details).encode()
                        return
                    test.runtime.update(json.loads(body), versionId=NEW_REVISION)
                    self.data = json.dumps(test.runtime).encode()
                    test.after_put()
                    if test.fail_put_after_commit:
                        raise TimeoutError("fixture response lost")
                else:
                    test.fail("Unexpected endpoint on mock n8n")

            def getresponse(self):
                return type("Response", (), {"status": self.status, "read": lambda _, size: self.data})()

            def close(self):
                pass

        return Connection()

    def update(self):
        def confirm():
            self.on_confirm()
            return self.confirmed

        sync.guarded_update(
            self.path, self.digest, TEST_KEY, self.reviewed, self.baseline,
            get=sync.get_local, put=sync.put_wf03_local, confirm=confirm,
        )

    @property
    def put_count(self):
        return self.calls.count(("PUT", sync.WF03_UPDATE_PATH))

    def test_happy_path_updates_only_wf03_once_and_verifies_unpublished_draft(self):
        self.update()
        self.assertEqual(self.calls, [
            ("GET", sync.SWAGGER), ("GET", sync.WF03_PATH), ("GET", sync.WF03_PATH),
            ("PUT", sync.WF03_UPDATE_PATH), ("GET", sync.WF03_PATH),
        ])
        self.assertIn("vẫn unpublished", self.output.getvalue())
        self.assertIn("HTTP 200", self.output.getvalue())
        self.assertNotIn(TEST_KEY, self.output.getvalue())
        self.assertIsNone(self.runtime["activeVersionId"])

    def test_declined_confirmation_never_writes_or_creates_snapshot(self):
        self.confirmed = False
        with self.assertRaisesRegex(sync.Blocked, "xác nhận"):
            self.update()
        self.assertEqual(self.put_count, 0)
        self.assertFalse(self.snapshots)

    def test_wrong_candidate_digest_blocks_before_confirmation(self):
        self.digest = "0" * 64
        with self.assertRaisesRegex(sync.Blocked, "SHA-256"):
            self.update()
        self.assertEqual(self.calls, [("GET", sync.SWAGGER)])

    def test_candidate_changed_during_confirmation_blocks_before_put(self):
        self.on_confirm = lambda: self.path.write_bytes(self.path.read_bytes() + b" ")
        with self.assertRaisesRegex(sync.Blocked, "SHA-256"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_insecure_candidate_permissions_block(self):
        self.path.chmod(0o644)
        with self.assertRaisesRegex(sync.Blocked, "0600"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_symlink_candidate_blocks(self):
        target = self.path.with_name("target.json")
        self.path.rename(target)
        self.path.symlink_to(target)
        with self.assertRaises(OSError):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_rehashed_payload_with_changed_credential_still_blocks(self):
        sync.nodes_by_name(self.payload)["Save Simulation Log"]["credentials"]["httpHeaderAuth"]["id"] = "fixture-changed"
        self.set_candidate(self.payload)
        with self.assertRaisesRegex(sync.Blocked, "Candidate khác"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_rehashed_payload_with_live_edge_still_blocks(self):
        self.payload["connections"][sync.MODE_NODE]["main"][0] = [
            {"node": "Publish via Buffer", "type": "main", "index": 0},
        ]
        self.set_candidate(self.payload)
        with self.assertRaisesRegex(sync.Blocked, "Candidate khác"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_changed_fresh_revision_blocks(self):
        self.before_second_get = lambda: self.runtime.update(versionId=NEW_REVISION)
        with self.assertRaisesRegex(sync.Blocked, "thay đổi"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_active_version_appearing_before_put_blocks(self):
        self.before_second_get = lambda: self.runtime.update(activeVersionId=NEW_REVISION)
        with self.assertRaisesRegex(sync.Blocked, "đã publish"):
            self.update()
        self.assertEqual(self.put_count, 0)

    def test_post_get_mismatch_reports_unverified_without_retry(self):
        self.after_put = lambda: self.runtime.update(name="unexpected name")
        with self.assertRaisesRegex(sync.Blocked, "GET sau cập nhật"):
            self.update()
        self.assertEqual(self.put_count, 1)
        self.assertEqual(self.reads, 3)
        self.assertTrue(self.snapshots[0].exists())

    def test_optional_null_description_is_rejected_for_put_but_can_be_omitted(self):
        self.schema["properties"]["description"] = {"type": "string"}
        self.payload["description"] = None
        self.set_candidate(self.payload)
        with self.assertRaisesRegex(sync.Blocked, "workflow.description"):
            self.update()
        self.assertEqual(self.put_count, 0)
        self.set_candidate(sync.request_payload(self.payload, self.schema))
        self.update()
        self.assertEqual(self.put_count, 1)

    def test_get_normalization_after_put_preserves_configuration(self):
        def server_normalize():
            for field in ("description", "nodeGroups", "pinData", "staticData"):
                self.runtime.pop(field, None)
            for node in self.runtime["nodes"]:
                node["updatedAt"] = "2026-12-04T00:00:00.000Z"
                if node.get("retryOnFail") is False:
                    node.pop("retryOnFail")

        self.after_put = server_normalize
        self.update()
        self.assertEqual(self.put_count, 1)

    def test_ambiguous_put_is_read_back_once_even_if_response_is_lost(self):
        self.fail_put_after_commit = True
        with self.assertRaisesRegex(sync.Blocked, "GET khớp candidate"):
            self.update()
        self.assertEqual(self.put_count, 1)
        self.assertEqual(self.reads, 3)

    def test_api_key_contained_in_snapshot_blocks_before_put(self):
        self.runtime["description"] = TEST_KEY
        self.set_candidate(sync.merge_wf03(self.runtime, self.baseline, self.reviewed))
        with self.assertRaisesRegex(sync.Blocked, "trùng API key"):
            self.update()
        self.assertEqual(self.put_count, 0)
        self.assertFalse(self.snapshots)

    def test_transport_refuses_put_to_other_workflows(self):
        with self.assertRaisesRegex(sync.Blocked, "ngoài phạm vi"):
            sync.request_local("PUT", "/api/v1/workflows/kiuN7V4G2ajyIsqY", TEST_KEY, b"{}")
        self.assertFalse(self.calls)

    def test_nested_swagger_constraints_are_validated_without_exposing_values(self):
        schema = {"type": "object", "additionalProperties": False, "properties": {
            "nodes": {"type": "array", "items": {"type": "object", "properties": {
                "parameters": {"type": "object", "properties": {"options": {
                    "type": "object", "properties": {"path": {"type": "string", "maxLength": 3}},
                }}},
            }}},
        }}
        secret = "fixture-value-that-must-not-appear"
        bad = {"nodes": [{"parameters": {"options": {"path": secret}}}]}
        with self.assertRaisesRegex(sync.Blocked, r"workflow\.nodes\[0\]\.parameters\.options\.path \(maxLength\)") as error:
            sync.validate_payload(bad, schema)
        self.assertNotIn(secret, str(error.exception))
        sync.validate_payload({"nodes": [{"parameters": {"options": {"path": "ok"}}}]}, schema)

    def test_openapi_nullable_union_and_nested_read_only(self):
        schema = {"type": "object", "properties": {
            "staticData": {"anyOf": [{"type": "object"}, {"enum": [None]}]},
            "nodeGroups": {"type": "array", "items": {"type": "object", "properties": {
                "description": {"type": "string", "nullable": True},
                "createdAt": {"type": "string", "readOnly": True},
            }, "required": ["createdAt"]}},
        }}
        sync.validate_payload({"staticData": None, "nodeGroups": [{"description": None}]}, schema)
        with self.assertRaises(sync.Blocked):
            sync.validate_payload({"nodeGroups": [{"createdAt": "private timestamp"}]}, schema)
        with self.assertRaisesRegex(sync.Blocked, "workflow.staticData"):
            sync.validate_payload({"staticData": []}, schema)

    def test_put_rejection_reports_only_safe_status_and_field(self):
        self.put_rejection = (400, {
            "message": "fixture-sensitive-message",
            "errors": [
                {"path": "/request/body/nodes/0/parameters/fixture-sensitive-key",
                 "keyword": "type", "message": TEST_KEY},
                {"path": "/request/body/description", "message": "fixture-sensitive-description"},
            ],
        })
        with self.assertRaises(sync.Blocked):
            self.update()
        output = self.output.getvalue()
        self.assertIn("HTTP 400", output)
        self.assertIn("workflow.nodes[0].parameters.<trường> (type)", output)
        self.assertIn("workflow.description (validation)", output)
        self.assertNotIn("fixture-sensitive", output)
        self.assertNotIn(TEST_KEY, output)
        self.assertEqual(self.put_count, 1)
        self.assertEqual(self.reads, 3)


if __name__ == "__main__":
    unittest.main()
