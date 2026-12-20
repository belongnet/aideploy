#!/usr/bin/env bash
set -euo pipefail

artifact_name="${1:?expected a cleanup artifact name}"
response="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts" \
  -f name="$artifact_name")"
exists="$(jq -r --arg name "$artifact_name" '
  .artifacts
  | if type != "array" then error("Invalid artifact list") else . end
  | map(select(.name == $name))
  | if length == 0 then false
    elif length == 1 and .[0].expired == false then true
    else error("Cleanup artifact is expired or ambiguous")
    end
' <<< "$response")"
printf 'exists=%s\n' "$exists" >> "$GITHUB_OUTPUT"
