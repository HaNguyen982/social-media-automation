#!/usr/bin/env python3
"""Preflight n8n workflows or explicitly update the unpublished WF03 draft."""

import argparse
from copy import deepcopy
import hashlib
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import termios


ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = (
    ("WF01", "kiuN7V4G2ajyIsqY", "011eac60-63cd-4b28-b239-60f4eda723cc", True, "WF01-CreateAutomatic.json"),
    ("WF02", "lvcEjxZtw2D4fA2Q", "024ce5e6-3182-4ecd-bd36-cd48ba3a7d74", True, "WF02-Human-Review.json"),
    ("WF03", "sb3fWNQ16evIvHbv", "3e5fab6f-85f1-419b-abf9-2750e2cb3103", False, "WF03-Dynamic-Fanpage-Publishing.json"),
)
BASELINE = "50761d3"
WF03_SHA256 = "18aabc1509f77a2315c9623a79b1fe68128ea0d6ec1d1c72e25418da8228d92f"
BACKEND = "http://backend:3000/api"
API = "/api/v1"
SWAGGER = API + "/docs/swagger-ui-init.js"
WF03_ID = WORKFLOWS[2][1]
WF03_REVISION = WORKFLOWS[2][2]
WF03_PATH = f"{API}/workflows/{WF03_ID}"
WF03_UPDATE_PATH = WF03_PATH + "?publishIfActive=false"
UPDATE_CONFIRMATION = f"UPDATE {WF03_ID}"
REVISION = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
MAX_RESPONSE = 16 * 1024 * 1024
MODE_NODE = "Check Publishing Mode"
PREPARE = "Prepare Publishing Request"
LOG_NODES = {"Save Simulation Log", "Save Failure Log"}
PAYLOAD_FIELDS = {"name", "nodes", "connections", "settings", "nodeGroups", "staticData", "pinData", "description"}
ERROR_FIELDS = PAYLOAD_FIELDS | {
    "id", "type", "typeVersion", "position", "disabled", "retryOnFail", "continueOnFail",
    "alwaysOutputData", "executeOnce", "onError", "notes", "notesInFlow", "webhookId",
    "credentials", "parameters", "options", "jsonBody", "path", "url", "method", "nodeIds",
    "callerPolicy", "callerIds", "engineType", "binaryMode", "executionOrder", "executionTimeout",
    "errorWorkflow", "timezone", "saveManualExecutions", "saveDataErrorExecution",
}
VALIDATION_RULES = {"type", "enum", "required", "additionalProperties", "maxLength", "format",
                    "anyOf", "allOf", "oneOf", "items", "properties", "false schema"}


