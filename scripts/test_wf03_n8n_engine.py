#!/usr/bin/env python3
"""Run the guarded WF03 candidate in a temporary n8n with loopback-only stubs."""

import hashlib
import json
import os
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from phase03_1_workflow_sync import load_exports, verify_simulation


def open_webhook(engine, base, article_id, revision, auth_value):
    for _ in range(100):
        try:
            urlopen(base + '/healthz/readiness', timeout=1).close()
            break
        except URLError:
            if engine.poll() is not None:
                raise RuntimeError('Fixture n8n stopped')
            time.sleep(.3)
    else:
        raise RuntimeError('Fixture n8n not ready')
    body = {'contentId': article_id, 'contentRevision': revision, 'publishingMode': 'LIVE'}
    request = Request(base + '/webhook/wf03-publish-content', json.dumps(body).encode(),
                      {'Content-Type': 'application/json', 'X-Fixture-Auth': auth_value})
    for attempt in range(30):
        try:
            with urlopen(request, timeout=10) as response:
                if response.status not in (200, 202):
                    raise RuntimeError('Fixture webhook not accepted')
            return
        except HTTPError as error:
            if error.code != 404 or attempt == 29:
                raise
            time.sleep(.2)


def main():
    binary, candidate, digest = sys.argv[1:]
    payload = Path(candidate).read_bytes()
    if hashlib.sha256(payload).hexdigest() != digest:
        raise ValueError('Candidate checksum mismatch')
    workflow = json.loads(payload)
    exports, _ = load_exports()
    verify_simulation(workflow, exports['WF03'])
    workflow.update(id='Phase031FixtureX', name='WF03 fixture', active=False)
    article_id = 'a' * 24
    revision = 'b' * 64
    content = {'_id': article_id, 'title': 'Fixture', 'body': 'Fixture', 'status': 'APPROVED',
               'publishedAt': None, 'contentRevision': revision, 'publishingEligibility': {'eligible': True}}
    requests = []

    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def exchange(self):
            raw = self.rfile.read(int(self.headers.get('Content-Length', '0')))
            requests.append((self.command, self.path, json.loads(raw) if raw else None))
            if self.command == 'GET' and self.path == '/api/contents/' + article_id:
                status, response = 200, content
            elif self.command == 'POST' and self.path == '/api/publishing-logs':
                status, response = 201, {'accepted': True}
            else:
                status, response = 409, {'fixture': 'unexpected request'}
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(response).encode())

        do_GET = do_POST = do_PATCH = exchange

    with ThreadingHTTPServer(('127.0.0.1', 0), Stub) as stub, tempfile.TemporaryDirectory(prefix='sma-engine-') as folder:
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        fixture_url = f'http://127.0.0.1:{stub.server_port}'
        auth_value = secrets.token_hex(24)
        for index, node in enumerate(workflow['nodes']):
            params = node['parameters']
            if node.get('credentials'):
                node['credentials'] = {'httpHeaderAuth': {'id': 'Phase031AuthTest', 'name': 'Fixture Header'}}
                if 'authentication' in params and node['type'].endswith('httpRequest'):
                    params.update(authentication='genericCredentialType', genericAuthType='httpHeaderAuth')
            if node['name'] == 'Get Content By ID':
                params['url'] = '={{ ' + json.dumps(fixture_url + '/api/contents/') + ' + $json.contentId }}'
            elif node['name'] in ('Save Simulation Log', 'Save Failure Log'):
                params['url'] = fixture_url + '/api/publishing-logs'
            elif node['type'].endswith('httpRequest'):
                params['url'] = f'{fixture_url}/forbidden-provider/{index}'
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            broker_port = probe.getsockname()[1]
        credentials = [{'id': 'Phase031AuthTest', 'name': 'Fixture Header', 'type': 'httpHeaderAuth',
                        'data': {'name': 'X-Fixture-Auth', 'value': auth_value}}]
        fixture = Path(folder)
        (fixture / 'workflow.json').write_text(json.dumps([workflow]))
        (fixture / 'credentials.json').write_text(json.dumps(credentials))
        env = dict(PATH=os.environ['PATH'], HOME=folder, N8N_USER_FOLDER=folder, DB_TYPE='sqlite', N8N_HOST='127.0.0.1',
                   N8N_LISTEN_ADDRESS='127.0.0.1', N8N_PORT=str(port), N8N_PROTOCOL='http',
                   N8N_ENCRYPTION_KEY=secrets.token_hex(32), N8N_SECURE_COOKIE='false',
                   N8N_DIAGNOSTICS_ENABLED='false', N8N_VERSION_NOTIFICATIONS_ENABLED='false',
                   N8N_TEMPLATES_ENABLED='false', N8N_RUNNERS_MODE='internal', N8N_RUNNERS_BROKER_PORT=str(broker_port),
                   N8N_BLOCK_ENV_ACCESS_IN_NODE='true', N8N_PROXY_HOPS='0')
        with (fixture / 'engine.log').open('w+') as log:
            def run(*args):
                subprocess.run([binary, *args], env=env, stdout=log, stderr=log, check=True, timeout=120)

            try:
                run('import:credentials', '--input=' + str(fixture / 'credentials.json'))
                run('import:workflow', '--input=' + str(fixture / 'workflow.json'))
                run('publish:workflow', '--id=' + workflow['id'])

                def exercise(environment, service_port):
                    requests.clear()
                    engine = subprocess.Popen([binary, 'start'], env=environment, stdout=log, stderr=log)
                    try:
                        open_webhook(engine, f'http://127.0.0.1:{service_port}', article_id, revision, auth_value)
                        for _ in range(50):
                            if len(requests) >= 2:
                                break
                            time.sleep(.2)
                        assert [(method, path) for method, path, _ in requests] == [
                            ('GET', '/api/contents/' + article_id), ('POST', '/api/publishing-logs')], requests
                        simulated = requests[-1][2]
                        assert simulated['publishingMode'] == 'SIMULATION' and simulated['logStatus'] == 'SIMULATED'
                        assert not simulated.get('publishedAt') and not simulated.get('facebookPostId')
                        assert content['status'] == 'APPROVED' and not content['publishedAt']
                    finally:
                        engine.terminate()
                        engine.wait(timeout=25)

                exercise(env, port)
                print('PASS: n8n fixture, one SIMULATED log, zero claim/publish/provider requests', flush=True)
                with tempfile.TemporaryDirectory(prefix='sma-engine-restore-') as backup:
                    restored = Path(backup) / '.n8n'
                    shutil.copytree(fixture / '.n8n', restored)
                    with sqlite3.connect((restored / 'database.sqlite').as_uri() + '?mode=ro', uri=True) as database:
                        assert database.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                    with socket.socket() as probe:
                        probe.bind(('127.0.0.1', 0))
                        restore_port = probe.getsockname()[1]
                    exercise(dict(env, HOME=backup, N8N_USER_FOLDER=backup, N8N_PORT=str(restore_port)), restore_port)
                print('PASS: n8n SQLite restore opens encrypted fixture credential and simulates in restore sandbox')
            except Exception:
                log.seek(0)
                print(log.read()[-4000:], file=sys.stderr)
                raise


if __name__ == '__main__':
    main()
