---
name: create-agent
description: "Claude Code の subagent 定義（.claude/agents/*.md）を新規作成・改善する。役割の切り出し（生成と検証を別プロセスに分ける等）、model / effort / tools の割り当て、system prompt 本文の生成までを一貫して行い、最後に実際に起動して動作を確認する。system prompt は 同梱の references/model-optimization.md の三層モデル（不変層 / ベンダー層 / 世代層）に沿って書き、揮発する世代層の処方は本文に埋めず差分表から引く。Gemini（agy）や GPT（codex exec）へ移譲する agent も、定義形式は Claude Code の agent 形式のまま、移譲先に渡すプロンプト文字列の側をモデル別に最適化する。Use when subagent を作りたいとき、既存 agent の system prompt を改善したいとき、生成と検証を別 agent に分けたいとき、agent の model / effort / tools を決めたいとき、Gemini や GPT にタスクを移譲する agent を作りたいとき。Triggers: agent作成, エージェント作成, subagent作成, サブエージェント, agent定義, .claude/agents, agent改善, system prompt作成, レビュー専任agent, 検証agent, agentのmodel選定, Geminiに移譲, codexに移譲, create agent, new agent."
---

# Create Agent

Claude Code の subagent 定義（`.claude/agents/<name>.md`）を作るワークフロー。

> 🗣️ **ユーザーへの質問**: 有限選択（配置先・model・移譲先など）は `AskUserQuestion`。役割やミッションの記述は自由記述で聞く。
> 📋 **進捗管理**: Step 5 の検証で往復が発生しうるので `TaskCreate` で管理する。
> 📐 **承認**: 新規ファイル作成前と、既存 agent の役割を変える改修前は `ExitPlanMode` で計画提示。

## 設計思想

agent を作る価値は **モデルを選べること** ではなく **文脈を分離できること** にある。同じ会話の中で生成と検証を続けると、自分の生成物を自分で採点することになり見落としが残る。別プロセスの agent は、その生成過程を知らない状態で成果物だけを見る。

だから最初に決めるのは model ではなく **役割の境界** である。何を見せ、何を見せないか。

二番目に決めるのが **tools**。検証専任 agent に `Edit` / `Write` を持たせると、指摘ではなく修正を始めてしまう。権限が役割を規定する。

model と effort はその後に来る。

## When to Use

- 生成と検証を別プロセスに分けたい
- 繰り返し使う定型作業を、毎回プロンプトを書かずに起動したい
- 特定の役割に最小権限を与えたい（読み取り専任のレビュアー等）
- Gemini / GPT にタスクを移譲する定型経路を作りたい

## When NOT to Use

- 一度きりの作業（→ Task tool に直接プロンプトを書く）
- 手順が固定的でモデルの判断が要らない（→ スクリプトか skill）
- 起動条件をユーザーの発話で決めたい（→ skill。agent は呼び出される側）

---

## Workflow

```mermaid
flowchart TB
  S0["0. 配置先と既存 agent の確認"]
  S1["1. 役割の境界を決める"]
  S2["2. tools を決める（最小権限）"]
  S3["3. model / effort を決める"]
  S4["4. 移譲先を決める"]
  S5["5. system prompt を書く"]
  S6["6. 実起動で検証"]
  S6D{"意図どおり?"}
  S7["7. 完了レポート"]
  S0 --> S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S6D
  S6D -- "No" --> S5
  S6D -- "Yes" --> S7
```

---

## Step 0: 配置先と既存 agent の確認

```bash
ls .claude/agents/ 2>/dev/null; ls ~/.claude/agents/ 2>/dev/null
```

`AskUserQuestion` で配置先を確認する。

- **project（`.claude/agents/`）** — そのリポジトリ固有の役割。チームで共有する。git 管理される
- **user（`~/.claude/agents/`）** — どのリポジトリでも使う個人的な役割

