#!/usr/bin/env python3
"""Exercise the WF04 schedule trigger against a local HTTP stub in isolated n8n."""

import json
import os
import secrets
import socket
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


def main():
    binary = sys_argv_binary()
    workflow = json.loads(Path('n8n_workflow/WF04-Schedule-Tick.json').read_text())
    workflow.update(id='WF04FixtureTick', name='WF04 isolated schedule fixture', active=False)
    credential_id = 'WF04FixtureAuth'
    header_name = 'X-WF04-Fixture'
    header_value = secrets.token_hex(24)
    calls = []

    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            calls.append((self.path, self.headers.get(header_name), self.rfile.read(int(self.headers.get('Content-Length', '0')))))
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'[]')

    with ThreadingHTTPServer(('127.0.0.1', 0), Stub) as stub, tempfile.TemporaryDirectory(prefix='sma-wf04-engine-') as folder:
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        node = next(item for item in workflow['nodes'] if item['type'].endswith('httpRequest'))
        node['credentials'] = {'httpHeaderAuth': {'id': credential_id, 'name': 'Fixture Header'}}
        node['parameters'].update(url=f'http://127.0.0.1:{stub.server_port}/api/schedules/run-due')
        schedule = next(item for item in workflow['nodes'] if item['type'].endswith('scheduleTrigger'))
        schedule['parameters']['rule']['interval'] = [{'field': 'seconds', 'secondsInterval': 2}]

        root = Path(folder)
        workflow_file = root / 'workflow.json'
        credential_file = root / 'credentials.json'
        workflow_file.write_text(json.dumps([workflow]))
        credential_file.write_text(json.dumps([{
            'id': credential_id, 'name': 'Fixture Header', 'type': 'httpHeaderAuth',
            'data': {'name': header_name, 'value': header_value},
        }]))
        port, broker = free_port(), free_port()
        env = dict(os.environ, HOME=folder, N8N_USER_FOLDER=folder, DB_TYPE='sqlite', N8N_HOST='127.0.0.1',
                   N8N_LISTEN_ADDRESS='127.0.0.1', N8N_PORT=str(port), N8N_PROTOCOL='http',
                   N8N_ENCRYPTION_KEY=secrets.token_hex(32), N8N_SECURE_COOKIE='false',
                   N8N_DIAGNOSTICS_ENABLED='false', N8N_VERSION_NOTIFICATIONS_ENABLED='false',
                   N8N_TEMPLATES_ENABLED='false', N8N_RUNNERS_MODE='internal', N8N_RUNNERS_BROKER_PORT=str(broker),
                   N8N_BLOCK_ENV_ACCESS_IN_NODE='true', N8N_PROXY_HOPS='0')
        log_path = root / 'engine.log'
        with log_path.open('w+') as log:
            try:
                for args in (('import:credentials', '--input=' + str(credential_file)),
                             ('import:workflow', '--input=' + str(workflow_file)),
                             ('publish:workflow', '--id=' + workflow['id'])):
                    subprocess.run([binary, *args], env=env, stdout=log, stderr=log, check=True, timeout=120)
                engine = subprocess.Popen([binary, 'start'], env=env, stdout=log, stderr=log)
                try:
                    ready = False
                    for _ in range(100):
                        if engine.poll() is not None:
                            raise RuntimeError('Isolated n8n stopped during startup')
                        try:
                            urlopen(f'http://127.0.0.1:{port}/healthz/readiness', timeout=1).close()
                            ready = True
                            break
                        except URLError:
                            time.sleep(.2)
                    if not ready:
                        raise RuntimeError('Isolated n8n readiness timeout')
                    deadline = time.monotonic() + 32
                    while len(calls) < 2 and time.monotonic() < deadline:
                        time.sleep(.2)
                    assert len(calls) >= 2, 'Expected repeated schedule ticks in isolated fixture'
                    assert all(path == '/api/schedules/run-due' and auth == header_value and body == b''
                               for path, auth, body in calls), 'Unexpected HTTP request from WF04 fixture'
                finally:
                    engine.terminate()
                    engine.wait(timeout=25)
            except Exception as error:
                raise RuntimeError(f'WF04 isolated engine fixture failed: {type(error).__name__}') from None
        print(f'PASS: WF04 schedule trigger sent {len(calls)} authenticated POST requests to loopback stub')


def sys_argv_binary():
    import sys
    if len(sys.argv) != 2:
        raise SystemExit('usage: python3 -B scripts/test_wf04_n8n_engine.py /path/to/n8n')
    return sys.argv[1]


if __name__ == '__main__':
    main()
