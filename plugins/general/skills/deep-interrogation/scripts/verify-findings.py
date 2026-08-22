#!/usr/bin/env python3
"""採点者が返した所見 (findings-v1) を検査する。

**このスクリプトが確かめること**

1. 返答が `findings-v1` の envelope 1 個だけで構成されている (前後に散文が無い)
2. 採点者が見た対象文書が、いま検査している対象文書と同じである (sha256)
3. 各所見の `evidence` が、対象文書の **連続した一箇所** に逐語で実在する
4. 引用が場所を指せる重みを持っている (短すぎ / 頻出しすぎでない)

**確かめないこと**

引用が `reason` を支えているか。所見が正しいか。検査が網羅的か。採点者が全文を
読んだか。**exit 0 は「引用が実在した」であって「所見が正しい」ではない。**
採否は読んで決める。

なぜ JSON なのか。前の版は markdown の行を「安全な行種」に分類していたが、
見出し・理由・判定という自由テキスト欄を持つ限り、引用の付かない断定は
塞いだ欄の隣へ移るだけだった (13 巡で 11 経路)。破られた欄はすべて
**行頭からの前方一致**で書かれ、行末に未検査領域を残していた。JSON なら
不服従が構文エラーとして決定的に落ちる。

使い方:
    python3 verify-findings.py <所見ファイル> <検査対象の文書>
    python3 verify-findings.py --hash <検査対象の文書>   # 採点者に渡す sha256

終了コード:
    0: envelope が整合し、すべての引用が実在した (所見 0 件もここに入る)
    1: 契約違反 / 引用が実在しない / ハッシュ不一致
    2: 引数エラー / ファイルが読めない
"""

import hashlib
import json
import re
import sys
import unicodedata

SCHEMA = "deep-interrogation/findings-v1"
KINDS = {"PARAPHRASE", "UNGROUNDED"}

# 上限。1 つの実在引用に未検証テキストを無制限に載せられないようにする。
# **これは量の歯止めであって、内容の検査ではない。**
LIMIT_BYTES = 64 * 1024
LIMIT_FINDINGS = 30
LIMIT_EVIDENCE = 8
LIMIT_QUOTE = 500
LIMIT_REASON = 1000
LIMIT_NOTE = 500
LIMIT_RECOUNTS = 20
LIMIT_LEVELS = 15

# 引用が場所を指せる最小の重み。**劣化端しか落とせない。**
# 実測: 「限る」は 2 文字で 2 回、「掘れない」は 4 文字で 2 回。頻度では区別できず、
# 長さの境目もこの 2 例に合わせただけである。回数の上限は短い引用にだけ掛ける
# ——長い文言が何度も出てくること自体が、言い換えの所見の証拠だからである。
MIN_QUOTE_LEN = 4
MAX_QUOTE_HITS = 3
HITS_EXEMPT_LEN = 12

# 描画のための記号。内容を持たないので照合前に落とす。
# **落とすのはここまで。** 語句の入れ替えや時制の書き換えまで吸収すると、
# 実在検証そのものが意味を失う (実測では、時制だけ変えた引用をこの厳しさで捕まえた)。
DROP = re.compile(r"\*\*|__|~~|`")
BOX = re.compile(r"[─-╿]")
# 空行。引用がこれをまたいでいたら、連続した一箇所を指していない。
BLANK = re.compile(r"\n[ \t]*\n")
# 返答を囲うコードフェンス。1 個だけ剥がす。
FENCE = re.compile(r"\A\s*```[A-Za-z0-9_-]*\s*\n(.*?)\n\s*```\s*\Z", re.S)


class Violation(Exception):
    """契約違反。直し方を採点者に返せる形で持つ。"""

    def __init__(self, message: str, howto: str = ""):
        super().__init__(message)
        self.howto = howto