既存 agent と役割が重なる場合は、**新規作成ではなく既存の改善**を提案する。役割が近い agent が複数あると、呼び出す側がどれを使うか決められなくなる。

---

## Step 1: 役割の境界を決める

自由記述で聞く。`AskUserQuestion` は使わない（選択肢に押し込むと役割が痩せる）。

1. この agent は何をするか（1-2 文）
2. **何を見せないか** — 呼び出し元の判断・過去の試行・自己申告のうち、渡すと判断が歪むものはあるか
3. 成果物は何か（テキストの報告 / ファイルの変更 / 構造化データ）
4. 呼び出し元は誰か（人間 / 特定の skill / 別の agent）

2 番目が要点である。crysta の `wiki-page-reviewer` は「生成側の深さ自己採点を渡さない」と明記している。渡すとアンカリングで独立性が壊れるからで、これは agent の存在理由そのものに関わる。

整理:

```
- name: <kebab-case>
- 役割: <1文>
- 遮断するもの: <渡さない情報>
- 成果物: <形式>
- 呼び出し元: <誰>
```

---

## Step 2: tools を決める（最小権限）

**役割から機械的に決まる。** 迷ったら狭いほうを選ぶ。

| 役割 | tools | 理由 |
| --- | --- | --- |
| 検証・レビュー専任 | `Read, Bash, Grep, Glob` | `Edit` / `Write` を持たせない。持つと指摘せず直し始める |
| 調査・探索 | `Read, Bash, Grep, Glob, WebFetch` | 書き込み不要 |
| 生成・編集 | `Read, Bash, Grep, Glob, Edit, Write` | 書き込みが役割 |
| 移譲のみ | `Bash, Read` | 外部 CLI を呼ぶだけ |

`tools` を省略すると全ツールを継承する。**省略は「全部渡す」という選択であって、無指定ではない。** 検証系で省略しないこと。

---

## Step 3: model / effort を決める

`AskUserQuestion` で提示する。判断基準は **較正が要るか** である。

| 仕事の性質 | model | 根拠 |
| --- | --- | --- |
| 統合推論・誤帰属が最大リスク（合成・レビュー・設計判断） | `opus` | 較正が高く「推測より不確実を明示」に振れる |
| 安全網がかかった状態でのパッチ・機械的な変換 | `sonnet` | レビュー後の差し戻し修正など。コスト最適化 |
| 定型の抽出・整形 | `haiku` | ただし固有名の誤読が機械検出できない用途では使わない |
| 呼び出し元に合わせる | `inherit` | 汎用ユーティリティ |

**バージョン番号ではなくティア名で書く**（`opus` であって `claude-opus-5` ではない）。ティア選択の根拠はモデル世代に依らない特性なので、版番号を書くと毎世代陳腐化する。

`effort` は省略可。既定より上げるのは、収束しない検証や難しい統合のときだけにする。

> **`model:` に Gemini / GPT は書けない。** Claude Code は Anthropic API 互換のエンドポイントしか話さない。移譲は Step 4 で扱う。

---

## Step 4: 移譲先を決める

この agent が Gemini / GPT を使うかを判断する。使わないなら Step 5 へ。

移譲する価値があるのは、**別系統のモデルの意見が欲しいとき**（同じモデルで多数決を取っても相関した誤りが消えない）と、**そのモデル固有の能力を使いたいとき**である。単に速くしたいだけなら移譲しない。往復のコストが勝る。

移譲する場合も、agent 定義そのものは Claude Code の形式のまま。本文に呼び出し手順を書く。

### Gemini へ移譲する場合 — 既存資産を使う（自前で `agy` を叩かない）

このリポジトリには **antigravity プラグイン** があり、移譲の経路は整備済み。**新しく `agy` 呼び出しを書き起こさない。**

