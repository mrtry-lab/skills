#!/usr/bin/env bash
# レビュー対象の差分を 1 つのファイルに落とす。
#
# **なぜスクリプトなのか。** `working` モードで未追跡ファイルを差分に含めるには
# index を触るか (`git add -A` / `git add -N`)、未追跡ファイルを個別に
# `--no-index` で差分化するかのどちらかになる。**前者は呼び出し元の index を
# 壊す** ので後者を採る。この処理は SKILL.md にインラインで書ける長さではない。
#
# **なぜ未追跡を拾う必要があるのか。** 実測 (review 001) で、実装役が新規作成した
# ファイルは `git diff HEAD` にも `git diff <base>...HEAD` にも現れず、
# **target.diff が 0 バイトになった**。レビューする対象が消える。
#
# **対象はリポジトリルートに正規化する。** サブディレクトリを渡したとき、
# `git diff HEAD` はリポジトリ全体を出すのに `git ls-files --others` は
# cwd 配下しか出さない。この非対称を放置すると **未追跡ファイルが黙って
# 差分から消え、しかもパスの基準が追跡済みと未追跡で食い違う** (review 002 実測)。
#
# **黙って部分的な差分を返さない。** 見ていない箇所が「所見なし」に化けるのが
# このスクリプトの最悪の失敗である (review 003)。そのため:
#   - 追記先は fd 3 に開いておき、**リダイレクトの失敗を `--no-index` の
#     「差分あり = 1」と取り違えない**
#   - `ls-files` の終了状態を検査する (process substitution だと while へ
#     伝播しないので、一度ファイルに落としてから読む)
#   - `commit` モードは空コミットのメタデータだけを成功として返さない
#
# 使い方 (<対象> はリポジトリ内のどのディレクトリでもよい。**常にリポジトリ全体の
# 差分を出す**):
#   make-target.sh working <対象> <出力先>          未コミット + 未追跡
#   make-target.sh branch  <対象> <base> <出力先>    <base>...HEAD (コミット済みのみ)
#   make-target.sh commit  <対象> <sha>  <出力先>    そのコミット
#   make-target.sh pr      <対象> <番号> <出力先>    gh pr diff
#
# **branch は `...` (三点) である。** merge-base から HEAD までを見るので、
# base が HEAD の直系祖先でなくても「自分側の変更」だけが出る。`..` (二点) に
# すると base 側だけにあるコミットの打ち消しが「削除」として混入し、
# **レビュアーが他人のコミットの幻の削除をレビューする**ことになる。
#
# **出力は常に素の diff である。** 呼び出し元が `color.diff = always` を
# 設定していても ANSI エスケープを混ぜない (混ざると引用照合が壊れ、
# 正当な所見が「実在しない引用」として黙って落ちる)。
#
# 終了コード:
#   0: 差分を書き出した (1 バイト以上)
#   1: 差分が空 / コマンドが失敗した
#   2: 引数エラー / git リポジトリでない / 依存コマンドが無い
set -u

LIST=""
cleanup() { [ -n "$LIST" ] && rm -f "$LIST"; }
trap cleanup EXIT

usage() {
  sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

empty_target() {
  echo "レビューする対象がありません。**「所見なし」として先へ進めてはいけない。**" >&2
}

[ $# -ge 3 ] || usage
MODE="$1"; TARGET="$2"; shift 2

git -C "$TARGET" rev-parse --is-inside-work-tree > /dev/null 2>&1 || {
  echo "git のリポジトリではありません: $TARGET" >&2
  exit 2
}

# **ここで正規化する。** 以降はすべて $ROOT 基準で動く。
ROOT="$(git -C "$TARGET" rev-parse --show-toplevel)" || exit 2

case "$MODE" in
  working)
    [ $# -eq 1 ] || usage
    OUTFILE="$1"
    # 追跡済みファイルの未コミット変更。**HEAD を省かない** —— 省くと
    # staged 済みの変更が差分から丸ごと消える。
    git -C "$ROOT" diff --no-color HEAD > "$OUTFILE" || exit 1

    # 未追跡ファイルの一覧。**process substitution で while に流さない** ——
    # subshell の終了状態は while へ伝播しないので、列挙が失敗しても
    # 気づけない。一度ファイルに落として終了状態を見る。
    LIST="$(mktemp)" || exit 1
    git -C "$ROOT" ls-files --others --exclude-standard -z > "$LIST" || {
      echo "未追跡ファイルの列挙に失敗しました。" >&2
      exit 1
    }

    # 追記先を fd 3 に開く。**ここで開けなければ即座に落ちる** ので、
    # ループ内でリダイレクト失敗と「差分あり = 1」を取り違えることがない。
    exec 3>> "$OUTFILE" || exit 1
    # 未追跡ファイルを 1 つずつ差分化して足す。**index は触らない。**
    # -z + read -d '' でスペース・改行を含むパスも壊さない。
    # 引数は `-- /dev/null "$f"` の順 —— 逆にすると新規ファイルが
    # 「削除」として載る。
    while IFS= read -r -d '' f; do
      git -C "$ROOT" diff --no-color --no-index -- /dev/null "$f" >&3
      rc=$?
      # `--no-index` は差分ありで 1 を返すので、そこだけ許容する。
      # 2 以上 (git の fatal) は握りつぶさない。
      [ "$rc" -le 1 ] || {
        echo "未追跡ファイルの差分化に失敗しました (exit $rc): $f" >&2
        exit 1
      }
    done < "$LIST"
    exec 3>&-
    ;;
  branch)
    [ $# -eq 2 ] || usage
    BASE="$1"; OUTFILE="$2"
    git -C "$ROOT" diff --no-color "$BASE"...HEAD > "$OUTFILE" || exit 1
    ;;
  commit)
    [ $# -eq 2 ] || usage
    SHA="$1"; OUTFILE="$2"
    git -C "$ROOT" show --no-color "$SHA" > "$OUTFILE" || exit 1
    # **空コミットを成功として返さない。** `git show` はコミットメタデータを
    # 出すので、差分が無くても「1 バイト以上」の判定を通ってしまう。
    if [ -z "$(git -C "$ROOT" diff-tree --no-commit-id --name-only -r "$SHA")" ]; then
      echo "コミット $SHA は差分を持ちません (空コミット)。" >&2
      empty_target
      exit 1
    fi
    ;;
  pr)
    [ $# -eq 2 ] || usage
    NUM="$1"; OUTFILE="$2"
    command -v gh > /dev/null 2>&1 || { echo "gh が見つかりません。" >&2; exit 2; }
    ( cd "$ROOT" && gh pr diff "$NUM" ) > "$OUTFILE" || exit 1
    ;;
  *)
    echo "未知のモードです: $MODE" >&2
    usage
    ;;
esac

if [ ! -s "$OUTFILE" ]; then
  echo "差分が空です: $OUTFILE" >&2
  empty_target
  case "$MODE" in
    branch)
      echo "branch モードは **コミット済みの差分しか見ない**。対象に未コミット / 未追跡の" >&2
      echo "変更が残っていないか確かめる (git -C \"$ROOT\" status --short)。" >&2
      echo "残っているなら working モードを使うか、先に commit する。" >&2
      ;;
    working)
      echo "対象に未コミットの変更が無い。既に commit 済みなら branch モードを使う。" >&2
      ;;
  esac
  exit 1
fi

wc -l < "$OUTFILE" | tr -d ' ' | { read -r n; echo "$OUTFILE ($n 行)"; }
