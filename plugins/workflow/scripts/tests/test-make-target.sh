#!/usr/bin/env bash
# make-target.sh の回帰テスト。
#
# **各ケースは「スクリプトを壊したときに落ちるか」で選んである。** review 002 で
# 変異体を作って測ったところ、初版のテストは 16/16 PASS のまま次を素通りさせた。
#
#   - `-z` + `read -d ''` の保護を外す (未追跡ファイルが黙って消える)
#   - `pr` モードの本体を `echo junk` に置換
#   - `commit` モードが渡された sha を無視
#   - `branch` モードが渡された base を無視
#   - `--exclude-standard` を削除 (.gitignore されたファイルが混入)
#
# **通ることだけを見ていたので、落ちるべきときに落ちるかを測っていなかった。**
# 以下のケースはその 5 つを名指しで塞ぐ。テストを削るときは、どの変異が
# 素通りするようになるかを確かめること。
#
# **どこまで変異を塞ぐかの線** (review 003 のエスカレーションで決めた):
#
#   成功 (exit 0) を返しながら出力の意味が変わる変異は、必ずテストで塞ぐ。
#   exit code や stderr の文言だけが変わる変異は、個別に判断してよい。
#
# 理由は、この plugin の最悪の失敗が **「壊れた出力が黙ってレビュアーに渡る」**
# ことだからである。exit 0 で意味が変わる変異はその同型であり、コストを理由に
# 見送る対象ではない (3 件をまとめて塞いだときの実測はテスト +41 行・
# 実行時間の増分ゼロだった)。この線があると、新しい変異が見つかるたびに
# 受け入れ条件を後付けで増やす事態を止められる。
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../make-target.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0

