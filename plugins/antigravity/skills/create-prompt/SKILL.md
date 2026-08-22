---
name: create-prompt
description: "Gemini 系モデル (Antigravity CLI / Gemini API) に渡すプロンプトと agent 定義ファイルを、Google 公式のプロンプト設計ガイドラインと Gemini 固有の失敗モード対策に沿って作成する。棄権の許可・根拠と語調・スコープ厳守・追従の抑制の必須 4 項目を毎回埋め込み、接地タスクと高リスク作業では条件付きブロックを追加する。effort はタスクの種類で選ばせ、agent 定義の frontmatter は Antigravity が受け付ける name/description のみに絞る。Use when Gemini 向けプロンプトを書くとき、Antigravity の agent 定義ファイルを作るとき、既存プロンプトを Gemini 向けに直すとき。Triggers: Gemini プロンプト, Antigravity プロンプト, agent 定義作成, agent ファイル, プロンプト作成, プロンプト改善, ハルシネーション抑制, agy --agent, create-prompt."
---

# Create Prompt (Gemini / Antigravity 向け)

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。
> 📐 **不可逆操作の承認**: agent 定義をリポジトリやグローバル設定に書き込む前に、`ExitPlanMode` で配置先と内容を提示し人間の承認を取る。

Gemini 系モデルに渡す **プロンプト** と **agent 定義ファイル** を作る。

Gemini は旧世代と作法が違う。既定で簡潔に答え、凝ったプロンプト工学はかえって over-analyze を招く。一方で知識の限界に触れたときに棄権せず捏造する傾向が強く、確信の強さは正しさの手がかりにならない。このスキルは、公式ガイドラインに沿った構造と、失敗モードに対応する抑制ブロックを両方そろえた生成物を出す。

## When to Use

- Antigravity CLI (`agy`) や Gemini API に渡すプロンプトを書くとき
- `agy --agent` で使う agent 定義ファイルを作るとき
- 他モデル向けに書いたプロンプトを Gemini 向けに直すとき
- Claude Code の subagent 定義を Antigravity に移すとき

## When NOT to Use

- Claude 向けのプロンプトや skill を書くとき (抑制ブロックの前提が違う。Claude Code の skill 作成は `/general:create-skill`)
- 既に完成したプロンプトを実行したいだけのとき (`/antigravity:task`)

## Workflow

```mermaid
flowchart TB
  S1["Step 1: 生成対象を決める"]
  S2["Step 2: 接地と実行先を確認"]
  S3["Step 3: 組み立て方針を決める"]
  S4["Step 4: 本体を組み立てる"]
  S5["Step 5: 抑制ブロックを差し込む"]
  S6["Step 6: 自己点検"]
  S7["Step 7: 出力と引き渡し"]
  S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7
  S6 -->|欠落あり| S5
```

## Step 1: 生成対象を決める

`AskUserQuestion` で 2 択。

- `単発プロンプト` — 1 回のタスクを渡す
- `agent 定義ファイル` — 繰り返し使う役割を定義する

ユーザーの依頼文から明らかなときは尋ねず、判断した根拠を一行添えて次へ進む。

### 既存のプロンプトや定義を変換する場合

元がある場合も同じ Workflow を通す。ただし Step 4 の前に、他モデル向けの作法を **落とす** 作業が要る。移植で最も事故るのは、元の指示をそのまま残すことである。

| 元にあったら落とすもの | 理由 |
|---|---|
| 「ステップバイステップで考えて」等の思考誘導 | Gemini 3 では over-analyze を招く。thinking level に任せる |
| 大げさな役割付与、説得的な前置き、強調の重ね掛け | 効果がなく、指示の密度を下げる |
| 同じ制約の言い換えによる繰り返し | 同上 |
| `temperature` を下げる指示 | 効果がないうえ、ループと数学タスクで悪化する |
| Claude Code 固有のツール名（`AskUserQuestion` 等） | Antigravity に存在しない。対応機能に読み替えるか落とす |
| agent 定義の `model` / `effort` / `tools` frontmatter | Antigravity では定義全体が読み込まれなくなる |

落とした結果として指示が薄くなった箇所は、元の意図を `<constraints>` の動作指定として書き直す。単に消して終わらない。

## Step 2: 接地と実行先を確認

`AskUserQuestion` で接地の有無を尋ねる。

- `参照する出典がある` — 出典、コードベース、検索やツールへの接続がある
- `モデルの知識だけで答えさせる` — 接地するものがない

**この確認を飛ばさない。** 検索やツールへの接続は捏造を 73〜86% 減らし、思考モードの切り替えより効果が大きい。文面を練るより先に、接地できるかを確かめる順序にしてある。

