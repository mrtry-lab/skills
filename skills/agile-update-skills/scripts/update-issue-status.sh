#!/usr/bin/env bash
# agile-* 共通: Issue の GitHub Projects Status を更新する
#
# Usage:
#   update-issue-status.sh <issue-number> <status-name> [app-name]
#
#   <issue-number>  対象 Issue の番号 (Project に追加済みであること)
#   <status-name>   Status オプション名 (例: "In Coding Progress")
#                   有効値: In Planning | In Plan Refinement | In Plan Review
#                          | Ready | In Coding Progress | In Code Review
#                          | Awaiting sprint review | Done
#   [app-name]      複数アプリ運用時のアプリ識別子 (省略時は単一アプリ前提)
#                   例: "fieldnote" → github-projects.fieldnote.json を参照
#
# 必要な前提:
#   - .claude/skills/references/github-projects.json
#       (複数アプリの場合: github-projects.<app>.json) が配置済み
#   - gh CLI に 'project' スコープ
#   - jq インストール済み
#
# Exit codes:
#   0  成功
#   1  引数不足 / 不正
#   2  github-projects.json / lib.sh が見つからない
#   3  指定 Status が options に存在しない
#   4  Issue が Project に見つからない
#   5  gh project item-edit が失敗

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -f "$SCRIPT_DIR/lib.sh" ]]; then
  echo "ERROR: $SCRIPT_DIR/lib.sh not found (this script is distributed together with lib.sh)" >&2
  echo "       Re-run /agile-update-skills (gh skill install agile-update-skills) to restore the scripts/ directory." >&2
  exit 2
fi
# shellcheck source=lib.sh
source "$SCRIPT_DIR/lib.sh"

ISSUE="${1:-}"
STATUS_NAME="${2:-}"
APP_NAME="${3:-}"

if [[ -z "$ISSUE" || -z "$STATUS_NAME" ]]; then
  echo "Usage: $0 <issue-number> <status-name> [app-name]" >&2
  exit 1
fi

resolve_gp_ref "$APP_NAME"   # -> GP_REF (exit 2 if missing)
load_project_core            # -> OWNER / NUMBER / PROJECT_ID

STATUS_FIELD_ID=$(jq -r '.status_field.id' "$GP_REF")
OPTION_ID=$(jq -r --arg name "$STATUS_NAME" '.status_field.options[$name] // empty' "$GP_REF")

if [[ -z "$OPTION_ID" ]]; then
  echo "ERROR: Status '$STATUS_NAME' not found in $GP_REF" >&2
  echo "       Valid options:" >&2
  jq -r '.status_field.options | keys[]' "$GP_REF" | sed 's/^/         - /' >&2
  exit 3
fi

resolve_item_id "$ISSUE" 4   # -> ITEM_ID (exit 4 if not found)

# Update Status
if gh project item-edit \
     --project-id "$PROJECT_ID" \
     --id "$ITEM_ID" \
     --field-id "$STATUS_FIELD_ID" \
     --single-select-option-id "$OPTION_ID" >/dev/null; then
  echo "ok: Issue #$ISSUE -> Status: $STATUS_NAME"
else
  echo "ERROR: gh project item-edit failed for Issue #$ISSUE" >&2
  exit 5
fi
