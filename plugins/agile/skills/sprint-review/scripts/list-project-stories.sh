#!/usr/bin/env bash
# /agile:sprint-review 同梱: GitHub Project から指定 Status の Story を列挙する。
#
# Usage:
#   list-project-stories.sh <status> [app-name]
#
#   <status>    Project の Status 名 (例: "In Coding Progress", "Awaiting sprint review", "Done")
#   [app-name]  複数アプリ運用時のアプリ識別子 (省略時は単一アプリ前提)
#
# Output (1 行 1 Story):
#   <issue-number>|<owner/repo>|<parent-epic-number or "-">|<title>
#
# 必要な前提:
#   - .claude/skills/references/github-projects.json
#       (複数アプリの場合: github-projects.<app>.json) が配置済み
#   - gh CLI に 'project' / 'repo' / 'read:org' スコープ
#   - jq インストール済み
#
# Exit codes:
#   0  成功 (該当 0 件でも 0)
#   1  引数不足
#   2  github-projects.json が見つからない

set -euo pipefail

STATUS="${1:-}"
APP_NAME="${2:-}"

if [[ -z "$STATUS" ]]; then
  echo "Usage: $0 <status> [app-name]" >&2
  exit 1
fi

# NOTE: 以下の app 名解決 / github-projects.json 探索 / ITEM 解決は
# ../../../scripts/lib.sh の resolve_gp_ref 相当をインライン再実装したもの。
# 元は skill 単位配布で別スキルの lib.sh を source できなかったための重複。plugin 化で
# ${CLAUDE_PLUGIN_ROOT}/scripts/lib.sh を source できるようになったので解消可能。
# 統合するまでは、lib.sh の探索順・JSON 命名規約を変えたらこのスクリプトも同期すること。
# Resolve JSON filename based on app-name
if [[ -n "$APP_NAME" ]]; then
  JSON_NAME="github-projects.${APP_NAME}.json"
else
  JSON_NAME="github-projects.json"
fi

# Resolve github-projects.json
GP_REF=""
for candidate in ".claude/skills/references/$JSON_NAME" "$HOME/.claude/skills/references/$JSON_NAME"; do
  if [[ -f "$candidate" ]]; then
    GP_REF="$candidate"
    break
  fi
done

if [[ -z "$GP_REF" ]]; then
  echo "ERROR: $JSON_NAME not found" >&2
  exit 2
fi

PROJECT_ID=$(jq -r '.project.id' "$GP_REF")

QUERY='
query($projectId: ID!, $after: String) {
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          content {
            ... on Issue {
              number
              title
              repository { nameWithOwner }
              issueType { name }
              parent { number }
            }
          }
          fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
        }
      }
    }
  }
}'

AFTER=""
while :; do
  if [[ -n "$AFTER" ]]; then
    RESPONSE=$(gh api graphql -f query="$QUERY" -f projectId="$PROJECT_ID" -f after="$AFTER")
  else
    RESPONSE=$(gh api graphql -f query="$QUERY" -f projectId="$PROJECT_ID")
  fi

  echo "$RESPONSE" | jq -r --arg status "$STATUS" '
    .data.node.items.nodes[]
    | select(.content.issueType.name == "Story" and .fieldValueByName.name == $status)
    | "\(.content.number)|\(.content.repository.nameWithOwner)|\(.content.parent.number // "-")|\(.content.title)"'

  HAS_NEXT=$(echo "$RESPONSE" | jq -r '.data.node.items.pageInfo.hasNextPage')
  [[ "$HAS_NEXT" == "true" ]] || break
  AFTER=$(echo "$RESPONSE" | jq -r '.data.node.items.pageInfo.endCursor')
done
