# skills

Claude Code 用のスキル集。すべて plugin として配る。skill は `/<plugin>:<skill>` という scope 付きの名前で呼ぶ。

```bash
/plugin marketplace add mrtry-lab/skills
/plugin install <plugin-name>@mrtry-lab
```

- **`agile`** — **GitHub Project (v2) をベースにしたプロダクト開発ワークフロー** 専用の 11 skill。Epic → Story → Implementation Plan / Task → PR の 4 層 Issue 階層、GitHub Projects のステータス管理 / Backlog・Sprint・Overview ビュー / Workflows 連動、テンプレ強制構造、Issue Type による分類など、Project 機能をフル活用した運用を担う。詳細・前提条件・セットアップは **[plugins/agile/references/agile-workflow/](plugins/agile/references/agile-workflow/)** を参照
- **`general`** — 特定のワークフローに縛られない汎用スキル。Issue / PR の軽量作成、Agent Skill と subagent 定義の生成、結論を出す前に理解を掘り切る思考規範
- **`antigravity`** — Antigravity CLI (`agy`) へのタスク委譲
- **`workflow`** — 複数モデルで開発を回す作業体制。能力の違う 3 体 (Claude / GPT / Gemini) による多視点レビュー (`/workflow:review`) と、その外側に実装と差し戻しのループを持つ開発フロー (`/workflow:coding`)

`/general:create-issue` と `/agile:create-issue` は名前が似ているが別物で、**テンプレを同梱するかどうか** と **チケットの状態を動かすかどうか** が違う。`/general:create-issue` はリポジトリの `.github/ISSUE_TEMPLATE/` があれば使い、無ければ素の構造で本文を書く。Issue Type も GitHub Projects の Status も親子リンクも触らない。`/agile:create-issue` は Epic / Story / Implementation Plan / Task の 4 テンプレを同梱し、Issue Type を強制した上で Status 設定・iteration セット・sub-issue リンクまで行う。PR 側も同じ関係にある。

---

## 同梱スキル一覧

### agile — アジャイル運用ファミリー

`agile` plugin の 11 skill。ワークフロー全体像、前提条件、セットアップ手順は **[plugins/agile/references/agile-workflow/](plugins/agile/references/agile-workflow/)** を参照。

```
/plugin marketplace add mrtry-lab/skills
/plugin install agile@mrtry-lab
```

| skill | 役割 |
|---|---|
| [/agile:craft-vision](plugins/agile/skills/craft-vision/) | `docs/vision/README.md` を対話で作成・更新 |
| [/agile:create-epic](plugins/agile/skills/create-epic/) | Opportunity Canvas で Epic Issue を作成 |
| [/agile:create-stories](plugins/agile/skills/create-stories/) | Epic を Story Mapping + Cynefin 分類で Story Issue 化 |
| [/agile:refine-story](plugins/agile/skills/refine-story/) | Story の要件を PdO/QA 視点で詳細化 (受入基準・Outcome・ビジネスルール) |
| [/agile:refine-implementation-plan](plugins/agile/skills/refine-implementation-plan/) | Story の sub-issue として Implementation Plan Issue を作成 (技術詳細・API 仕様・Task 分解) |
| [/agile:decompose-task-from-implementation-plan](plugins/agile/skills/decompose-task-from-implementation-plan/) | Implementation Plan or 軽量 Story から Task Sub-issue に分解 |
| [/agile:implement-task](plugins/agile/skills/implement-task/) | Task Issue → Plan mode → TDD → Draft PR |
| [/agile:create-issue](plugins/agile/skills/create-issue/) | 他の agile skill から呼ばれる Issue 作成共通スキル |
| [/agile:create-pull-request](plugins/agile/skills/create-pull-request/) | 他の agile skill から呼ばれる PR 作成共通スキル |
| [/agile:setup-project](plugins/agile/skills/setup-project/) | 初回セットアップ用。GitHub Project の作成・Status オプション登録・shared references 生成を対話で完了 |
| [/agile:sprint-review](plugins/agile/skills/sprint-review/) | Story の受け入れ確認 (AC verify) を一括処理し、Done 判定と Epic の cascade close を捌く |

### general — 汎用スキル

