#!/usr/bin/env python3
"""レビュアーが返した所見 (review-findings-v1) と監督の裁定 (review-verdict-v1) を検査する。

**このスクリプトが確かめること**

1. 返答が envelope 1 個だけで構成されている (前後に散文が無い)
2. レビュアーが見た対象が、いま検査している対象と同じである (sha256)
3. 各所見の `evidence` が、対象の **連続した行** に実在する
4. 引用が場所を指せる重みを持っている (短すぎ / 頻出しすぎでない)
5. `kind` ごとの必須フィールドが揃っている (BROKEN は repro、他は evidence)
6. 裁定が所見の実在する index だけを指し、`converged` が accepted/escalate と整合する

**確かめないこと**

引用が `reason` を支えているか。所見が正しいか。レビューが網羅的か。
`repro.command` が実際に落ちるか (**これは主エージェントが再実行して確かめる**。
`--list-repro` がそのコマンドを列挙する)。
**exit 0 は「引用が実在した」であって「所見が正しい」ではない。** 採否は裁定で決める。

**なぜ行単位で照合するのか**

派生元 (general:deep-interrogation の同名スクリプト) は散文が対象で、空白を
すべて落としてから連続部分文字列を探していた。コード差分でそれをやると、
インデントと改行が消えた結果、**別々の箇所の断片が隣り合って「実在」になる**。
コードは同じ字面が何度も出るので、この false pass が散文より起きやすい。
そこで行を単位にし、複数行の引用には **連続する行** であることを要求する。

使い方:
    verify-findings.py --hash <対象>                  レビュアーに渡す sha256
    verify-findings.py <所見ファイル> <対象>            所見の契約と引用の実在
    verify-findings.py --list-repro <所見ファイル>      BROKEN の再現コマンドを列挙
    verify-findings.py --verdict <裁定> <対象> <role>=<所見> ...   裁定の整合

終了コード:
    0: 契約が整合し、すべての引用が実在した (所見 0 件もここに入る)
    1: 契約違反 / 引用が実在しない / ハッシュ不一致 / 裁定の不整合
    2: 引数エラー / ファイルが読めない
"""

import hashlib
import json
import os
import re
import sys
import unicodedata

SCHEMA = "workflow/review-findings-v1"
VERDICT_SCHEMA = "workflow/review-verdict-v1"
KINDS = {"BROKEN", "INCORRECT", "SPEC_DEVIATION", "INCONSISTENT"}
# BROKEN だけは実行結果が根拠なので、差分からの引用を課せない。
KINDS_NEED_EVIDENCE = KINDS - {"BROKEN"}
ROLES = {"static", "grounding", "execution"}

# 上限。1 つの実在引用に未検証テキストを無制限に載せられないようにする。
# **これは量の歯止めであって、内容の検査ではない。**
LIMIT_BYTES = 128 * 1024
LIMIT_FINDINGS = 20
LIMIT_EVIDENCE = 8
LIMIT_QUOTE = 500
# 切り詰めた引用に付ける印。**照合は切り詰めた前半に対して行う**ので、この印が
# 付いていても実在検証は緩まない。裁定側は「元の引用が長かった」ことをここで知る
TRUNCATED_MARK = "…[切り詰め]"
LIMIT_REASON = 1000
LIMIT_OUTPUT = 4000
# 再現コマンドは **一時 repo のセットアップから含めた 1 行** を求めるので、
# 500 字では足りない (実測: review 002 で正当な repro が上限で弾かれた)。
LIMIT_COMMAND = 2000

