---
name: coding
description: >-
  複数モデルで開発を回す作業体制。まず /general:deep-interrogation で要件を掘り切り、受け入れ条件を
  確定してからタスクへ割る。各タスクは worktree に隔離した実装役 (GPT) が書き、レビューは
  /workflow:review に回して能力の異なる 3 体 (Claude が実行検証 / GPT が静的レビュー / Gemini が接地
  レビュー) の裁定を受け取り、採用された指摘を修正指示に変換して実装役へ差し戻す。最大 3 巡で
  収束しなければ人間へ上げる。
  Use when 複数モデルで実装を回したいとき、単一モデルのレビューでは盲点が心配なとき、要件が曖昧な
  ままコードを書き始めそうなとき、実装とレビューを別プロセスに分けたいとき、差し戻しループを
  仕組みとして回したいとき。手順が確定している小さな修正には使わない。レビューだけしたいなら
  /workflow:review を直接呼ぶ。
  Triggers: マルチモデル開発, 複数モデルで実装, GPTに実装させる, codex に実装させる, 差し戻しループ,
  実装を移譲, 多段レビュー付き開発, workflow coding.
---

# coding（掘って割り、書かせて、レビューへ回し、差し戻す）

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: 各 Step と各タスクを `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。**巡数はタスクではなく `.git/workflow-coding/<task-id>/round` に持つ**（中断して再開したとき、何巡目かをここから復元する）。
> 📐 **不可逆操作の承認**: 受け入れ条件の確定、`delegation.md` の差分表の更新、worktree の統合、人間へのエスカレーションは `ExitPlanMode` で承認を取る。

## この体制が解こうとしている問題

単一のモデルにコードを書かせて同じモデルにレビューさせると、**盲点が相関する**。文脈を新しくした subagent でも priors は共有されるので、生成側が見落とした種類の欠陥は検査側でも見落とされる。

そこで **実装とレビューを別プロセスに割る**。実装は GPT の実装役が worktree の中でやり、レビューは `/workflow:review` が能力の違う 3 体で回す。この skill が持つのは **その外側のループ** — 要件を判定可能にし、タスクへ割り、裁定を修正指示に変換し、収束しなければ人間へ上げるところである。

**レビューの中身はこの skill の責務ではない。** 3 体の起動・所見の実在検証・裁定はすべて `/workflow:review` にある。ここで再実装しない。

## When to Use

- 複数タスクにまたがる実装を、レビューを挟みながら回したいとき
- 単一モデルのレビューでは盲点が心配なとき
- 要件が曖昧なままコードを書き始めそうなとき

## When NOT to Use

- **レビューだけしたいとき** — `/workflow:review` を直接呼ぶ。この skill は実装と差し戻しのループを含む
- 手順が確定している小さな修正 — レビューの往復コストが変更のコストを上回る
- 外部 CLI (`codex` / `agy`) が使えない環境 — Step 1 で検出する。**Claude 単体に縮退させない**（それは `/code-review` であってこの skill ではない）
- 探索的に書きながら考えたいとき — 受け入れ条件を先に固める体制なので噛み合わない

## Workflow

```mermaid
flowchart TB
  S1["Step 1: 前提の確認"]
  S2["Step 2: deep-interrogation で掘る"]
  S3["Step 3: 受け入れ条件の確定"]
  S4["Step 4: タスクへ割る"]
  S5["Step 5: worktree を切る"]
  S6["Step 6: 実装役に投げる"]
  S7["Step 7: /workflow:review を回す"]
  S8{"Step 8: 分岐"}
  S9["Step 9: タスクを閉じる"]
  S10["Step 10: 統合"]
  ESC["人間へエスカレーション"]
  S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7 --> S8
  S8 -->|converged| S9
  S8 -->|escalate あり| ESC
  S8 -->|3 巡到達・分解し直し済み| ESC
  S8 -->|同一所見が 3 巡・分解し直し未使用| S4
  S8 -->|所見が残る / 巡 < 3| S6
  S9 -->|次のタスク| S5
  S9 -->|全タスク完了| S10
