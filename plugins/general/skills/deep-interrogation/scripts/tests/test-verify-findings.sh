#!/usr/bin/env bash
# verify-findings.py の回帰テスト。
#
# **各ケースは実際に起きた見逃し・誤検出から起こしてある。** 前身の
# verify-citations.py は markdown の行を分類する方式で、13 巡かけて 11 経路を
# 塞いだが、塞ぐたびに隣の欄へ同じ荷物が移った。その攻撃の意図をここへ引き継ぐ
# (構文が変わったので、ケースそのものは書き直しになる)。
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../verify-findings.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

TARGET="$TMP/target.md"
cat > "$TARGET" <<'EOF'
# 対象文書

Lv0 は作らない。**出発点**は、相手が言ったことに限る。

施策の量は減っていないのに、結果だけが悪化している。

「掘れない」は多くの場合 **構造の欠陥** である。

           │           └ Lv7: 発火責任は新人側に置かれたままで、
           │                その新人は対応づけができない。輪が閉じる

計算式は a*b で表される。

レビュー / レビュー / レビュー / レビュー
EOF
SHA="$(python3 "$SCRIPT" --hash "$TARGET")"

pass=0
fail=0

# check <名前> <期待 exit> <所見ファイル> [対象ファイル]
check() {
  local name="$1" want="$2" file="$3" tgt="${4:-$TARGET}"
  python3 "$SCRIPT" "$file" "$tgt" > "$TMP/out" 2>&1
  local got=$?
  if [ "$got" -eq "$want" ]; then
    pass=$((pass + 1)); printf 'PASS  %-44s (exit %s)\n' "$name" "$got"
  else
    fail=$((fail + 1)); printf 'FAIL  %-44s want %s, got %s\n' "$name" "$want" "$got"
    sed 's/^/        /' "$TMP/out"
  fi
}

# env <ファイル名> <findings の中身>  — 正しい schema と sha を自動で付ける
env_with() {
  printf '{"schema":"deep-interrogation/findings-v1","target_sha256":"%s",%s}\n' "$SHA" "$2" > "$TMP/$1"
}

# ---------------------------------------------------------------- 正常系

env_with ok.json '"findings":[{"kind":"PARAPHRASE","evidence":["Lv0 は作らない"],"reason":"隣接段で機構が進んでいない"}]'
check "最小の正しい envelope" 0 "$TMP/ok.json"

env_with zero.json '"findings":[]'
check "所見ゼロは正当な結論" 0 "$TMP/zero.json"

env_with multi.json '"findings":[{"kind":"PARAPHRASE","evidence":["Lv0 は作らない","接地"],"reason":"a"},{"kind":"UNGROUNDED","evidence":["施策の量は減っていないのに"],"reason":"b"}]'
check "複数の所見と複数の引用" 1 "$TMP/multi.json"   # "接地" は対象に無い

# コードフェンスは 1 重だけ剥がす (LLM はほぼ必ず付けてくる)
printf '```json\n{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[]}\n```\n' "$SHA" > "$TMP/fenced.json"
check "コードフェンス 1 重は剥がす" 0 "$TMP/fenced.json"

# ---------------------------------------------------------------- 引用の実在

env_with fabricated.json '"findings":[{"kind":"UNGROUNDED","evidence":["文書のどこにも存在しない架空の一文"],"reason":"x"}]'
check "捏造した引用を落とす" 1 "$TMP/fabricated.json"

# 語句を変えずに時制だけ変えた引用。ここを通すと実在検証の意味が消える。
env_with tense.json '"findings":[{"kind":"UNGROUNDED","evidence":["結果だけが悪化した"],"reason":"x"}]'
check "時制を書き換えた引用を落とす" 1 "$TMP/tense.json"

# 描画のための記号は吸収する。採点者は描画後の文字列を引くので原文の ** は現れない。
env_with emphasis.json '"findings":[{"kind":"PARAPHRASE","evidence":["「掘れない」は多くの場合 構造の欠陥 である"],"reason":"x"}]'
check "強調記号を吸収して一致させる" 0 "$TMP/emphasis.json"

# 罫線でツリーを描くと 1 つの文が複数行に割れる。これは吸収する。
env_with box.json '"findings":[{"kind":"PARAPHRASE","evidence":["発火責任は新人側に置かれたままで、その新人は対応づけができない。輪が閉じる"],"reason":"x"}]'
check "罫線で割れた文を繋いで一致" 0 "$TMP/box.json"

# 単独の * は内容の一部。落とすと a*b と ab が一致してしまい、捏造を通す方向に誤る。
env_with star.json '"findings":[{"kind":"PARAPHRASE","evidence":["計算式は ab で表される"],"reason":"x"}]'
check "単独の * を落として一致させない" 1 "$TMP/star.json"