def target_hash(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def build_index(target: str) -> tuple[str, list[int], str]:
    """照合用の文字列と、その位置から原文位置への対応を作る。

    **位置の対応を残すのが要点。** 対応を捨てて文書全体から空白を消すと、
    別段落の断片どうしが隣り合い、継ぎ接ぎした引用が「実在」になる
    (実測でこの false pass を出した)。
    """
    s = unicodedata.normalize("NFKC", target)
    s = DROP.sub(lambda m: " " * len(m.group()), s)  # 長さを保って落とす
    s = BOX.sub(" ", s)
    flat, idx = [], []
    for i, ch in enumerate(s):
        if not ch.isspace():
            flat.append(ch)
            idx.append(i)
    return "".join(flat), idx, s


def norm(q: str) -> str:
    q = unicodedata.normalize("NFKC", q)
    q = DROP.sub("", q)
    q = BOX.sub("", q)
    return re.sub(r"\s+", "", q)


def locate(quote: str, hay: str, idx: list[int], spaced: str, raw: str):
    """引用が対象の連続した一箇所を指すなら (開始行, 終了行) を返す。

    空行をまたぐ一致は採らない。段落 A の末尾と段落 B の先頭をつないだ引用は、
    正規化すると連続して見えるが、原文では連続していない。
    """
    k = norm(quote)
    if not k:
        return None
    start = 0
    while True:
        p = hay.find(k, start)
        if p < 0:
            return None
        a, b = idx[p], idx[p + len(k) - 1] + 1
        if not BLANK.search(spaced[a:b]):
            return raw.count("\n", 0, a) + 1, raw.count("\n", 0, b) + 1
        start = p + 1


def _fields(obj, name, required: dict, optional: dict):
    """未知キーを拒否し、型を確かめる。**未知キーを黙って無視しない** ——
    綴り違いのキーに載った内容が、検査されないまま報告に残る。"""
    if not isinstance(obj, dict):
        raise Violation(f"{name} はオブジェクトである必要があります。")
    known = set(required) | set(optional)
    unknown = sorted(set(obj) - known)
    if unknown:
        raise Violation(
            f"{name} に未知のキーがあります: {', '.join(unknown)}",
            f"使えるキーは {', '.join(sorted(known))} だけです。",
        )
    for key, typ in required.items():
        if key not in obj:
            raise Violation(f"{name} に {key} がありません。")
        if not isinstance(obj[key], typ):
            raise Violation(f"{name}.{key} の型が違います。")
    for key, typ in optional.items():
        if key in obj and not isinstance(obj[key], typ):
            raise Violation(f"{name}.{key} の型が違います。")


def parse(text: str) -> dict:
    """返答から envelope を取り出す。散文の混入も 2 個目の JSON も通さない。"""
    if not text.strip():
        raise Violation(
            "所見ファイルが空です。",
            "**空を「所見なし」と読まない。** 書き出しに失敗したか、応答が"
            "途中で切れた可能性がある。所見なしなら findings: [] を持つ"
            "envelope を提出させる。",
        )
    m = FENCE.match(text)
    body = m.group(1) if m else text
    try:
        obj = json.loads(body)
    except json.JSONDecodeError as e:
        raise Violation(
            f"JSON として読めません ({e.lineno} 行目): {e.msg}",
            "返答は envelope 1 個だけにさせる。前置き・あとがき・2 個目の JSON は"
            "すべて違反。コードフェンスで囲うのは 1 重まで可。",
        )
    _fields(
        obj,
        "envelope",
        {"schema": str, "target_sha256": str, "findings": list},
        {"recounts": list},
    )
    if obj["schema"] != SCHEMA:
        raise Violation(f"schema が {SCHEMA} ではありません: {obj['schema']!r}")
    if len(obj["findings"]) > LIMIT_FINDINGS:
        raise Violation(f"所見が {LIMIT_FINDINGS} 件を超えています。")
    if len(obj.get("recounts", [])) > LIMIT_RECOUNTS:
        raise Violation(f"数え直しが {LIMIT_RECOUNTS} 件を超えています。")

    for i, f in enumerate(obj["findings"]):
        at = f"findings[{i}]"
        _fields(f, at, {"kind": str, "evidence": list, "reason": str}, {})
        if f["kind"] not in KINDS:
            raise Violation(f"{at}.kind が {'/'.join(sorted(KINDS))} ではありません。")
        if not 1 <= len(f["evidence"]) <= LIMIT_EVIDENCE:
            raise Violation(
                f"{at}.evidence は 1〜{LIMIT_EVIDENCE} 件です。",
                "引用の無い所見は実在を確かめられないので受け入れない。",
            )
        for q in f["evidence"]:
            if not isinstance(q, str):
                raise Violation(f"{at}.evidence の要素は文字列です。")
            if not 0 < len(q) <= LIMIT_QUOTE:
                raise Violation(f"{at}.evidence の引用が長すぎるか空です。")
        if not 0 < len(f["reason"]) <= LIMIT_REASON:
            raise Violation(f"{at}.reason が長すぎるか空です。")

    for i, r in enumerate(obj.get("recounts", [])):
        at = f"recounts[{i}]"
        _fields(r, at, {"branch": str, "levels": list, "reached": int}, {"note": str})
        if not 1 <= len(r["levels"]) <= LIMIT_LEVELS:
            raise Violation(f"{at}.levels は 1〜{LIMIT_LEVELS} 件です。")
        for lv in r["levels"]:
            _fields(lv, f"{at}.levels[]", {"lv": int, "quote": str}, {})
            if not 0 < len(lv["quote"]) <= LIMIT_QUOTE:
                raise Violation(f"{at}.levels[].quote が長すぎるか空です。")
        if len(r.get("note", "")) > LIMIT_NOTE:
            raise Violation(f"{at}.note が長すぎます。")
    return obj


def main(argv: list[str]) -> int:
    if len(argv) == 3 and argv[1] == "--hash":
        try:
            print(target_hash(open(argv[2], "rb").read()))
        except OSError as e:
            print(f"読めません: {e}", file=sys.stderr)
            return 2
        return 0
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        text = open(argv[1], encoding="utf-8").read()
        raw_bytes = open(argv[2], "rb").read()
        raw = raw_bytes.decode("utf-8")
    except OSError as e:
        print(f"読めません: {e}", file=sys.stderr)
        return 2

    if len(text.encode("utf-8")) > LIMIT_BYTES:
        print(f"所見ファイルが {LIMIT_BYTES} バイトを超えています。")
        return 1
    try:
        env = parse(text)
    except Violation as e:
        print(f"契約違反: {e}")
        if e.howto:
            print(e.howto)
        return 1

    want = target_hash(raw_bytes)
    if env["target_sha256"] != want:
        print("採点者が見た文書と、いま検査している文書が違います。")
        print(f"  申告: {env['target_sha256'][:16]}…")
        print(f"  実際: {want[:16]}…")
        print("改稿後に古い所見を再利用していないか、別の文書を渡していないか確かめる。")
        return 1

    hay, idx, spaced = build_index(raw)
    missing, weak, ok = [], [], []
    for i, f in enumerate(env["findings"]):
        for q in f["evidence"]:
            hit = locate(q, hay, idx, spaced, raw)
            if hit is None:
                missing.append((f"findings[{i}]", q))
                continue
            k = norm(q)
            if len(k) < MIN_QUOTE_LEN or (
                len(k) < HITS_EXEMPT_LEN and hay.count(k) > MAX_QUOTE_HITS
            ):
                weak.append((f"findings[{i}]", q))
                continue
            ok.append((f"findings[{i}]", q, hit))
    for i, r in enumerate(env.get("recounts", [])):
        for lv in r["levels"]:
            hit = locate(lv["quote"], hay, idx, spaced, raw)
            if hit is None:
                missing.append((f"recounts[{i}].lv{lv['lv']}", lv["quote"]))
            else:
                ok.append((f"recounts[{i}].lv{lv['lv']}", lv["quote"], hit))

    for where, q, (a, b) in ok:
        line = f"L{a}" if a == b else f"L{a}-{b}"
        head = q.replace("\n", " ")
        print(f"[ok {line}] {where}: {head if len(head) <= 50 else head[:50] + '…'}")

    total = len(ok) + len(missing) + len(weak)
    n = len(env["findings"])
    # **検証した事実だけを書く。** 前の版は「所見なし。採点者が明示的にそう
    # 報告しています」と出していたが、これは採点者の申告をこちらの結論に
    # 格上げする文で、本文の NEVER が禁じている読み方を道具が作っていた。
    print(f"\n構文整合。所見 {n} 件 / 引用 {len(ok)}/{total} 件が実在。")
    if env.get("recounts"):
        print(f"数え直し {len(env['recounts'])} 枝。到達レベルの当否は検査していません。")
    print("**引用が所見を支えているかは検査していません。採否は読んで決める。**")

    failed = False
    if missing:
        print(f"\n実在しない引用が {len(missing)} 件あります。")
        for where, q in missing:
            print(f"  - {where}: {q[:40]}")
        print("対象の連続した一箇所に逐語で無い引用です。空行をまたいでいないかも見る。")
        print("その所見は捨てるか、採点者に引用のやり直しを求めること。")
        failed = True
    if weak:
        print(f"\n場所を指せない引用が {len(weak)} 件あります。")
        for where, q in weak:
            print(f"  - {where}: {q[:40]}")
        print("短すぎる / 何度も出てくる語句は、ほぼ必ず実在するので検査になりません。")
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
