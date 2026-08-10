#!/usr/bin/env bash
# verify-citations.py の回帰テスト。
#
#   bash scripts/tests/test-verify-citations.sh
#
# 各ケースは、実際に踏んだ誤検出・見逃しから起こしてある。
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../verify-citations.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

TARGET="$TMP/target.md"
cat > "$TARGET" <<'EOF'
# 対象文書

Lv0 は作らない。**出発点**は、相手が言ったことに限る。

施策の量は減っていないのに、結果だけが悪化している。

           │           └ Lv7: 発火責任は新人側に置かれたままで、
           │                その新人は対応づけができない。輪が閉じる

計算式は a*b で表される。
EOF

pass=0; fail=0

check() { # name expected_exit file
  local name="$1" want="$2" file="$3" got
  python3 "$SCRIPT" "$file" "$TARGET" >/dev/null 2>&1
  got=$?
  if [ "$got" = "$want" ]; then
    printf 'PASS  %-34s (exit %s)\n' "$name" "$got"; pass=$((pass+1))
  else
    printf 'FAIL  %-34s want %s, got %s\n' "$name" "$want" "$got"; fail=$((fail+1))
  fi
}

: > "$TMP/empty.md"
check "空ファイルは所見なし" 0 "$TMP/empty.md"

cat > "$TMP/prose.md" <<'EOF'
散文で所見が書いてあるが、見出しも引用ラベルも使っていない。
これを「所見なし」と読むと、検査した記録だけが残る。
EOF
check "契約を無視した出力は失敗" 1 "$TMP/prose.md"

printf -- '- 引用: "Lv0 は作らない"\n' > "$TMP/plain.md"
check "素の引用ラベル" 0 "$TMP/plain.md"

printf -- '- **引用**: 「Lv0 は作らない」\n' > "$TMP/bold.md"
check "強調ラベルと全角引用符" 0 "$TMP/bold.md"

printf -- '- 引用: "**出発点**は、相手が言ったことに限る"\n' > "$TMP/emphasis.md"
check "引用内の強調記号を吸収" 0 "$TMP/emphasis.md"

printf -- '- 引用: "発火責任は新人側に置かれたままで、その新人は対応づけができない。輪が閉じる"\n' > "$TMP/rule.md"
check "罫線で割れた文を繋いで一致" 0 "$TMP/rule.md"

cat > "$TMP/multiline.md" <<'EOF'
- 引用: "Lv0 は作らない。**出発点**は、
相手が言ったことに限る。"
EOF
check "複数行にまたがる引用" 0 "$TMP/multiline.md"

printf -- '- 引用: "施策の量は減っていないのに、結果だけが悪化した。"\n' > "$TMP/tense.md"
check "時制を変えた引用は落とす" 1 "$TMP/tense.md"

printf -- '- 引用: "文書のどこにも存在しない架空の一文"\n' > "$TMP/fake.md"
check "捏造した引用は落とす" 1 "$TMP/fake.md"

cat > "$TMP/nocite.md" <<'EOF'
### [UNGROUNDED] 引用を付け忘れた所見
- 理由: 理由だけ書いてある
EOF
check "所見はあるが引用なし" 1 "$TMP/nocite.md"

cat > "$TMP/partial.md" <<'EOF'
### [UNGROUNDED] 引用あり
- 引用: "Lv0 は作らない"
### [PARAPHRASE] 引用なし
- 理由: 引用を忘れた
EOF
check "一部の所見にだけ引用がない" 1 "$TMP/partial.md"

cat > "$TMP/lopsided.md" <<'EOF'
### [UNGROUNDED] 引用が2本ある所見
- 引用: "Lv0 は作らない"
- 引用: "**出発点**は、相手が言ったことに限る"
### [PARAPHRASE] 引用のない所見
- 理由: 引用を忘れた
EOF
check "所見数と引用数が同じでも偏り" 1 "$TMP/lopsided.md"

cat > "$TMP/stray.md" <<'EOF'
- 引用: "Lv0 は作らない"

### [UNGROUNDED] 見出しの外に引用がある
- 理由: 引用が見出しの前に置かれている
EOF
check "見出しの外に置かれた引用" 1 "$TMP/stray.md"


printf -- '- 引用: "計算式は ab で表される"\n' > "$TMP/starmerge.md"
check "単独の * を落として一致させない" 1 "$TMP/starmerge.md"

printf -- '- 引用: "計算式は a*b で表される"\n' > "$TMP/starkeep.md"
check "単独の * を含む逐語引用は通す" 0 "$TMP/starkeep.md"


printf '所見なし\n\n判定: PARAPHRASE 0件 / UNGROUNDED 0件\n' > "$TMP/declared-none.md"
check "所見なしの明示は成功扱い" 0 "$TMP/declared-none.md"


printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
