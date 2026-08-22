#!/usr/bin/env bash
# /agile:setup-project Step 5: Iteration field 作成 (duration 180 日固定)
#
# createProjectV2Field で Iteration field を作成し、updateProjectV2Field で初回
# iteration "Iteration 1" を 1 つだけ生成する (future iteration は pre-create しない)。
# 出力は env-var 形式 (ITERATION_FIELD_ID / CURRENT_ITERATION_ID) で stdout に出す。
# `eval "$(setup-iteration-field.sh ...)"` で current shell に取り込める。
#
# Usage:
#   setup-iteration-field.sh --project-id <PROJECT_ID> \
#     [--start-date YYYY-MM-DD] [--duration <DAYS>] [--name <FIELD_NAME>]
#
# Defaults:
#   start-date = today (UTC)
#   duration   = 180
#   name       = Iteration
#
# Exit codes:
#   0  成功 (env-var を stdout に出力)
#   1  引数不足 / 不正
#   2  createProjectV2Field 失敗 (同名 field 既存 / 権限不足 等)
#   3  初回 iteration 生成 (updateProjectV2Field) 失敗

set -euo pipefail

PROJECT_ID=""
START_DATE="$(date -u +%Y-%m-%d)"
DURATION_DAYS="180"
FIELD_NAME="Iteration"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --start-date) START_DATE="$2"; shift 2 ;;
    --duration) DURATION_DAYS="$2"; shift 2 ;;
    --name) FIELD_NAME="$2"; shift 2 ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# //;s/^#$//'; exit 0 ;;
    *) echo "ERROR: unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "$PROJECT_ID" ]]; then
  echo "ERROR: --project-id is required" >&2
  exit 1
fi

log() { echo "[setup-iteration-field] $*" >&2; }

# --- 1. Iteration field 作成 (iterations は空で OK)
log "Creating Iteration field (start=$START_DATE, duration=${DURATION_DAYS}d)..."
FIELD_RESPONSE=$(gh api graphql -f query='
  mutation($p: ID!, $name: String!, $start: Date!, $dur: Int!) {
    createProjectV2Field(input: {
      projectId: $p
      dataType: ITERATION
      name: $name
      iterationConfiguration: {
        startDate: $start
        duration: $dur
        iterations: []
      }
    }) {
      projectV2Field { ... on ProjectV2IterationField { id } }
    }
  }' -f p="$PROJECT_ID" -f name="$FIELD_NAME" -f start="$START_DATE" -F dur="$DURATION_DAYS" 2>&1) || true

ITERATION_FIELD_ID=$(echo "$FIELD_RESPONSE" | jq -r '.data.createProjectV2Field.projectV2Field.id // empty' 2>/dev/null || true)

if [[ -z "$ITERATION_FIELD_ID" ]]; then
  echo "ERROR: createProjectV2Field failed" >&2
  echo "$FIELD_RESPONSE" >&2
  exit 2
fi
log "Iteration field created: $ITERATION_FIELD_ID"

# --- 2. 初回 iteration "Iteration 1" を生成 (1 つだけ。future iteration は pre-create しない)
log "Creating initial iteration 'Iteration 1'..."
ITERATION_RESPONSE=$(gh api graphql -f query='
  mutation($f: ID!, $start: Date!, $dur: Int!) {
    updateProjectV2Field(input: {
      fieldId: $f
      iterationConfiguration: {
        startDate: $start
        duration: $dur
        iterations: [{ startDate: $start, duration: $dur, title: "Iteration 1" }]
      }
    }) {
      projectV2Field {
        ... on ProjectV2IterationField {
          configuration { iterations { id title startDate } }
        }
      }
    }
  }' -f f="$ITERATION_FIELD_ID" -f start="$START_DATE" -F dur="$DURATION_DAYS" 2>&1) || true

CURRENT_ITERATION_ID=$(echo "$ITERATION_RESPONSE" \
  | jq -r '.data.updateProjectV2Field.projectV2Field.configuration.iterations[0].id // empty' 2>/dev/null || true)

if [[ -z "$CURRENT_ITERATION_ID" ]]; then
  echo "ERROR: initial iteration creation (updateProjectV2Field) failed" >&2
  echo "$ITERATION_RESPONSE" >&2
  exit 3
fi
log "Initial iteration created: $CURRENT_ITERATION_ID"

# --- 3. env-var 形式で stdout 出力
cat <<EOF
ITERATION_FIELD_ID="$ITERATION_FIELD_ID"
CURRENT_ITERATION_ID="$CURRENT_ITERATION_ID"
EOF
