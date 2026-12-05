#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
env_file="$repo_root/infrastructure/.env.muse-poc-test"
token_file="$repo_root/infrastructure/muse-poc-test-agent-token.secret"

if [[ -e "$env_file" || -e "$token_file" ]]; then
  printf '%s\n' 'PoC secret files already exist; refusing to overwrite.' >&2
  exit 1
fi
command -v openssl >/dev/null 2>&1 || { printf '%s\n' 'OpenSSL is required.' >&2; exit 1; }

staging="$(mktemp -d "$repo_root/infrastructure/.muse-poc-env.XXXXXX")"
trap 'rm -rf "$staging"; unset mongo_password internal_key n8n_key agent_token agent_hash' EXIT

mongo_password="$(openssl rand -hex 32)"
internal_key="$(openssl rand -hex 32)"
n8n_key="$(openssl rand -hex 32)"
agent_token="$(openssl rand -hex 32)"
agent_hash="$(printf '%s' "$agent_token" | openssl dgst -sha256 | awk '{print $NF}')"

{
  printf 'MUSE_TEST_MONGO_ROOT_USERNAME=muse_poc_test\n'
  printf 'MUSE_TEST_MONGO_ROOT_PASSWORD=%s\n' "$mongo_password"
  printf 'MUSE_TEST_INTERNAL_API_KEY=%s\n' "$internal_key"
  printf 'MUSE_AGENT_TOKEN_SHA256=%s\n' "$agent_hash"
  printf 'MUSE_TEST_N8N_ENCRYPTION_KEY=%s\n' "$n8n_key"
  printf 'MUSE_TEST_N8N_HOST_PORT=15679\n'
  printf 'MUSE_TEST_GATEWAY_HOST_PORT=13002\n'
} > "$staging/.env.muse-poc-test"
printf '%s' "$agent_token" > "$staging/muse-poc-test-agent-token.secret"
chmod 0600 "$staging/.env.muse-poc-test" "$staging/muse-poc-test-agent-token.secret"
mv "$staging/.env.muse-poc-test" "$env_file"
mv "$staging/muse-poc-test-agent-token.secret" "$token_file"
unset mongo_password internal_key n8n_key agent_token agent_hash
printf '%s\n' 'Created isolated test secret files with mode 0600. Secret values were not displayed.'
