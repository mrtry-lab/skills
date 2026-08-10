#!/usr/bin/env python3
"""採点者の所見に含まれる引用が、検査対象の文書に実在するかを確かめる。

存在しない文言を引いた所見は、読む前に落とせる。捏造への歯止めを注意ではなく
形式で確保するための道具。

使い方:
    python3 verify-citations.py <所見ファイル> <検査対象の文書>

所見ファイルからは、次の形の行を引用として拾う。ラベルの強調 (`**引用**`) は
許容し、引用が複数行にまたがっていても閉じ記号まで継いで拾う。

    - 引用: "<文言>"
    - **引用**: 「<文言>」

終了コード:
    0: すべての引用が実在した。所見が 1 件も無い場合もここに入る
    1: 実在しない引用があった / 所見に引用が付いていない / 形式が読めなかった
    2: 引数エラー / ファイルが読めない
"""

import re
import sys
import unicodedata

# ラベル行。行頭の箇条書き記号と、ラベルを囲む強調記号を許容する。
QUOTE_LINE = re.compile(r"^\s*[-*+]?\s*[*_`]*\s*(?:引用|Quote)\s*[*_`]*\s*[:：]\s*(.*)$")
# 所見の見出し。`### [PARAPHRASE] ...` / `### UNGROUNDED ...` のどちらの書き方も拾う。
FINDING_HEAD = re.compile(r"^\s*#{2,4}\s+\[?(?:PARAPHRASE|UNGROUNDED)\b", re.MULTILINE)

# 採点者が「所見なし」を明示した宣言。これを形式エラーと混同すると、正当な棄権を
# 「読めなかった」として突き返すことになる (実測で誤警報が出た)。
# 行として独立している場合だけ宣言と見なす。文中で「所見なし」に言及しただけの
# 文書まで拾うと、契約違反の出力を成功扱いしてしまう (テストで検出した)。
NO_FINDINGS = re.compile(
    r"^\s*(?:所見\s*(?:は)?\s*(?:なし|ありません|無し)|no findings)\s*[。.]?\s*$"
    r"|^\s*判定\s*[:：][^\n]*?0\s*件[^\n]*?0\s*件[^\n]*$",
    re.I | re.M,
)

OPENERS = {'"': '"', "“": "”", "「": "」"}
# 引用の継ぎ足しはこの行数で打ち切る。閉じ忘れで暴走させないため。
MAX_CONTINUATION = 20


def normalize(s: str) -> str:
    """比較用に正規化する。

    吸収するのは、全角/半角の揺れ (NFKC)、改行を含む空白、markdown の強調・
    コード記号、そして罫線素片 (U+2500-257F) だけ。いずれも描画のための記号で
    内容を持たない。採点者は描画後の文字列を引くので原文の `**` は引用に現れず、
    ツリーを罫線で描くと 1 つの文が `│` をまたいで複数行に割れる。どちらも実測で
    誤検出の原因になった。

    これ以上は緩めない。語句を落としたり時制を変えたりした引用まで通してしまうと、
    実在検証そのものが意味を失う (実測では、時制だけ変えた引用をこの厳しさで
    捕まえられた)。
    """
    s = unicodedata.normalize("NFKC", s)
    # 対になる装飾記号 (**, __, ~~) とコード記号だけを落とす。単独の * や _ は
    # 内容の一部でありうるので残す。全部落とすと `a*b` と `ab` が一致してしまい、
    # 捏造を通す方向に誤る。落としすぎるより、実在する引用を弾いて人に見せるほうが安全。
    s = re.sub(r"\*\*|__|~~|`", "", s)
    s = re.sub(r"[─-╿]", "", s)
    return re.sub(r"\s+", "", s)