# **継ぎ接ぎ**。別段落の末尾と先頭を繋いだ引用は、正規化すると連続して見えるが
# 原文では連続していない。文書全体から空白を消す実装ではこれが素通りした。
env_with stitch.json '"findings":[{"kind":"PARAPHRASE","evidence":["相手が言ったことに限る。施策の量は減っていないのに"],"reason":"x"}]'
check "段落をまたぐ継ぎ接ぎを落とす" 1 "$TMP/stitch.json"

# ---------------------------------------------------------------- 引用の重み

env_with thin.json '"findings":[{"kind":"PARAPHRASE","evidence":["限る"],"reason":"x"}]'
check "場所を指せない短い引用は落とす" 1 "$TMP/thin.json"

env_with common.json '"findings":[{"kind":"PARAPHRASE","evidence":["レビュー"],"reason":"x"}]'
check "何度も出てくる短い語句は落とす" 1 "$TMP/common.json"

# 長い文言が繰り返されること自体が言い換えの所見の証拠。長さを見ずに回数で
# 落とすと、言い換え層の中心的な所見を弾く。
env_with repeated.json '"findings":[{"kind":"PARAPHRASE","evidence":["「掘れない」は多くの場合 構造の欠陥 である"],"reason":"x"}]'
check "繰り返されても長い引用は通す" 0 "$TMP/repeated.json"

env_with short_ok.json '"findings":[{"kind":"PARAPHRASE","evidence":["Lv0 は作らない"],"reason":"x"}]'
check "短めでも一意な語句は通す" 0 "$TMP/short_ok.json"

# ---------------------------------------------------------------- envelope の完全消費
# 旧版で 13 巡かけて塞いだ「引用の付かない断定」は、JSON では入る場所が無い。
# 入れようとした形がすべて構文エラーになることを固定する。

printf '所見を報告します。\n{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[]}\n' "$SHA" > "$TMP/pre.json"
check "JSON の前に散文があれば落とす" 1 "$TMP/pre.json"

printf '{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[]}\n総評: 全枝が Lv2 止まりで接地していない\n' "$SHA" > "$TMP/post.json"
check "JSON の後に総評があれば落とす" 1 "$TMP/post.json"

printf '{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[]}\n{"x":1}\n' "$SHA" > "$TMP/two.json"
check "JSON が 2 個あれば落とす" 1 "$TMP/two.json"

env_with unknown.json '"findings":[],"総評":"全枝が Lv2 止まりで接地していない"'
check "未知のキーに載せた断定を落とす" 1 "$TMP/unknown.json"

env_with unknown_in.json '"findings":[{"kind":"PARAPHRASE","evidence":["Lv0 は作らない"],"reason":"x","headline":"全枝が捏造である"}]'
check "所見の中の未知のキーも落とす" 1 "$TMP/unknown_in.json"

: > "$TMP/empty.json"
check "空ファイルを所見なしと読まない" 1 "$TMP/empty.json"

printf '{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[{"kind":"PARA' "$SHA" > "$TMP/trunc.json"
check "応答が途中で切れたら落とす" 1 "$TMP/trunc.json"

printf '所見なし\n' > "$TMP/prose.json"
check "散文の所見なしを成功扱いしない" 1 "$TMP/prose.json"

printf 'no findings\n' > "$TMP/en.json"
check "英語の所見なしも成功扱いしない" 1 "$TMP/en.json"

# ---------------------------------------------------------------- スキーマ

env_with badkind.json '"findings":[{"kind":"SHALLOW","evidence":["Lv0 は作らない"],"reason":"x"}]'
check "kind が enum 外なら落とす" 1 "$TMP/badkind.json"

env_with noev.json '"findings":[{"kind":"PARAPHRASE","evidence":[],"reason":"x"}]'
check "引用の無い所見を落とす" 1 "$TMP/noev.json"

env_with noreason.json '"findings":[{"kind":"PARAPHRASE","evidence":["Lv0 は作らない"]}]'
check "理由の無い所見を落とす" 1 "$TMP/noreason.json"

env_with badtype.json '"findings":[{"kind":"PARAPHRASE","evidence":"Lv0 は作らない","reason":"x"}]'
check "evidence が配列でなければ落とす" 1 "$TMP/badtype.json"

printf '{"schema":"other/v1","target_sha256":"%s","findings":[]}\n' "$SHA" > "$TMP/badschema.json"
check "schema 名が違えば落とす" 1 "$TMP/badschema.json"

printf '{"target_sha256":"%s","findings":[]}\n' "$SHA" > "$TMP/noschema.json"
check "schema が無ければ落とす" 1 "$TMP/noschema.json"

