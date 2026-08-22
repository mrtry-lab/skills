#!/usr/bin/env bash
# Claude Code PostToolUse hook: 書き込まれたファイルの Mermaid 構文を検証する。
#
# 対象: .md / .markdown / .mdx (```mermaid フェンス) と .mmd / .mermaid (ファイル全体)
# 失敗時は exit 2 + stderr で Claude に差し戻す。実行環境の不備 (node/依存欠落) は
# 素通りさせる — 検証できないことを理由に編集をブロックはしない。

set -uo pipefail

payload=$(cat)
file=$(printf '%s' "$payload" | jq -r '.tool_response.filePath // .tool_input.file_path // empty' 2>/dev/null)

[ -n "$file" ] || exit 0
[ -f "$file" ] || exit 0

case "$file" in
  *.md|*.markdown|*.mdx)
    # フェンスが無ければ node を起動しない (通常の Write を素通りさせる)
    grep -q '^[[:space:]]*```mermaid' "$file" || exit 0
    ;;
  *.mmd|*.mermaid) ;;
  *) exit 0 ;;
esac

command -v node >/dev/null 2>&1 || exit 0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$SCRIPT_DIR/validate.mjs" ] || exit 0

out=$(node "$SCRIPT_DIR/validate.mjs" "$file" 2>&1)
case $? in
  1) printf '%s\n' "$out" >&2; exit 2 ;;
  *) exit 0 ;;
esac
