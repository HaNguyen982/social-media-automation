#!/usr/bin/env python3
"""Read-only diagnosis of the Phase 03.1 WF03 draft update attempt."""

import json
from pathlib import Path
import sys

import phase03_1_workflow_sync as sync


CANDIDATE = Path("/tmp/sma-wf03-preflight-jdbdrkdr/wf03.draft.put.json")
CANDIDATE_SHA = "d806aea5b3a4943e2a0356025339445fdb38e31aaed531e4b9c20f8db9badf56"
ROLLBACK = Path("/tmp/sma-wf03-rollback-8s6q4c00/wf03.before.json")
ROLLBACK_SHA = "43970706c5e2b2ee5baf9766c8b6dbad20f8b5a9ef6a981f3251cd0ad19c5dc8"
EXPECTED_SETTINGS = {"binaryMode", "engineType", "executionOrder", "errorWorkflow", "timezone",
                     "callerPolicy", "callerIds", "saveManualExecutions", "executionTimeout"}
LIVE_NODES = {"Claim Content for Publishing", "Publish via Buffer", "Update Published Content",
              "Prepare Buffer Success Data", "Mark Needs Manual Review"}
READ_ERRORS = (sync.Blocked, OSError, sync.HTTPException, ValueError, KeyError, TypeError, AttributeError)


def load_reference_files(reviewed, baseline):
    expected = json.loads(sync.read_candidate(CANDIDATE, CANDIDATE_SHA))
    original = json.loads(sync.read_protected(ROLLBACK, ROLLBACK_SHA, "wf03.before.json", "rollback"))
    sync.require(sync.same_json(sync.merge_wf03(original, baseline, reviewed), expected),
                 "Candidate và rollback không khớp bản ghép đã ghi nhận.")
    print("PASS: Hai file gốc khớp SHA-256, owner, mode 0600 và thư mục 0700.")
    return expected, original


def describe_payload_diff(actual, reference, reviewed):
    left = sync.comparable_payload(actual)
    right = sync.comparable_payload(reference)
    differences = [key for key in sorted(sync.PAYLOAD_FIELDS - {"settings", "nodes", "connections"})
                   if not sync.same_json(left.get(key), right.get(key))]
    changes = {key for key in left["settings"].keys() | right["settings"].keys()
               if not sync.same_json(left["settings"].get(key), right["settings"].get(key))
               or (key in left["settings"]) != (key in right["settings"])}
    differences.extend("settings." + key for key in sorted(changes & EXPECTED_SETTINGS))
    if changes - EXPECTED_SETTINGS:
        differences.append("settings.<trường khác>")
    left_nodes, right_nodes, known = map(sync.nodes_by_name, (left, right, reviewed))
    for name in sorted(left_nodes.keys() | right_nodes.keys()):
        if sync.same_json(left_nodes.get(name), right_nodes.get(name)):
            continue
        if name not in known:
            continue
        if name not in left_nodes or name not in right_nodes:
            differences.append(f"nodes[{name}].<thêm hoặc thiếu>")
            continue
        a, b = left_nodes[name], right_nodes[name]
        if not sync.same_json(a["parameters"], b["parameters"]):
            safe_params = known[name]["parameters"].keys() | {"url", "path", "authentication", "jsonBody"}
            keys = {k for k in a["parameters"].keys() | b["parameters"].keys()
                    if not sync.same_json(a["parameters"].get(k), b["parameters"].get(k))
                    or (k in a["parameters"]) != (k in b["parameters"])}
            differences.extend(f"nodes[{name}].parameters.{k}" for k in sorted(keys & safe_params))
            if keys - safe_params:
                differences.append(f"nodes[{name}].parameters.<trường khác>")
        fields = {"id", "type", "typeVersion", "webhookId", "credentials", "disabled", "onError",
                  "retryOnFail", "alwaysOutputData", "executeOnce", "continueOnFail", "position", "notes", "notesInFlow"}
        changed = {k for k in a.keys() | b.keys() if k != "parameters" and
                   (not sync.same_json(a.get(k), b.get(k)) or (k in a) != (k in b))}
        differences.extend(f"nodes[{name}].{k}" for k in sorted(changed & fields))
        if changed - fields:
            differences.append(f"nodes[{name}].<trường khác>")
    if any(not sync.same_json(left_nodes.get(k), right_nodes.get(k)) for k in
           (left_nodes.keys() | right_nodes.keys()) - known.keys()):
        differences.append("nodes.<node ngoài export>")
    left_graph, right_graph = left["connections"], right["connections"]
    changes = {key for key in left_graph.keys() | right_graph.keys()
               if not sync.same_json(left_graph.get(key), right_graph.get(key))}
    differences.extend(f"connections[{k}]" for k in sorted(changes & known.keys()))
    if changes - known.keys():
        differences.append("connections.<nguồn ngoài export>")
    if not differences and not sync.same_json(left, right):
        differences.append("<khác cấu hình tại trường ngoài danh sách công bố>")
    return differences