# ---------------------------------------------------------------- 対象の同一性
# 改稿後に古い所見を再利用する / 別の文書に所見を誤適用する事故を落とす。

printf '{"schema":"deep-interrogation/findings-v1","target_sha256":"%s","findings":[]}\n' \
  "0000000000000000000000000000000000000000000000000000000000000000" > "$TMP/badsha.json"
check "対象のハッシュが違えば落とす" 1 "$TMP/badsha.json"

cp "$TARGET" "$TMP/edited.md"
printf '\n改稿で足した段落。\n' >> "$TMP/edited.md"
check "改稿後の文書に古い所見を当てたら落とす" 1 "$TMP/ok.json" "$TMP/edited.md"

# ---------------------------------------------------------------- 数え直し
# 旧版では別ファイルに置き「引用の照合を受けない」と明記された未検証チャネル
# だったが、「低いほうを採る」という自動採用ルールに直結していた。

env_with recount_ok.json '"findings":[],"recounts":[{"branch":"枝A","levels":[{"lv":0,"quote":"Lv0 は作らない"}],"reached":2}]'
check "数え直しの Lv 行も引用照合する" 0 "$TMP/recount_ok.json"

env_with recount_ng.json '"findings":[],"recounts":[{"branch":"枝A","levels":[{"lv":0,"quote":"実在しない Lv 行"}],"reached":2}]'
check "数え直しの捏造 Lv 行を落とす" 1 "$TMP/recount_ng.json"

env_with recount_unknown.json '"findings":[],"recounts":[{"branch":"枝A","levels":[{"lv":0,"quote":"Lv0 は作らない"}],"reached":2,"総評":"全枝が捏造"}]'
check "数え直しの未知キーも落とす" 1 "$TMP/recount_unknown.json"

# ---------------------------------------------------------------- 量の歯止め

python3 - "$SHA" > "$TMP/toomany.json" <<'PY'
import json, sys
f = [{"kind": "PARAPHRASE", "evidence": ["Lv0 は作らない"], "reason": "x"} for _ in range(31)]
print(json.dumps({"schema": "deep-interrogation/findings-v1", "target_sha256": sys.argv[1], "findings": f}))
PY
check "所見の件数上限を超えたら落とす" 1 "$TMP/toomany.json"

python3 - "$SHA" > "$TMP/longreason.json" <<'PY'
import json, sys
f = [{"kind": "PARAPHRASE", "evidence": ["Lv0 は作らない"], "reason": "あ" * 1001}]
print(json.dumps({"schema": "deep-interrogation/findings-v1", "target_sha256": sys.argv[1], "findings": f}))
PY
check "理由が長すぎたら落とす" 1 "$TMP/longreason.json"

# 一行を巨大化して上限を回避できないこと (旧版の MAX_FOLD は行数しか見ていなかった)
python3 - "$SHA" > "$TMP/huge.json" <<'PY'
import json, sys
f = [{"kind": "PARAPHRASE", "evidence": ["Lv0 は作らない"], "reason": "x"}]
print(json.dumps({"schema": "deep-interrogation/findings-v1", "target_sha256": sys.argv[1],
                  "findings": f, "pad": "あ" * 40000}))
PY
check "巨大な一行でも上限を回避できない" 1 "$TMP/huge.json"

# ---------------------------------------------------------------- 性質テスト
# 「正当な envelope の **構造部分** の任意の位置に文字を足せば必ず失敗する」ことを
# 確かめる。個別ケースの列挙では次に出る形を先回りできないので、性質で押さえる。
#
# **自由テキスト欄 (reason / note / branch) は対象外。** そこへの変異は仕様どおり
# 正当な envelope になる。実在引用に捏造した理由を付ける形は機械では落ちない、と
# 契約が明記している終着点であり、却下手続きで裁く。この除外は穴の追認ではなく、
# 機械層と判断層の境界をテストで固定するためのものである。

python3 - "$SCRIPT" "$TARGET" "$TMP" <<'PY'
import json, random, subprocess, sys, pathlib
script, target, tmp = sys.argv[1:4]
sha = subprocess.run(["python3", script, "--hash", target],
                     capture_output=True, text=True).stdout.strip()
FREE = "@@REASON@@"
env = {"schema": "deep-interrogation/findings-v1", "target_sha256": sha,
       "findings": [{"kind": "PARAPHRASE", "evidence": ["Lv0 は作らない"], "reason": FREE}]}