ok() { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
ng() { fail=$((fail + 1)); printf 'FAIL  %s — %s\n' "$1" "${2:-}"; }

# exit code を厳密に検査する。**「非 0 なら成功」で済ませない** ——
# 契約は 0 / 1 / 2 を区別しており、引数エラー (2) を失敗 (1) と取り違えると
# 呼び出し側の分岐が壊れる。
expect_exit() {
  local want="$1" name="$2"; shift 2
  "$@" > /dev/null 2>&1
  local got=$?
  [ "$got" -eq "$want" ] && ok "$name" || ng "$name" "want exit $want, got $got"
}

# 改行を含むファイル名。**この 1 本が `-z` + `read -d ''` の保護を測る。**
NL_NAME="$(printf 'nl\nline.txt')"

REPO="$TMP/repo"
git init -q "$REPO"
git -C "$REPO" config user.email t@example.com
git -C "$REPO" config user.name test
mkdir -p "$REPO/sub"
printf 'a\n' > "$REPO/a.txt"
printf 'sp\n' > "$REPO/sp ace tracked.txt"     # 追跡済み・スペース入り
printf 'deep\n' > "$REPO/sub/tracked.txt"
printf 'ignored\n' > "$REPO/.gitignore"
git -C "$REPO" add -A
git -C "$REPO" commit -qm init
BASE="$(git -C "$REPO" rev-parse HEAD)"

# 2 つ目のコミット。**branch / commit モードが渡された ref を使っているかを
# 測るために要る** (1 コミットしかないと HEAD~1 との区別がつかない)。
printf 'second\n' > "$REPO/second.txt"
git -C "$REPO" add -A
git -C "$REPO" commit -qm second
MID="$(git -C "$REPO" rev-parse HEAD)"

git -C "$REPO" worktree add -q "$REPO/.wt" -b work
WORK="$REPO/.wt"
printf 'b\n' >> "$WORK/a.txt"                  # 追跡済みの変更
printf 'new\n' > "$WORK/b.txt"                 # 未追跡
printf 'sp\n' > "$WORK/sp ace.txt"             # 未追跡・スペース入り
printf 'q\n' > "$WORK/qu'o\$te.txt"            # 未追跡・引用符とドル記号
printf 'nl\n' > "$WORK/$NL_NAME"               # 未追跡・改行入り
mkdir -p "$WORK/sub"
printf 'deep\n' > "$WORK/sub/c.txt"            # 未追跡・サブディレクトリ
printf 'x\n' > "$WORK/ignored"                 # .gitignore 済み

# **staged 変更を作る。** これが無いと INDEX_BEFORE が常に空で、
# 「index を汚さない」の検査が空回りする。かつ `git diff HEAD` から HEAD を
# 落とす変異 (staged 変更が差分から丸ごと消える) を検出できない。
printf 'staged\n' > "$WORK/staged.txt"
git -C "$WORK" add "$WORK/staged.txt"

INDEX_BEFORE="$(git -C "$WORK" diff --cached --name-only | sort)"
STATUS_BEFORE="$(git -C "$WORK" status --porcelain | sort)"

# --- working: 未コミット + 未追跡がすべて出る ------------------------------

expect_exit 0 "working が exit 0" bash "$SCRIPT" working "$WORK" "$TMP/w.diff"

for f in a.txt b.txt "sp ace.txt" "qu'o\$te.txt" sub/c.txt; do
  grep -qF "$f" "$TMP/w.diff" 2>/dev/null \
    && ok "working に $f が出る" \
    || ng "working に $f が出る" "差分に現れない"
done

# **改行入りのパスは grep で当てにくいので、差分の本数で測る。**
# 期待は 7 本: a.txt / staged.txt / b.txt / sp ace.txt / qu'o$te.txt / 改行入り / sub/c.txt
# (.gitignore 済みの `ignored` は入らない)
n="$(grep -c '^diff ' "$TMP/w.diff")"
[ "$n" -eq 7 ] && ok "working の差分が 7 本 (改行入り・staged を含む)" \
  || ng "working の差分が 7 本 (改行入り・staged を含む)" "実際は $n 本"

# **staged 変更が差分に載るか。** `git diff HEAD` から HEAD を落とすと消える。
grep -qF 'b/staged.txt' "$TMP/w.diff" \
  && ok "staged 変更が差分に載る" \
  || ng "staged 変更が差分に載る" "HEAD を省くと消える経路が未検査になる"

# --exclude-standard が効いているか。**これを消すと ignored が混ざる。**
grep -qF 'b/ignored' "$TMP/w.diff" \
  && ng ".gitignore されたファイルが混ざらない" "ignored が差分に出た" \
  || ok ".gitignore されたファイルが混ざらない"

INDEX_AFTER="$(git -C "$WORK" diff --cached --name-only | sort)"
STATUS_AFTER="$(git -C "$WORK" status --porcelain | sort)"
[ "$INDEX_BEFORE" = "$INDEX_AFTER" ] && ok "working が index を汚さない" \
  || ng "working が index を汚さない" "staging が変化した"
[ "$STATUS_BEFORE" = "$STATUS_AFTER" ] && ok "working が作業ツリーを汚さない" \
  || ng "working が作業ツリーを汚さない" "status が変化した"

# **未追跡ファイルは「追加」として載る。** `--no-index -- /dev/null "$f"` の
# 引数順を逆にすると `deleted file mode` の「削除」として載り、新規内容が
# レビュアーに逆の意味で渡る。名前の grep と `^diff ` の本数だけでは通ってしまう。
grep -q '^+new$' "$TMP/w.diff" \
  && ok "未追跡ファイルが追加行 (+) として載る" \
  || ng "未追跡ファイルが追加行 (+) として載る" "追加行が無い"
grep -qF 'deleted file mode' "$TMP/w.diff" \
  && ng "未追跡ファイルが削除として載らない" "deleted file mode が出た" \
  || ok "未追跡ファイルが削除として載らない"

# --- サブディレクトリを渡してもリポジトリ全体を見る -------------------------

expect_exit 0 "サブディレクトリ指定で exit 0" bash "$SCRIPT" working "$WORK/sub" "$TMP/sd.diff"

grep -qF 'b/b.txt' "$TMP/sd.diff" \
  && ok "サブディレクトリ指定でもルートの未追跡が出る" \
  || ng "サブディレクトリ指定でもルートの未追跡が出る" "取りこぼした"

grep -qF 'b/sub/c.txt' "$TMP/sd.diff" \
  && ok "未追跡のパスがルート基準に揃う" \
  || ng "未追跡のパスがルート基準に揃う" "サブディレクトリ基準になっている"

# --- branch: commit 前は空、commit 後は出る。base を実際に使う ---------------

# coding の Step 5 と同じく、**worktree を切った直後の HEAD** を base に取る。
# この状態で commit を飛ばして branch モードにかけると、実装役が作業していても
# 差分が空になる (review 001 で実際に起きた欠陥の回帰)。
WT_BASE="$(git -C "$WORK" rev-parse HEAD)"
expect_exit 1 "commit 前の branch は空で exit 1" bash "$SCRIPT" branch "$WORK" "$WT_BASE" "$TMP/b0.diff"

git -C "$WORK" add -A
git -C "$WORK" commit -qm round1

expect_exit 0 "commit 後の branch が exit 0" bash "$SCRIPT" branch "$WORK" "$BASE" "$TMP/b1.diff"

for f in a.txt b.txt sub/c.txt; do
  grep -qF "$f" "$TMP/b1.diff" 2>/dev/null \
    && ok "branch に $f が出る" \
    || ng "branch に $f が出る" "差分に現れない"
done

# **渡した base を実際に使っているか。** MID を base にすると second.txt は
# 差分に出ない (MID の時点で既に存在する)。BASE を base にすると出る。
bash "$SCRIPT" branch "$WORK" "$BASE" "$TMP/bbase.diff" > /dev/null 2>&1
bash "$SCRIPT" branch "$WORK" "$MID" "$TMP/bmid.diff" > /dev/null 2>&1
if grep -qF 'b/second.txt' "$TMP/bbase.diff" && ! grep -qF 'b/second.txt' "$TMP/bmid.diff"; then
  ok "branch が渡した base を使う"
else
  ng "branch が渡した base を使う" "base を変えても差分が変わらない"
fi

# --- commit: 渡した sha の内容を出す ----------------------------------------

expect_exit 0 "commit モードが exit 0" bash "$SCRIPT" commit "$WORK" "$MID" "$TMP/c.diff"

bash "$SCRIPT" commit "$WORK" "$MID" "$TMP/cmid.diff" > /dev/null 2>&1
bash "$SCRIPT" commit "$WORK" "$BASE" "$TMP/cbase.diff" > /dev/null 2>&1
if grep -qF 'b/second.txt' "$TMP/cmid.diff" && ! grep -qF 'b/second.txt' "$TMP/cbase.diff"; then
  ok "commit が渡した sha を使う"
else
  ng "commit が渡した sha を使う" "sha を変えても内容が変わらない"
fi

# --- pr: gh のスタブで、出力が OUTFILE に入ることを見る ---------------------

STUB="$TMP/stub"
mkdir -p "$STUB"
cat > "$STUB/gh" <<'STUBEOF'
#!/usr/bin/env bash
echo "diff --git a/pr.txt b/pr.txt"
echo "+++ b/pr.txt"
echo "+from gh pr diff $*"
STUBEOF
chmod +x "$STUB/gh"

( PATH="$STUB:$PATH"; bash "$SCRIPT" pr "$WORK" 123 "$TMP/pr.diff" ) > /dev/null 2>&1
if grep -qF 'from gh pr diff' "$TMP/pr.diff" 2>/dev/null && grep -qF '123' "$TMP/pr.diff"; then
  ok "pr が gh の出力を書き出し、番号を渡す"
else
  ng "pr が gh の出力を書き出し、番号を渡す" "gh の出力が入っていない"
fi

# gh が無いときは exit 2。
( PATH="/usr/bin:/bin"; bash "$SCRIPT" pr "$WORK" 123 "$TMP/pr2.diff" ) > /dev/null 2>&1
[ $? -eq 2 ] && ok "gh が無ければ exit 2" || ng "gh が無ければ exit 2"

# 上のケースで WORK は commit 済みになっているので、未追跡ファイルが残った
# 別の worktree を用意する。
git -C "$REPO" worktree add -q "$REPO/.wt2" -b work2
WORK2="$REPO/.wt2"
# **追跡済みの変更も置く。** これが無いと、未追跡の差分化が失敗しても
# OUTFILE が空になり「差分が空 (exit 1)」と区別がつかない。指摘の核心は
# 「部分的な target.diff を成功として返す」ことなので、
# 追跡済み側だけ入った差分が exit 0 で返る状況を作る必要がある。
printf 'changed\n' >> "$WORK2/a.txt"
printf 'u\n' > "$WORK2/untracked-for-fail.txt"

# --- 未追跡ファイルの差分化が失敗したら握りつぶさない ------------------------

# `--no-index` は差分ありで 1 を返すのでそこだけ許容する契約になっている。
# **2 以上まで許すと、部分的な target.diff が成功として返る** ——
# 見ていない箇所が「所見なし」に化ける。
# 本物の git で exit 2 以上を起こすのは難しいので、`--no-index` のときだけ
# 失敗する git のスタブを PATH に差して測る。
REAL_GIT="$(command -v git)"
cat > "$STUB/git" <<GITSTUB
#!/usr/bin/env bash
for a in "\$@"; do
  if [ "\$a" = "--no-index" ]; then
    echo "fatal: stubbed failure" >&2
    exit 128
  fi
done
exec "$REAL_GIT" "\$@"
GITSTUB
chmod +x "$STUB/git"

( PATH="$STUB:$PATH"; bash "$SCRIPT" working "$WORK2" "$TMP/fail.diff" ) > /dev/null 2>&1
[ $? -eq 1 ] && ok "未追跡の差分化が失敗したら exit 1" \
  || ng "未追跡の差分化が失敗したら exit 1" "エラーを握りつぶした"
rm -f "$STUB/git"

# --- base が分岐しているとき (escalation [5]) --------------------------------

# **`<base>...HEAD` は merge-base からの差分である。** `..` に変えると、
# base 側だけにあるコミットの打ち消しが「削除」として混入し、
# **レビュアーが他人のコミットの幻の削除をレビューする**ことになる。
# `/workflow:coding` は worktree 直後の HEAD を base に渡すので直系祖先だが、
# `/workflow:review` は単体でも呼べ、利用者が任意の base を指定できる。
DIV="$TMP/divrepo"
git init -q "$DIV"
git -C "$DIV" config user.email t@example.com
git -C "$DIV" config user.name test
printf 'base\n' > "$DIV/shared.txt"
git -C "$DIV" add -A
git -C "$DIV" commit -qm init
FORK="$(git -C "$DIV" rev-parse HEAD)"
git -C "$DIV" checkout -q -b feature
printf 'mine\n' > "$DIV/feature-only.txt"
git -C "$DIV" add -A
git -C "$DIV" commit -qm feature
git -C "$DIV" checkout -q -
printf 'theirs\n' > "$DIV/main-only.txt"
git -C "$DIV" add -A
git -C "$DIV" commit -qm "main が先行"
DIVBASE="$(git -C "$DIV" rev-parse HEAD)"
git -C "$DIV" checkout -q feature

bash "$SCRIPT" branch "$DIV" "$DIVBASE" "$TMP/div.diff" > /dev/null 2>&1
grep -qF 'feature-only.txt' "$TMP/div.diff" \
  && ok "分岐した base でも自分側の差分は出る" \
  || ng "分岐した base でも自分側の差分は出る" "自分の変更が消えた"
grep -qF 'main-only.txt' "$TMP/div.diff" \
  && ng "分岐した base 側の変更が混入しない" "base 側だけのコミットが差分に出た (.. と ... の取り違え)" \
  || ok "分岐した base 側の変更が混入しない"

# --- 空差分・引数エラー -----------------------------------------------------

expect_exit 1 "変更が無い worktree の working は exit 1" bash "$SCRIPT" working "$WORK" "$TMP/w2.diff"

bash "$SCRIPT" working "$WORK" "$TMP/w3.diff" 2>&1 | grep -q 'branch モードを使う' \
  && ok "空のとき切り分けの手がかりを出す" \
  || ng "空のとき切り分けの手がかりを出す" "案内が無い"

expect_exit 2 "未知のモードは exit 2" bash "$SCRIPT" nosuchmode "$WORK" "$TMP/x.diff"
expect_exit 2 "git repo でなければ exit 2" bash "$SCRIPT" working "$TMP" "$TMP/y.diff"
expect_exit 2 "引数不足は exit 2" bash "$SCRIPT" working
expect_exit 2 "branch の引数不足は exit 2" bash "$SCRIPT" branch "$WORK" "$TMP/z.diff"

# --- 呼び出し元の git 設定に影響されない (escalation [3]) ---------------------

# **`--no-color` を落とすと、`color.diff = always` の環境で ANSI が混入する。**
# 混入した target.diff は引用照合を壊す —— 実測では中間行に完全一致を要求する
# 3 行以上の引用が「実在しない引用」として棄却され、**正当な所見が黙って落ちた**。
git -C "$REPO" config color.diff always
CLR_OK=1
for m in "working $WORK2 $TMP/clr-w.diff" "branch $WORK $BASE $TMP/clr-b.diff" "commit $WORK $MID $TMP/clr-c.diff"; do
  # shellcheck disable=SC2086
  bash "$SCRIPT" $m > /dev/null 2>&1
done
for f in "$TMP/clr-w.diff" "$TMP/clr-b.diff" "$TMP/clr-c.diff"; do
  [ -s "$f" ] || continue
  LC_ALL=C grep -q "$(printf '\033')" "$f" && CLR_OK=0
done
[ "$CLR_OK" -eq 1 ] && ok "color.diff=always でも ANSI が混入しない" \
  || ng "color.diff=always でも ANSI が混入しない" "target.diff に ESC が入った"
git -C "$REPO" config --unset color.diff

# --- 引数過多 (execution[4]) -------------------------------------------------

# **「不足」だけでなく「過多」も測る。** working を branch と取り違えて
# `working <対象> <base> <出力先>` と呼ぶと、引数個数チェックが無い実装では
# base 名のファイルに差分が書かれ、指定した出力先は空のまま残る。
expect_exit 2 "working に引数過多は exit 2" bash "$SCRIPT" working "$WORK" "$TMP/extra1" "$TMP/extra2"
[ -s "$TMP/extra1" ] && ng "引数過多で余計なファイルを書かない" "extra1 に書かれた" \
  || ok "引数過多で余計なファイルを書かない"
expect_exit 2 "branch に引数過多は exit 2" bash "$SCRIPT" branch "$WORK" "$BASE" "$TMP/e.diff" extra
expect_exit 2 "commit に引数過多は exit 2" bash "$SCRIPT" commit "$WORK" "$MID" "$TMP/e2.diff" extra
expect_exit 2 "pr に引数過多は exit 2" bash "$SCRIPT" pr "$WORK" 1 "$TMP/e3.diff" extra

# --- 出力先パスの特殊文字 (execution[6]) --------------------------------------

# **入力側だけでなく出力先も測る。** リダイレクト先の引用符が外れると
# スペース入りのパスで `ambiguous redirect` になる。
mkdir -p "$TMP/out dir"
expect_exit 0 "出力先にスペースがあっても working が書ける" \
  bash "$SCRIPT" working "$WORK2" "$TMP/out dir/x y.diff"
[ -s "$TMP/out dir/x y.diff" ] && ok "スペース入り出力先が非空" \
  || ng "スペース入り出力先が非空" "書けていない"
expect_exit 0 "出力先にスペースがあっても branch が書ける" \
  bash "$SCRIPT" branch "$WORK" "$BASE" "$TMP/out dir/b r.diff"

# --- 空コミット (static[2]) ---------------------------------------------------

# **`git show` はコミットメタデータを出すので、空コミットでも非空になる。**
# 差分を持たないコミットを成功として返さない。
git -C "$REPO" commit -q --allow-empty -m "empty"
EMPTY_SHA="$(git -C "$REPO" rev-parse HEAD)"
expect_exit 1 "空コミットは exit 1" bash "$SCRIPT" commit "$REPO" "$EMPTY_SHA" "$TMP/empty.diff"

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