`モデルの知識だけ` が選ばれ、かつ事実の正確さが要る用途なら、出典を用意する選択肢を一度提示する。断られたらそのまま進み、必須ブロックの棄権条項に依存する形になることを伝える。

あわせて次の 2 つを確定させる。ユーザーの依頼文から読み取れれば尋ねない。

**実行先**: Antigravity CLI (`agy`) か、Gemini API 直か。effort の渡し方と Step 7 の出力が変わる。agent 定義は Antigravity 専用なので、Step 1 で agent 定義を選んだ時点で確定する。

**生成物の言語**: 日本語か英語か。抑制ブロックの版を選ぶ。既定はユーザーの依頼文と同じ言語。

思考の強さは、タスクの難しさではなく **種類** で選ぶ。接地タスクで思考を厚くすると、原文にない推論が混ざって悪化する。

| タスク | 強さ | Antigravity CLI | Gemini API |
|---|---|---|---|
| 要約、抽出、翻訳、コードリーディング | 低 | `--effort low` | `thinking_level: "low"` |
| 実装、リファクタ | 既定 | 指定しない | 指定しない |
| 設計判断、原因調査、比較検討 | 高 | `--effort high` | 既定 (`high`) |

## Step 3: 組み立て方針を決める

参考資料を読む前に、次の 3 つを自分に問う。答えが出ないものはユーザーに聞く。

- **成功の判定**: この生成物が「効いた」とわかるのは、出力の何を見たときか。判定できないなら、制約が具体的でない
- **詰まったときの動作**: モデルが情報不足や矛盾に当たったら、止まるのか、仮定を置いて進むのか。どちらかを必ず指定する
- **失敗の代償**: 誤りが下流に伝播すると取り返しがつかないか。そうなら Step 5 で条件付きブロック B を足す

**MANDATORY**: [references/gemini-prompting-guidelines.md](./references/gemini-prompting-guidelines.md) を全文読む。構造の順序、制約の書き方、パラメータの扱い、agent 定義の frontmatter 仕様が入っている。

**この時点では `gemini-failure-modes.md` を読まない。** 抑制ブロックの実文は Step 5 で `guard-blocks.md` から貼るだけで足り、根拠の詳細は不要。ユーザーが「なぜこの項目が要るのか」を尋ねたとき、または項目を削りたいと言ったときにだけ読む。

## Step 4: 本体を組み立てる

対象に応じてテンプレートを `Read` して埋める。もう一方は読まない。

- 単発プロンプト: [templates/prompt.md](./templates/prompt.md)
- agent 定義: [templates/agent.md](./templates/agent.md)

役割、手順、制約、コンテキスト、タスクの順に置く。長文脈があるときだけ、データを先頭に置いて指示と問いを末尾に回し、「前述の情報に基づいて」で推論を固定する。

区切りは XML タグか Markdown 見出しのどちらかに統一する。混ぜない。

Step 3 で決めた「詰まったときの動作」を `<constraints>` に必ず書く。ここが空だと、モデルは黙って仮定を置いて進む。

agent 定義の `description` は、能力の説明ではなく **いつ使うか** を三人称で書く。Antigravity はこの記述だけを見て発火を判断する。

## Step 5: 抑制ブロックを差し込む

**MANDATORY**: [references/guard-blocks.md](./references/guard-blocks.md) を全文読み、Step 2 で決めた言語の版を **そのまま貼る**。記憶で書き直さない。

必須 4 項目を **必ず** 入れる。省略できない。

1. 棄権の許可と要求
2. 根拠の添付と断定語の禁止
3. スコープ厳守
4. 追従の抑制

Step 2 の判定に応じて条件付きブロックを足す。

- 接地タスク → 条件付きブロック A（出典にないことを書かない、引用は原文のまま）
- 高リスク作業 → 条件付きブロック B（Chain-of-Verification の 4 段）

高リスクとは、誤りが下流に伝播すると取り返しがつかない作業を指す。設計判断、移行手順、外部に出す文書、依存関係の変更など。

文面は `guard-blocks.md` からそのまま貼る。条件を緩めたり項目を削ったりしない。

## Step 6: 自己点検

生成物を読み直して確認する。1 つでも欠けていれば Step 5 に戻る。

- [ ] 必須 4 項目がすべて入っている（Step 2 で決めた言語の版）
- [ ] 接地タスクなら条件付きブロック A が入っている
- [ ] 詰まったとき（情報不足・矛盾）の動作が制約に書かれている
- [ ] 思考の強さの渡し方が実行先に合っている（CLI なら `--effort`、API なら `thinking_level`）
- [ ] 訓戒調の一文（「正確に」「丁寧に」「ハルシネーションを避けて」など、動作を指定しない指示）が入っていない
- [ ] 思考誘導（「ステップバイステップで考えて」など）が入っていない
- [ ] 大げさな役割付与や説得的な前置きが入っていない
- [ ] 区切り記法が XML と Markdown で混ざっていない
- [ ] 否定形の指示に、代わりに何をするかが併記されている
- [ ] temperature を下げる指示を入れていない
- [ ] agent 定義なら frontmatter が `name` と `description` だけになっている

