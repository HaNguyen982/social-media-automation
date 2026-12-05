"""Offline characterization of read-only WF03 reconciliation."""

from contextlib import redirect_stdout
from copy import deepcopy
from contextlib import ExitStack
import io
import json
import unittest
from unittest.mock import patch

import phase03_1_workflow_diagnose as diag
import phase03_1_workflow_sync as sync


NEW_REVISION = "91dfd4ed-8c4b-4b94-88f9-05655de6f7be"


class DiagnoseTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exports, cls.baseline = sync.load_exports()

    def setUp(self):
        self.reviewed = self.exports["WF03"]
        self.original = sync.fixture_runtime(self.baseline)
        self.original.update(parentFolder=None, shared=[{"projectId": "fixture-project", "role": "owner"}],
                             tags=[], isArchived=False, description=None)
        self.expected = sync.merge_wf03(self.original, self.baseline, self.reviewed)
        self.applied = deepcopy(self.original)
        self.applied.update(deepcopy(self.expected), versionId=NEW_REVISION)
        self.output = self.enterContext(redirect_stdout(io.StringIO()))

    def result(self, actual):
        return diag.diagnose_wf03(actual, self.expected, self.original, self.reviewed)

    def test_classifies_normalized_candidate_as_applied(self):
        for key in ("description", "nodeGroups", "pinData", "staticData", "parentFolder"):
            self.applied.pop(key, None)
        self.applied["parentFolderId"] = None
        self.applied["settings"]["engineType"] = None
        self.applied["settings"]["callerPolicy"] = "workflowsFromSameOwner"
        self.applied["shared"][0]["updatedAt"] = "2026-12-04T00:00:00.000Z"
        for node in self.applied["nodes"]:
            node["createdAt"] = "2026-12-04T00:00:00.000Z"
            if node.get("retryOnFail") is False:
                node.pop("retryOnFail")
        self.assertEqual(self.result(self.applied), "APPLIED_VERIFIED")
        self.assertIn("SIMULATION-only: PASS", self.output.getvalue())
        self.assertIn("settings.callerPolicy", self.output.getvalue())

    def test_original_graph_not_applied_even_if_a_server_generated_revision_changes(self):
        actual = deepcopy(self.original)
        actual["versionId"] = NEW_REVISION
        self.assertEqual(self.result(actual), "NOT_APPLIED")
        self.assertIn("Claim Content for Publishing", self.output.getvalue())

    def test_workflow_published_is_material_drift(self):
        self.applied["activeVersionId"] = NEW_REVISION
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")

    def test_live_edge_added_after_candidate_is_material_drift(self):
        self.applied["connections"][sync.MODE_NODE]["main"][0] = [
            {"node": "Claim Content for Publishing", "type": "main", "index": 0},
        ]
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")

    def test_report_redacts_changed_credential_reference_and_unknown_fields(self):
        nodes = sync.nodes_by_name(self.applied)
        node = nodes["Save Simulation Log"]
        node["credentials"]["httpHeaderAuth"]["id"] = "fixture-sensitive-value"
        node["parameters"]["fixture-sensitive-name"] = "fixture-sensitive-value"
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")
        report = self.output.getvalue()
        self.assertIn("nodes[Save Simulation Log].credentials", report)
        self.assertNotIn("fixture-sensitive-value", report)
        self.assertNotIn("fixture-sensitive-name", report)

    def test_changed_folder_object_is_material_even_without_parent_folder_id(self):
        self.applied["parentFolder"] = {"id": "new-folder"}
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")
        self.assertNotIn("new-folder", self.output.getvalue())

    def test_omitted_sharing_metadata_is_insufficient_evidence(self):
        del self.applied["shared"]
        self.assertEqual(self.result(self.applied), "UNKNOWN")

    def test_dynamic_settings_remain_strict(self):
        self.applied["settings"]["binaryMode"] = "combined"
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")
        self.assertIn("settings.binaryMode", self.output.getvalue())

    def test_caller_policy_broadening_remains_material(self):
        self.applied["settings"]["callerPolicy"] = "any"
        self.assertEqual(self.result(self.applied), "PARTIAL_OR_UNEXPECTED")

    def test_other_workflows_are_read_as_draft_and_published_version(self):
        paths = []

        def get(path, key):
            paths.append(path)
            self.assertEqual(key, "fixture-only")
            for label, workflow_id, revision, _, _ in sync.WORKFLOWS[:2]:
                workflow = deepcopy(self.exports[label])
                if label == "WF02":
                    next(n for n in workflow["nodes"] if n["type"].endswith("formTrigger"))["parameters"].pop("authentication")
                if path == f"{sync.API}/workflows/{workflow_id}?excludePinnedData=true":
                    workflow.update(id=workflow_id, versionId=revision, active=True, activeVersionId=revision)
                    return json.dumps(workflow).encode()
                if path == f"{sync.API}/workflows/{workflow_id}/versions/{revision}":
                    workflow.update(workflowId=workflow_id, versionId=revision)
                    return json.dumps(workflow).encode()
            self.fail("Unexpected read endpoint")

        diag.check_other_workflows(get, "fixture-only", self.exports)
        self.assertEqual(len(paths), 4)
        self.assertEqual(self.output.getvalue().count("khớp báo cáo trước"), 2)

    def test_no_authenticated_get_classifies_unknown_and_never_calls_writer(self):
        with ExitStack() as stack:
            stack.enter_context(patch.object(sync, "load_exports", return_value=(self.exports, self.baseline)))
            stack.enter_context(patch.object(diag, "load_reference_files", return_value=(self.expected, self.original)))
            stack.enter_context(patch.object(sync, "tty_key", return_value="fixture-key"))
            reader = stack.enter_context(patch.object(sync, "get_local", side_effect=sync.Blocked("GET HTTP 401")))
            writer = stack.enter_context(patch.object(sync, "put_wf03_local"))
            self.assertEqual(diag.main(), 2)
        self.assertEqual(reader.call_count, 3)
        writer.assert_not_called()
        self.assertEqual(self.output.getvalue().count("RESULT=UNKNOWN"), 1)


if __name__ == "__main__":
    unittest.main()
