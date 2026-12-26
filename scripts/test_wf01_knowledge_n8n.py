#!/usr/bin/env python3
"""Isolated WF01 knowledge provenance acceptance: n8n, Ollama stub, API and MongoDB."""

import hashlib
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


def call(url, *, method='GET', body=None, headers=None, expected=200):
    data = None if body is None else json.dumps(body).encode()
    request_headers = dict(headers or {})
    if data is not None:
        request_headers['Content-Type'] = 'application/json'
    try:
        response = urlopen(Request(url, data, request_headers, method=method), timeout=10)
    except HTTPError as error:
        response = error
    with response:
        raw = response.read()
        if response.status != expected:
            raise RuntimeError(f'Unexpected HTTP status {response.status}; expected {expected}')
        return json.loads(raw) if 'application/json' in response.headers.get('Content-Type', '') else raw.decode()


def start(args, env, cwd, log):
    process = subprocess.Popen(args, env=env, cwd=cwd, stdout=log, stderr=log)
    return process


def main():
    if len(sys.argv) != 3:
        raise SystemExit('usage: python3 -B scripts/test_wf01_knowledge_n8n.py /path/to/n8n /path/to/mongod')
    n8n, mongod = sys.argv[1:]
    root = Path(__file__).resolve().parents[1]
    workflow = json.loads((root / 'n8n_workflow/phase05/WF01-CreateAutomatic.json').read_text())
    workflow.update(id='WF01KnowledgeFixture', name='WF01 knowledge fixture', active=False)
    internal, webhook_secret = secrets.token_hex(32), secrets.token_hex(32)
    header_secret = secrets.token_hex(32)
    title, source_url = 'Fixture knowledge article', 'https://example.org/verified-fixture'
    ollama_calls = []

    class OllamaStub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))) or b'{}')
            ollama_calls.append((self.path, body))
            if self.path == '/generate':
                result = {'title': title, 'topic': 'model topic must be ignored',
                          'body': 'Fixture article body for isolated provenance testing. ' * 4,
                          'sourceUrls': ['https://example.org/model-invented-source']}
            elif self.path == '/medical':
                result = {'decision': 'NEEDS_REVIEW', 'medicalIssues': ['fixture'], 'explanation': 'Fixture assessment'}
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({'message': {'content': json.dumps(result)}}).encode())

    with tempfile.TemporaryDirectory(prefix='sma-wf01-knowledge-') as temp, ExitStack() as stack:
        work = Path(temp)
        stub = stack.enter_context(ThreadingHTTPServer(('127.0.0.1', 0), OllamaStub))
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        ollama = f'http://127.0.0.1:{stub.server_port}'
        mongo_port, backend_port, n8n_port, broker_port = [port() for _ in range(4)]
        api, n8n_url = f'http://127.0.0.1:{backend_port}', f'http://127.0.0.1:{n8n_port}'
        clean_env = {'PATH': os.environ['PATH'], 'HOME': temp}
        db = work / 'mongo'
        db.mkdir()
        with (work / 'mongo.log').open('w') as mongo_log:
            mongo = start([mongod, '--dbpath', str(db), '--bind_ip', '127.0.0.1', '--port', str(mongo_port),
                           '--unixSocketPrefix', str(work)], clean_env, work, mongo_log)
            stack.callback(lambda: (mongo.terminate(), mongo.wait(timeout=30)) if mongo.poll() is None else None)

        backend_env = dict(clean_env, PORT=str(backend_port), HOST='127.0.0.1',
                           MONGODB_URI=f'mongodb://127.0.0.1:{mongo_port}/wf01_fixture', INTERNAL_API_KEY=internal,
                           N8N_WEBHOOK_SECRET=webhook_secret, N8N_WF01_WEBHOOK_URL=n8n_url + '/webhook/wf01-generate-content',
                           MEDICAL_REVIEWER_ID='isolated-test-fixture',
                           MEDICAL_REVIEWER_KEY_SHA256=hashlib.sha256(header_secret.encode()).hexdigest())
        with (work / 'backend.log').open('w') as backend_log:
            backend = start(['node', str(root / 'backend/dist/main.js')], backend_env, work, backend_log)
            stack.callback(lambda: (backend.terminate(), backend.wait(timeout=30)) if backend.poll() is None else None)

        auth_id, webhook_id = 'WF01FixtureAuth', 'WF01FixtureWebhook'
        for node in workflow['nodes']:
            params = node['parameters']
            if node['type'].endswith('.webhook'):
                node['credentials'] = {'httpHeaderAuth': {'id': webhook_id, 'name': 'Fixture webhook'}}
            if not node['type'].endswith('.httpRequest'):
                continue
            if params.get('authentication'):
                params['genericAuthType'] = 'httpHeaderAuth'
                node['credentials'] = {'httpHeaderAuth': {'id': auth_id, 'name': 'Fixture backend'}}
            if node['name'] == 'Ollama - Generate Article':
                params['url'] = ollama + '/generate'
            elif node['name'] == 'Medical Content Review':
                params['url'] = ollama + '/medical'
            elif 'http://backend:3000' in params['url']:
                params['url'] = params['url'].replace('http://backend:3000', api)

        workflow_file, credentials_file = work / 'workflows.json', work / 'credentials.json'
        workflow_file.write_text(json.dumps([workflow]))
        credentials_file.write_text(json.dumps([
            {'id': auth_id, 'name': 'Fixture backend', 'type': 'httpHeaderAuth',
             'data': {'name': 'x-api-key', 'value': internal}},
            {'id': webhook_id, 'name': 'Fixture webhook', 'type': 'httpHeaderAuth',
             'data': {'name': 'x-webhook-secret', 'value': webhook_secret}},
        ]))
        n8n_env = dict(clean_env, N8N_USER_FOLDER=temp, DB_TYPE='sqlite', N8N_HOST='127.0.0.1',
                       N8N_LISTEN_ADDRESS='127.0.0.1', N8N_PORT=str(n8n_port), N8N_PROTOCOL='http',
                       N8N_WEBHOOK_URL=n8n_url + '/', N8N_ENCRYPTION_KEY=secrets.token_hex(32),
                       N8N_SECURE_COOKIE='false', N8N_DIAGNOSTICS_ENABLED='false',
                       N8N_VERSION_NOTIFICATIONS_ENABLED='false', N8N_TEMPLATES_ENABLED='false',
                       N8N_RUNNERS_MODE='internal', N8N_RUNNERS_BROKER_PORT=str(broker_port),
                       N8N_BLOCK_ENV_ACCESS_IN_NODE='true', N8N_PROXY_HOPS='0')
        with (work / 'n8n-cli.log').open('w') as cli_log:
            for args in (('import:credentials', '--input=' + str(credentials_file)),
                         ('import:workflow', '--input=' + str(workflow_file)),
                         ('publish:workflow', '--id=' + workflow['id'])):
                subprocess.run([n8n, *args], env=n8n_env, stdout=cli_log, stderr=cli_log, check=True, timeout=120)
        with (work / 'n8n.log').open('w') as n8n_log:
            engine = start([n8n, 'start'], n8n_env, work, n8n_log)
            stack.callback(lambda: (engine.terminate(), engine.wait(timeout=30)) if engine.poll() is None else None)

        ready = False
        for _ in range(100):
            try:
                call(n8n_url + '/healthz/readiness')
                ready = True
                break
            except (URLError, RuntimeError):
                time.sleep(.2)
        if not ready:
            raise RuntimeError('Isolated fixture services did not become ready')
        backend_ready = False
        for _ in range(100):
            try:
                call(api + '/api/health/ready')
                backend_ready = True
                break
            except (URLError, RuntimeError):
                time.sleep(.2)
        if not backend_ready:
            raise RuntimeError('Isolated Backend fixture did not become ready')

        api_headers = {'x-api-key': internal}
        entry = call(api + '/api/knowledge', method='POST', body={
            'title': 'Verified fixture entry', 'summary': 'Source checked in isolated test.',
            'kind': 'DISEASE', 'tradition': 'WESTERN', 'sources': [{'title': 'Fixture source', 'url': source_url}],
        }, headers=api_headers, expected=201)
        call(api + f'/api/knowledge/{entry["_id"]}/verify-sources', method='PATCH',
             body={'revision': entry['revision']}, headers=api_headers)
        context = call(api + '/api/knowledge/context', method='POST', body={'ids': [entry['_id']]},
                       headers=api_headers, expected=201)
        url = n8n_url + '/webhook/wf01-generate-content'
        deadline = time.monotonic() + 15
        while True:
            try:
                call(url, method='POST', body={}, headers={'x-webhook-secret': 'invalid-fixture'}, expected=403)
                break
            except RuntimeError as error:
                if '404' not in str(error) and '503' not in str(error):
                    raise
                if time.monotonic() >= deadline:
                    raise RuntimeError('WF01 webhook did not register') from None
                time.sleep(.25)
        call(url, method='POST', body={'topic': 'Fixture topic', 'knowledgeContext': context},
             headers={'x-webhook-secret': webhook_secret}, expected=200)

        deadline = time.monotonic() + 20
        article = None
        while time.monotonic() < deadline:
            rows = call(api + '/api/contents', headers=api_headers)
            article = next((row for row in rows if row.get('title') == title), None)
            if article:
                break
            time.sleep(.25)
        assert article and article['status'] == 'PENDING_REVIEW'
        assert article['medicalReview']['decision'] == 'NEEDS_REVIEW'
        assert article['sourceUrls'] == [source_url] and article['knowledgeRefs'] == [
            {'id': entry['_id'], 'revision': entry['revision']}]
        assert article['topic'] == 'Fixture topic'
        assert 'https://example.org/model-invented-source' not in article['sourceUrls']
        assert len(ollama_calls) == 2
    print('PASS: WF01 Phase 05 context, verified source provenance and AI NEEDS_REVIEW on isolated n8n/MongoDB')


if __name__ == '__main__':
    main()
