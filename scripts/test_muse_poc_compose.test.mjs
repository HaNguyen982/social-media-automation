import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

test('isolated Muse Compose keeps data plane private and access services loopback-bound', () => {
  const result = spawnSync('docker', [
    'compose', '--project-name', 'sma-muse-poc-test', '--profile', 'external', '--profile', 'workflow',
    '--env-file', 'infrastructure/muse-poc-test.env.example',
    '-f', 'infrastructure/compose.muse-poc-test.yaml', 'config', '--format', 'json',
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, 'Compose config resolves without starting the Docker daemon');
  const config = JSON.parse(result.stdout);
  const services = config.services;
  const internal = config.networks.muse_poc_test;
  const access = config.networks.muse_poc_access;
  assert.equal(internal?.internal, true);
  assert.notEqual(access?.internal, true);
  assert.equal(access?.driver, 'bridge');
  assert.deepEqual(Object.keys(services.mongodb.networks), ['muse_poc_test']);
  assert.deepEqual(Object.keys(services.backend.networks), ['muse_poc_test']);
  for (const serviceName of ['n8n', 'muse-gateway']) {
    assert.deepEqual(new Set(Object.keys(services[serviceName].networks)), new Set(Object.keys(config.networks)));
  }
  assert.equal(services.mongodb.ports, undefined);
  assert.equal(services.backend.ports, undefined);
  assert.deepEqual(services['muse-gateway'].ports.map(({ host_ip, published, target }) => [host_ip, published, target]), [['127.0.0.1', '13002', 13001]]);
  assert.deepEqual(services.n8n.ports.map(({ host_ip, published, target }) => [host_ip, published, target]), [['127.0.0.1', '15679', 5678]]);
  assert.equal(services.backend.environment.MUSE_POC_ENABLED, 'true');
  assert.equal('MUSE_AGENT_TOKEN' in services.backend.environment, false);
  assert.equal(services.backend.environment.MUSE_AGENT_TOKEN_SHA256, 'REPLACE_WITH_SHA256_HEX');
  assert.equal(services['muse-gateway'].user, 'node');
  assert.equal(services['muse-gateway'].read_only, true);
  assert.deepEqual(services['muse-gateway'].cap_drop, ['ALL']);
  assert.deepEqual(services['muse-gateway'].security_opt, ['no-new-privileges:true']);
  for (const [service, expected] of [
    ['mongodb', 'muse_poc_test_mongo_data'],
    ['backend', 'muse_poc_test_media_data'],
    ['n8n', 'muse_poc_test_n8n_data'],
  ]) {
    const source = services[service].volumes[0].source;
    assert.equal(source, expected);
    assert.equal(config.volumes[source].name, `sma-muse-poc-test_${expected}`);
  }

  const gateway = fs.readFileSync('scripts/muse-poc-gateway.mjs', 'utf8');
  assert.match(gateway, /server\.listen\(port,\s*['"]0\.0\.0\.0['"]\)/);
  const composeSource = fs.readFileSync('infrastructure/compose.muse-poc-test.yaml', 'utf8');
  assert.match(composeSource, /MUSE_TEST_GATEWAY_HOST_PORT:-13002/);
  assert.match(composeSource, /MUSE_TEST_N8N_HOST_PORT:-15679/);
});