# 引用が場所を指せる最小の重み。**劣化端しか落とせない。**
# 散文より高くしてある。コードは `}` や `return` のような短い行が何度も出るため、
# 散文と同じ 4 文字では「実在するが場所を指せない」引用が大量に通ってしまう。
MIN_QUOTE_LEN = 8
# **一致箇所の上限。** locate は最初の一致しか返さないので、何箇所にも一致する
# 引用は「どこを指しているか」が決まらず、報告される行番号が誤解を招く。
# 実測 (review 004): 3 箇所に一致する 2 行引用が [ok L2-3] と報告され、
# レビュアーが指したつもりの箇所とは別の行番号が出た。**3 では指せていない。**
MAX_QUOTE_HITS = 2
HITS_EXEMPT_LEN = 40

# 返答を囲うコードフェンス。1 個だけ剥がす。
FENCE = re.compile(r"\A\s*```[A-Za-z0-9_-]*\s*\n(.*?)\n\s*```\s*\Z", re.S)


class Violation(Exception):
    """契約違反。直し方をレビュアーに返せる形で持つ。exit 1 になる。"""

    def __init__(self, message: str, howto: str = ""):
        super().__init__(message)
        self.howto = howto


class ReadError(Exception):
    """入力そのものが読めない。**契約違反 (exit 1) とは区別する** —— レビュアーの
    書き方の問題ではなく、こちらの渡し方の問題だから。exit 2 になる。"""


def read_text(path: str, limit: int | None = None) -> str:
    """テキストを読む。

    **上限は復号の前に見る。** 全量を読んでから判定すると、上限を超えた入力で
    先にメモリと時間を使ってしまう。
    **`UnicodeDecodeError` は `OSError` ではない** ので明示的に捕まえる。
    捕まえないと traceback で落ち、契約違反と区別できなくなる。
    """
    try:
        if limit is not None and os.path.getsize(path) > limit:
            raise Violation(f"ファイルが {limit} バイトを超えています: {path}")
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except OSError as e:
        raise ReadError(f"読めません: {e}")
    except UnicodeDecodeError as e:
        raise ReadError(f"UTF-8 として読めません: {path} ({e})")


def read_bytes(path: str) -> bytes:
    try:
        with open(path, "rb") as fh:
            return fh.read()
    except OSError as e:
        raise ReadError(f"読めません: {e}")


def is_int(v) -> bool:
    """整数か。**`bool` を除く。**

    Python では `isinstance(True, int)` が真なので、素の `isinstance` だと
    JSON の `true` が整数として通る。JSON Schema の `type: integer` は
    boolean を拒否するので、そのままだと schema と実装が食い違う。
    """
    return isinstance(v, int) and not isinstance(v, bool)


