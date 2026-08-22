#!/usr/bin/env bash
# agile plugin: 概念ドキュメント (docs/agile-workflow/) の写しを利用者リポジトリに置く
#
# skill 自身は plugin 同梱の references/agile-workflow/ を読むので、この配置は
# 「チームの人間が Claude Code を経由せずリポジトリ上で読めるようにする」ためだけのもの。
# plugin 本体の更新は /plugin update agile が担い、このスクリプトはその写しを同期し直す。
#
# コピー元は plugin 同梱の実体。ネットワークには出ないので、置かれる内容は必ず
# 今インストールされている plugin と同じ版になる。
#
# Usage:
#   fetch-docs.sh [--docs-dir <path>]
#
# Defaults:
#   --docs-dir  docs/agile-workflow

set -euo pipefail

DOCS_DIR="docs/agile-workflow"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="$SCRIPT_DIR/../references/agile-workflow"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --docs-dir) DOCS_DIR="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,13p' "$0" | sed 's/^# //;s/^#$//'
      exit 0
      ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [[ ! -d "$SOURCE_DIR" ]]; then
  echo "ERROR: $SOURCE_DIR not found" >&2
  echo "       Re-run /plugin update agile to restore the references/ directory." >&2
  exit 1
fi

echo "=== agile: fetch-docs ==="
echo "source:   $SOURCE_DIR"
echo "docs dir: $DOCS_DIR"
echo

mkdir -p "$DOCS_DIR"
# plugin 同梱の実体をコピーする。ネットワーク不要で、入る内容は必ず今の plugin と同じ版になる。
cp -R "$SOURCE_DIR/." "$DOCS_DIR/"

find "$DOCS_DIR" -name '*.md' | sort | sed 's/^/  ok: /'

echo
echo "=== done ==="
