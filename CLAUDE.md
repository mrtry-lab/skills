# CLAUDE.md

このリポジトリは **Claude Code 用の skill 集**。ここで作成・編集される skill はすべて Claude Code (CLI / IDE / Web) 上で実行されることを前提とする。新規 skill を作るとき、既存 skill を改修するときは、本ファイルの方針に従うこと。

---

## 大前提: Claude Code が提供するツールを活用する

skill の中の指示は、最終的に Claude Code の harness 上で実行される。harness は単なる「テキスト LLM」ではなく、複数の構造化ツール (AskUserQuestion / TaskCreate / ExitPlanMode / Read / Grep / Bash 等) を提供している。**「テキスト出力で対話する」だけで完結させず、適切なツールを組み合わせる** ことが UX 向上の鍵。

skill を書くときは、テキスト指示で済ますのではなく、対応する Claude Code ツールがないか必ず検討する。

### よく使うべきツールと使いどころ

| ツール | 使いどころ | 詳細 |
|---|---|---|
| **`AskUserQuestion`** | 選択肢が 2-4 個の有限な質問 | preset / mode / yes-no / 承認可否。`Other` は自動付与されるので「自由記述に逃げる保険」もある。`(Recommended)` を先頭オプションに付けると推奨が示せる |
| **`TaskCreate` / `TaskUpdate` / `TaskList`** | 5 ステップ以上ある skill の進捗管理 | Workflow の各 Step を Task として起こし、`in_progress` / `completed` を遷移させる。並列サブエージェントもレーンとして見える。途中中断 → 再開時の文脈復元が楽 |
| **`ExitPlanMode`** | Issue 起票 / PR 作成 / Project Status 変更 / Workflow 設定変更など、**外部状態を変える操作の直前** | Plan mode に入って計画を提示し、`ExitPlanMode` でユーザー承認を取る。読み取り系・対話系のゲートは普通のテキスト確認でよい |
| **`Read`** | リポジトリ内の既存実装・テンプレ・参考資料を読む | PDF / Notebook 対応もしている |
| **`Grep` / Bash `grep`** | ファイル横断検索 | Pattern + glob で素早く絞り込める |
| **`Bash`** | 同梱 `scripts/*.sh` の実行、`gh` / `jq` などの CLI 呼び出し | sed/jq の長いワンライナーは SKILL.md に書かず `scripts/` に切り出す |
| **`WebFetch`** | 外部の公式ドキュメント・ガイドを取得 | 引用元のリンクを残す前提で |
| **`Agent`** | サブエージェント並列起動 (Three Amigos 等) | 視点が独立する検査・レビューで真価を発揮 |

### 自由記述が要る箇所はテキスト対話を維持

ユーザーストーリーの文章、ミッション文、Outcome 仮説、API 仕様の詳細など、**4 択に押し込むと質が落ちる** ものは普通のテキスト対話で書いてもらう。AskUserQuestion を万能ツールとして使わない。

### Subagent 並列実行で認知負荷を下げる

`Agent` ツール (Claude Code の subagent) を使うと、独立した視点の検査を **並列で走らせて context を分離** できる。主エージェントは結果統合と意思決定に集中し、各視点の細かい論理は subagent に任せる。

**並列 subagent 化が効くパターン**:

1. **視点が独立する検査・レビュー** — Three Amigos (PdO / Dev / QA)、4 リスクチェック (価値 / UX / 実現可能性 / 事業) など、観点が直交していてマージすると質が落ちる場合。1 つの LLM に複数視点を持たせると認知が混ざるので、視点ごとに subagent を分ける
2. **画面 / 設定 / 状態の並列確認** — 例: Backlog / Sprint / Overview の 3 ビュー検査。3 ビューは独立して評価可能で、結果が出揃ったらまとめてユーザーに提示
3. **context を汚す探索** — リポジトリ内の類似実装を Read / Grep で大量に読む場合、`Explore` subagent に投げて要点だけ受け取ると主エージェントの context が軽くなる

**主エージェントの責務**:
- 同一メッセージ内で複数の `Agent` ツール呼び出しをまとめて、**真の並列実行** にする (逐次起動は遅い + 同期コスト)
- 各 subagent には **1 つの観点だけ** を持たせる。「PdO 視点と QA 視点を兼ねて検査して」のようなマージ指示は避ける
- 結果をマージしない。視点別に並べて提示し、矛盾はそのまま論点として出す
- 修正後の再検査は **未解消視点だけ** 起動。OK 判定の視点を再起動しない (context 節約)

**避けるべきケース**:
- ステップが順序依存 (前 step の結果が次 step の入力)
- 観点が 2 つしかない / 計算量が小さい (subagent 起動オーバーヘッドが効果を上回る)
- 自由対話が必要なフェーズ (subagent はユーザー対話に向かない)