class Blocked(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Blocked(message)


def tty_input(prompt, *, hidden=False):
    try:
        fd = os.open("/dev/tty", os.O_RDWR | os.O_NOCTTY)
    except OSError:
        raise Blocked("Cần terminal tương tác có /dev/tty.") from None
    try:
        original = termios.tcgetattr(fd)
        if hidden:
            settings = termios.tcgetattr(fd)
            settings[3] &= ~(termios.ECHO | termios.ECHONL)
            termios.tcsetattr(fd, termios.TCSAFLUSH, settings)
        try:
            os.write(fd, prompt.encode("utf-8"))
            with os.fdopen(os.dup(fd), "rb") as stream:
                return stream.readline(4097).rstrip(b"\r\n").decode("ascii")
        finally:
            if hidden:
                termios.tcsetattr(fd, termios.TCSAFLUSH, original)
                os.write(fd, b"\n")
    finally:
        os.close(fd)


def tty_key():
    # A pipe, environment variable, or getpass fallback must never supply the key.
    key = tty_input("Khóa API n8n (ẩn khi nhập): ", hidden=True)
    require(re.fullmatch(r"[A-Za-z0-9._-]{1,4096}", key), "Khóa API trống hoặc sai định dạng.")
    return key


def safe_field_path(parts):
    path = "workflow"
    parent = None
    for index, part in enumerate(parts):
        if index == 12:
            return path + ".<trường sâu hơn>"
        token = str(part)
        if type(part) is int or (parent in {"nodes", "nodeGroups", "nodeIds", "position"}
                                 and re.fullmatch(r"[0-9]{1,6}", token)):
            path += f"[{token}]"
        else:
            path += "." + (token if token in ERROR_FIELDS else "<trường>")
        parent = token
    return path


def sanitized_put_validation(response):
    # Error messages and even JSON pointer segments can contain submitted values.
    try:
        body = response.read(64 * 1024 + 1)
        error = json.loads(body) if len(body) <= 64 * 1024 else None
    except (ValueError, HTTPException, OSError):
        error = None
    if not isinstance(error, dict):
        return "API từ chối validation; không có chi tiết an toàn."
    entries = error.get("errors")
    entries = entries[:8] if isinstance(entries, list) else []
    details = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        path = entry.get("instancePath") or entry.get("path")
        if isinstance(path, str):
            parts = re.split(r"[/.\[\]]+", path.strip("/."))
            if parts[0] == "request":
                parts.pop(0)
            if parts and parts[0] == "body":
                parts.pop(0)
            if parts and parts[0] in PAYLOAD_FIELDS:
                rule = entry.get("keyword")
                label = rule if isinstance(rule, str) and rule in VALIDATION_RULES else "validation"
                details.append(f"{safe_field_path(part for part in parts if part)} ({label})")
    if not details and isinstance(error.get("message"), str):
        match = re.search(r"(?:^|\s)(?:request/)?body/([A-Za-z0-9_/~.-]+)", error["message"][:2048])
        if match and match[1].split("/")[0] in PAYLOAD_FIELDS:
            details.append(f"{safe_field_path(match[1].split('/'))} (validation)")
    if details:
        return "API từ chối validation: " + ", ".join(dict.fromkeys(details))
    return "API từ chối validation; không có chi tiết an toàn."


def request_local(method, path, key=None, body=None):
    # Fixed loopback, no proxy or redirects. The only write route is a specific draft.
    require((method == "GET" and body is None) or
            (method == "PUT" and path == WF03_UPDATE_PATH and key and isinstance(body, bytes)),
            "HTTP method hoặc đích nằm ngoài phạm vi helper.")
    connection = HTTPConnection("127.0.0.1", 15678, timeout=12)
    try:
        headers = {"X-N8N-API-KEY": key} if key is not None else {}
        if body is not None:
            headers["Content-Type"] = "application/json"
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        if method == "PUT" and response.status in (400, 422):
            raise Blocked(f"PUT {WF03_PATH} trả HTTP {response.status}. {sanitized_put_validation(response)}")
        require(response.status == 200, f"{method} {path.split('?')[0]} trả HTTP {response.status}.")
        if method == "PUT":
            print(f"PUT {WF03_PATH} trả HTTP {response.status}.", flush=True)
        body = response.read(MAX_RESPONSE + 1)
        require(len(body) <= MAX_RESPONSE, "Phản hồi n8n vượt giới hạn preflight.")
        return body
    finally:
        connection.close()


def get_local(path, key=None):
    return request_local("GET", path, key)


def put_wf03_local(body, key):
    return request_local("PUT", WF03_UPDATE_PATH, key, body)


def schema_from_swagger(body):
    text = body.decode("utf-8")
    match = re.search(r'"swaggerDoc"\s*:\s*', text)
    require(match, "Swagger instance không có schema có thể đối chiếu.")
    doc, _ = json.JSONDecoder().raw_decode(text, match.end())
    paths = doc["paths"]
    endpoint = paths["/workflows/{workflowId}"]
    require("get" in endpoint and "get" in paths.get("/workflows/{workflowId}/versions/{workflowVersionId}", {}),
            "Swagger thiếu GET workflow hoặc GET version.")
    update = endpoint["put"]
    flag = next((p for p in update["parameters"] if p.get("name") == "publishIfActive"), {})
    require("false" in flag.get("schema", {}).get("enum", []), "Swagger thiếu publishIfActive=false.")
    schema = update["requestBody"]["content"]["application/json"]["schema"]
    require({"name", "nodes", "connections", "settings"} <= set(schema["required"]),
            "Schema payload WF03 đã thay đổi.")
    return schema, doc.get("info", {}).get("version")


def nodes_by_name(workflow):
    nodes = {node["name"]: node for node in workflow["nodes"]}
    require(len(nodes) == len(workflow["nodes"]), "Graph có tên node trùng.")
    return nodes


def triggers(nodes):
    return {name: (n["type"], n.get("disabled", False), n["parameters"])
            for name, n in nodes.items()
            if n["type"].rsplit(".", 1)[-1].lower().endswith("trigger") or n["type"].endswith(".webhook")}


def node_urls(nodes):
    return {name: sorted(set(re.findall(r'https?://[^"\\\s\']+', json.dumps(n["parameters"]))))
            for name, n in nodes.items()}


def comparison(runtime, repository):
    actual, expected = nodes_by_name(runtime), nodes_by_name(repository)
    actual_triggers, expected_triggers = triggers(actual), triggers(expected)
    return {
        "nodeCount": len(actual),
        "sameNodeNames": actual.keys() == expected.keys(),
        "sameConnections": runtime["connections"] == repository["connections"],
        "sameTriggers": actual_triggers == expected_triggers,
        "sameWebhookPathsAndIds": {
            name: (node["parameters"].get("path"), node.get("webhookId"))
            for name, node in actual.items() if name in actual_triggers
        } == {
            name: (node["parameters"].get("path"), node.get("webhookId"))
            for name, node in expected.items() if name in expected_triggers
        },
        "sameCredentialReferences": {k: v["credentials"] for k, v in actual.items() if v.get("credentials")}
        == {k: v["credentials"] for k, v in expected.items() if v.get("credentials")},
        "sameUrls": node_urls(actual) == node_urls(expected),
    }


def changed_field(target, before, after, key, node_name):
    require(target.get(key) in (before.get(key), after.get(key)), f"Xung đột khi ghép {node_name}.{key}.")
    if key in after:
        target[key] = deepcopy(after[key])
    else:
        target.pop(key, None)


def reachable(connections, start):
    stack, found = [start], set()
    while stack:
        node = stack.pop()
        if node not in found:
            found.add(node)
            stack.extend(link["node"] for ports in connections.get(node, {}).values()
                         for port in ports for link in port)
    return found


def verify_simulation(candidate, reviewed):
    nodes, approved = nodes_by_name(candidate), nodes_by_name(reviewed)
    graph = deepcopy(reviewed["connections"])
    graph[MODE_NODE]["main"][0] = []
    require(candidate["connections"] == graph, "Graph candidate có đường nối ngoài phạm vi SIMULATION.")
    path = reachable(graph, "Webhook Trigger")
    require(set(triggers(nodes)) == {"Webhook Trigger"}, "WF03 có trigger chưa nằm trong kiểm tra.")
    require(not candidate["settings"].get("errorWorkflow"), "WF03 có error workflow chưa được kiểm tra.")
    require(not candidate.get("pinData"), "WF03 có pinned data cần đối chiếu trước khi tạo candidate.")
    destinations = {"Get Content By ID": "GET", **dict.fromkeys(LOG_NODES, "POST")}
    require({name for name in path if nodes[name]["type"].endswith(".httpRequest")} == set(destinations),
            "SIMULATION có HTTP node ngoài danh sách Backend cho phép.")
    require(not path & {"Claim Content for Publishing", "Publish via Buffer", "Update Published Content",
                        "Mark Needs Manual Review"}, "SIMULATION có đường tới thao tác đăng thật.")
    for name in path:
        actual, reference = nodes[name], approved[name]
        require(not actual.get("disabled"), f"Node trên đường SIMULATION bị disable: {name}.")
        for flag in ("onError", "continueOnFail", "alwaysOutputData", "executeOnce", "retryOnFail"):
            require(actual.get(flag) == reference.get(flag) or (not actual.get(flag) and not reference.get(flag)),
                    f"Tùy chọn thực thi khác graph đã rà: {name}.{flag}.")
        params, expected = deepcopy(actual["parameters"]), deepcopy(reference["parameters"])
        if name == "Webhook Trigger":
            require(params.get("authentication") == "headerAuth" and actual.get("credentials", {}).get("httpHeaderAuth"),
                    "Webhook WF03 chưa có credential Header Auth.")
            require(isinstance(params.get("path"), str) and params["path"] and actual.get("webhookId"),
                    "Webhook WF03 thiếu path hoặc webhook ID.")
            params.pop("path", None)
            expected.pop("path", None)
        if name == PREPARE:
            def assignments(parameters):
                items = parameters.pop("assignments")["assignments"]
                mapping = {item["name"]: (item["type"], item["value"]) for item in items}
                require(len(mapping) == len(items), "Có assignment trùng tên ở Prepare.")
                return mapping

            current, intended = assignments(params), assignments(expected)
            channel = current.pop("bufferChannelId", ("string", ""))
            intended.pop("bufferChannelId", None)
            require(channel[0] == "string" and isinstance(channel[1], str) and not channel[1].startswith("="),
                    "Buffer channel dùng expression riêng chưa được đối chiếu.")
            require(current == intended and current["apiBaseUrl"] == ("string", BACKEND) and
                    current["publishingMode"] == ("string", "SIMULATION"), "Prepare có cấu hình khác SIMULATION.")
        if name in destinations:
            require(params.get("method", "GET") == destinations[name], f"HTTP method khác dự kiến: {name}.")
            if name in LOG_NODES:
                require(params.get("url") in (expected["url"], BACKEND + "/publishing-logs") and
                        actual.get("credentials", {}).get("httpHeaderAuth"), "Log endpoint hoặc credential chưa hợp lệ.")
                params["url"] = expected["url"]
        require(params == expected, f"Tham số trên đường SIMULATION chưa được kiểm tra: {name}.")


def merge_wf03(runtime, previous, reviewed):
    verify_unpublished(runtime)
    require(runtime.get("versionId") == WF03_REVISION, "WF03 không còn đúng revision unpublished đã xác nhận.")
    merged = deepcopy(runtime)
    nodes, old, new = map(nodes_by_name, (merged, previous, reviewed))
    require(nodes.keys() == old.keys() == new.keys(), "WF03 có node thêm, thiếu hoặc đổi tên.")
    for name, node in nodes.items():
        require((node["type"], node["typeVersion"]) == (new[name]["type"], new[name]["typeVersion"]),
                f"Loại hoặc version node khác export: {name}.")
        if name in {PREPARE, "Publish via Buffer"} | LOG_NODES:
            continue
        for key in old[name]["parameters"].keys() | new[name]["parameters"].keys():
            if old[name]["parameters"].get(key) != new[name]["parameters"].get(key):
                changed_field(node["parameters"], old[name]["parameters"], new[name]["parameters"], key, name)
        for key in ("retryOnFail", "onError"):
            if old[name].get(key) != new[name].get(key):
                changed_field(node, old[name], new[name], key, name)

    by_name = {item["name"]: item for item in nodes[PREPARE]["parameters"]["assignments"]["assignments"]}
    assignments = nodes[PREPARE]["parameters"]["assignments"]["assignments"]
    require(len(by_name) == len(assignments), "Prepare có assignment trùng tên.")
    require(by_name["publishingMode"]["value"] in ("LIVE", "SIMULATION"), "Mode runtime cần đối chiếu riêng.")
    by_name["publishingMode"]["value"] = "SIMULATION"
    revision_item = next(item for item in new[PREPARE]["parameters"]["assignments"]["assignments"]
                         if item["name"] == "contentRevision")
    if "contentRevision" not in by_name:
        assignments.append(deepcopy(revision_item))

    # Keep the runtime provider destination and auth; only update the text source.
    provider = nodes["Publish via Buffer"]
    before_text = "$('Prepare Facebook Post').first().json.postMessage"
    after_text = r"[$json.title, $json.body].join('\n\n')"
    body = provider["parameters"]["jsonBody"]
    require(before_text in old["Publish via Buffer"]["parameters"]["jsonBody"] and
            after_text in new["Publish via Buffer"]["parameters"]["jsonBody"], "Mapping provider của export đã thay đổi.")
    require(body.count(before_text) + body.count(after_text) == 1, "Mapping text provider runtime cần đối chiếu riêng.")
    provider["parameters"]["jsonBody"] = body.replace(before_text, after_text)
    changed_field(provider, old["Publish via Buffer"], new["Publish via Buffer"], "retryOnFail", "Publish via Buffer")

    for name in previous["connections"].keys() | reviewed["connections"].keys():
        before, after = previous["connections"], reviewed["connections"]
        if before.get(name) != after.get(name):
            changed_field(merged["connections"], before, after, name, "connections")
    mode = merged["connections"][MODE_NODE]["main"]
    require(mode in (previous["connections"][MODE_NODE]["main"], [[], [{"node": "Simulate Facebook Publishing",
                    "type": "main", "index": 0}]]), "Mode gate runtime khác phiên bản đã rà.")
    mode[0] = []
    verify_simulation(merged, reviewed)
    return {key: value for key, value in merged.items() if key in PAYLOAD_FIELDS}


def load_exports():
    exports = {}
    for label, _, _, _, file in WORKFLOWS:
        data = (ROOT / "n8n_workflow" / file).read_bytes()
        if label == "WF03":
            require(hashlib.sha256(data).hexdigest() == WF03_SHA256, "Export WF03 khác bản đã rà.")
        exports[label] = json.loads(data)
    path = "n8n_workflow/" + WORKFLOWS[2][4]
    baseline = subprocess.check_output(["git", "show", f"{BASELINE}:{path}"], cwd=ROOT, stderr=subprocess.DEVNULL)
    return exports, json.loads(baseline)


def json_request_schema(schema):
    # The installed OpenAPI request schema is already dereferenced by Swagger.
    if isinstance(schema, bool):
        return schema
    require("$ref" not in schema, "Swagger trả tham chiếu schema chưa được giải; dừng validation.")
    if schema.get("readOnly") is True:
        return False
    normalized = dict(schema)
    if schema.get("nullable") is True and isinstance(schema.get("type"), str):
        normalized["type"] = [schema["type"], "null"]
    if "properties" in schema:
        properties = schema["properties"]
        normalized["properties"] = {name: json_request_schema(prop) for name, prop in properties.items()}
        if "required" in schema:
            normalized["required"] = [name for name in schema["required"]
                                      if not (isinstance(properties.get(name), dict) and properties[name].get("readOnly"))]
    for key in ("items", "additionalProperties", "not"):
        if key in schema:
            normalized[key] = json_request_schema(schema[key])
    for key in ("anyOf", "allOf", "oneOf"):
        if key in schema:
            normalized[key] = [json_request_schema(child) for child in schema[key]]
    return normalized


def validate_payload(payload, schema):
    try:
        from jsonschema import Draft7Validator, FormatChecker
        from jsonschema.exceptions import SchemaError
    except ImportError:
        raise Blocked("Cần mô-đun Python jsonschema để kiểm tra đầy đủ schema trước khi tiếp tục.") from None
    normalized = json_request_schema(schema)
    try:
        Draft7Validator.check_schema(normalized)
    except SchemaError:
        raise Blocked("Không thể kiểm tra cấu trúc Swagger bằng validator hiện có.") from None
    validator = Draft7Validator(normalized, format_checker=FormatChecker())
    for error in validator.iter_errors(payload):
        rule = error.validator if error.validator in VALIDATION_RULES else "schema"
        # Never print ValidationError.message/instance; they can contain credentials or node code.
        raise Blocked(f"Payload không hợp lệ theo Swagger: {safe_field_path(error.absolute_path)} ({rule}).")


def request_payload(payload, schema):
    """Omit an empty description when the PUT schema accepts only strings."""
    description = schema.get("properties", {}).get("description", {})
    if ("description" in payload and payload["description"] is None and
            description.get("type") == "string" and not description.get("nullable") and
            "description" not in schema.get("required", [])):
        payload = {key: value for key, value in payload.items() if key != "description"}
    validate_payload(payload, schema)
    return payload


def preflight(fetch, key, exports, baseline):
    schema, api_version = schema_from_swagger(fetch(SWAGGER))
    print(f"API Swagger {api_version}: PASS (GET draft/version, schema PUT và publishIfActive=false).")
    draft = None
    for label, workflow_id, version, active, _ in WORKFLOWS:
        if exports[label].get("id") is not None:
            require(exports[label]["id"] == workflow_id, f"Workflow ID không khớp export {label}.")
        query = "?excludePinnedData=true" if label != "WF03" else ""
        runtime = json.loads(fetch(f"{API}/workflows/{workflow_id}{query}", key))
        require(runtime.get("id") == workflow_id and runtime.get("versionId") == version
                and "activeVersionId" in runtime and (runtime["activeVersionId"] is not None) == active,
                f"{label} khác ID, revision hoặc activation đã ghi nhận.")
        print(f"{label} {workflow_id} draft {version} active={active}: "
              + json.dumps(comparison(runtime, exports[label]), sort_keys=True))
        if active:
            published = runtime["activeVersionId"]
            require(isinstance(published, str) and REVISION.fullmatch(published), "Published version ID sai định dạng.")
            live = json.loads(fetch(f"{API}/workflows/{workflow_id}/versions/{published}", key))
            require(live.get("workflowId") == workflow_id and live.get("versionId") == published,
                    f"{label} bản publish trả về khác định danh yêu cầu.")
            print(f"{label} published {published}: " + json.dumps(comparison(live, exports[label]), sort_keys=True))
        else:
            draft = runtime
    return request_payload(merge_wf03(draft, baseline, exports["WF03"]), schema)


def write_candidate(payload, key=None):
    data = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return write_protected(data, "sma-wf03-preflight-", "wf03.draft.put.json", key)


def write_protected(data, prefix, name, key):
    require(key is None or key.encode("ascii") not in data, "Dữ liệu chứa giá trị trùng API key; không tạo file.")
    directory = Path(tempfile.mkdtemp(prefix=prefix, dir="/tmp"))
    path = directory / name
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
        os.fchmod(file.fileno(), 0o600)
        file.write(data)
        file.flush()
        os.fsync(file.fileno())
    return path, hashlib.sha256(data).hexdigest()


def read_protected(path, expected_sha256, filename, label):
    require(re.fullmatch(r"[0-9a-f]{64}", expected_sha256), f"SHA-256 {label} sai định dạng.")
    require(path.parent.parent == Path("/tmp") and path.name == filename,
            f"{label} phải là artefact trong thư mục tạm trực thuộc /tmp.")
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(directory)
        require(info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700,
                f"Thư mục {label} phải do người chạy sở hữu và có mode 0700.")
        fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        with os.fdopen(fd, "rb") as file:
            info = os.fstat(file.fileno())
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and
                    stat.S_IMODE(info.st_mode) == 0o600 and info.st_nlink == 1,
                    f"{label} phải là file thường, không có liên kết khác, do người chạy sở hữu và có mode 0600.")
            data = file.read(MAX_RESPONSE + 1)
    finally:
        os.close(directory)
    require(len(data) <= MAX_RESPONSE and hashlib.sha256(data).hexdigest() == expected_sha256,
            f"SHA-256 {label} khác hash đã được duyệt.")
    return data


