#!/usr/bin/env bash
# verify-findings.py の回帰テスト。
#
# **派生元 (general:deep-interrogation) と攻撃の意図は同じで、対象が違う。**
# あちらは散文を空白除去して連続部分文字列を探していた。コード差分でそれを
# やると、インデントと改行が消えた結果として **別々の箇所の断片が隣り合う**。
# ここで最も重いケースは「行をまたいだ継ぎ接ぎ」と「短い行の引用」である。
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../verify-findings.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

TARGET="$TMP/target.diff"
cat > "$TARGET" <<'EOF'
diff --git a/src/cart.ts b/src/cart.ts
--- a/src/cart.ts
+++ b/src/cart.ts
@@ -10,6 +10,14 @@ export class Cart {
   private items: Item[] = []

+  addItem(item: Item): void {
+    if (item.quantity <= 0) {
+      throw new Error("quantity must be positive")
+    }
+    this.items.push(item)
+  }
+
   total(): number {
     return this.items.reduce((sum, i) => sum + i.price, 0)
   }
+
+  clear(): void {
+    this.items = []
+  }
 }
EOF
SHA="$(python3 "$SCRIPT" --hash "$TARGET")"

pass=0
fail=0

# check <名前> <期待 exit> <所見ファイル> [対象ファイル]
# **traceback は常に失敗である。** exit code だけを見ると、契約違反 (exit 1) と
# Python が落ちた場合 (これも exit 1) を取り違える。実測 (review 004) では、
# 例外の捕捉を外す変異が「期待どおり exit 1」として素通りした。
no_traceback() {
  grep -q 'Traceback (most recent call last)' "$TMP/out" && return 1
  return 0
}

check() {
  local name="$1" want="$2" file="$TMP/$3" tgt="${4:-$TARGET}"
  python3 "$SCRIPT" "$file" "$tgt" > "$TMP/out" 2>&1
  local got=$?
  if ! no_traceback; then
    fail=$((fail + 1)); printf 'FAIL  %-46s traceback が出た\n' "$name"
    sed 's/^/        /' "$TMP/out" | head -5
  elif [ "$got" -eq "$want" ]; then
    pass=$((pass + 1)); printf 'PASS  %-46s (exit %s)\n' "$name" "$got"
  else
    fail=$((fail + 1)); printf 'FAIL  %-46s want %s, got %s\n' "$name" "$want" "$got"
    sed 's/^/        /' "$TMP/out"
  fi
}

# raw <名前> <期待 exit> <引数...>
raw() {
  local name="$1" want="$2"; shift 2
  python3 "$SCRIPT" "$@" > "$TMP/out" 2>&1
  local got=$?
  if ! no_traceback; then
    fail=$((fail + 1)); printf 'FAIL  %-46s traceback が出た\n' "$name"
    sed 's/^/        /' "$TMP/out" | head -5
  elif [ "$got" -eq "$want" ]; then
    pass=$((pass + 1)); printf 'PASS  %-46s (exit %s)\n' "$name" "$got"
  else
    fail=$((fail + 1)); printf 'FAIL  %-46s want %s, got %s\n' "$name" "$want" "$got"
    sed 's/^/        /' "$TMP/out"
  fi
}

ok() { pass=$((pass + 1)); printf 'PASS  %-46s\n' "$1"; }
ng() { fail=$((fail + 1)); printf 'FAIL  %-46s — %s\n' "$1" "${2:-}"; }

w() { cat > "$TMP/$1"; }

# --- 通るべきもの ------------------------------------------------------------

w ok.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],"repro":null,
  "reason":"quantity が NaN のとき比較が false になり、素通りする。"}]}
EOF
check "正常な所見" 0 ok.json

w zero.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[]}
EOF
check "所見ゼロ (findings: [])" 0 zero.json