実装例: `/agile:craft-vision` Step 4 (2 並列) / `/agile:refine-story` Step 8 (3 並列) / `/agile:refine-implementation-plan` Step 14 (3 並列) / `/agile:create-epic` 4 リスクチェック (5 並列) / `/agile:setup-project` smoke test view 確認 (3 並列)。

### Browser 操作 (Claude for Chrome 等) で Web UI を自動化する

GitHub Projects v2 の Workflow 設定 / View 作成、Organization の Issue Type 登録など、**Web UI でしか操作できない箇所**がある。Claude が browser を使える環境では、これらを **browser 操作で自動実行する** のが既定。

skill 側の正しい組み立て:

1. 実行直前に `AskUserQuestion` で「これから browser で <操作内容> を実行します。よろしいですか?」と必ず確認する (外部状態を変える操作なので承認ゲート必須)
2. 承認されたら skill 同梱の `references/browser-*.md` を `Read` して指示書を取り出し、browser に渡して実行
3. 完了後 screenshot をユーザーに提示して結果確認
4. browser が利用できない / 操作が失敗した場合の **手動 fallback** として、URL + 手順をテキストで案内する代替パスも skill 内に残しておく

指示書は要素のラベルテキスト・期待する画面遷移・成功条件・失敗時のフォールバックを明示する。実装例は `plugins/agile/skills/setup-project/references/browser-issue-types.md` / `browser-workflows.md` / `browser-views.md` 参照。

---

## Skill 作成時のチェックリスト

新規 skill を作成 / 既存 skill を改修するとき、以下を確認:

- [ ] **冒頭ポインタ 3 行を入れる** — AskUserQuestion / TaskCreate / ExitPlanMode の利用方針 (`plugins/agile/skills/*/SKILL.md` を参照、文言は揃える)
- [ ] **多段階 (5+ Step) なら Workflow 図を mermaid で書く** — `flowchart TB` で Step 名 + 矢印
- [ ] **人間承認ゲート** を SKILL.md 末尾の「決定境界」セクションに列挙する。Issue/PR/Status 系は Plan mode に乗せる
- [ ] **決定境界の Plan mode 定型は `references/agile-workflow/concepts/ai-decision-boundary.md` への参照 1 行にする** — 「Plan mode の活用」定型段落を SKILL.md 側に再掲しない (スキル固有の承認ゲート列挙だけを書く)
- [ ] **不可逆操作の前に `ExitPlanMode` を呼ぶ** ように Step 説明で明示する
- [ ] **NEVER アンチパターン** を末尾に列挙 (やってはいけない操作を具体化)
- [ ] **References** セクションに参考にした書籍 / 記事 / フレームワークを列挙
- [ ] **長い処理は `scripts/*.sh` に切り出す** — SKILL.md にインライン bash の長文を書き戻さない
- [ ] **テンプレートは `templates/`、参考資料は `references/` に分離** する

---

## どの plugin に置くか

このリポジトリは plugin marketplace で、**skill はすべて `plugins/<name>/skills/` に置く**。`gh skill install` 用の素の `skills/` は持たない。plugin にまとめることで、複数 skill が同じ資料 (`references/`) やスクリプト (`scripts/`) を 1 箇所だけ持って共有でき、slash command や subagent 定義も同じ配布単位に同梱できる。

新しい skill をどの plugin に入れるかは、**運用の文脈を共有するか** で決める。

- 特定のワークフロー (agile 運用など) の中でだけ意味を持ち、その文脈の資料を読むなら → そのワークフローの plugin
- どのリポジトリでも単体で使えるなら → `general`

新しい plugin を立てるのは、**独立した運用体系** を持つとき (専用の設定ファイル、専用の概念ドキュメント、他と混ぜると認知が混ざる語彙) に限る。skill が 1 つ増えるたびに plugin を作らない。

### 他 plugin の skill を呼ぶなら `dependencies` に書く

plugin.json は `dependencies` を取る。文字列 (`"general"`) か `{"name": "general", "version": "~0.1.0"}` の配列で書く。**有効化すると依存先も連鎖して有効になり、依存されている plugin は先に無効化できない。**

```json
{ "name": "workflow", "dependencies": ["general"] }
```

`${CLAUDE_PLUGIN_ROOT}` は **自分の plugin ルートしか指さない**。依存を宣言しても他 plugin のファイルパスは解決できないので、**共有できるのは skill / agent の呼び出しだけ** である (`Skill(general:deep-interrogation)` のように名前で呼ぶ)。資料やスクリプトを共有したいなら、同じ plugin に入れるか、実体を両方に置く。

実例は `plugins/workflow` (`/workflow:coding` が要件を掘る段で `/general:deep-interrogation` を呼び、レビューの段で同じ plugin の `/workflow:review` を呼ぶ)。`verify-findings.py` は両 plugin が持っているが、**契約が違うので共有ではなく派生** である (散文向けと差分向けで照合の単位が違う)。