| skill | 役割 |
|---|---|
| [/general:create-issue](plugins/general/skills/create-issue/) | `.github/ISSUE_TEMPLATE/` があれば使い、無ければ素の構造で Issue を起票する軽量版 |
| [/general:create-pull-request](plugins/general/skills/create-pull-request/) | `.github/pull_request_template.md` を使って Draft PR を作成、または既存 PR の本文を書き直す |
| [/general:create-skill](plugins/general/skills/create-skill/) | Agent Skill を作る。skill-creator で draft → skill-judge で早期ゲート → 挙動評価ループ → 最終ゲート (Grade A) |
| [/general:create-agent](plugins/general/skills/create-agent/) | Claude Code の subagent 定義 (`.claude/agents/*.md`) を作る。役割 → tools → model の順に決める |
| [/general:skill-judge](plugins/general/skills/skill-judge/) | Agent Skill の設計品質を公式仕様とベストプラクティスに照らして多次元スコアリングする。`/general:create-skill` が Grade A 判定に使う（外部由来: [softaworks/agent-toolkit](https://github.com/softaworks/agent-toolkit)） |
| [/general:deep-interrogation](plugins/general/skills/deep-interrogation/) | 結論を出す前に理解を掘り切る思考規範。対象をツリーに展開し Why so? / Why not so? を繰り返して症状から病因まで下げ、深さ / 広さ / 構造 / 時間の 4 視点で掘り残しを検査する |

### workflow — 複数モデルの作業体制

`general` に依存する（要件を掘る段で `/general:deep-interrogation` を呼ぶ）。外部 CLI (`codex` / `agy`) にも依存し、**欠けていれば縮退せずに止まる**。

| skill / agent | 役割 |
|---|---|
| [/workflow:review](plugins/workflow/skills/review/) | 能力の違う 3 体 (Claude が実行検証 / GPT が静的レビュー / Gemini が接地レビュー) を並列に当て、所見を JSON 契約で受け取り、引用が差分に実在するかを機械検証してから裁定 (`review-verdict-v1`) まで返す。**単体でも呼べる**。差分は書き換えない |
| [/workflow:coding](plugins/workflow/skills/coding/) | 要件を掘り切ってタスクへ割り、実装 (GPT) → `/workflow:review` → 差し戻しを最大 3 巡回す。**レビューの中身は持たず `review` に委ねる** |
| [workflow:review-supervisor](plugins/workflow/agents/review-supervisor.md) | レビュー監督の subagent。3 体の所見を採る / 却下する / 人間へ上げるに振り分ける。差分を自分で評価せず、新しい所見も足さない |

---

## 同梱プラグイン

skill は plugin 単位で配る。plugin は `/plugin marketplace add` で登録した marketplace からインストールし、skill は `/<plugin>:<skill>` で呼ぶ。plugin にまとめることで、複数 skill が同じ資料 (`references/`) やスクリプト (`scripts/`) を 1 箇所だけ持って共有できる。

```bash
/plugin marketplace add mrtry-lab/skills
/plugin install <plugin-name>@mrtry-lab
```

| plugin | 役割 |
|---|---|
| [agile](plugins/agile/) | GitHub Projects (v2) 上のアジャイル運用を回す 11 skill。`/agile:craft-vision` から `/agile:sprint-review` まで。全 skill が `references/agile-workflow/`（概念定義・Status フロー）と `scripts/`（Status 更新・iteration 操作の共通シェル）を共有する |
| [general](plugins/general/) | 特定のワークフローに縛られない 6 skill。`/general:create-issue` `/general:create-pull-request` `/general:create-skill` `/general:create-agent` `/general:deep-interrogation`。skill と agent の生成は共通の `references/model-optimization.md`（Claude / GPT / Gemini の三層モデルと差分表）に沿う |
| [antigravity](plugins/antigravity/) | Claude Code から Google Antigravity CLI (`agy`) にタスクを委譲する。agent 定義の受け渡し、会話の再開、バックグラウンドジョブの回収に対応 |
| [workflow](plugins/workflow/) | 複数モデルで開発を回す作業体制。`/workflow:review` `/workflow:coding` と `workflow:review-supervisor` agent。役をモデルの「意見」で増やさず **能力の非対称で割る**（Bash を持つ体が実行検証、リポジトリを読める体が静的レビュー、差分だけ見る体が接地レビュー）。所見と裁定は JSON 契約で受け取り `scripts/verify-findings.py` が引用の実在を検査する。`general` に依存する |

---

## 同梱 hook

skill や CLAUDE.md に書いた「毎回 X しろ」は Claude が守るかどうかに依存する。書き込みのたびに必ず走ってほしい検査は Claude Code の hook にする。harness が実行するのでモデルの判断を経由しない。

`~/.claude/hooks/` にコピーして `~/.claude/settings.json` に登録して使う。セットアップ手順は各 README に書いてある。

| hook | 役割 |
|---|---|
| [mermaid](hooks/mermaid/) | 書き込まれた `.md` の ` ```mermaid ` フェンスと `.mmd` / `.mermaid` 単体ファイルの構文を検証し、壊れていれば Claude に差し戻す |

---

## License

[MIT](LICENSE)