def _spans(s: str) -> list[str]:
    """閉じ記号まで揃っている引用をすべて取り出す。"""
    out: list[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in OPENERS:
            j = s.find(OPENERS[ch], i + 1)
            if j == -1:
                break
            span = s[i + 1 : j].strip()
            if span:
                out.append(span)
            i = j + 1
        else:
            i += 1
    return out


def _unterminated(s: str) -> bool:
    """閉じ記号の来ていない引用が残っているか。"""
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in OPENERS:
            j = s.find(OPENERS[ch], i + 1)
            if j == -1:
                return True
            i = j + 1
        else:
            i += 1
    return False


def split_findings(text: str) -> tuple[str, list[tuple[str, str]]]:
    """所見の見出しで本文を区切る。

    総数を比べるだけでは、1 つの所見に引用が 2 本あって別の所見に 0 本、という
    形を見逃す。所見ごとに数える必要がある。

    戻り値は (見出しより前の部分, [(見出し行, その所見の本文), ...])。
    """
    marks = list(FINDING_HEAD.finditer(text))
    if not marks:
        return text, []
    preamble = text[: marks[0].start()]
    blocks: list[tuple[str, str]] = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        chunk = text[m.start() : end]
        head, _, body = chunk.partition("\n")
        blocks.append((head.strip(), body))
    return preamble, blocks


def extract_citations(text: str) -> list[str]:
    """引用を取り出す。複数行にまたがる引用は閉じ記号まで継ぐ。

    本文は隣接する2段を並べて引用させるので、引用が改行を含む形は例外ではなく
    通常である。1 行ずつ見るだけだと、その形が丸ごと落ちる。
    """
    out: list[str] = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = QUOTE_LINE.match(lines[i])
        if not m:
            i += 1
            continue
        buf = m.group(1)
        consumed = 0
        while _unterminated(buf) and i + 1 < len(lines) and consumed < MAX_CONTINUATION:
            i += 1
            consumed += 1
            buf += "\n" + lines[i]
        out.extend(_spans(buf))
        i += 1
    return out


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    findings_path, target_path = argv[1], argv[2]
    try:
        findings = open(findings_path, encoding="utf-8").read()
        target = open(target_path, encoding="utf-8").read()
    except OSError as e:
        print(f"読めません: {e}", file=sys.stderr)
        return 2

    preamble, blocks = split_findings(findings)
    citations = extract_citations(findings)
    n_findings = len(blocks)

    # 引用ゼロには 3 つの意味がある。区別しないと、いちばん危ない 3 番目を
    # 「所見なし」として成功扱いしてしまう。
    if not citations:
        if n_findings:
            print(f"所見が {n_findings} 件ありますが、引用が 1 つもありません。")
            print("引用なしの所見は実在を確かめられないので受け入れないこと。")
            print("採点者に、対象の文言をそのまま引いたうえでの再提出を求める。")
            return 1
        if NO_FINDINGS.search(findings):
            print("所見なし。採点者が明示的にそう報告しています。")
            return 0
        if findings.strip():
            print("所見ファイルに中身がありますが、想定した形式で読めませんでした。")
            print("見出し `### [PARAPHRASE|UNGROUNDED] ...` と `- 引用: \"...\"` の形を")
            print("採点者に指定したうえで、再提出を求める。")
            print("この結果を「所見なし」と読まないこと。")
            return 1
        print("所見なし。ファイルは空です。")
        return 0

    # 所見ごとに数える。総数の比較だけだと、1 つの所見に引用が 2 本あって
    # 別の所見に 0 本、という形が通ってしまう。
    uncited = [head for head, body in blocks if not extract_citations(body)]
    stray = len(extract_citations(preamble)) if blocks else 0

    haystack = normalize(target)
    missing = [c for c in citations if normalize(c) not in haystack]

    for c in citations:
        mark = "NG" if c in missing else "ok"
        head = c.replace("\n", " ")
        head = head if len(head) <= 60 else head[:60] + "…"
        print(f"[{mark}] {head}")

    print(f"\n{len(citations) - len(missing)}/{len(citations)} 件が実在")
    if n_findings:
        print(f"所見 {n_findings} 件 / 引用 {len(citations)} 件")

    failed = False
    if missing:
        print(f"\n実在しない引用が {len(missing)} 件あります。")
        print("その所見は捨てるか、採点者に引用のやり直しを求めること。")
        failed = True
    if uncited:
        print(f"\n引用の付いていない所見が {len(uncited)} 件あります。")
        for head in uncited:
            print(f"  - {head}")
        print("引用なしの所見は実在を確かめられないので受け入れないこと。")
        failed = True
    if stray:
        print(f"\n所見の見出しの外に引用が {stray} 件あります。")
        print("どの所見の根拠か分からないので、所見の中に入れ直させること。")
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