plugin が内部でだけ使う skill は `user-invocable: false` を付ける。

### 「毎回 X する」は skill ではなく hook にする

skill / CLAUDE.md に「毎回 X しろ」と書いても、実行するかどうかは Claude の判断を経由する。**書き込みのたびに必ず走ってほしい検査は hook にする** — harness が実行するので、モデルが忘れても走り、失敗すれば Claude に差し戻される。

hook は plugin の配布物とは独立させ、`hooks/<name>/` に実体と README を置いて `~/.claude/hooks/` へコピーしてもらう。実例は `hooks/mermaid/`（Mermaid 構文検証）。plugin 側は hook の存在を前提にせず、hook が無くても動く状態を保つ。

---

## ディレクトリ構成

```
.claude-plugin/
└── marketplace.json      # plugin marketplace の定義 (plugins/ 配下を列挙)

plugins/<plugin-name>/
├── .claude-plugin/plugin.json
├── commands/             # slash command (/<plugin>:<command>)
├── agents/               # subagent 定義
├── skills/<skill-name>/  # skill (/<plugin>:<skill-name> で呼ぶ)。plugin 内部専用にするなら user-invocable: false
│   ├── SKILL.md          # スキル本体 (frontmatter + 本文)
│   ├── scripts/          # その skill だけが使うスクリプト (任意)
│   ├── templates/        # その skill だけが使うテンプレ (任意)
│   └── references/       # その skill だけが読む資料 (任意)
├── references/           # 複数 skill が共有する資料 (${CLAUDE_PLUGIN_ROOT}/references/ で参照)
├── templates/            # 複数 skill が共有するテンプレ (同上)
├── scripts/              # 複数 skill が共有する実行スクリプト + tests/
└── README.md

hooks/<hook-name>/        # Claude Code の hook (~/.claude/hooks/ へコピーして使う)
├── README.md             # セットアップ手順 + settings.json への追記例
└── ...                   # 実体 (スクリプト + package.json 等)
```

### 複数 skill が資料を共有するときは plugin にする

複数の skill が同じ資料を起動のたびに読むなら、資料を plugin 直下の `references/` に 1 箇所だけ置いて `${CLAUDE_PLUGIN_ROOT}/references/<file>` で参照する。各 skill に複製すると必ずズレ、毎回 `curl` させるとネットワーク必須になりオフラインで壊れる。

`general` プラグインでは `create-skill` と `create-agent` が `references/model-optimization.md` を共有している。`agile` プラグインはさらに規模が大きく、11 skill が `references/agile-workflow/` (概念定義 13 ファイル) と `scripts/` (Status 更新・iteration 操作の共通シェル) を共有している。

**plugin の `references/` に symlink を張らない。実体を置く。** リポジトリの別ディレクトリを正にして symlink で参照すると、`sparsePaths` で `plugins/` だけを切り出した clone、`git-subdir` / `archive` ソース、`core.symlinks=false` が既定の Windows のいずれでもリンクが切れる。plugin が単体で完結するよう、資料そのものを `plugins/<name>/references/` に置く。

**plugin 同梱のファイルを `curl` で取りに行かない。** 利用者リポジトリへ配置するテンプレ (`*.json.template`) や資料の写しも、plugin の `templates/` / `references/` に同梱して**そこからコピーする**。raw URL から取ると、インストールされている plugin のバージョンと取得内容がズレるうえ、オフラインで壊れる。実例は `plugins/agile/scripts/fetch-docs.sh` (同梱 `references/agile-workflow/` を `cp -R`) と `generate-github-projects-ref.sh` (同梱 `templates/*.json.template` を `jq` で埋める)。

`plugins/agile/references/agile-workflow/concepts/` は **agile 運用そのものの概念** だけを置く。Claude Code 固有の指示 (AskUserQuestion の使い方等) はこのディレクトリには入れない (本ファイル CLAUDE.md か plugins/<name>/skills/<skill>/SKILL.md に書く)。

---

## 命名規約

- **Skill 名**: `[動詞]-[名詞]` 形式 (例: `create-stories`, `refine-story`, `decompose-task-from-implementation-plan`)。plugin 配下の skill は plugin 名が scope になるので、skill 名に plugin 名を重ねない (`agile` plugin の `refine-story` を `agile-refine-story` にしない)
- **設定ファイル**: JSON (`.json.template`)。markdown はデータ保存に使わない (jq で構造化アクセスするため)
- **ファイル内日付フィールド** (`最終更新: {YYYY-MM-DD}` 等) は書かない — git の履歴で十分

---

## 同一リポジトリで複数 application を扱う場合

