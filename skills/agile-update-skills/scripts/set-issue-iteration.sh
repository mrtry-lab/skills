#!/usr/bin/env bash
# agile-* 共通: Issue の GitHub Projects Iteration を current iteration にセットする
#
# Usage:
#   set-issue-iteration.sh <issue-number> [app-name]
#
#   <issue-number>  対象 Issue の番号 (Project に追加済みであること)
#   [app-name]      複数アプリ運用時のアプリ識別子 (省略時は単一アプリ前提)
#                   例: "fieldnote" → github-projects.fieldnote.json を参照
#
# 必要な前提:
#   - .claude/skills/references/github-projects.json
#       (複数アプリの場合: github-projects.<app>.json) が配置済み
#   - github-projects.json の iteration_field.id / current_iteration_id が埋まっていること
#   - gh CLI に 'project' スコープ
#   - jq インストール済み
#
# Exit codes:
#   0  成功
#   1  引数不足 / 不正
#   2  github-projects.json / lib.sh が見つからない
#   3  iteration_field が未設定 (古い JSON で iteration セクションがない、または値が未充填)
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
APP_NAME="${2:-}"

if [[ -z "$ISSUE" ]]; then
  echo "Usage: $0 <issue-number> [app-name]" >&2
  exit 1
fi

resolve_gp_ref "$APP_NAME"   # -> GP_REF (exit 2 if missing)
load_project_core            # -> OWNER / NUMBER / PROJECT_ID

ITERATION_FIELD_ID=$(jq -r '.iteration_field.id // empty' "$GP_REF")
CURRENT_ITERATION_ID=$(jq -r '.iteration_field.current_iteration_id // empty' "$GP_REF")

if [[ -z "$ITERATION_FIELD_ID" || -z "$CURRENT_ITERATION_ID" ]]; then
  echo "ERROR: iteration_field is not configured in $GP_REF" >&2
  echo "       Re-run /agile-setup-project to add Iteration field, or update the JSON manually." >&2
  exit 3
fi

resolve_item_id "$ISSUE" 4   # -> ITEM_ID (exit 4 if not found)

# Update Iteration
if gh project item-edit \
     --project-id "$PROJECT_ID" \
     --id "$ITEM_ID" \
     --field-id "$ITERATION_FIELD_ID" \
     --iteration-id "$CURRENT_ITERATION_ID" >/dev/null; then
  echo "ok: Issue #$ISSUE -> Iteration: @current"
else
  echo "ERROR: gh project item-edit failed for Issue #$ISSUE" >&2
  exit 5
fi
