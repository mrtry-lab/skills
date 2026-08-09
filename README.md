# skills

Claude Code 用のスキル集。`gh skill install`（GitHub 公式、2026-04 リリース）で個別にインストールして使う。

```bash
gh skill install mrtry-lab/skills <skill-name> --agent claude-code --scope user
```

配布の形は 2 つある。

**skill**（`gh skill install`）— `skills/<name>/` が配布単位。単体で完結するものを置く。

- **`agile-*`** — **GitHub Project (v2) をベースにしたプロダクト開発ワークフロー** 専用。Epic → Story → Implementation Plan / Task → PR の 4 層 Issue 階層、GitHub Projects のステータス管理 / Backlog・Sprint・Overview ビュー / Workflows 連動、テンプレ強制構造、Issue Type による分類など、Project 機能をフル活用した運用を担う。詳細・前提条件・セットアップは **[docs/agile-workflow/](docs/agile-workflow/)** を参照
- **`deep-interrogation`** — 要約・メタ分析を深くする思考規範

**plugin**（`/plugin install`）— 複数の slash command や subagent を束ねるもの、および **複数 skill が資料を共有するもの**。共有資料は skill の配布単位の外に出てしまうため、plugin にして `${CLAUDE_PLUGIN_ROOT}` から参照する。

- **`create`** — Issue / PR / Agent Skill / subagent 定義を作る 4 skill。普通の GitHub プロジェクト向けの軽量版で、`skill` と `agent` はモデル別プロンプト最適化の差分表を共有する
- **`antigravity`** — Antigravity CLI (`agy`) へのタスク委譲

agile 運用の Issue 起票は `agile-*`、それ以外の普通のリポジトリは `/create:issue` という住み分け。

---

## 同梱スキル一覧

### agile-* — アジャイル運用ファミリー

ワークフロー全体像、前提条件、セットアップ手順は **[docs/agile-workflow/](docs/agile-workflow/)** を参照。

| skill | 役割 |
|---|---|
| [agile-craft-vision](skills/agile-craft-vision/) | `docs/vision/README.md` を対話で作成・更新 |
| [agile-create-epic](skills/agile-create-epic/) | Opportunity Canvas で Epic Issue を作成 |
| [agile-create-stories](skills/agile-create-stories/) | Epic を Story Mapping + Cynefin 分類で Story Issue 化 |
| [agile-refine-story](skills/agile-refine-story/) | Story の要件を PdO/QA 視点で詳細化 (受入基準・Outcome・ビジネスルール) |
| [agile-refine-implementation-plan](skills/agile-refine-implementation-plan/) | Story の sub-issue として Implementation Plan Issue を作成 (技術詳細・API 仕様・Task 分解) |
| [agile-decompose-task-from-implementation-plan](skills/agile-decompose-task-from-implementation-plan/) | Implementation Plan or 軽量 Story から Task Sub-issue に分解 |
| [agile-implement-task](skills/agile-implement-task/) | Task Issue → Plan mode → TDD → Draft PR |
| [agile-create-issue](skills/agile-create-issue/) | agile-* から呼ばれる Issue 作成共通スキル |
| [agile-create-pull-request](skills/agile-create-pull-request/) | agile-* から呼ばれる PR 作成共通スキル |
| [agile-setup-project](skills/agile-setup-project/) | 初回セットアップ用。GitHub Project の作成・Status オプション登録・shared references 生成を対話で完了 |
| [agile-update-skills](skills/agile-update-skills/) | agile-* スキル群と docs/agile-workflow/ を一括で最新化。定期実行可 |

### 思考・文章規範

| skill | 役割 |
|---|---|
| [deep-interrogation](skills/deep-interrogation/) | 要約・メタ分析を深くする自己尋問（self-grilling）の思考規範。grilling（容赦ない尋問・暗黙の明示化・推測せず環境で調べる・立場を取る）と『解像度を上げる』4視点（深さ/広さ/構造/時間）を束ね、症状でなく病因・根の機構まで掘る。summary/concept の生成・推敲時に適用 |

```bash
gh skill install mrtry-lab/skills deep-interrogation --agent claude-code --scope user
```

---

## 同梱プラグイン

skill 単体で配れないものは plugin にしてある。複数の slash command が要るもの、転送用 subagent や Node 実行スクリプトと一体で動くもの、そして **複数 skill が同じ資料を共有するもの**（skill 単位で配ると資料が複製され二重管理になる）。

```bash
/plugin marketplace add mrtry-lab/skills
/plugin install <plugin-name>@mrtry-lab
```

| plugin | 役割 |
|---|---|
| [create](plugins/create/) | Issue / PR / Agent Skill / subagent 定義を作る 4 skill。`/create:issue` `/create:pull-request` `/create:skill` `/create:agent`。skill と agent の生成は共通の `references/model-optimization.md`（Claude / GPT / Gemini の三層モデルと差分表）に沿う |
| [antigravity](plugins/antigravity/) | Claude Code から Google Antigravity CLI (`agy`) にタスクを委譲する。agent 定義の受け渡し、会話の再開、バックグラウンドジョブの回収に対応 |

---

## License

[MIT](LICENSE)