def describe_representation_diff(actual, reference, reviewed):
    normalized_actual, normalized_reference = map(sync.comparable_payload, (actual, reference))
    differences = [key for key in ("description", "nodeGroups", "pinData", "staticData")
                   if ((key in actual) != (key in reference) or not sync.same_json(actual.get(key), reference.get(key)))
                   and sync.same_json(normalized_actual.get(key), normalized_reference.get(key))]
    for key in ("engineType", "callerPolicy"):
        before, after = reference["settings"], actual["settings"]
        changed = (key in before) != (key in after) or not sync.same_json(before.get(key), after.get(key))
        if changed and sync.same_json(normalized_actual["settings"].get(key), normalized_reference["settings"].get(key)):
            differences.append(f"settings.{key}")
    known = sync.nodes_by_name(reviewed)
    nodes, old_nodes = map(sync.nodes_by_name, (actual, reference))
    normalized_nodes, normalized_old = map(sync.nodes_by_name, (normalized_actual, normalized_reference))
    for name in sorted(nodes.keys() & old_nodes.keys() & known.keys()):
        a, b = nodes[name], old_nodes[name]
        left, right = normalized_nodes[name], normalized_old[name]
        for key in ("createdAt", "updatedAt", "retryOnFail", "disabled", "alwaysOutputData", "executeOnce", "continueOnFail"):
            if (key in a) != (key in b) or not sync.same_json(a.get(key), b.get(key)):
                if (key in left) == (key in right) and sync.same_json(left.get(key), right.get(key)):
                    differences.append(f"nodes[{name}].{key}")
    return differences


def audit_reachability(actual, reviewed):
    nodes = sync.nodes_by_name(actual)
    enabled = {name for name in sync.triggers(nodes) if not nodes[name].get("disabled")}
    reached = set().union(*(sync.reachable(actual["connections"], node) for node in enabled))
    known = sync.nodes_by_name(reviewed)
    known_live = sorted(reached & LIVE_NODES)
    http_nodes = {name for name in reached if name in nodes and nodes[name]["type"].endswith(".httpRequest")}
    unreviewed_http = http_nodes - {"Get Content By ID", *sync.LOG_NODES}
    print(f"Trigger bật trong graph: {len(enabled)}. Node tới được: {len(reached)}.")
    print("Node claim/provider/callback tới được: " + (", ".join(known_live) or "không thấy theo tên node đã rà"))
    print(f"HTTP node ngoài 3 đường Backend SIMULATION: {len(unreviewed_http)}. "
          f"Node tới được ngoài export: {len(reached - known.keys())}.")
    try:
        sync.verify_simulation(actual, reviewed)
    except READ_ERRORS:
        print("SIMULATION-only: chưa khớp graph và tham số đã rà.")
        return False
    print("SIMULATION-only: PASS. Graph chỉ tới GET content hoặc POST simulation log.")
    return True


