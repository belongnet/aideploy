#!/usr/bin/env bash
set +x
set -euo pipefail

case "${1:-}" in
  openai) provider_key=E2E_OPENAI_CREDENTIAL ;;
  anthropic) provider_key=E2E_ANTHROPIC_CREDENTIAL ;;
  kimi) provider_key=E2E_KIMI_CREDENTIAL ;;
  *) echo "::error::Unsupported E2E provider" >&2; exit 2 ;;
esac

missing=()
for setting in E2E_DO_TOKEN E2E_TS_OAUTH_CLIENT_ID E2E_TS_OAUTH_CLIENT_SECRET \
  E2E_TG_TOKEN E2E_TG_CHAT_ID E2E_TG_API_ID E2E_TG_API_HASH E2E_TG_SESSION "$provider_key"; do
  if [[ ! ${!setting:-} =~ [^[:space:]] ]]; then
    missing+=("$setting")
  fi
done

if (( ${#missing[@]} )); then
  echo "::error::Missing required E2E settings: ${missing[*]}" >&2
  exit 1
fi
