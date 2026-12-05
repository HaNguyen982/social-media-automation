#!/usr/bin/env python3
"""End-to-end isolated schedule dispatch: WF04 → Backend → WF01 → MongoDB."""

import hashlib
import json
import os
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError

from test_wf01_knowledge_n8n import call, port, start


def wait_until(check, message, timeout=150):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = check()
            if value:
                return value
        except URLError:
            pass
        except RuntimeError as error:
            if 'Unexpected HTTP status 503' not in str(error):
                raise
        time.sleep(.5)
    raise RuntimeError(message)


def main():
    if len(sys.argv) != 3:
        raise SystemExit('usage: python3 -B scripts/test_wf04_schedule_e2e.py /path/to/n8n /path/to/mongod')
    n8n, mongod = sys.argv[1:]
    root = Path(__file__).resolve().parents[1]
    wf01 = json.loads((root / 'n8n_workflow/phase05/WF01-CreateAutomatic.json').read_text())
    wf04 = json.loads((root / 'n8n_workflow/WF04-Schedule-Tick.json').read_text())
    wf01.update(id='WF01ScheduleFixture', name='WF01 schedule fixture', active=False)
    wf04.update(id='WF04ScheduleFixture', name='WF04 schedule fixture', active=False)
    internal, hook_secret, reviewer_key = secrets.token_hex(32), secrets.token_hex(32), secrets.token_hex(32)
    model_title = 'Scheduled fixture article'
    ollama_calls = []

    class OllamaStub(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            raw = self.rfile.read(int(self.headers.get('Content-Length', '0')))
            ollama_calls.append(self.path)
            if self.path == '/generate':
                generated = {'title': model_title, 'topic': 'ignored model topic',
                             'body': 'Body generated only for scheduling acceptance. ' * 4, 'sourceUrls': []}
            elif self.path == '/medical':
                generated = {'decision': 'NEEDS_REVIEW', 'medicalIssues': [], 'explanation': 'Fixture only'}
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({'message': {'content': json.dumps(generated)}}).encode())

    with tempfile.TemporaryDirectory(prefix='sma-wf04-e2e-') as temp, ExitStack() as stack:
        work = Path(temp)
        stub = stack.enter_context(ThreadingHTTPServer(('127.0.0.1', 0), OllamaStub))
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        ollama = f'http://127.0.0.1:{stub.server_port}'
        mongo_port, backend_port, n8n_port, broker_port = [port() for _ in range(4)]
        api, n8n_url = f'http://127.0.0.1:{backend_port}', f'http://127.0.0.1:{n8n_port}'
        clean_env = {'PATH': os.environ['PATH'], 'HOME': temp}
        db = work / 'mongo'
        db.mkdir()
        with (work / 'mongo.log').open('w') as log:
            mongo = start([mongod, '--dbpath', str(db), '--bind_ip', '127.0.0.1', '--port', str(mongo_port),
                           '--unixSocketPrefix', str(work)], clean_env, work, log)
            stack.callback(lambda: (mongo.terminate(), mongo.wait(timeout=30)) if mongo.poll() is None else None)

        backend_env = dict(clean_env, PORT=str(backend_port), HOST='127.0.0.1',
                           MONGODB_URI=f'mongodb://127.0.0.1:{mongo_port}/wf04_fixture', INTERNAL_API_KEY=internal,
                           MEDICAL_REVIEWER_ID='fixture-only-reviewer',
                           MEDICAL_REVIEWER_KEY_SHA256=hashlib.sha256(reviewer_key.encode()).hexdigest(),
                           N8N_WEBHOOK_SECRET=hook_secret, N8N_WF01_WEBHOOK_URL=n8n_url + '/webhook/wf01-generate-content')
        with (work / 'backend.log').open('w') as log:
            backend = start(['node', str(root / 'backend/dist/main.js')], backend_env, work, log)
            stack.callback(lambda: (backend.terminate(), backend.wait(timeout=30)) if backend.poll() is None else None)

        credential_ids = {'backend': 'WF04BackendFixture', 'webhook': 'WF04WebhookFixture', 'tick': 'WF04TickFixture'}
        credentials = [
            {'id': credential_ids['backend'], 'name': 'Fixture backend', 'type': 'httpHeaderAuth',
             'data': {'name': 'x-api-key', 'value': internal}},
            {'id': credential_ids['webhook'], 'name': 'Fixture webhook', 'type': 'httpHeaderAuth',
             'data': {'name': 'x-webhook-secret', 'value': hook_secret}},
            {'id': credential_ids['tick'], 'name': 'Fixture schedule tick', 'type': 'httpHeaderAuth',
             'data': {'name': 'x-api-key', 'value': internal}},
        ]
        for node in wf01['nodes']:
            params = node['parameters']
            if node['type'].endswith('.webhook'):
                node['credentials'] = {'httpHeaderAuth': {'id': credential_ids['webhook'], 'name': 'Fixture webhook'}}
            if node['type'].endswith('.httpRequest'):
                if params.get('authentication'):
                    params['genericAuthType'] = 'httpHeaderAuth'
                    node['credentials'] = {'httpHeaderAuth': {'id': credential_ids['backend'], 'name': 'Fixture backend'}}
                if node['name'] == 'Ollama - Generate Article':
                    params['url'] = ollama + '/generate'
                elif node['name'] == 'Medical Content Review':
                    params['url'] = ollama + '/medical'
                elif 'http://backend:3000' in params['url']:
                    params['url'] = params['url'].replace('http://backend:3000', api)
        for node in wf04['nodes']:
            if node['type'].endswith('.scheduleTrigger'):
                node['parameters']['rule']['interval'] = [{'field': 'seconds', 'secondsInterval': 2}]
            elif node['type'].endswith('.httpRequest'):
                node['parameters']['url'] = api + '/api/schedules/run-due'
                node['credentials'] = {'httpHeaderAuth': {'id': credential_ids['tick'], 'name': 'Fixture schedule tick'}}

        workflow_file, credential_file = work / 'workflows.json', work / 'credentials.json'
        workflow_file.write_text(json.dumps([wf01, wf04]))
        credential_file.write_text(json.dumps(credentials))
        n8n_env = dict(clean_env, N8N_USER_FOLDER=temp, DB_TYPE='sqlite', N8N_HOST='127.0.0.1',
                       N8N_LISTEN_ADDRESS='127.0.0.1', N8N_PORT=str(n8n_port), N8N_PROTOCOL='http',
                       N8N_WEBHOOK_URL=n8n_url + '/', N8N_ENCRYPTION_KEY=secrets.token_hex(32),
                       N8N_SECURE_COOKIE='false', N8N_DIAGNOSTICS_ENABLED='false',
                       N8N_VERSION_NOTIFICATIONS_ENABLED='false', N8N_TEMPLATES_ENABLED='false',
                       N8N_RUNNERS_MODE='internal', N8N_RUNNERS_BROKER_PORT=str(broker_port),
                       N8N_BLOCK_ENV_ACCESS_IN_NODE='true', N8N_PROXY_HOPS='0')
        with (work / 'n8n-cli.log').open('w') as log:
            for args in (('import:credentials', '--input=' + str(credential_file)),
                         ('import:workflow', '--input=' + str(workflow_file)),
                         ('publish:workflow', '--id=' + wf01['id']),
                         ('publish:workflow', '--id=' + wf04['id'])):
                subprocess.run([n8n, *args], env=n8n_env, stdout=log, stderr=log, check=True, timeout=120)
        with (work / 'n8n.log').open('w') as log:
            engine = start([n8n, 'start'], n8n_env, work, log)
            stack.callback(lambda: (engine.terminate(), engine.wait(timeout=30)) if engine.poll() is None else None)

        wait_until(lambda: call(api + '/api/health/ready'), 'Backend fixture readiness')
        wait_until(lambda: call(n8n_url + '/healthz/readiness'), 'n8n fixture readiness')
        headers = {'x-api-key': internal}
        run_at = (datetime.now(timezone.utc).replace(second=0, microsecond=0) + timedelta(minutes=1)).isoformat()
        scheduled = call(api + '/api/schedules', method='POST', headers=headers, expected=201,
                         body={'kind': 'GENERATE', 'topic': 'Schedule fixture topic', 'runAt': run_at})
        editorial = call(api + '/api/contents', method='POST', headers=headers, expected=201, body={
            'title': 'Medical gate schedule fixture', 'topic': 'Fixture',
            'body': 'Synthetic content used to confirm scheduled publishing remains blocked. ' * 2,
            'medicalReview': {'decision': 'NEEDS_REVIEW', 'medicalIssues': ['fixture'], 'explanation': 'Fixture only'},
        })
        editorial = call(api + f'/api/contents/{editorial["_id"]}/approve', method='PATCH', headers=headers, body={})
        assert editorial['status'] == 'APPROVED' and not editorial['publishingEligibility']['eligible']
        publishing = call(api + '/api/schedules', method='POST', headers=headers, expected=201,
                          body={'kind': 'PUBLISH', 'contentId': editorial['_id'], 'runAt': run_at})
        eligible = call(api + '/api/contents', method='POST', headers=headers, expected=201, body={
            'title': 'Eligible scheduled simulation fixture', 'topic': 'Fixture',
            'body': 'Synthetic content used only to verify the scheduled simulation path. ' * 2,
            'medicalReview': {'decision': 'APPROVED', 'medicalIssues': [], 'explanation': 'Fixture only'},
        })
        eligible = call(api + f'/api/contents/{eligible["_id"]}/approve', method='PATCH', headers=headers, body={})
        verification = call(api + f'/api/contents/{eligible["_id"]}/medical-verification', method='PATCH',
                            headers={**headers, 'x-medical-reviewer-key': reviewer_key}, body={
                                'contentRevision': eligible['contentRevision'], 'decision': 'APPROVED',
                                'notes': 'Synthetic authorization fixture; not a real medical review.',
                                'references': ['https://fixture.invalid/source'],
                            })
        assert verification['publishingEligibility']['eligible']
        eligible_job = call(api + '/api/schedules', method='POST', headers=headers, expected=201,
                            body={'kind': 'PUBLISH', 'contentId': eligible['_id'], 'runAt': run_at})
        result = wait_until(
            lambda: next((row for row in call(api + '/api/schedules', headers=headers)
                          if row['_id'] == scheduled['_id'] and row['status'] == 'DISPATCHED'), None),
            'scheduled job was not dispatched', timeout=150)
        assert result['topic'] == 'Schedule fixture topic'
        jobs = wait_until(
            lambda: next((rows for rows in [call(api + '/api/schedules', headers=headers)]
                          if any(row['_id'] == publishing['_id'] and row['status'] == 'BLOCKED' for row in rows)), None),
            'medical review did not block scheduled publishing', timeout=15)
        blocked = next(row for row in jobs if row['_id'] == publishing['_id'])
        assert 'y khoa' in blocked['note'].lower()
        eligible_jobs = wait_until(
            lambda: next((rows for rows in [call(api + '/api/schedules', headers=headers)]
                          if any(row['_id'] == eligible_job['_id'] and row['status'] == 'SIMULATED' for row in rows)), None),
            'eligible scheduled publish was not simulated', timeout=15)
        simulated = next(row for row in eligible_jobs if row['_id'] == eligible_job['_id'])
        assert 'mô phỏng' in simulated['note'].lower()
        matches = wait_until(
            lambda: [row for row in call(api + '/api/contents', headers=headers)
                     if row.get('title') == model_title] or None,
            'WF01 accepted the scheduled job but no generated draft became readable', timeout=120)
        assert len(matches) == 1 and matches[0]['status'] == 'PENDING_REVIEW'
        assert matches[0]['medicalReview']['decision'] == 'NEEDS_REVIEW'
        updated_editorial = call(api + f'/api/contents/{editorial["_id"]}', headers=headers)
        assert updated_editorial['status'] == 'APPROVED'
        assert updated_editorial['publishingEligibility']['code'] == 'MEDICAL_VERIFICATION_REQUIRED'
        final_eligible = call(api + f'/api/contents/{eligible["_id"]}', headers=headers)
        assert final_eligible['status'] == 'APPROVED' and final_eligible.get('publishedAt') is None
        assert not final_eligible.get('facebookPostId') and not final_eligible.get('bufferPostId')
        history = call(api + '/api/publishing-history', headers=headers)
        assert len(history) == 1 and history[0]['publishingMode'] == 'SIMULATION'
        assert history[0]['logStatus'] == 'SIMULATED' and history[0]['contentId'] == eligible['_id']
        time.sleep(3)
        again = call(api + '/api/contents', headers=headers)
        assert len([row for row in again if row.get('title') == model_title]) == 1
        final_history = call(api + '/api/publishing-history', headers=headers)
        assert len(final_history) == 1 and final_history[0]['contentId'] == eligible['_id']
        final_jobs = call(api + '/api/schedules', headers=headers)
        assert next(row for row in final_jobs if row['_id'] == eligible_job['_id'])['status'] == 'SIMULATED'
        assert ollama_calls.count('/generate') == 1 and ollama_calls.count('/medical') == 1
    print('PASS: WF04 generated one pending draft; medical blocker denied live eligibility; authorized test fixture schedule wrote one SIMULATION log without changing published state or contacting providers')


if __name__ == '__main__':
    main()