def diagnose_wf03(actual, expected, original, reviewed):
    revision = actual.get("versionId")
    published = actual.get("activeVersionId")
    sync.require(actual.get("id") == sync.WF03_ID and isinstance(revision, str) and
                 sync.REVISION.fullmatch(revision) and "activeVersionId" in actual and
                 (published is None or isinstance(published, str) and sync.REVISION.fullmatch(published)),
                 "GET chưa cung cấp đủ định danh, revision hoặc trạng thái publish của WF03.")
    sync.require(all(isinstance(actual.get(key), kind) for key, kind in (
        ("name", str), ("nodes", list), ("connections", dict), ("settings", dict))),
        "GET WF03 thiếu graph hoặc settings.")
    sync.require(type(actual.get("isArchived")) is bool and type(actual.get("active", False)) is bool,
                 "GET WF03 thiếu trạng thái archive hoặc trạng thái active không hợp lệ.")
    print(f"WF03 {sync.WF03_ID}, revision {revision}, activeVersionId={published or 'null'}, "
          f"active={actual.get('active') is True}, archived={actual.get('isArchived') is True}.")
    candidate_differences = describe_payload_diff(actual, expected, reviewed)
    rollback_differences = describe_payload_diff(actual, original, reviewed)
    for label, diff in (("candidate", candidate_differences), ("rollback", rollback_differences)):
        print(f"Chênh lệch cấu hình so với {label}: " + (", ".join(diff) or "không có"))
    representation = describe_representation_diff(actual, expected, reviewed)
    print("Khác cách biểu diễn so với candidate đã chuẩn hóa: " + (", ".join(representation) or "không có"))
    simulation_safe = audit_reachability(actual, reviewed)
    current_meta = sync.preserved_metadata(actual)
    original_meta = sync.preserved_metadata(original)
    missing_meta = original_meta.keys() - current_meta.keys()
    meta_diff = [key for key in sorted(current_meta.keys() | original_meta.keys())
                 if not sync.same_json(current_meta.get(key), original_meta.get(key))]
    print("Chênh lệch hoặc thiếu metadata bảo toàn: " +
          (", ".join(sorted(set(meta_diff) | missing_meta)) or "không có"))
    if published is not None or actual.get("active") is True or actual.get("isArchived") != original.get("isArchived"):
        return "PARTIAL_OR_UNEXPECTED"
    if missing_meta:
        return "UNKNOWN"
    if meta_diff:
        return "PARTIAL_OR_UNEXPECTED"
    if not rollback_differences:
        return "NOT_APPLIED"
    if not candidate_differences and simulation_safe and revision != original["versionId"]:
        return "APPLIED_VERIFIED"
    return "PARTIAL_OR_UNEXPECTED"


def check_other_workflows(get, key, exports):
    for label, workflow_id, revision, _, _ in sync.WORKFLOWS[:2]:
        try:
            actual = json.loads(get(f"{sync.API}/workflows/{workflow_id}?excludePinnedData=true", key))
            published = actual.get("activeVersionId")
            draft = actual.get("versionId")
            sync.require(actual.get("id") == workflow_id and isinstance(published, str) and
                         sync.REVISION.fullmatch(published) and isinstance(draft, str) and
                         sync.REVISION.fullmatch(draft), "Thiếu định danh, revision hoặc publish state.")
            flags = sync.comparison(actual, exports[label])
            safe_count = len(exports[label]["nodes"])
            recorded = {name: (safe_count if name == "nodeCount" else not (label == "WF02" and name == "sameTriggers"))
                        for name in flags}
            match = actual.get("versionId") == revision and actual.get("active", True) is True and flags == recorded
            live = json.loads(get(f"{sync.API}/workflows/{workflow_id}/versions/{published}", key))
            sync.require(live.get("workflowId") == workflow_id and live.get("versionId") == published,
                         "GET version trả sai định danh.")
            print(f"{label} draft {draft} và chỉ số so sánh: {'khớp báo cáo trước' if match else 'có chênh lệch'}. "
                  f"Active revision hiện tại {published}.")
            print(f"{label} graph published so với export: {json.dumps(sync.comparison(live, exports[label]), sort_keys=True)}")
        except READ_ERRORS:
            print(f"{label}: không đủ bằng chứng đọc để xác nhận.")
    print("Mốc trước chỉ ghi nhận revision draft và active flag của WF01/WF02, không có active revision ID để so trực tiếp.")


def main():
    result = "UNKNOWN"
    try:
        exports, baseline = sync.load_exports()
        expected, original = load_reference_files(exports["WF03"], baseline)
        key = sync.tty_key()
        try:
            observed = json.loads(sync.get_local(sync.WF03_PATH, key))
            result = diagnose_wf03(observed, expected, original, exports["WF03"])
        except sync.Blocked as error:
            print(f"WF03: {error}")
        except READ_ERRORS:
            print("WF03: GET thất bại hoặc cấu trúc phản hồi không đủ để đối chiếu.")
        check_other_workflows(sync.get_local, key, exports)
    except sync.Blocked as error:
        print(error)
    except (*READ_ERRORS, sync.subprocess.SubprocessError, KeyboardInterrupt):
        print("Chưa đọc hoặc đối chiếu được artefact/GET; không in dữ liệu thô.")
    finally:
        print(f"RESULT={result}")
    return 0 if result in ("APPLIED_VERIFIED", "NOT_APPLIED") else 2


if __name__ == "__main__":
    sys.exit(main())