```

---

## 資料の読み込み

**Step ごとに読むものが決まっている。着手時にまとめて全部読まない** — context を食ったうえ、必要になる Step に着く頃には押し出されている。

| Step | **MANDATORY: 全文を読む** | 読まない |
| --- | --- | --- |
| 1 | `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` | 他はまだ読まない |
| 6 | `${CLAUDE_PLUGIN_ROOT}/skills/coding/templates/implement-prompt.md` | **`roles.md` / レビューの契約 / レビュープロンプトは読まない** |
| 7 | （読まない） | **レビューの資料は `/workflow:review` が自分で読む。こちらで先読みしない** |

**範囲を切って読まない。** `delegation.md` は、抜き出した一節だけでは前提が落ちる（呼び出しのフラグには、省くと黙って別のモデルが応答する罠がある）。

---

## Step 1: 前提の確認

このワークフローは外部 CLI に依存する。**縮退させずに、無ければ止める。**

```bash
command -v codex && codex --version
command -v agy   && agy --version
command -v python3
git rev-parse --is-inside-work-tree
```

どれかが欠けていたら、何が使えないかを伝えて **ユーザーに判断を仰ぐ**。`codex` が無ければ実装役と静的レビュー役が、`agy` が無ければ接地レビュー役が立たない。1 体欠けた状態で回すかどうかは人間が決めることで、黙って縮退しない。**この結果は Step 7 で `/workflow:review` に渡す。**

**MANDATORY**: 続けて `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` を **全文** `Read` し、**確認日を見る**。

確認日が古ければモデル ID を `codex -m` / `agy models` で引き直す。**差分表を書き換える前に `ExitPlanMode` で承認を取る** — 引き直した ID と書き換える行を提示する。`delegation.md` は複数 skill が共有する references なので、更新は永続的なリポジトリ変更にあたる。

## Step 2: deep-interrogation で掘る

要件が曖昧なまま実装に入ると、3 巡かけても `SPEC_DEVIATION` が消えない。**受け入れ条件が判定可能になるまで掘る。**

`Skill(general:deep-interrogation)` を呼び、ユーザーの依頼を対象に掘る。この skill は自力で伸ばせなくなった枝を 1 ラウンドにまとめてユーザーへ投げ返すので、**その往復を省略しない**。

掘る目的はここでは 1 つに絞られる。

> **「何ができたら終わりか」を、機械か人間が judge できる形にする。**

「使いやすくなっている」で止まったら掘り足りない。

## Step 3: 受け入れ条件の確定

掘った結果を **受け入れ条件のリスト** にする。各項目は次を満たす。

- **「〜できる」の形** で書く（依頼文にしない）
- **判定方法が書いてある** — 実行できるコマンドか、差分で確認できる条件
- **範囲の外が書いてある** — このタスクで直さないものを明示する

`ExitPlanMode` で受け入れ条件を提示し、**人間の承認を取る**。ここが後続すべての基準になるので、承認なしに進まない。**Step 7 でそのまま `/workflow:review` の判断基準になる。**

## Step 4: タスクへ割る

受け入れ条件をタスクへ割る。**1 タスク = 1 worktree = 1 差し戻しループ**。

割り方の基準は 1 つ。

> **そのタスクの差分だけを見て、受け入れ条件の充足を判定できるか。**

判定に他タスクの差分が要るなら、割り方が悪い。まとめるか、依存順に並べて前のタスクを先に閉じる。

タスクが 5 件を超えるなら、**先に 1 件だけ回して体制の当たりを確認する**。3 体の呼び出しが通るか、契約が守られるかを、5 件ぶん走らせてから知ると高くつく。

`TaskCreate` で各タスクを起こす。**受け入れ条件と巡数はタスクではなくファイルに置く** — 巡数は Step 5 で `.git/workflow-coding/<task-id>/round` に `1` を書き、受け入れ条件は同じディレクトリの `acceptance.md` に書く。

**巡数の初期値は 1。** 0 始まりにすると、Step 8 の「巡 < 3 で +1」と合わさってレビューが 4 回走る。

## Step 5: worktree を切る

**本体の作業ツリーを実装役に渡さない。** 3 巡の差し戻し中に壊れると復旧が面倒で、しかも壊れたことに気づくのが遅れる。

**先に絶対パスを決めてから `worktree add` に渡す。**

```bash
ROOT="$(git rev-parse --show-toplevel)"
WORK="$ROOT/.claude/worktrees/coding-<task-id>"
git -C "$ROOT" worktree add "$WORK" -b "coding/<task-id>"
BASE="$(git -C "$ROOT" rev-parse HEAD)"
ROUND_DIR="$(git -C "$ROOT" rev-parse --git-dir)/workflow-coding/<task-id>"
mkdir -p "$ROUND_DIR"
echo 1 > "$ROUND_DIR/round"
```

- **`worktree add` に相対パスを渡さない。** 相対パスは cwd 基準で解決されるのに `WORK` は `--show-toplevel` 基準なので、**cwd がリポジトリルート以外だと 2 つが別の場所を指す**。実測では worktree が `sub/.claude/...` に出来て `WORK` は存在せず、次の Step の `git -C "$WORK" add -A` が exit 128 で落ちた
- 作業ファイル（差分・所見・裁定）は `.git/workflow-coding/<task-id>/round-N/` に置く。**`.git` 配下なので commit されない。** パスはユーザーに伝える（所見を読みたくなる）
- **巡数は `$ROUND_DIR/round` に持つ。** 中断して再開したとき、何巡目かがここから復元できる

## Step 6: 実装役に投げる

**MANDATORY**: `${CLAUDE_PLUGIN_ROOT}/skills/coding/templates/implement-prompt.md` を **全文** `Read` する。1 巡目と 2 巡目以降で渡すものが違う。**レビュー側の資料はこの Step では読まない。**

呼び出しは `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` の「実装役」の欄をそのまま使う。プロンプトに入れるもの。

- **タスクの受け入れ条件の全文**（範囲の外も含む）
- **触ってよい範囲** — worktree のパスと、変更してよいディレクトリ
- **2 巡目以降は、裁定の `accepted` から作った修正指示**。所見そのものは渡さない
- **前の巡の所見・却下理由を渡さない** — 却下した指摘まで直しにいく

2 巡目以降の指示は `instruction` を列挙し、各項目に `must_verify` を添える。**「レビューで指摘があったので直して」と書かない。** 何をどう直すかを書く。

### 実装が終わったら、その巡ぶんを commit する

**レビューへ渡す前に commit する。** 実装役は worktree に未コミットで書くので、これを飛ばすと次の Step で差分が取れない。

```bash
git -C "$WORK" add -A
git -C "$WORK" commit -m "round-<N>: <この巡でやったこと>"
```

- **`add -A` を省かない。** 実装役が新規作成したファイルは未追跡なので、`add` しないと commit にも差分にも現れない。**実測で、これを欠いたまま `git commit` を叩くと `nothing added to commit` で exit 1 になった**
- 巡ごとに 1 commit 残す。**何巡目に何が変わったかが後から辿れる**（エスカレーションの報告で要る）
- commit できるものが無ければ、実装役が何もしていない。「詰まったときの分岐」へ

## Step 7: `/workflow:review` を回す

`Skill(workflow:review)` を呼ぶ。**3 体の起動・所見の実在検証・`BROKEN` の再現確認・裁定は、すべてそちらの責務である。** ここで再実装しない。

渡すのは 5 項目。

| 項目 | 渡す値 |
| --- | --- |
| **対象** | モード `branch`、対象 `$WORK`、base `$BASE`。**Step 6 で commit 済みなので `$BASE...HEAD` がこの巡までの実装差分になる** |
| **判断基準** | Step 3 で確定した受け入れ条件の全文。**範囲の外も含める** |
| **出力先** | `$ROUND_DIR/round-<N>` |
| **立てる体** | Step 1 の依存確認の結果 |
| **round** | 現在の巡数 |

**前の巡の所見・裁定を渡さない。** 渡すと独立でなくなり、前の巡で挙げなかった箇所を「見なくてよい」と読む。渡していなくても `target_sha256` が巡ごとに変わるので、古い所見の使い回しは機械的に落ちる。

受け取るのは `$ROUND_DIR/round-<N>/verdict.json`（`review-verdict-v1`）である。契約の整合検査は review 側で済んでいる。ただし **`rejected` は自分でも読む** — 立証になっていない却下（「軽微」「意図的だと思われる」「後で直せる」）が残っていたら、review へ差し戻す。

**`accepted` を実装役に流す前に、`instruction` が実行可能かを見る。** 「適切に修正する」のような指示が混ざっていたら、それは次の巡で必ず失敗する。

## Step 8: 分岐

**上から順に評価し、最初に一致した行を採る。** 複数に当てはまる状態があるので、順序が意味を持つ。

| 条件 | すること |
| --- | --- |
| `escalate` が空でない | **巡の上限を待たず Step ESC へ。** 人間の判断が要る |
| `converged: true` | Step 9 へ |
| 所見が残り、巡 < 3 | 巡を 1 加えて Step 6 へ戻る |
| 3 巡のあいだ同じ所見が消えず、**分解し直しが未使用** | **タスクの切り方が悪い。** Step 4 に戻して分解し直し、巡を 1 に戻す。**分解し直しは 1 度まで** |
| 所見が残り、巡 = 3（分解し直し済み、または所見が巡ごとに変わっている） | Step ESC へ |

**巡は「実装 → レビュー → 裁定」の 1 周である。** 小さな修正でも 1 加える。加算しない例外を作ると、上限に永久に到達せず終わらないループになる。

巡数は `.git/workflow-coding/<task-id>/round` に書き戻す。

```bash
echo $(( $(cat "$ROUND_DIR/round") + 1 )) > "$ROUND_DIR/round"
```

`TaskUpdate` は状態遷移（`in_progress` / `completed`）にだけ使う。

### Step ESC: 人間へエスカレーション

`ExitPlanMode` で次を提示する。

- 未解決の所見（どの体が何を指したか。**マージしない**）
- 各巡で何が変わったか
- 監督が `escalate` に入れた理由（人間が何を決めればよいか）
- 作業ファイルのパス（`.git/workflow-coding/<task-id>/`）

**「未検査のまま閉じる」を選ばない。** 散文と違い、動かないコードが残る。

## Step 9: タスクを閉じる

巡ごとの commit は Step 6 で積んである。**ここで残っているものがあれば拾う**（レビュー後に手で直した場合など）。マージはまだしない。

```bash
git -C "$WORK" add -A
git -C "$WORK" commit -m "<タスクの要約>" --allow-empty
```

**`add -A` を省かない。** 未追跡ファイルが commit に入らず、`nothing added to commit` で exit 1 になる（実測）。`--allow-empty` は、Step 6 で全部 commit 済みのときに落ちないようにするため。

`TaskUpdate` で `completed` にし、次のタスクがあれば Step 5 へ。

## Step 10: 統合

全タスクが閉じたら、`ExitPlanMode` で統合の計画を提示して承認を取る。ブランチを本体へマージし、worktree を片付ける。

```bash
git -C "$ROOT" worktree remove "$WORK"
```

**worktree を消す前に、作業ファイルのパスをユーザーに伝える。** 所見と裁定は `.git/workflow-coding/` に残るが、worktree を消すとそこに至る文脈が失われる。

---

## 詰まったときの分岐

ループの外側で起きる失敗である。**巡を消費しないので、巡数に数えない。**（レビューの内側で起きる失敗 — レビュアーの契約違反、3 体とも所見 0 件、CLI のタイムアウト — は `/workflow:review` が扱う。）

| 症状 | 何が起きているか | すること |
| --- | --- | --- |
| **実装役が「範囲の外に原因がある」と報告** | タスクの切り方が受け入れ条件と噛み合っていない | レビューに回さず **Step ESC へ**。範囲を広げるかどうかは人間が決める |
| **差分が空で review が止まる** | 2 つの原因がある。(a) **Step 6 の commit を飛ばした** — `branch` モードはコミット済みの差分しか見ないので、実装役が作業していても空になる。(b) 実装役が何もしていない | まず `git -C "$WORK" status --short` で未コミットの変更が残っていないか見る。残っていれば (a) なので commit する。空なら (b) で、Step 6 の指示を見直す。2 巡目以降なら `instruction` が実行不能だった可能性が高い |
| **review が「差分が大きすぎる」と返す** | 接地レビュー役は inline しか使えない。**タスクの割り方が粗い** | Step 4 に戻って分割する。要約して渡す選択肢は無い（こちらの要約が相手の天井になる） |
| **`git worktree add` が既存で失敗** | 前回の実行が片付いていない | 中身を確認してから判断する。**黙って `--force` しない**（前回の未マージの作業が消える） |
| **`accepted` の `instruction` が実行不能** | 監督が検証不能な文を書いた | 実装役に流さず review へ差し戻す。**そのまま流すと次の巡が必ず無駄になる** |

## 決定境界

**AI が決めてよいこと**: タスクの割り方の素案、実装役へのプロンプトの組み立て、裁定を修正指示へ変換すること、巡を回すかどうか。

**人間の承認が要ること**（`ExitPlanMode` に乗せる）:

| 場面 | Step |
| --- | --- |
| **`delegation.md` の差分表の更新** | Step 1 |
| 受け入れ条件の確定 | Step 3 |
| エスカレーション（`escalate` / 3 巡到達 / 分解し直し） | Step ESC |
| worktree の統合 | Step 10 |

**人間にしか決められないこと**: 受け入れ条件どうしのトレードオフ、範囲の外に出るかどうか、1 体欠けた状態で回すかどうか（Step 1）。

## NEVER

- ❌ レビューの中身をこの skill で再実装する — 3 体の起動も実在検証も裁定も `/workflow:review` にある。二重に持つと必ず片方だけ直してズレる
- ❌ 所見を生のまま実装役に流す — 却下すべき指摘まで直しにいって品質が落ちる。**渡すのは裁定の `accepted` から作った修正指示**
- ❌ commit せずに review へ渡す — `branch` モードはコミット済みの差分しか見ない。**実装役が作業していても差分が空になる**（実測）
- ❌ `git commit` を `git add -A` 無しで叩く — 実装役が新規作成したファイルは未追跡なので入らず、`nothing added to commit` で exit 1 になる（実測）
- ❌ 前の巡の所見や却下理由をレビューへ渡す — 独立でなくなる
- ❌ 実装役に本体の作業ツリーを渡す — 差し戻し中に壊れると復旧が遅れる
- ❌ 実装役と静的レビュー役に同じモデルを使う — 自己採点になる（割り当ては `delegation.md` の差分表）
- ❌ `escalate` を巡の上限まで持ち越す — 人間の判断が要る論点を、巡を回して解こうとしている
- ❌ 検証不能な `instruction` をそのまま実装役に流す — 次の巡が必ず無駄になる
- ❌ 外部 CLI が無いときに Claude 単体へ縮退する — それは `/code-review` であってこの skill ではない
- ❌ 3 巡して残った所見を「未検査」と書いて閉じる — 動かないコードが残る
- ❌ モデル ID をこの本文に書く — 世代が変わった時点で古い処方が固定される。`delegation.md` から引く

## References

読み込むタイミングは冒頭の「資料の読み込み」表にある。ここは所在の索引である。

| ファイル | 何の定義か |
| --- | --- |
| `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` | `codex` / `agy` の呼び出し規約、世代層の差分表、実測と未検証 |
| `${CLAUDE_PLUGIN_ROOT}/references/roles.md` | 役の定義と能力の非対称。**この skill が直接読むのは実装役の行だけ** |
| `${CLAUDE_PLUGIN_ROOT}/skills/coding/templates/implement-prompt.md` | 実装役へのプロンプト。1 巡目と 2 巡目以降で違う |

外部:

- `/workflow:review` — Step 7 の実体。3 体のレビューと裁定、`review-findings-v1` / `review-verdict-v1` の契約はすべてこちらにある
- `/general:deep-interrogation` — Step 2 の壁打ち。外部レビューの設計の原典