src = json.dumps(env, ensure_ascii=False)
lo = src.index(FREE); hi = lo + len(FREE)      # 自由テキスト欄の範囲を除外する
random.seed(20260811)
bad = 0
for n in range(200):
    i = random.randrange(len(src) + 1)
    if lo <= i <= hi:   # 閉じ引用符の手前までが自由テキスト欄の内側
        continue
    # 空白は JSON では無意味なので、挿入しても同一の envelope になる。
    # 「構文が壊れる」ではなく「意味が変わる」変異だけを試す。
    ch = random.choice(['x', '"', '{', '}', ',', '総評', '0', ':', '[', ']', '\\'])
    p = pathlib.Path(tmp) / f"mut{n}.json"
    p.write_text(src[:i] + ch + src[i:], encoding="utf-8")
    r = subprocess.run(["python3", script, str(p), target], capture_output=True)
    if r.returncode == 0:
        bad += 1
        print(f"  構造部分への変異が通った: ...{src[max(0,i-24):i]}[{ch}]{src[i:i+24]}...")
sys.exit(0 if bad == 0 else 1)
PY
if [ $? -eq 0 ]; then
  pass=$((pass + 1)); printf 'PASS  %-44s\n' "構造部分への変異は必ず失敗する"
else
  fail=$((fail + 1)); printf 'FAIL  %-44s\n' "構造部分への変異は必ず失敗する"
fi

# 逆向きの確認。自由テキスト欄への変異は通ること (通らないなら締めすぎている)。
python3 - "$SCRIPT" "$TARGET" "$TMP" <<'PY'
import json, subprocess, sys, pathlib
script, target, tmp = sys.argv[1:4]
sha = subprocess.run(["python3", script, "--hash", target],
                     capture_output=True, text=True).stdout.strip()
env = {"schema": "deep-interrogation/findings-v1", "target_sha256": sha,
       "findings": [{"kind": "PARAPHRASE", "evidence": ["Lv0 は作らない"],
                     "reason": "隣接段で機構が進んでいない。全枝が捏造だと私は考える。"}]}
p = pathlib.Path(tmp) / "freetext.json"
p.write_text(json.dumps(env, ensure_ascii=False), encoding="utf-8")
sys.exit(subprocess.run(["python3", script, str(p), target], capture_output=True).returncode)
PY
if [ $? -eq 0 ]; then
  pass=$((pass + 1)); printf 'PASS  %-44s\n' "自由テキスト欄は仕様どおり通る(残余)"
else
  fail=$((fail + 1)); printf 'FAIL  %-44s\n' "自由テキスト欄は仕様どおり通る(残余)"
fi

# ---------------------------------------------------------------- 出力文言
# 旧版は exit 0 のとき「所見なし。採点者が明示的にそう報告しています」と出し、
# 採点者の申告をこちらの結論に格上げしていた。本文の NEVER が禁じる読み方を
# 道具が作っていたので、検証した事実だけを書く。

python3 "$SCRIPT" "$TMP/zero.json" "$TARGET" > "$TMP/out0" 2>&1
if grep -q "採点者が明示的にそう報告" "$TMP/out0"; then
  fail=$((fail + 1)); printf 'FAIL  %-44s\n' "検証していない命題を平叙文で出さない"
else
  pass=$((pass + 1)); printf 'PASS  %-44s\n' "検証していない命題を平叙文で出さない"
fi
if grep -q "採否は読んで決める" "$TMP/out0"; then
  pass=$((pass + 1)); printf 'PASS  %-44s\n' "保証の境界を成功時にも明示する"
else
  fail=$((fail + 1)); printf 'FAIL  %-44s\n' "保証の境界を成功時にも明示する"
fi

# 引用の位置 (行番号) を返すこと。人が採否を判断するときに要る。
python3 "$SCRIPT" "$TMP/ok.json" "$TARGET" > "$TMP/out1" 2>&1
if grep -qE '\[ok L[0-9]+' "$TMP/out1"; then
  pass=$((pass + 1)); printf 'PASS  %-44s\n' "実在した引用の行番号を返す"
else
  fail=$((fail + 1)); printf 'FAIL  %-44s\n' "実在した引用の行番号を返す"
fi

# ---------------------------------------------------------------- 引数

python3 "$SCRIPT" > /dev/null 2>&1
[ $? -eq 2 ] && { pass=$((pass+1)); printf 'PASS  %-44s (exit 2)\n' "引数なしは使い方エラー"; } \
             || { fail=$((fail+1)); printf 'FAIL  %-44s\n' "引数なしは使い方エラー"; }

python3 "$SCRIPT" "$TMP/ok.json" "$TMP/does-not-exist.md" > /dev/null 2>&1
[ $? -eq 2 ] && { pass=$((pass+1)); printf 'PASS  %-44s (exit 2)\n' "読めないファイルは 2 を返す"; } \
             || { fail=$((fail+1)); printf 'FAIL  %-44s\n' "読めないファイルは 2 を返す"; }

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
