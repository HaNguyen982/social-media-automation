#!/usr/bin/env python3
"""Smoke-test a built Next app with an HTTP fixture and no external services."""

import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main():
    build = sys.argv[1]
    admin, internal, n8n_key = (secrets.token_hex(32) for _ in range(3))
    content_id = 'a' * 24
    calls = []
    schedules = []
    knowledge = [
        {'_id': 'knowledge-western', 'title': 'Fixture Tây y', 'summary': 'Đã đối chiếu', 'kind': 'DISEASE',
         'tradition': 'WESTERN', 'sources': [], 'revision': 'a' * 64, 'sourcesVerifiedAt': '2026-12-01T00:00:00Z'},
        {'_id': 'knowledge-eastern', 'title': 'Fixture Đông y', 'summary': 'Đã đối chiếu', 'kind': 'REMEDY',
         'tradition': 'EASTERN', 'sources': [], 'revision': 'b' * 64, 'sourcesVerifiedAt': '2026-12-01T00:00:00Z'},
    ]

    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def json(self, body, status=200):
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

        def do_GET(self):
            calls.append(self.path)
            parsed = urlsplit(self.path)
            if parsed.path == '/api/contents':
                body = [{'_id': content_id, 'title': 'Bài fixture xuyên suốt', 'body': 'Nội dung fixture',
                         'status': 'APPROVED', 'sourceUrls': [], 'createdAt': '2026-12-01T00:00:00Z',
                         'reviewStatus': 'HUMAN_APPROVED', 'publishingEligibility': {'eligible': False,
                         'code': 'MEDICAL_VERIFICATION_REQUIRED', 'message': 'Fixture cần xác minh y khoa'}}]
            elif parsed.path == '/api/knowledge' and self.headers.get('x-api-key') == internal:
                filters = parse_qs(parsed.query)
                body = [row for row in knowledge if
                        (not filters.get('kind', [''])[0] or row['kind'] == filters['kind'][0]) and
                        (not filters.get('tradition', [''])[0] or row['tradition'] == filters['tradition'][0]) and
                        (not filters.get('q', [''])[0] or filters['q'][0].lower() in row['title'].lower())]
            elif self.path == '/api/publishing-history' and self.headers.get('x-api-key') == internal:
                body = [{'_id': 'evt', 'contentId': content_id, 'logStatus': 'SIMULATED',
                         'publishingMode': 'SIMULATION', 'logMessage': 'Một log mô phỏng fixture',
                         'loggedAt': '2026-12-01T00:00:00Z'}]
            elif self.path.startswith('/api/v1/workflows/') and self.headers.get('x-n8n-api-key') == n8n_key:
                body = {'id': self.path.rsplit('/', 1)[1], 'active': False, 'nodes': [{}], 'versionId': 'fixture'}
            elif self.path == '/api/health':
                body = {'success': True}
            elif self.path == '/api/schedules' and self.headers.get('x-api-key') == internal:
                body = schedules
            else:
                self.send_error(404)
                return
            self.json(body)

        def do_POST(self):
            if self.path != '/api/schedules' or self.headers.get('x-api-key') != internal:
                self.send_error(404)
                return
            payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            row = {**payload, '_id': 'schedule-fixture', 'status': 'PENDING'}
            schedules.append(row)
            self.json(row, 201)

    with ThreadingHTTPServer(('127.0.0.1', 0), Stub) as stub, tempfile.TemporaryFile() as logs:
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        upstream = f'http://127.0.0.1:{stub.server_port}'
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        process = subprocess.Popen(['node', './node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', str(port)],
                                   cwd=build, env=dict(PATH=os.environ['PATH'], ADMIN_SECRET=admin, INTERNAL_API_KEY=internal,
                                   INTERNAL_BACKEND_URL=upstream, N8N_INTERNAL_URL=upstream, N8N_READ_API_KEY=n8n_key,
                                   NEXT_TELEMETRY_DISABLED='1', ADMIN_PUBLIC_ORIGIN=base), stdout=logs, stderr=logs)
        try:
            def request(path, cookie=None, payload=None, origin=None):
                headers = {'Content-Type': 'application/json'}
                if cookie:
                    headers['Cookie'] = cookie
                if origin:
                    headers['Origin'] = origin
                req = Request(base + path, json.dumps(payload).encode() if payload is not None else None, headers)
                try:
                    with urlopen(req, timeout=6) as response:
                        return response.status, response.read().decode(), response.headers
                except HTTPError as error:
                    return error.code, error.read().decode(), error.headers

            for _ in range(60):
                try:
                    assert request('/login')[0] == 200
                    break
                except URLError:
                    if process.poll() is not None:
                        raise RuntimeError('Next fixture stopped')
                    time.sleep(.2)
            assert request('/api/backend/contents')[0] == 401
            assert request('/api/backend/publishing-history')[0] == 401
            assert request(f'/api/media/{content_id}/video')[0] == 401
            assert request('/api/backend/schedules/run-due', payload={})[0] == 403
            assert not calls
            status, _, headers = request('/api/auth/login', payload={'secret': admin}, origin=base)
            assert status == 200
            cookie = headers['Set-Cookie'].split(';', 1)[0]
            assert request('/api/backend/contents', cookie)[0] == 200
            assert request('/api/backend/knowledge', cookie, {}, 'https://fixture.invalid')[0] == 403
            for page, expected in [('/', 'Bài fixture xuyên suốt'), ('/posts', 'Fixture cần xác minh y khoa'),
                                   ('/logs', 'Một log mô phỏng fixture'), ('/workflows', 'Chưa xuất bản workflow')]:
                status, body, _ = request(page, cookie)
                assert status == 200 and expected in body, (page, status)
            assert all(secret not in body for secret in [admin, internal, n8n_key])
            assert any(path.startswith('/api/v1/workflows/') for path in calls)
            print('PASS: Next auth, CSRF, protected data and real-response rendering over loopback fixtures')
            if len(sys.argv) > 3:
                subprocess.run(['node', str(Path(__file__).with_name('test_mvp_frontend_browser.cjs')),
                                sys.argv[2], sys.argv[3]], input=json.dumps({'url': base, 'cookie': cookie}), text=True,
                               check=True, timeout=45)
                assert len(schedules) == 1 and schedules[0]['runAt'].endswith('+07:00')
        finally:
            process.terminate()
            process.wait(timeout=15)


if __name__ == '__main__':
    main()
