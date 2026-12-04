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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main():
    build = sys.argv[1]
    admin, internal, n8n_key = (secrets.token_hex(32) for _ in range(3))
    content_id = 'a' * 24
    calls = []

    class Stub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            calls.append(self.path)
            if self.path == '/api/contents':
                body = [{'_id': content_id, 'title': 'Bài fixture xuyên suốt', 'body': 'Nội dung fixture',
                         'status': 'APPROVED', 'sourceUrls': [], 'createdAt': '2026-12-01T00:00:00Z',
                         'reviewStatus': 'HUMAN_APPROVED', 'publishingEligibility': {'eligible': False,
                         'code': 'MEDICAL_VERIFICATION_REQUIRED', 'message': 'Fixture cần xác minh y khoa'}}]
            elif self.path == '/api/publishing-history' and self.headers.get('x-api-key') == internal:
                body = [{'_id': 'evt', 'contentId': content_id, 'logStatus': 'SIMULATED',
                         'publishingMode': 'SIMULATION', 'logMessage': 'Một log mô phỏng fixture',
                         'loggedAt': '2026-12-01T00:00:00Z'}]
            elif self.path.startswith('/api/v1/workflows/') and self.headers.get('x-n8n-api-key') == n8n_key:
                body = {'id': self.path.rsplit('/', 1)[1], 'active': False, 'nodes': [{}], 'versionId': 'fixture'}
            elif self.path == '/api/health':
                body = {'success': True}
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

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
        finally:
            process.terminate()
            process.wait(timeout=15)


if __name__ == '__main__':
    main()