## Step 7: 出力と引き渡し

**単発プロンプト** のときは、本文と、あわせて使う実行方法を提示する。

Antigravity CLI なら次を示す。

```bash
/antigravity:task --effort {{ Step 2 で決めた値 }} --prompt-file {{ path }}
```

Gemini API 直なら `--effort` は存在しないので、`thinking_level` を渡す位置と、`temperature` を既定の 1.0 のまま使うことを添える。

**agent 定義** のときは、書き込み前に `ExitPlanMode` で配置先と内容を承認してもらう。承認後は次で配置と検証を同時に行う。

```bash
/antigravity:task --agent-file {{ path }} {{ 最初のタスク }}
```

このコマンドは定義を配置したあと `agy agents` で解決を確認し、読み込まれていなければ注記を出す。注記が出たら、フォルダを Antigravity で信頼させるか `--agent-scope global` を使う。

### 生成物が SKILL.md 形式なら `/general:create-skill` にかける

Antigravity の skill (`skills/<name>/SKILL.md`) や agent 定義を作った場合、`/general:create-skill` でレビューする。ユーザーが個別ツール名を出していなくても案内する。

Antigravity の skill と Claude Code の Agent Skill は、`name` と `description` の frontmatter を持つ SKILL.md という点で形式が共通しており、`/general:create-skill` の rubric（構造、description の発火精度、progressive disclosure、冗長性）はそのまま通用する。

ただし harness 固有の指摘は読み替える。`/general:create-skill` は Claude Code のツール（`AskUserQuestion` や `TaskCreate`）の活用を評価軸に含むが、Antigravity 側の生成物にこれらは存在しない。該当する指摘は「Antigravity の対応機能に読み替えるか、対象外として落とす」と判断し、その判断をユーザーに伝える。

## 決定境界

人間の承認が要る操作は次のとおり。Plan mode の運用は `agile` plugin の `references/agile-workflow/concepts/ai-decision-boundary.md` を参照。

- agent 定義をリポジトリ (`.agents/agents/`) に書き込む
- agent 定義をグローバル設定 (`~/.gemini/config/agents/`) に書き込む
- 既存の agent 定義を上書きする

生成した文面の提示、参考資料の読み込み、自己点検は承認不要。

## NEVER

- ❌ 必須 4 項目のいずれかを省く。短いタスクでも省かない
- ❌ 「正確に答えて」「ハルシネーションを避けて」のような訓戒を足す。測定上ほとんど効果がなく、行数だけ増える
- ❌ 捏造対策として temperature を下げる指示を書く。効果がないうえ、ループと数学タスクで悪化する
- ❌ agent 定義の frontmatter に `model` / `effort` / `tools` などを書く。1 つでも余分なキーがあると定義全体が読み込まれず、既定の agent で黙って実行される
- ❌ 接地の有無を確認しないまま本文の生成に進む
- ❌ 接地タスクに `--effort high` を勧める。原文にない推論が混ざって悪化する
- ❌ 参考資料を読まずに記憶で抑制文を書く。文面は `guard-blocks.md` からそのまま貼る
- ❌ agent 定義を配置しただけで解決を確認せずに終える
- ❌ 既存プロンプトの変換で、元の思考誘導や役割の盛りをそのまま残す。移植で最も事故る箇所
- ❌ 変換で指示を落としたまま埋め直さない。落とした意図は動作指定として書き直す

## References

- [Prompt design strategies](https://ai.google.dev/gemini-api/docs/prompting-strategies) — Google 公式のプロンプト設計
- [Gemini 3 Developer Guide](https://ai.google.dev/gemini-api/docs/gemini-3) — thinking level と temperature の推奨
- [Gemini 3 Prompting: Best Practices](https://www.philschmid.de/gemini-3-prompt-practices) — 構造化テンプレートとツール利用時の指示
- [Antigravity CLI best practices](https://antigravity.google/docs/cli/best-practices) — 探索→計画→実行の分割
- [Artificial Analysis AA-Omniscience](https://artificialanalysis.ai/) — 棄権と捏造の測定
- [Vectara HHEM Leaderboard](https://github.com/vectara/hallucination-leaderboard) — 接地タスクでの推論税
- [Chain-of-Verification](https://arxiv.org/abs/2309.11495) — 自己検証の 4 段構成
- [The Granularity Gap: Sycophancy in Gemini Models](https://arxiv.org/abs/2606.05183) — 追従による複合的な品質劣化