def read_candidate(path, expected_sha256):
    return read_protected(path, expected_sha256, "wf03.draft.put.json", "candidate")


def verify_unpublished(workflow):
    require(workflow.get("id") == WF03_ID and "activeVersionId" in workflow and workflow["activeVersionId"] is None
            and workflow.get("active", False) is False and not workflow.get("isArchived"),
            "WF03 khác ID, đã publish hoặc đã archive.")


def same_json(left, right):
    # JSON boolean/number types are distinct even when Python's == treats them as equal.
    return json.dumps(left, sort_keys=True) == json.dumps(right, sort_keys=True)


def comparable_payload(workflow):
    """Project the writable graph and normalize only empty values and generated node timestamps."""
    payload = {key: deepcopy(workflow[key]) for key in PAYLOAD_FIELDS if key in workflow}
    for key, empty in (("description", ""), ("nodeGroups", []), ("pinData", {}), ("staticData", {})):
        if payload.get(key) is None or same_json(payload[key], empty):
            payload.pop(key, None)
    if payload["settings"].get("engineType") is None:
        payload["settings"].pop("engineType", None)
    if payload["settings"].get("callerPolicy") == "workflowsFromSameOwner":
        payload["settings"].pop("callerPolicy", None)
    for node in payload["nodes"]:
        for key in ("createdAt", "updatedAt"):
            node.pop(key, None)
        for key in ("disabled", "retryOnFail", "alwaysOutputData", "executeOnce", "continueOnFail"):
            if node.get(key) is False:
                node.pop(key, None)
    return payload