def target_hash(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def canon(line: str) -> str:
    """照合用の行表現。

    **ここが認める違いは 2 つだけである。**

    1. unified diff の行頭マーカー (`+` / `-` / ` `) の有無。レビュアーが
       マーカー込みで引くか外して引くかは揺れるので、両者を同じ表現に寄せる
    2. 行頭・行末の空白と、行内の連続する空白／タブの畳み込み

    **それ以外は一字の違いも許さない。** かつて NFKC 正規化と markdown 記号の
    削除をしていたが、どちらも **字義を書き換えて偽の逐語引用を通した**。
    実測 (review 004): 対象が `width * 12` のとき引用 `width * 1²` が NFKC で
    `12` に畳まれて「実在」になり、「12 を掛けている」を「2 乗している」と
    見せられた。`**` の削除も `a ** b` を `a b` に化けさせた。
    互換文字を畳まない NFC に替え、記号の削除はやめてある。
    """
    s = unicodedata.normalize("NFC", line).strip()
    if s[:1] in ("+", "-"):
        s = s[1:].strip()
    return re.sub(r"[ \t]+", " ", s)


def build_lines(target: str) -> tuple[list[str], list[int]]:
    """対象の照合用行と、その原文行番号 (1 始まり) を返す。

    **空行も落とさずに載せる。** 落とすと原文で離れた行が隣接し、
    **空行をまたいだ継ぎ接ぎ引用が「連続した行」として通る**
    (実測 review 004: 空行を挟む 2 行を空行なしで繋いだ引用が `[ok L1-3]` になった)。
    """
    lines, nums = [], []
    for i, line in enumerate(target.split("\n"), 1):
        lines.append(canon(line))
        nums.append(i)
    return lines, nums


def split_quote(quote: str) -> list[str]:
    """引用を照合用の行に割る。

    **先頭と末尾の空行だけを剥がし、中間の空行は要素として残す。** 中間を
    落とすと、対象の空行を飛ばした継ぎ接ぎが通ってしまう。
    """
    q = [canon(x) for x in quote.split("\n")]
    while q and not q[0]:
        q.pop(0)
    while q and not q[-1]:
        q.pop()
    return q


def _match_at(i: int, q: list[str], lines: list[str], nums: list[int]) -> bool:
    """位置 i から引用 q が一致するか。

    行番号の連続も確かめる。**これは二重の防御であり、`build_lines` が
    全行を載せている限り発動しない** (`nums` が常に 1,2,3,… になるため)。
    テストで検出できないことは承知のうえで残してある —— `build_lines` が
    また空行を落とすようになったときの最後の防波堤だからである。
    **この条件を消しても回帰テストは通る。** 消すなら `build_lines` の
    「空行も落とさずに載せる」と対で扱うこと。
    """
    n = len(q)
    if n == 1:
        return q[0] in lines[i]
    if nums[i + n - 1] - nums[i] != n - 1:
        return False
    if not lines[i].endswith(q[0]) and q[0] not in lines[i]:
        return False
    if not all(lines[i + k] == q[k] for k in range(1, n - 1)):
        return False
    return lines[i + n - 1].startswith(q[-1]) or q[-1] in lines[i + n - 1]


def locate(quote: str, lines: list[str], nums: list[int]):
    """引用が対象の連続した行に実在するなら (開始行, 終了行) を返す。

    1 行の引用は行内の部分一致を許す (行の一部だけ引きたいことがある)。
    複数行の引用は **連続する行** であることを要求し、中間行は完全一致、
    先頭行と末尾行だけ部分一致を許す。行をまたいだ継ぎ接ぎはここで落ちる。
    """
    q = split_quote(quote)
    if not q:
        return None
    n = len(q)
    for i in range(len(lines) - n + 1):
        if _match_at(i, q, lines, nums):
            return nums[i], nums[i + n - 1]
    return None


def count_matches(quote: str, lines: list[str], nums: list[int]) -> int:
    """引用が対象の何箇所に一致するかを数える。

    **1 行の引用は行内の複数出現も数える。** 同じ行に 4 回出てくる語句は、
    「1 行に一致した」ではなく「4 箇所に一致した」である。
    """
    q = split_quote(quote)
    if not q:
        return 0
    n = len(q)
    if n == 1:
        return sum(ln.count(q[0]) for ln in lines)
    return sum(1 for i in range(len(lines) - n + 1) if _match_at(i, q, lines, nums))


def weight_ok(quote: str, lines: list[str], nums: list[int]) -> bool:
    """引用が場所を指せるだけの重みを持つか。**劣化端を切るだけ。**

    **行数によらず一致箇所数で判定する。** かつては単一行かつ 40 字未満の
    引用にしか頻出検査を掛けていなかったため、**短い行を 2 本繋ぐだけで
    検査が丸ごと免除された** (実測 review 004: 対象中 3 箇所にある `done\ndone`
    が `[ok L2-3]` として通った)。長さによる免除は、一致箇所が 1 つに
    定まっているときだけに限る。
    """
    q = split_quote(quote)
    joined = "".join(q)
    if len(joined) < MIN_QUOTE_LEN:
        return False
    hits = count_matches(quote, lines, nums)
    if hits <= 1:
        return True
    if len(joined) >= HITS_EXEMPT_LEN:
        # 長い引用でも、何箇所にも一致するなら場所を指せていない。
        return hits <= MAX_QUOTE_HITS
    return hits <= MAX_QUOTE_HITS


def _typed(v, typ) -> bool:
    """型検査。**`int` を要求したら `bool` は通さない**（`is_int` の理由と同じ）。"""
    if typ is int:
        return is_int(v)
    return isinstance(v, typ)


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
        if not _typed(obj[key], typ):
            raise Violation(f"{name}.{key} の型が違います。")
    for key, typ in optional.items():
        if key in obj and obj[key] is not None and not _typed(obj[key], typ):
            raise Violation(f"{name}.{key} の型が違います。")


def load_envelope(text: str) -> dict:
    """返答から envelope を取り出す。散文の混入も 2 個目の JSON も通さない。"""
    if not text.strip():
        raise Violation(
            "ファイルが空です。",
            "**空を「所見なし」と読まない。** 書き出しに失敗したか、応答が"
            "途中で切れた可能性がある。所見なしなら findings: [] を持つ"
            "envelope を提出させる。",
        )
    m = FENCE.match(text)
    body = m.group(1) if m else text
    try:
        return json.loads(body)
    except json.JSONDecodeError as e:
        raise Violation(
            f"JSON として読めません ({e.lineno} 行目): {e.msg}",
            "返答は envelope 1 個だけにさせる。前置き・あとがき・2 個目の JSON は"
            "すべて違反。コードフェンスで囲うのは 1 重まで可。",
        )
    except RecursionError:
        # **`RecursionError` は `JSONDecodeError` ではない。** 深くネストした
        # JSON で `json.loads` が投げるので、捕まえないと traceback で落ちる。
        raise Violation(
            "JSON のネストが深すぎます。",
            "所見はこの契約が定める形だけで表せる。深い入れ子は契約の外である。",
        )


def parse_findings(text: str) -> dict:
    obj = load_envelope(text)
    _fields(obj, "envelope", {"schema": str, "target_sha256": str, "findings": list}, {})
    if obj["schema"] != SCHEMA:
        raise Violation(f"schema が {SCHEMA} ではありません: {obj['schema']!r}")
    if len(obj["findings"]) > LIMIT_FINDINGS:
        raise Violation(f"所見が {LIMIT_FINDINGS} 件を超えています。")

    for i, f in enumerate(obj["findings"]):
        at = f"findings[{i}]"
        # **`repro` は required。** JSON Schema も required に入れているので、
        # ここで optional にすると schema が拒否する形を実装が通してしまう。
        # 値は dict か None のみ。
        if "repro" not in f:
            raise Violation(
                f"{at} に repro がありません。",
                "BROKEN 以外でも repro キー自体は必要です (値は null)。",
            )
        _fields(f, at, {"kind": str, "evidence": list, "reason": str}, {"repro": dict})
        if f["kind"] not in KINDS:
            raise Violation(f"{at}.kind が {'/'.join(sorted(KINDS))} ではありません。")
        if len(f["evidence"]) > LIMIT_EVIDENCE:
            raise Violation(f"{at}.evidence は {LIMIT_EVIDENCE} 件までです。")
        if f["kind"] in KINDS_NEED_EVIDENCE and not f["evidence"]:
            raise Violation(
                f"{at}.evidence が空です ({f['kind']} には 1 件以上必要)。",
                "引用の無い所見は実在を確かめられないので受け入れない。",
            )
        for i, q in enumerate(f["evidence"]):
            if not isinstance(q, str):
                raise Violation(f"{at}.evidence の要素は文字列です。")
            if not q:
                raise Violation(f"{at}.evidence の引用が空です。")
            if len(q) > LIMIT_QUOTE:
                # **長すぎる引用は捏造ではない。** 落とすと所見ごと失われ、実測では
                # 中身が有効で再現もした所見が消えかけた（同じ体が 2 回続けて超過し、
                # 呼び出し元が手で 1 件削って通すという契約外の操作をした）。
                # ここで機械的に切り詰め、切り詰めたことを本文に残す。**照合は
                # 切り詰めた前半に対して行う** ので、実在検証は緩まない。
                f["evidence"][i] = q[:LIMIT_QUOTE - len(TRUNCATED_MARK)] + TRUNCATED_MARK
        if not 0 < len(f["reason"]) <= LIMIT_REASON:
            raise Violation(f"{at}.reason が長すぎるか空です。")

        repro = f.get("repro")
        if f["kind"] == "BROKEN":
            if not repro:
                raise Violation(
                    f"{at} は BROKEN なのに repro がありません。",
                    "**実際に走らせたコマンドと exit code と出力**を書かせる。"
                    "予想したコマンドは repro ではない。",
                )
            _fields(
                repro,
                f"{at}.repro",
                {"command": str, "exit_code": int, "output": str},
                {},
            )
            if not 0 < len(repro["command"]) <= LIMIT_COMMAND:
                raise Violation(f"{at}.repro.command が長すぎるか空です。")
            if len(repro["output"]) > LIMIT_OUTPUT:
                raise Violation(f"{at}.repro.output が長すぎます。")
            if repro["exit_code"] == 0:
                raise Violation(
                    f"{at}.repro.exit_code が 0 です。",
                    "成功したコマンドは BROKEN の根拠になりません。",
                )
        elif repro is not None:
            # **`elif repro:` と書かない。** 空 dict は偽値なので素通りする。
            raise Violation(
                f"{at} は {f['kind']} なのに repro が null ではありません。",
                "repro を持てるのは BROKEN だけです。他の kind では null にする"
                "（空オブジェクト {} も不可）。",
            )
    return obj


def parse_verdict(text: str) -> dict:
    obj = load_envelope(text)
    _fields(
        obj,
        "envelope",
        {
            "schema": str,
            "round": int,
            "target_sha256": str,
            "acceptance_sha256": str,
            "acceptance_passed": bool,
            "converged": bool,
            "accepted": list,
            "rejected": list,
            "escalate": list,
        },
        {},
    )
    if obj["schema"] != VERDICT_SCHEMA:
        raise Violation(f"schema が {VERDICT_SCHEMA} ではありません: {obj['schema']!r}")
    if obj["round"] < 1:
        raise Violation("round は 1 以上です。")
    shapes = {
        "accepted": {"reviewer": str, "index": int, "instruction": str, "must_verify": str},
        "rejected": {"reviewer": str, "index": int, "reason": str},
        "escalate": {"reviewer": str, "index": int, "reason": str},
    }
    for key, required in shapes.items():
        for i, item in enumerate(obj[key]):
            at = f"{key}[{i}]"
            _fields(item, at, required, {})
            if item["reviewer"] not in ROLES:
                raise Violation(f"{at}.reviewer が {'/'.join(sorted(ROLES))} ではありません。")
            if item["index"] < 0:
                raise Violation(f"{at}.index が負です。")
            for field in required:
                if isinstance(item[field], str) and not item[field].strip():
                    raise Violation(f"{at}.{field} が空です。")
    return obj


def check_findings(path: str, target_path: str) -> int:
    # **上限は読み込みの前に見る。** read_text が getsize で判定する。
    text = read_text(path, LIMIT_BYTES)
    raw_bytes = read_bytes(target_path)
    try:
        raw = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as e:
        raise ReadError(f"対象が UTF-8 として読めません: {target_path} ({e})")

    env = parse_findings(text)

    want = target_hash(raw_bytes)
    if env["target_sha256"] != want:
        print("レビュアーが見た対象と、いま検査している対象が違います。")
        print(f"  申告: {env['target_sha256'][:16]}…")
        print(f"  実際: {want[:16]}…")
        print("前の巡の所見を再利用していないか、別の差分を渡していないか確かめる。")
        return 1

    lines, nums = build_lines(raw)
    missing, weak, ok = [], [], []
    for i, f in enumerate(env["findings"]):
        for q in f["evidence"]:
            # **切り詰めた引用は、切り詰めた前半で照合する。** 印まで含めて照合すると
            # 必ず落ちるので外す。前半は原文のままなので、実在検証は緩まない
            q = q[:-len(TRUNCATED_MARK)] if q.endswith(TRUNCATED_MARK) else q
            hit = locate(q, lines, nums)
            if hit is None:
                missing.append((f"findings[{i}]", q))
            elif not weight_ok(q, lines, nums):
                weak.append((f"findings[{i}]", q))
            else:
                ok.append((f"findings[{i}]", q, hit))

    for where, q, (a, b) in ok:
        loc = f"L{a}" if a == b else f"L{a}-{b}"
        head = q.replace("\n", " ⏎ ")
        print(f"[ok {loc}] {where}: {head if len(head) <= 50 else head[:50] + '…'}")

    n = len(env["findings"])
    broken = sum(1 for f in env["findings"] if f["kind"] == "BROKEN")
    total = len(ok) + len(missing) + len(weak)
    # **検証した事実だけを書く。** 「所見なし」を結論として格上げしない。
    print(f"\n構文整合。所見 {n} 件 / 引用 {len(ok)}/{total} 件が実在。")
    if broken:
        print(f"BROKEN {broken} 件。**再現は検査していません** — --list-repro で取り出して再実行する。")
    print("**引用が所見を支えているかは検査していません。採否は裁定で決める。**")

    failed = False
    if missing:
        print(f"\n実在しない引用が {len(missing)} 件あります。")
        for where, q in missing:
            print(f"  - {where}: {q[:40]}")
        print("対象の連続した行に無い引用です。行をまたいで継ぎ接ぎしていないかも見る。")
        print("その所見は捨てるか、レビュアーに引用のやり直しを求めること。")
        failed = True
    if weak:
        print(f"\n場所を指せない引用が {len(weak)} 件あります。")
        for where, q in weak:
            print(f"  - {where}: {q[:40]}")
        print("短すぎる / 何度も出てくる行は、ほぼ必ず実在するので検査になりません。")
        print("識別子 1 個ではなく、それを含む行ごと引かせること。")
        failed = True
    return 1 if failed else 0


def list_repro(path: str) -> int:
    env = parse_findings(read_text(path, LIMIT_BYTES))
    rows = [(i, f["repro"]) for i, f in enumerate(env["findings"]) if f["kind"] == "BROKEN"]
    if not rows:
        print("BROKEN の所見はありません。")
        return 0
    print(f"BROKEN {len(rows)} 件。**再実行して exit code が一致するか確かめる。**")
    print("再現しなかった所見は裁定に回さず落とす。\n")
    for i, r in rows:
        print(f"findings[{i}]  expect exit {r['exit_code']}")
        print(f"  {r['command']}")
    return 0


def check_verdict(verdict_path: str, target_path: str, pairs: list[str]) -> int:
    verdict = parse_verdict(read_text(verdict_path, LIMIT_BYTES))
    raw_bytes = read_bytes(target_path)

    counts = {}
    for pair in pairs:
        if "=" not in pair:
            print(f"role=path の形式ではありません: {pair}", file=sys.stderr)
            return 2
        role, path = pair.split("=", 1)
        if role not in ROLES:
            print(f"未知の role です: {role} ({'/'.join(sorted(ROLES))})", file=sys.stderr)
            return 2
        try:
            counts[role] = len(parse_findings(read_text(path, LIMIT_BYTES))["findings"])
        except Violation as e:
            raise Violation(f"{role} の所見が契約違反です: {e}", e.howto)

    failed = False
    want = target_hash(raw_bytes)
    if verdict["target_sha256"] != want:
        print("監督が見た対象と、いま検査している対象が違います。")
        print(f"  申告: {verdict['target_sha256'][:16]}…  実際: {want[:16]}…")
        failed = True

    seen = {}
    for key in ("accepted", "rejected", "escalate"):
        for i, item in enumerate(verdict[key]):
            ref = (item["reviewer"], item["index"])
            if item["reviewer"] not in counts:
                print(f"{key}[{i}] が渡されていない reviewer を指しています: {item['reviewer']}")
                failed = True
            elif item["index"] >= counts[item["reviewer"]]:
                print(
                    f"{key}[{i}] が存在しない所見を指しています: "
                    f"{item['reviewer']}[{item['index']}] (所見は {counts[item['reviewer']]} 件)"
                )
                failed = True
            if ref in seen:
                print(f"{key}[{i}] が {seen[ref]} と同じ所見を指しています: {ref[0]}[{ref[1]}]")
                failed = True
            else:
                seen[ref] = f"{key}[{i}]"

    total = sum(counts.values())
    if len(seen) != total:
        unhandled = []
        for role, n in counts.items():
            unhandled += [f"{role}[{i}]" for i in range(n) if (role, i) not in seen]
        if unhandled:
            print(f"裁定されていない所見が {len(unhandled)} 件あります: {', '.join(unhandled)}")
            print("**すべての所見を accepted / rejected / escalate のどれかに振り分ける。**")
            failed = True

    # **収束は「所見が空」だけでは決まらない。** 受け入れ条件が未達なら収束ではない。
    # 実測: 呼び出し元がレビュアーへ「既知なので再報告不要」と書いた巡で、未達の AC が
    # 所見に上がらず 3 体ともゼロ件になり、**偽の収束信号**が出た。監督が意味的に正しい
    # false を返したのに、この検査が形だけで潰して true を強制した。
    review_clear = not verdict["accepted"] and not verdict["escalate"]
    should = review_clear and verdict["acceptance_passed"]
    if verdict["converged"] != should:
        print(
            f"converged が {verdict['converged']} ですが、accepted {len(verdict['accepted'])} 件 / "
            f"escalate {len(verdict['escalate'])} 件 / acceptance_passed {verdict['acceptance_passed']} です。"
        )
        print("converged は accepted と escalate がどちらも空で、かつ acceptance_passed が true のときだけ true。")
        failed = True

    if not failed:
        print(
            f"round {verdict['round']} の裁定は整合。"
            f"採用 {len(verdict['accepted'])} / 却下 {len(verdict['rejected'])} / "
            f"エスカレーション {len(verdict['escalate'])} (所見 {total} 件)。"
        )
        if verdict["escalate"]:
            print("**escalate があります。巡の上限を待たず人間へ上げる。**")
        elif verdict["converged"]:
            print("収束。ループを抜ける。")
        print("**却下の理由が妥当かは検査していません。** 読んで確かめる。")
    return 1 if failed else 0


def dispatch(argv: list[str]) -> int:
    if len(argv) == 3 and argv[1] == "--hash":
        print(target_hash(read_bytes(argv[2])))
        return 0
    if len(argv) == 3 and argv[1] == "--list-repro":
        return list_repro(argv[2])
    if len(argv) >= 4 and argv[1] == "--verdict":
        return check_verdict(argv[2], argv[3], argv[4:])
    if len(argv) == 3 and not argv[1].startswith("--"):
        return check_findings(argv[1], argv[2])
    print(__doc__, file=sys.stderr)
    return 2


def main(argv: list[str]) -> int:
    """**例外を終了コードへ変換するのはここだけ。**

    入力が読めない (`ReadError`) と契約違反 (`Violation`) を混ぜない。
    前者はこちらの渡し方の問題 (exit 2)、後者はレビュアーの書き方の問題
    (exit 1) で、呼び出し側の対処が違う。
    """
    try:
        return dispatch(argv)
    except ReadError as e:
        print(e, file=sys.stderr)
        return 2
    except Violation as e:
        print(f"契約違反: {e}")
        if e.howto:
            print(e.howto)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