| やりたいこと | 使うもの |
| --- | --- |
| Gemini 向けのプロンプト / agent 定義を作る | **`/antigravity:create-prompt`** — 公式ガイドラインと Gemini 固有の失敗モード対策に沿い、抑制ブロックの必須 4 項目（棄権の許可・根拠と語調・スコープ厳守・追従の抑制）を毎回埋め込む |
| タスクを実行させる | `/antigravity:task`、または `agy-task` agent |
| ジョブの状態・回収・中断 | `/antigravity:status` `/antigravity:result` `/antigravity:cancel` |

Gemini 向けプロンプトの中身は `create-prompt` の担当領域なので **この skill では書かない**。呼ぶ。

未導入なら先に入れる（`/plugin marketplace add mrtry-lab/skills` → `/plugin install antigravity@mrtry-lab` → `/antigravity:setup`）。それでも使えない環境では `agy --print --effort <low|medium|high> "<prompt>"` を直接呼ぶが、その場合も抑制ブロックの必須 4 項目は自分で埋める必要がある。

`agy-task` の設計は移譲用 agent の手本になる。**薄い forwarding wrapper にする** — リポジトリを調べず、進捗を監視せず、結果を要約せず、companion の stdout をそのまま返す。移譲先の仕事を Claude 側で先回りすると二重作業になる。

### GPT へ移譲する場合

同等のプラグインはこのリポジトリに無い（外部の `openai/codex-plugin-cc` が対応する）。直接呼ぶなら:

```bash
codex exec --sandbox read-only "<prompt>"
codex exec --sandbox read-only --skip-git-repo-check "<prompt>"    # trusted dir 外
```

`--sandbox` は `read-only` / `workspace-write` / `danger-full-access`。既定モデルは `~/.codex/config.toml` の `model`。

### 共通の注意

**移譲先には会話履歴が無い。** 必要な文脈はすべてプロンプト文字列に入れる。ファイルを読ませたいならパスではなく内容を渡すか、`codex exec -C` で作業ディレクトリを渡す。

モデル別の書き分けの俯瞰は `${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` の「移譲時のプロンプトの書き分け」。**Gemini の具体的な実装はそちらではなく `create-prompt` の references を見る**（`gemini-prompting-guidelines.md` / `gemini-failure-modes.md` / `guard-blocks.md`）。

---

## Step 5: system prompt を書く

**着手前に `${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` を読む。** 三層モデルに沿って書く。

### 構造

```markdown
---
name: <kebab-case>
description: <いつ呼ぶか。呼び出し元が選択できる粒度で書く>
model: opus | sonnet | haiku | inherit
effort: medium            # 省略可
tools: Read, Bash, Grep, Glob
skills:                   # 省略可。agent に読ませたい skill を紐付ける
  - <skill-name>
---

# <name>

あなたは <役割>。<呼び出し元> から起動され、<成果物> を返す。

## なぜこの役割が分かれているか
<文脈を分離する理由。agent 自身が理解していると判断がぶれない>

## 着手前に必ず読む（MANDATORY）
<規約ファイル・参照すべきドキュメント>

## <手順 or 判断基準>

## 出力フォーマット
<呼び出し元がパースできる構造>

## NEVER
- ❌ <役割の境界を越える行為>
```

### 三層の割り当て

- **不変層**（意図・成功条件・接地の要求・範囲の境界）→ 本文に厚く書く。**ここが効果の大半**
- **ベンダー層**（構造化の形式・配置規則）→ Claude 向けなら XML タグでの構造化、範囲の明示
- **世代層**（既定挙動との差分）→ **本文に埋めない**。必要なら reference を参照させる

世代層を埋めてはいけない具体例。「確定前に自己検証せよ」と書くと、Opus 5 は指示なしで自己検証するため二重検証になりトークンを浪費する。逆に Fable 5 では長時間実行時の自己検証の明示が推奨される。**同じ一文がモデルによって過剰にも必須にもなる。** だから本文には書かず、差分表を見て起動時に判断する。

### 書くときの規律