def preserved_metadata(workflow):
    metadata = {key: deepcopy(workflow[key]) for key in ("tags", "shared") if key in workflow}
    # App-generated timestamps on relation records do not change tag assignments or project roles.
    for tag in metadata.get("tags", []):
        for field in ("createdAt", "updatedAt"):
            tag.pop(field, None)
    for share in metadata.get("shared", []):
        for relation in (share, share.get("project")):
            if isinstance(relation, dict):
                for field in ("createdAt", "updatedAt"):
                    relation.pop(field, None)
    if "parentFolder" in workflow:
        folder = workflow["parentFolder"]
        folder_id = folder["id"] if folder is not None else None
        require("parentFolderId" not in workflow or workflow["parentFolderId"] == folder_id,
                "Metadata folder có hai định danh khác nhau.")
        metadata["parentFolderId"] = folder_id
    elif "parentFolderId" in workflow:
        metadata["parentFolderId"] = workflow["parentFolderId"]
    return metadata


def verify_saved_draft(before, after, payload, reviewed):
    verify_unpublished(after)
    revision = after.get("versionId", "")
    require(isinstance(revision, str) and REVISION.fullmatch(revision) and revision != before["versionId"],
            "GET sau cập nhật chưa trả revision mới.")
    require(same_json(comparable_payload(after), comparable_payload(payload)),
            "GET sau cập nhật khác payload đã xác nhận.")
    require(same_json(preserved_metadata(after), preserved_metadata(before)),
            "Metadata folder, tag hoặc quyền chia sẻ đã thay đổi.")
    verify_simulation(after, reviewed)
    return revision


