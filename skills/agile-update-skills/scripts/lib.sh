#!/usr/bin/env bash
# agile-update-skills/scripts 共通ライブラリ
#
# update-issue-status.sh / set-issue-iteration.sh / clear-issue-iteration.sh /
# check-story-completion.sh から `source "$SCRIPT_DIR/lib.sh"` で読み込む。
#
# 配布保証: 本スキルは `gh skill install` でディレクトリ丸ごと (scripts/ 含む)
# インストールされるため、lib.sh は常に呼び出し元スクリプトと同じディレクトリに
# 存在する。呼び出し元は source 前に存在チェックし、無ければ再インストールを案内する。

# resolve_gp_ref <app-name>
#   github-projects.json のパスを解決して GP_REF にセットする。
#   app-name が空なら github-projects.json、指定時は github-projects.<app>.json。
#   project scope (.claude/skills/references/) -> user scope ($HOME/...) の順に探索。
#   見つからなければ ERROR を stderr に出して exit 2。
resolve_gp_ref() {
  local app_name="${1:-}"
  local json_name
  if [[ -n "$app_name" ]]; then
    json_name="github-projects.${app_name}.json"
  else
    json_name="github-projects.json"
  fi

  GP_REF=""
  local candidate
  for candidate in ".claude/skills/references/$json_name" "$HOME/.claude/skills/references/$json_name"; do
    if [[ -f "$candidate" ]]; then
      GP_REF="$candidate"
      break
    fi
  done

  if [[ -z "$GP_REF" ]]; then
    echo "ERROR: $json_name not found at .claude/skills/references/ (project or user scope)" >&2
    if [[ -n "$app_name" ]]; then
      echo "       Run /agile-setup-project with --app $app_name or check the app identifier." >&2
    else
      echo "       Run /agile-setup-project or /agile-update-skills first." >&2
    fi
    exit 2
  fi
}

# load_project_core
#   GP_REF から OWNER / NUMBER / PROJECT_ID を読み込む (resolve_gp_ref の後に呼ぶ)。
load_project_core() {
  OWNER=$(jq -r '.project.owner' "$GP_REF")
  NUMBER=$(jq -r '.project.number' "$GP_REF")
  PROJECT_ID=$(jq -r '.project.id' "$GP_REF")
}

# resolve_item_id <issue-number> [not-found-exit-code]
#   gh project item-list から Issue の Project Item ID を ITEM_ID にセットする。
#   見つからなければ ERROR を stderr に出して指定 exit code (デフォルト 4) で終了。
resolve_item_id() {
  local issue="$1"
  local not_found_exit="${2:-4}"

  ITEM_ID=$(gh project item-list "$NUMBER" --owner "$OWNER" --format json --limit 500 \
    | jq -r --argjson num "$issue" '.items[] | select(.content.number == $num) | .id' \
    | head -n1)

  if [[ -z "$ITEM_ID" ]]; then
    echo "ERROR: Issue #$issue not found in project $OWNER/#$NUMBER" >&2
    echo "       The issue may not be added to the project yet." >&2
    exit "$not_found_exit"
  fi
}