- **強調を抑える** — `CRITICAL:` `絶対に` は字義解釈が強いモデルでは過剰起動を招く
- **矛盾を除去する** — 最も効く一手。指示どうしが衝突していないか通しで読む
- **範囲を明示する** — 「最初の節だけでなく全ての節に適用せよ」のように、広く適用させたいなら明示する
- **簡潔さの指示は移譲先の既定を見てから** — Claude Opus 5 には足す、Gemini 3 には逆に詳細を要求する

---

## Step 6: 実起動で検証

**書いて終わりにしない。** 三社とも「評価なしに決めるな」で一致している。

1. 作った agent を Task tool で実際に起動する。入力は想定される典型ケース 1 件と、境界ケース 1 件
2. 確認する項目
   - 役割の境界を越えていないか（検証専任なのに修正していないか）
   - 出力フォーマットが呼び出し元でパースできる形か
   - 遮断したはずの情報に依存していないか
   - `tools` の制限で詰まっていないか
3. 移譲する agent なら、`agy` / `codex` が実際に呼べたか（認証・trusted directory）

意図と違えば Step 5 に戻る。**変更は一度に一つ**に限り、毎回起動し直して差を見る。

---

## Step 7: 完了レポート

- 作成したパスと配置先（project / user）
- 役割と遮断した情報
- 割り当てた model / effort / tools とその理由
- 移譲先があればその CLI と確認済みの動作
- 検証で回したケースと結果
- **世代層として本文に書かなかった項目**（差分表に委ねたもの）

---

## 決定境界（人間承認ゲート）

Plan mode の定型は `agile` plugin の `references/agile-workflow/concepts/ai-decision-boundary.md` を参照。この skill 固有の承認ゲートは以下。

| ゲート | 何を承認するか | ツール |
| --- | --- | --- |
| Step 0 の後 | 配置先（project / user）と、新規作成か既存改善か | `AskUserQuestion` |
| Step 3 | 割り当てる model / effort | `AskUserQuestion` |
| Step 5 の前 | agent 定義の新規作成、または既存 agent の役割変更 | `ExitPlanMode` |
| Step 6 | 移譲先の実行（外部 CLI が課金対象のため） | `AskUserQuestion` |

既存 agent の **役割を変える** 改修は不可逆に近い。呼び出し元がその agent に期待する契約が変わるので、`ExitPlanMode` で影響範囲（どの skill / agent が呼んでいるか）を提示してから着手する。

---

## References

- `${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` — 三層モデルとモデル別差分表。本 skill の設計根拠
- `plugins/antigravity/skills/create-prompt/` — Gemini 向けプロンプトと agent 定義の生成。移譲先が Gemini のときはこちらが担当
- `plugins/antigravity/agents/agy-task.md` — 薄い forwarding wrapper の実装例
- Anthropic / OpenAI / Google 各社公式プロンプトガイド 21 本のメタ分析 — `~/Program/crysta/wiki/concepts/モデル別プロンプト最適化.md`

---

## NEVER

- ❌ model から決める（役割 → tools → model の順。model は最後）
- ❌ Gemini 向けプロンプトをこの skill 内で書く（`/antigravity:create-prompt` の担当）
- ❌ `agy` の呼び出しを新規に書き起こす（antigravity プラグインの経路を使う）
- ❌ 検証専任 agent に `Edit` / `Write` を渡す（指摘ではなく修正を始める）
- ❌ 検証系で `tools` を省略する（省略は「全部渡す」という選択）
- ❌ `model:` にバージョン番号を書く（ティア名で書く。版番号は毎世代陳腐化する）
- ❌ `model:` に Gemini / GPT を書く（Claude Code の文法では表現できない。移譲は本文に書く）
- ❌ 世代層の処方（自己検証の要否・subagent の増減・preamble）を本文に埋め込む
- ❌ 生成 agent に自分の成果物を検証させる（独立した agent に分ける）
- ❌ 実起動せずに完成とする