def guarded_update(path, digest, key, reviewed, baseline, *, get, put, confirm):
    schema, _ = schema_from_swagger(get(SWAGGER))
    data = read_candidate(path, digest)
    payload = json.loads(data)
    validate_payload(payload, schema)
    before = json.loads(get(WF03_PATH, key))
    require(same_json(request_payload(merge_wf03(before, baseline, reviewed), schema), payload),
            "Candidate khác bản ghép từ draft runtime hiện tại, hoặc cấu hình riêng đã thay đổi.")
    print(f"Sẽ ghi draft {WF03_ID} từ revision {WF03_REVISION}. SHA-256 {digest}", flush=True)
    require(confirm(), "Chưa có xác nhận ghi draft.")

    # Persist the original workflow before a write can be dispatched.
    original = (json.dumps(before, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    snapshot, snapshot_hash = write_protected(original, "sma-wf03-rollback-", "wf03.before.json", key)
    print(f"Rollback snapshot (0600): {snapshot}. SHA-256 {snapshot_hash}", flush=True)
    data = read_candidate(path, digest)
    require(key.encode("ascii") not in data, "Candidate chứa giá trị trùng API key.")
    fresh = json.loads(get(WF03_PATH, key))
    verify_unpublished(fresh)
    require(fresh.get("versionId") == WF03_REVISION and same_json(fresh, before),
            "Draft thay đổi trong lúc chờ xác nhận. Đã dừng trước PUT.")

    # A timeout or bad response does not prove the write failed. Read back once
    # without retrying or trying to roll back an ambiguous operation.
    response = None
    try:
        response = json.loads(put(data, key))
    except Blocked as error:
        print(f"Phản hồi PUT chưa xác nhận: {error}", flush=True)
    except (OSError, HTTPException, ValueError, KeyboardInterrupt):
        print("Phản hồi PUT chưa xác nhận do lỗi kết nối, hủy hoặc body sai định dạng.", flush=True)
    try:
        after = json.loads(get(WF03_PATH, key))
        revision = verify_saved_draft(before, after, payload, reviewed)
    except Blocked as error:
        raise Blocked(f"Đã thử PUT một lần. {error} Hãy đối chiếu với rollback snapshot.") from None
    except (OSError, HTTPException, ValueError, KeyError, TypeError, KeyboardInterrupt):
        raise Blocked("Đã thử PUT một lần. GET sau cập nhật không xác nhận candidate; cần đối chiếu với rollback snapshot.") from None
    require(isinstance(response, dict) and response.get("id") == WF03_ID and response.get("versionId") == revision,
            "GET khớp candidate và WF03 vẫn unpublished, nhưng phản hồi PUT chưa xác nhận được. Không gửi lại.")
    verify_unpublished(response)
    print(f"PASS: Draft {WF03_ID} revision {revision} khớp candidate và vẫn unpublished.")


def fixture_runtime(baseline):
    runtime = deepcopy(baseline)
    runtime.update(id=WORKFLOWS[2][1], versionId=WORKFLOWS[2][2], active=False, activeVersionId=None)
    nodes = nodes_by_name(runtime)
    for name in LOG_NODES:
        nodes[name]["parameters"]["url"] = BACKEND + "/publishing-logs"
        nodes[name]["credentials"] = {"httpHeaderAuth": {"id": "fixture-log"}}
    nodes["Webhook Trigger"]["credentials"] = {"httpHeaderAuth": {"id": "fixture-webhook"}}
    nodes["Webhook Trigger"]["parameters"]["path"] = "fixture-path-preserved"
    nodes["Publish via Buffer"]["credentials"] = {"httpHeaderAuth": {"id": "fixture-provider"}}
    provider = nodes["Publish via Buffer"]["parameters"]
    provider["url"] = "http://provider-stub:8080/graphql"
    provider["jsonBody"] = re.sub(r'channelId: "[^"]+"', 'channelId: "fixture-channel"', provider["jsonBody"])
    next(item for item in nodes[PREPARE]["parameters"]["assignments"]["assignments"]
         if item["name"] == "apiBaseUrl")["value"] = BACKEND
    return runtime


def self_test(exports, baseline):
    # Fixture only. A production HTTP request is never made in this mode.
    reviewed = exports["WF03"]
    runtime = fixture_runtime(baseline)
    nodes = nodes_by_name(runtime)
    payload = merge_wf03(runtime, baseline, reviewed)
    result = nodes_by_name(payload)
    require(all(result[n].get("credentials") == v.get("credentials") and
                result[n]["parameters"].get("url") == v["parameters"].get("url") for n, v in nodes.items())
            and result["Webhook Trigger"]["parameters"]["path"] == "fixture-path-preserved",
            "Self-test làm thay đổi credential, URL hoặc webhook path.")
    for location, key, value in (
        (("settings",), "errorWorkflow", "fixture-external-workflow"),
        (("connections", MODE_NODE), "main", [[{"node": "Publish via Buffer"}], []]),
        (("nodes", "Save Simulation Log", "parameters"), "url", "https://api.buffer.com"),
    ):
        damaged = deepcopy(payload)
        target = nodes_by_name(damaged)[location[1]]["parameters"] if location[0] == "nodes" else damaged[location[0]]
        if location[0] == "connections":
            target = target[location[1]]
        target[key] = value
        try:
            verify_simulation(damaged, reviewed)
        except Blocked:
            continue
        raise Blocked("Self-test chưa chặn graph có đích khác.")
    print("Self-test PASS: merge fixture, giữ mapping runtime, chặn đường LIVE, URL ngoài và error workflow.")
    path, _ = write_candidate(payload)
    print(f"FIXTURE_CANDIDATE={path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--self-test", action="store_true", help="Run local fixtures without any HTTP request.")
    mode.add_argument("--update-draft", type=Path, help="Update only unpublished WF03 after interactive confirmation.")
    parser.add_argument("--sha256", help="Required approved SHA-256 for --update-draft.")
    args = parser.parse_args()
    require(bool(args.update_draft) == bool(args.sha256), "--update-draft và --sha256 phải đi cùng nhau.")
    exports, baseline = load_exports()
    if args.self_test:
        self_test(exports, baseline)
        return
    key = tty_key()
    if args.update_draft:
        guarded_update(
            args.update_draft, args.sha256, key, exports["WF03"], baseline,
            get=get_local, put=put_wf03_local,
            confirm=lambda: tty_input(f"Nhập chính xác {UPDATE_CONFIRMATION} để ghi draft: ") == UPDATE_CONFIRMATION,
        )
        return
    payload = preflight(get_local, key, exports, baseline)
    path, digest = write_candidate(payload, key)
    print(f"PASS: Candidate SIMULATION-only tại {path} (0600). SHA-256 {digest}")


if __name__ == "__main__":
    try:
        main()
    except Blocked as error:
        sys.exit(f"BLOCKED: {error}")
    except (OSError, HTTPException, subprocess.SubprocessError, ValueError, KeyError, TypeError, StopIteration):
        sys.exit("BLOCKED: Không thể đọc hoặc xác nhận cấu trúc n8n/Git. Không in phản hồi thô.")
    except KeyboardInterrupt:
        sys.exit("BLOCKED: Đã hủy preflight.")