モノレポ 1 つに複数プロダクト (例: `fieldnote` と `studio` の 2 アプリ) を載せて agile plugin を運用するケース。それぞれ別の GitHub Project / 別のチーム前提を持つ可能性があるので、設定ファイルを **アプリ別に分割** する。

### 命名規約

| 単一アプリ (default) | 複数アプリ |
|---|---|
| `.claude/skills/references/github-projects.json` | `.claude/skills/references/github-projects.<app>.json` |
| `.claude/skills/references/team-context.json` | `.claude/skills/references/team-context.<app>.json` |

`<app>` 部分はリポジトリで一意なアプリ識別子。kebab-case 推奨 (例: `github-projects.fieldnote.json`, `team-context.studio.json`)。

### Skill 実行時の解決ロジック

各 skill は `.claude/skills/references/` を読む前に、**ユーザーとの会話の文脈から対象アプリを特定する**:

1. ユーザーの発言や直前の状況に明示的なアプリ名 (例: 「fieldnote の Story を refine して」) があれば、それを採用 → `github-projects.fieldnote.json` を読む
2. 不明な場合は `ls .claude/skills/references/` で候補を列挙し、`AskUserQuestion` で「どのアプリの設定で動かしますか?」と選択させる
3. 単一アプリ (`github-projects.json` だけ存在) なら追加の確認は不要、そのまま使う

スクリプト (`update-issue-status.sh`, `generate-team-context.sh`, `generate-github-projects-ref.sh`) はアプリ名を引数 or env で受け取れるようになっている。SKILL の指示でも、アプリが特定できたらスクリプトに `<app>` を渡す。

### docs/vision/ の扱い

複数アプリの場合、Vision も `docs/vision/<app>/README.md` のようにアプリ別に分ける (例: `docs/vision/fieldnote/README.md`, `docs/vision/studio/README.md`)。`/agile:craft-vision` 実行時はどのアプリの Vision か質問してから書き込み先を決める。

---

## agile プラグインについて

agile 運用ワークフロー専用の 11 skill が `plugins/agile/skills/` に配置されている。呼び出しは `/agile:refine-story` のように plugin 名を scope として付ける。ワークフロー全体像・運用ガイド・前提条件は **[plugins/agile/references/agile-workflow/](plugins/agile/references/agile-workflow/)** を参照。

利用者の典型的な導入手順:
1. `/plugin marketplace add mrtry-lab/skills`
2. `/plugin install agile@mrtry-lab` (11 skill と概念ドキュメントが一度に入る)
3. `/agile:setup-project` を実行 (GitHub Project の用意と設定ファイル生成)

更新は `/plugin update agile`。利用者リポジトリ側に写しを置く `docs/agile-workflow/` だけ `plugins/agile/scripts/fetch-docs.sh` が担う。

---

## workflow プラグインについて

`/workflow:review` と `/workflow:coding` の 2 skill、`workflow:review-supervisor` agent。**複数モデルで開発を回す作業体制** を持つ。`general` に依存し、外部 CLI (`codex` / `agy`) にも依存する。

2 つの skill は **入れ子** になっている。`review` が「3 体を当てて裁定まで返す」で内側に完結し、`coding` がその外側に「要件を掘る → タスクへ割る → 実装 → `review` → 差し戻し」のループを持つ。**`coding` はレビューの中身を持たない** — 二重に持つと必ず片方だけ直してズレるので、Step 7 で `Skill(workflow:review)` に丸ごと委ねている。共有する資料 (`references/roles.md` `references/delegation.md`) と契約 (`schemas/` `scripts/verify-findings.py`) は plugin 直下に 1 箇所だけ置く。

設計の中心は 2 つある。skill を書き足すとき、この 2 つを壊さないこと。

1. **役をモデルの「意見」で増やさず、能力の非対称で割る。** Bash を持つ体だけが実行検証を、リポジトリを読める体だけが静的レビューを、差分だけ見る体が接地レビューを担う。3 体に同じ指示を出すと、**一番弱い体に渡せるものが全体の天井になる**
2. **形の門と実在の門を分ける。** `--output-schema` / `--json-schema` は構文しか見ないので、引用の実在は `scripts/verify-findings.py` が別に検査する。前段が効かなくても後段が落とすので、**schema が効くことを前提にした設計にしない**

モデル ID はどちらの SKILL.md 本文にも書かず、`references/delegation.md` の差分表 (確認日つき) から引く。同一ベンダー・同一世代の別モデルで検出箇所が数倍違った実測があり、本文に埋めると次の世代で古い処方が固定される。

---

## 関連ドキュメント

- `plugins/agile/references/agile-workflow/README.md` — agile ワークフロー全体像
- `plugins/agile/references/agile-workflow/operations.md` — Status フロー / 用語マッピング
- `plugins/agile/references/agile-workflow/concepts/` — 各種概念の深掘り (Cynefin / Three Amigos / Outcome Done / Strategy 等)