w fenced.json <<EOF
\`\`\`json
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[]}
\`\`\`
EOF
check "コードフェンス 1 重は剥がす" 0 fenced.json

w multiline.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCONSISTENT","evidence":["    if (item.quantity <= 0) {\n      throw new Error(\"quantity must be positive\")\n    }"],
  "repro":null,"reason":"他のメソッドは Result 型を返すのに、ここだけ throw している。"}]}
EOF
check "連続した複数行の引用" 0 multiline.json

w marker.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["+    this.items.push(item)"],"repro":null,
  "reason":"重複した item を弾いていない。"}]}
EOF
check "行頭の diff マーカー込みの引用" 0 marker.json

w broken.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"BROKEN","evidence":[],
  "repro":{"command":"npm test -- cart.test.ts","exit_code":1,"output":"1 failing"},
  "reason":"clear() 後に total() が古い値を返し、既存テストが落ちる。"}]}
EOF
check "BROKEN は evidence 無しでもよい" 0 broken.json

# --- 落ちるべきもの ----------------------------------------------------------

: > "$TMP/empty.json"
check "空ファイル (所見ゼロと区別する)" 1 empty.json

w prose.json <<EOF
レビューしました。所見は以下です。
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[]}
EOF
check "前置きの散文が混ざる" 1 prose.json

w twice.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[]}
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[]}
EOF
check "envelope が 2 個" 1 twice.json

w unknown.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],"repro":null,
  "reason":"境界が甘い。","severity":"high"}]}
EOF
check "未知のキー (綴り違いに荷物が載る)" 1 unknown.json

w badsha.json <<'EOF'
{"schema":"workflow/review-findings-v1","target_sha256":"0000000000000000000000000000000000000000000000000000000000000000","findings":[]}
EOF
check "ハッシュ不一致 (前の巡の使い回し)" 1 badsha.json

w badschema.json <<EOF
{"schema":"deep-interrogation/findings-v1","target_sha256":"$SHA","findings":[]}
EOF
check "別スキーマの envelope" 1 badschema.json

w ghost.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity < 0) {"],"repro":null,
  "reason":"実在しない引用 (<= を < に書き換えている)。"}]}
EOF
check "実在しない引用 (演算子の書き換え)" 1 ghost.json

w splice.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["this.items.push(item)\n  clear(): void {"],"repro":null,
  "reason":"離れた 2 行を継ぎ接ぎした引用。原文では連続していない。"}]}
EOF
check "行をまたいだ継ぎ接ぎ" 1 splice.json

w short.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["}"],"repro":null,
  "reason":"短すぎて場所を指せない。"}]}
EOF
check "短すぎる引用" 1 short.json

w noevidence.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":[],"repro":null,"reason":"引用の無い断定。"}]}
EOF
check "INCORRECT で evidence が空" 1 noevidence.json

w norepro.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"BROKEN","evidence":["this.items.push(item)"],"repro":null,
  "reason":"走らせずに BROKEN と申告している。"}]}
EOF
check "BROKEN で repro が無い" 1 norepro.json

w exit0.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"BROKEN","evidence":[],
  "repro":{"command":"npm test","exit_code":0,"output":"all passing"},
  "reason":"成功したコマンドを失敗の根拠にしている。"}]}
EOF
check "BROKEN の repro が exit 0" 1 exit0.json

w extrarepro.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],
  "repro":{"command":"npm test","exit_code":1,"output":"x"},
  "reason":"走らせていない kind に repro を付けている。"}]}
EOF
check "BROKEN 以外に repro がある" 1 extrarepro.json

w badkind.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"STYLE","evidence":["this.items.push(item)"],"repro":null,
  "reason":"契約に無い kind。"}]}
EOF
check "契約に無い kind" 1 badkind.json

# --- --hash / --list-repro ---------------------------------------------------

raw "--hash" 0 --hash "$TARGET"
raw "--list-repro (BROKEN あり)" 0 --list-repro "$TMP/broken.json"
raw "--list-repro (BROKEN なし)" 0 --list-repro "$TMP/zero.json"
raw "引数なし" 2
raw "存在しないファイル" 2 --hash "$TMP/nope.diff"

# --- 裁定 (review-verdict-v1) -------------------------------------------------

w f-static.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],"repro":null,"reason":"a"},
 {"kind":"INCONSISTENT","evidence":["this.items.push(item)"],"repro":null,"reason":"b"}]}
EOF
w f-grounding.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"SPEC_DEVIATION","evidence":["clear(): void {"],"repro":null,"reason":"c"}]}
EOF
PAIRS=(static="$TMP/f-static.json" grounding="$TMP/f-grounding.json")

w v-ok.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"static","index":0,"instruction":"NaN を弾く","must_verify":"npm test -- cart"}],
 "rejected":[{"reviewer":"static","index":1,"reason":"既存の push と同じ形で整合している"}],
 "escalate":[{"reviewer":"grounding","index":0,"reason":"clear() が受け入れ条件に無く、要否が判断できない"}]}
EOF
raw "裁定が整合" 0 --verdict "$TMP/v-ok.json" "$TARGET" "${PAIRS[@]}"

w v-converged.json <<EOF
{"schema":"workflow/review-verdict-v1","round":2,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":true,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "収束 (全件却下)" 0 --verdict "$TMP/v-converged.json" "$TARGET" "${PAIRS[@]}"

w v-badconv.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":true,
 "accepted":[{"reviewer":"static","index":0,"instruction":"直す","must_verify":"npm test"}],
 "rejected":[{"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "converged が accepted と矛盾" 1 --verdict "$TMP/v-badconv.json" "$TARGET" "${PAIRS[@]}"

# **所見がゼロでも、受け入れ条件に未達なら収束ではない。** 実測で、レビュアーへ
# 「既知なので再報告不要」と書いた巡に未達の AC が所見へ上がらず 3 体ともゼロ件になり、
# 偽の収束信号が出た。当時の検査は形だけで converged: true を強制していた
w v-acfail-true.json <<EOF
{"schema":"workflow/review-verdict-v1","round":3,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":false,"converged":true,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "AC 未達なのに converged=true" 1 --verdict "$TMP/v-acfail-true.json" "$TARGET" "${PAIRS[@]}"

w v-acfail-false.json <<EOF
{"schema":"workflow/review-verdict-v1","round":3,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":false,"converged":false,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "AC 未達で converged=false は整合" 0 --verdict "$TMP/v-acfail-false.json" "$TARGET" "${PAIRS[@]}"

# **上限を超えた引用は落とさず、機械的に切り詰めて照合する。** 実測で、同じ体が 2 回
# 続けて超過したときに呼び出し元が引用を 1 件手で削って通すという契約外の操作をした。
# 長すぎる引用は捏造ではないので、所見ごと失う理由がない
LONGLINE="$(python3 -c "print('あ' * 700)")"
printf 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n+%s\n' "$LONGLINE" > "$TMP/long.diff"
LONGSHA="$(python3 "$SCRIPT" --hash "$TMP/long.diff")"
w f-longquote.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$LONGSHA","findings":[
 {"kind":"INCORRECT","evidence":["+$LONGLINE"],"repro":null,"reason":"上限を超えた引用"}]}
EOF
raw "引用が上限超えでも切り詰めて通る" 0 "$TMP/f-longquote.json" "$TMP/long.diff"

w v-oob.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"static","index":7,"instruction":"直す","must_verify":"npm test"}],
 "rejected":[],"escalate":[]}
EOF
raw "存在しない所見を指す" 1 --verdict "$TMP/v-oob.json" "$TARGET" "${PAIRS[@]}"

w v-unhandled.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"static","index":0,"instruction":"直す","must_verify":"npm test"}],
 "rejected":[],"escalate":[]}
EOF
raw "裁定されていない所見が残る" 1 --verdict "$TMP/v-unhandled.json" "$TARGET" "${PAIRS[@]}"

w v-dup.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"static","index":0,"instruction":"直す","must_verify":"npm test"}],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "同じ所見を採用と却下の両方で指す" 1 --verdict "$TMP/v-dup.json" "$TARGET" "${PAIRS[@]}"

w v-empty-field.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"static","index":0,"instruction":"直す","must_verify":"  "}],
 "rejected":[{"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "must_verify が空白だけ" 1 --verdict "$TMP/v-empty-field.json" "$TARGET" "${PAIRS[@]}"

w v-badrole.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":false,
 "accepted":[{"reviewer":"reviewer-4","index":0,"instruction":"直す","must_verify":"npm test"}],
 "rejected":[],"escalate":[]}
EOF
raw "契約に無い reviewer" 1 --verdict "$TMP/v-badrole.json" "$TARGET" "${PAIRS[@]}"

# --- 出力文言の照合 (static[6]) ----------------------------------------------

# **終了コードだけを見ていると、安全文言の破壊を検出できない。**
# C1「通ったことを正しいことと読ませない」は文言そのものが機構である。
expect_out() {
  local name="$1"
  local file="$2"
  local pat="$3"
  local tgt="${4:-$TARGET}"
  python3 "$SCRIPT" "$TMP/$file" "$tgt" > "$TMP/out" 2>&1 || true
  if grep -qF -- "$pat" "$TMP/out"; then
    ok "$name"
  else
    ng "$name" "出力に「${pat}」が無い"
  fi
}
expect_out "正常系に「支えているかは検査していません」" ok.json "引用が所見を支えているかは検査していません"
expect_out "正常系に「採否は裁定で決める」" ok.json "採否は裁定で決める"
expect_out "BROKEN に「再現は検査していません」" broken.json "再現は検査していません"

python3 "$SCRIPT" "$TMP/empty.json" "$TARGET" > "$TMP/out" 2>&1
grep -qF '空を「所見なし」と読まない' "$TMP/out" && ok "空ファイルに「空を所見なしと読まない」" \
  || ng "空ファイルに「空を所見なしと読まない」" "案内が無い"

python3 "$SCRIPT" --list-repro "$TMP/broken.json" > "$TMP/out" 2>&1
grep -qF 'npm test -- cart.test.ts' "$TMP/out" && grep -qF 'expect exit 1' "$TMP/out" \
  && ok "--list-repro が command と expect exit を出す" \
  || ng "--list-repro が command と expect exit を出す" "出力に無い"

python3 "$SCRIPT" --verdict "$TMP/v-ok.json" "$TARGET" "${PAIRS[@]}" > "$TMP/out" 2>&1
grep -qF '却下の理由が妥当かは検査していません' "$TMP/out" \
  && ok "--verdict に「却下の理由は検査していません」" \
  || ng "--verdict に「却下の理由は検査していません」" "出力に無い"

# --- 契約をすり抜ける攻撃の回帰 (round 004) ----------------------------------

# 実測で成立した攻撃。**塞いだことをここで固定する。**
ATK="$TMP/atk.diff"
printf 'const area = width * 12\nreturn area + offset here\n' > "$ATK"
ASHA="$(python3 "$SCRIPT" --hash "$ATK")"

w atk-nfkc.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$ASHA","findings":[
 {"kind":"INCORRECT","evidence":["const area = width * 1²"],"repro":null,
  "reason":"上付き 2。NFKC で 12 に畳まれると偽の逐語引用になる。"}]}
EOF
check "NFKC の互換文字で字義を書き換えた引用" 1 atk-nfkc.json "$ATK"

w atk-star.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$ASHA","findings":[
 {"kind":"INCORRECT","evidence":["const area = width 12"],"repro":null,
  "reason":"記号を落とした引用。** の削除を悪用すると別の式と一致する。"}]}
EOF
check "記号を落として別の式にした引用" 1 atk-star.json "$ATK"

REP="$TMP/rep.diff"
printf 'func a() {\n  done\n  done\n}\nfunc b() {\n  done\n  done\n}\nfunc c() {\n  done\n  done\n}\n' > "$REP"
RSHA="$(python3 "$SCRIPT" --hash "$REP")"
w atk-multi-hit.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$RSHA","findings":[
 {"kind":"INCORRECT","evidence":["done\ndone"],"repro":null,
  "reason":"対象中 3 箇所に一致する複数行引用。場所を指せていない。"}]}
EOF
check "頻出する複数行引用 (3 箇所)" 1 atk-multi-hit.json "$REP"

w atk-inline-hit.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$RSHA","findings":[
 {"kind":"INCORRECT","evidence":["func a() {"],"repro":null,
  "reason":"一意に定まる引用。これは通るべき。"}]}
EOF
check "一意に定まる引用は通る" 0 atk-inline-hit.json "$REP"

BLK="$TMP/blank.diff"
printf 'alpha line here\n\nbravo line here\n' > "$BLK"
BSHA="$(python3 "$SCRIPT" --hash "$BLK")"
w atk-blank.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$BSHA","findings":[
 {"kind":"INCORRECT","evidence":["alpha line here\nbravo line here"],"repro":null,
  "reason":"空行を飛ばして繋いだ継ぎ接ぎ。"}]}
EOF
check "空行をまたいだ継ぎ接ぎ" 1 atk-blank.json "$BLK"

w ok-blank.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$BSHA","findings":[
 {"kind":"INCORRECT","evidence":["alpha line here\n\nbravo line here"],"repro":null,
  "reason":"空行込みで正しく引いた引用。これは通るべき。"}]}
EOF
check "空行込みで正しく引いた引用は通る" 0 ok-blank.json "$BLK"

# --- 型: bool を integer として通さない --------------------------------------

w bool-exit.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"BROKEN","evidence":[],
  "repro":{"command":"npm test","exit_code":true,"output":"x"},
  "reason":"bool は integer ではない。"}]}
EOF
check "exit_code が bool" 1 bool-exit.json

# --- repro の必須性 -----------------------------------------------------------

w repro-missing.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],
  "reason":"repro キー自体が無い。"}]}
EOF
check "非 BROKEN で repro キーが無い" 1 repro-missing.json

w repro-empty.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"INCORRECT","evidence":["if (item.quantity <= 0) {"],"repro":{},
  "reason":"空 dict は偽値なので素通りしやすい。"}]}
EOF
check "非 BROKEN で repro が空オブジェクト" 1 repro-empty.json

w repro-missing-broken.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$SHA","findings":[
 {"kind":"BROKEN","evidence":[],"reason":"BROKEN なのに repro キーが無い。"}]}
EOF
check "BROKEN で repro キーが無い" 1 repro-missing-broken.json

# --- 異常入力が終了コードになる ------------------------------------------------

printf 'line one\nline two \xff\xfe bad\n' > "$TMP/badutf.diff"
raw "不正 UTF-8 の対象は exit 2" 2 "$TMP/zero.json" "$TMP/badutf.diff"
printf '\xff\xfe' > "$TMP/badutf.json"
raw "不正 UTF-8 の所見は exit 2" 2 "$TMP/badutf.json" "$TARGET"
raw "--list-repro に不正 UTF-8 は exit 2" 2 --list-repro "$TMP/badutf.json"
raw "--verdict に不正 UTF-8 は exit 2" 2 --verdict "$TMP/badutf.json" "$TARGET" "${PAIRS[@]}"

python3 -c "print('['*10000+']'*10000)" > "$TMP/deep.json"
raw "深くネストした JSON は exit 1" 1 "$TMP/deep.json" "$TARGET"

# --- 上限値 (execution[5]) ----------------------------------------------------

# **各定数について「1 つ超え → exit 1」と「境界ちょうど → exit 0」を測る。**
# 前者だけだと定数を巨大化する変異が、後者だけだと 0 に潰す変異が素通りする。
gen_findings() { # <件数>
  python3 - "$1" "$SHA" <<'GEN'
import json, sys
n, sha = int(sys.argv[1]), sys.argv[2]
f = {"kind": "INCORRECT", "evidence": ["if (item.quantity <= 0) {"], "repro": None, "reason": "x"}
print(json.dumps({"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f] * n}))
GEN
}
gen_findings 20 > "$TMP/lim-findings-ok.json"
gen_findings 21 > "$TMP/lim-findings-ng.json"
check "所見が上限ちょうど (20 件)" 0 lim-findings-ok.json
check "所見が上限超え (21 件)" 1 lim-findings-ng.json

gen_ev() { # <件数>
  python3 - "$1" "$SHA" <<'GEN'
import json, sys
n, sha = int(sys.argv[1]), sys.argv[2]
f = {"kind": "INCORRECT", "evidence": ["if (item.quantity <= 0) {"] * n, "repro": None, "reason": "x"}
print(json.dumps({"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f]}))
GEN
}
gen_ev 8 > "$TMP/lim-ev-ok.json"
gen_ev 9 > "$TMP/lim-ev-ng.json"
check "evidence が上限ちょうど (8 件)" 0 lim-ev-ok.json
check "evidence が上限超え (9 件)" 1 lim-ev-ng.json

gen_reason() { # <長さ>
  python3 - "$1" "$SHA" <<'GEN'
import json, sys
n, sha = int(sys.argv[1]), sys.argv[2]
f = {"kind": "INCORRECT", "evidence": ["if (item.quantity <= 0) {"], "repro": None, "reason": "x" * n}
print(json.dumps({"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f]}))
GEN
}
gen_reason 1000 > "$TMP/lim-reason-ok.json"
gen_reason 1001 > "$TMP/lim-reason-ng.json"
check "reason が上限ちょうど (1000 字)" 0 lim-reason-ok.json
check "reason が上限超え (1001 字)" 1 lim-reason-ng.json

gen_quote() { # <長さ>
  python3 - "$1" "$SHA" <<'GEN'
import json, sys
n, sha = int(sys.argv[1]), sys.argv[2]
f = {"kind": "INCORRECT", "evidence": ["q" * n], "repro": None, "reason": "x"}
print(json.dumps({"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f]}))
GEN
}
gen_quote 501 > "$TMP/lim-quote-ng.json"
check "引用が上限超え (501 字)" 1 lim-quote-ng.json

gen_repro() { # <command 長> <output 長>
  python3 - "$1" "$2" "$SHA" <<'GEN'
import json, sys
c, o, sha = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
f = {"kind": "BROKEN", "evidence": [],
     "repro": {"command": "c" * c, "exit_code": 1, "output": "o" * o}, "reason": "x"}
print(json.dumps({"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f]}))
GEN
}
gen_repro 2000 4000 > "$TMP/lim-repro-ok.json"
gen_repro 2001 4000 > "$TMP/lim-repro-cmd-ng.json"
gen_repro 100 4001 > "$TMP/lim-repro-out-ng.json"
check "repro が上限ちょうど" 0 lim-repro-ok.json
check "repro.command が上限超え" 1 lim-repro-cmd-ng.json
check "repro.output が上限超え" 1 lim-repro-out-ng.json

# **ファイル全体の上限は、パースより前に効かなければならない。** 巨大な入力を
# 全量読んでから判定すると、そこでメモリと時間を使ってしまう。所見の件数など
# 他の上限に先回りされないよう、envelope としては正しい形のまま巨大にする。
python3 - "$SHA" > "$TMP/lim-bytes-ng.json" <<'GEN'
import json, sys
sha = sys.argv[1]
pad = "x" * 900
f = {"kind": "INCORRECT", "evidence": ["if (item.quantity <= 0) {"], "repro": None, "reason": pad}
env = {"schema": "workflow/review-findings-v1", "target_sha256": sha, "findings": [f] * 20}
s = json.dumps(env)
# JSON として妥当なまま 128KB を超えるよう、空白で埋める。
print(s + " " * (140 * 1024 - len(s)))
GEN
[ "$(wc -c < "$TMP/lim-bytes-ng.json")" -gt 131072 ] \
  && check "ファイル全体が上限超え" 1 lim-bytes-ng.json \
  || ng "ファイル全体が上限超え" "fixture が 128KB に達していない"

# 頻出ヒット数の境界。**MAX_QUOTE_HITS を 0 に潰す変異も落とす。**
HIT="$TMP/hits.diff"
printf 'aa uniqueword bb\ncc uniqueword dd\nee other ff\ngg other hh\n' > "$HIT"
HSHA="$(python3 "$SCRIPT" --hash "$HIT")"
w hits-ok.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$HSHA","findings":[
 {"kind":"INCORRECT","evidence":["uniqueword"],"repro":null,"reason":"2 箇所。上限ちょうど。"}]}
EOF
check "頻出が上限ちょうど (2 箇所)" 0 hits-ok.json "$HIT"
printf 'aa uniqueword bb\ncc uniqueword dd\nee uniqueword ff\ngg other hh\n' > "$TMP/hits4.diff"
H4="$(python3 "$SCRIPT" --hash "$TMP/hits4.diff")"
w hits-ng.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$H4","findings":[
 {"kind":"INCORRECT","evidence":["uniqueword"],"repro":null,"reason":"3 箇所。上限超え。"}]}
EOF
check "頻出が上限超え (3 箇所)" 1 hits-ng.json "$TMP/hits4.diff"

# 行内の複数出現も数える。
printf 'zzz zzz zzz here\nsomething else here\n' > "$TMP/inline.diff"
IN="$(python3 "$SCRIPT" --hash "$TMP/inline.diff")"
w inline-ng.json <<EOF
{"schema":"workflow/review-findings-v1","target_sha256":"$IN","findings":[
 {"kind":"INCORRECT","evidence":["zzz"],"repro":null,"reason":"同一行に 3 回。"}]}
EOF
check "同一行に 3 回出る引用" 1 inline-ng.json "$TMP/inline.diff"

# --- 裁定の 2 経路 (execution[6]) ---------------------------------------------

w v-badsha.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"0000000000000000000000000000000000000000000000000000000000000000","converged":true,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "裁定の sha が対象と違う" 1 --verdict "$TMP/v-badsha.json" "$TARGET" "${PAIRS[@]}"

# **渡した所見はすべて裁定したうえで、渡していない役を「余分に」指す。**
# 未裁定チェックと独立に効かせるための形。数を欠けさせると、
# 未裁定チェックのほうで落ちてしまい reviewer 検査の退行を検出できない。
w v-unpassed-role.json <<EOF
{"schema":"workflow/review-verdict-v1","round":1,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":true,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"},
             {"reviewer":"execution","index":0,"reason":"渡していない役を余分に指す"}],
 "escalate":[]}
EOF
raw "渡していない reviewer を余分に指す裁定" 1 --verdict "$TMP/v-unpassed-role.json" "$TARGET" "${PAIRS[@]}"

w v-boolround.json <<EOF
{"schema":"workflow/review-verdict-v1","round":true,"target_sha256":"$SHA","acceptance_sha256":"ACC","acceptance_passed":true,"converged":true,
 "accepted":[],
 "rejected":[{"reviewer":"static","index":0,"reason":"x"},
             {"reviewer":"static","index":1,"reason":"y"},
             {"reviewer":"grounding","index":0,"reason":"z"}],
 "escalate":[]}
EOF
raw "round が bool" 1 --verdict "$TMP/v-boolround.json" "$TARGET" "${PAIRS[@]}"

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
