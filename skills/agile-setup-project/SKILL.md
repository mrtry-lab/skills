---
name: agile-setup-project
description: "agile-* スキル群を動かすための GitHub Project (v2) を対話的にセットアップする。デフォルトは Project Template `mrtry-lab/Agile Project Sample` からのコピー (Status 8 options / Iteration field 180 日 / 3 Views / Workflows が初期状態で揃う)。template 不使用の新規作成 / 既存 Project の取り込みも選択可能。引き継ぎ状況を自動検査し、不足項目だけ手動補完に降りる。Issue Type 確認、shared references の生成までを 1 セッションで完了。Triggers: agile project setup, project setup, agile セットアップ, GitHub Projects 設定, github-projects.json 作成, agile 導入, プロジェクトセットアップ, テンプレートからコピー, project template copy."
---

# Agile Project Setup

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

`agile-*` スキル群が前提とする GitHub Project (v2) の構成を、対話で 1 回流すだけで揃える。やる範囲は次のとおり:

- Issue Type の登録確認 (Epic / Story / Implementation Plan / Task)
- GitHub Project (v2) の用意 — **3 経路** (Template からコピー (Recommended) / 新規作成 / 既存 Project の取り込み)。詳細は Step 4
- 引き継ぎ状況の自動チェック — Status options / Iteration field / Workflows / Views を skill が検査し、不足項目だけ該当 Step に降りる
- `shared/references/github-projects.json.template` からプロジェクト固有値を埋めて `.claude/skills/references/github-projects.json` を生成

## When to Use

- `agile-*` スキル群を初めて自分のプロジェクトに導入するとき
- Project は作ったが `.claude/skills/references/github-projects.json` をまだ作っていない / 古いとき
- Status オプションやビューの設定がバラついていて整えたいとき

## When NOT to Use

- agile 系を使わず軽量版 (`create-issue` / `create-pull-request`) だけで十分な場合 — Project 設定は不要
- 既に `.claude/skills/references/github-projects.json` が動いていて、変更したい箇所がピンポイントな場合 — 該当箇所を直接編集する方が速い

## Workflow

```mermaid
flowchart TB
  pre["1. 前提チェック"]
  it["2. Issue Type 確認"]
  ctx["3. チームコンテキストヒアリング"]
  proj_ask["4. Project 用意 (3 択)"]
  template["4a. Template からコピー\n(copyProjectV2 + 引き継ぎチェック)"]
  new_proj["4b. 新規作成 (Template 不使用)"]
  existing_proj["4c. 既存 Project を取り込む\n(assert で不足検出)"]
  status["5. Status オプション登録\n+ Iteration フィールド作成"]
  wf["6. Workflows 設定"]
  views["7. 推奨ビュー作成案内\n(Backlog / Sprint / Overview)"]
  refs["8. shared references 生成"]
  docs["9. agile-* スキルと\nドキュメントの一括取得"]
  smoke["10. 動作確認 (Smoke Test)"]
  summary["11. 完了サマリー"]

  pre --> it --> ctx --> proj_ask
  proj_ask -->|Template| template
  proj_ask -->|新規| new_proj --> status
  proj_ask -->|既存| existing_proj
  template -->|全 OK| refs
  template -->|不足あり| status
  existing_proj -->|全 OK| refs
  existing_proj -->|不足あり| status
  status --> wf --> views --> refs
  refs --> docs --> smoke --> summary
```

---

## Step 1: 前提チェック

同梱スクリプトで gh 認証と `project` スコープを確認:

```bash
bash <skill-dir>/scripts/check-prereqs.sh
```

(skill-dir は `~/.claude/skills/agile-setup-project/` か `<project>/.claude/skills/agile-setup-project/`。以降同じ)

スクリプトが exit code 2 (project スコープ不足) を返したら `gh auth refresh -s project,read:org` を案内する。

ユーザーに「対象 Organization 名」と「Project の対象 Repository（あれば）」を確認する。

---

## Step 2: Issue Type 確認

`Epic` / `Story` / `Implementation Plan` / `Task` の 4 つの Issue Type が Organization に登録されている必要がある。**登録自体は GraphQL API / gh CLI とも未対応**で Web UI 操作が必須だが、**登録済みか否かの判定は GraphQL で可能** なので assertion script を使う。

### 1. assertion で現状チェック

```bash
bash <skill-dir>/scripts/assert-issue-types.sh --org <ORG>
```

- **exit 0**: 4 種類すべて登録済み → Step 3 へ
- **exit 1**: 不足あり、stdout に `MISSING_ISSUE_TYPES=Story,Task` のように出る → Step 2-2 で登録案内
- **exit 2**: Org が見つからない → ユーザーに確認

### 2. 未登録分の登録案内 (exit 1 のときのみ)

`MISSING_ISSUE_TYPES` の値をユーザーに伝え、`AskUserQuestion` で「browser で登録するか / 手動でやるか」を聞く。

**browser で操作**: `Read` で `<skill-dir>/references/browser-issue-types.md` を読み込み、不足分だけ登録する。

**手動 fallback**:

> Organization Settings → Planning → Issue types に移動し、不足分 (`<MISSING_ISSUE_TYPES>`) を登録してください。
> URL: `https://github.com/organizations/<ORG>/settings/issue-types`
>
> 色やアイコンの選択肢は自由。

登録後、もう一度 `assert-issue-types.sh` を流して exit 0 を確認してから Step 3 へ。

| Issue Type | 主責務 |
|------------|--------|
| Epic | プロダクト機会 (Opportunity Canvas) |
| Story | PdO/QA 視点の要件 (受入基準・Outcome 仮説・ビジネスルール) |
| Implementation Plan | Dev リード視点の戦略 (技術詳細・API 仕様・Task 分解) |
| Task | 1 PR 単位の実装作業 |

確認できたら次へ。4 つ揃わないと agile-* スキルは Issue 作成時にエラーになる。

---

## Step 3: チームコンテキストヒアリング

agile-* スキル群の閾値（タイムボックス・Epic 同時数・ペルソナ数など）はチームの稼働状況に依存する。フルタイムチームと副業チームで同じ閾値を使うと、前者は緩すぎ、後者は厳しすぎになる。本ステップで前提を聞き取って `~/.claude/skills/references/team-context.json`（または利用先プロジェクトの `.claude/skills/references/team-context.json`）に保存し、各 agile-* スキルが参照できるようにする。

### ヒアリング項目 (Q1-Q8)

| # | 質問 | 形式 |
|---|---|---|
| Q1 | チーム体制 (フルタイム / 混合 / 副業) | `AskUserQuestion` |
| Q2 | メンバー数 | テキスト |
| Q3 | 週合計稼働時間 — Q1 と合わせてプリセット (軽量 / 標準 / 集中) を自動判定 | テキスト |
| Q4 | チーム固有事情 (任意) | テキスト |
| Q5 | リポジトリ構成 (`MONOREPO` / `MULTI_REPO`) | `AskUserQuestion` |
| Q6 | 機能実装の分割パターン (`USE_CASE` / `LAYER` / `COMPONENT` / `VERTICAL_SLICE` / `CUSTOM`) | `AskUserQuestion` |
| Q7 | 基盤・インフラ系改修の扱い (`INLINE` / `SEPARATE_PR` / `N_A`) | `AskUserQuestion` |
| Q8 | Task 1 個 = 何か (人間語 1 行) | テキスト |

**MANDATORY**: ヒアリングを始める前に `Read` で `<skill-dir>/references/team-hearing.md` を読み込むこと。質問文・選択肢の具体例・プリセット判定表・聞き方の共通ルール (技術キーで聞き返さない等) はすべてそこに定義されており、本書の一覧だけを頼りに自分の言葉で質問しない。

ヒアリングが終わったら、回答値を次のスクリプトに渡して `team-context.json` を配置する。

### team-context.json.template の取得とプレースホルダ置換

同梱スクリプトで一括処理:

```bash
bash <skill-dir>/scripts/generate-team-context.sh \
  --preset light \
  --type SIDE_PROJECT \
  --members 3 \
  --hours 15 \
  --repo-type MONOREPO \
  --task-split USE_CASE \
  --infra SEPARATE_PR \
  --task-unit-desc "1 ユースケース分の BE+FE 統合 PR、DB migration は別 PR"

# 同一リポジトリで複数アプリ運用する場合は --app を付ける
bash <skill-dir>/scripts/generate-team-context.sh ... --app fieldnote
# → .claude/skills/references/team-context.fieldnote.json に出力
```

- `--preset` (`light` / `standard` / `focused`) でチーム稼働時間に応じた 8 閾値が自動で埋まる
- `--repo-type` / `--task-split` / `--infra` / `--task-unit-desc` はヒアリング結果をそのまま渡す
- 単一アプリのときは出力先デフォルト `.claude/skills/references/team-context.json`、`--app <name>` 指定時は `team-context.<name>.json`
- 同一リポジトリで複数アプリを扱う場合は、Step 1 でアプリ識別子を確認しておき、ここで `--app` に渡す (詳細はリポジトリルートの `CLAUDE.md` 参照)
- スクリプトはプレースホルダ未置換が残っていないかを終端でチェックする (`generate-github-projects-ref.sh` と同じ挙動、Step 8 参照)

### 設定なしでも動く（軽量プリセットがデフォルト）

`team-context.json` が配置されていない場合、agile-* スキル群は **軽量プリセット**（副業チーム想定）をデフォルトとして動作する。最初は team-context なしで始めて、運用しながら必要を感じたタイミングで作成しても OK。

---

## Step 4: Project 用意

ユーザーに **3 択** を `AskUserQuestion` で提示する:

| label | description |
|---|---|
| Template からコピー (Recommended) | `mrtry-lab/Agile Project Sample` を copyProjectV2 で複製。Status 8 options / Iteration field 180 日 / 3 Views / Workflows が初期状態で揃う。引き継ぎ状況を skill が自動チェック、全 OK なら Step 5/6/7 をスキップして Step 8 へ直行 |
| 新規作成 (Template 不使用) | `gh project create` で空 Project を作って Step 5/6/7 を手動で通す |
| 既存 Project を取り込む | 既に手動構成した Project を使う。Step 5 で options 不足を検査、Workflows / Views も同様に補完案内 |

ユーザーが Template 経路を選んだら **Step 4a** へ。新規 / 既存なら **Step 4b / 4c** に進む。

### Step 4a: Template からコピー

#### 4a-1. Template source と新 Project タイトルを確認

- Template source default: `mrtry-lab/Agile Project Sample` (= owner=mrtry-lab, number=3)
- ユーザーが別 template を持っていれば override 可能 (テキスト対話で `<owner>/<number>` を受ける)
- 新 Project の owner (dest-owner): ユーザーの Org or User
- 新 Project のタイトル: ユーザーから入力

#### 4a-2. `copy-from-template.sh` でコピー実行

```bash
eval "$(bash <skill-dir>/scripts/copy-from-template.sh \
  --source-owner mrtry-lab \
  --source-number 3 \
  --dest-owner <DEST_OWNER> \
  --title "<NEW_TITLE>")"
```

スクリプトが `copyProjectV2` mutation を実行、新 Project の各種 ID (PROJECT_ID / STATUS_FIELD_ID / OPT_PLANNING ... OPT_DONE / ITERATION_FIELD_ID / CURRENT_ITERATION_ID) を env-var 形式で stdout に出力 → `eval` で current shell に取り込む。

`exit 2` (source not template) / `exit 3` (copy 失敗) / `exit 4` (ID 抽出失敗) はそれぞれ案内文を出して中断。

#### 4a-3. 引き継ぎ状況を 4 つの assertion script で検査

各 assert スクリプトを並列に呼び、exit code と stdout で不足を判定:

```bash
# Status options 8 件揃ってるか
bash <skill-dir>/scripts/assert-status-options.sh --owner <DEST_OWNER> --number <NUMBER>
STATUS_OK=$?

# Iteration field (duration=180, current iteration あり)
bash <skill-dir>/scripts/assert-iteration-field.sh --owner <DEST_OWNER> --number <NUMBER>
ITERATION_OK=$?

# Workflows (Item closed ON / Auto-add OFF / Auto-close OFF)
bash <skill-dir>/scripts/assert-workflows.sh --owner <DEST_OWNER> --number <NUMBER>
WORKFLOWS_OK=$?

# Views (Backlog / Sprint / Overview)
bash <skill-dir>/scripts/assert-views.sh --owner <DEST_OWNER> --number <NUMBER>
VIEWS_OK=$?
```

各 script は exit 0 / 1 を返し、不足があるときは stdout に `MISSING_STATUS_OPTIONS=...` / `ITERATION_FIELD_MISSING=true` / `WORKFLOW_AUTO_CLOSE_ENABLED=true` / `MISSING_VIEWS=...` のような env-var を出力する。

判定:

- **全 exit 0** → 引き継ぎ完了。**Step 5 / 6 / 7 をスキップして Step 8 (shared references 生成) に直行**
- **exit 1 が混じる** → 不足項目をユーザーに提示し、対応する Step に降りる:
  - `STATUS_OK != 0` or `ITERATION_OK != 0` → **Step 5** (Status options + Iteration field) のうち不足分を実行
  - `WORKFLOWS_OK != 0` → **Step 6** (Workflows 設定) を実行
  - `VIEWS_OK != 0` → **Step 7** (Views 作成) を実行

skill 側は条件分岐で必要な Step だけを通す。揃った項目は再実行しない。

### Step 4b: 新規作成 (Template 不使用)

`gh project create --owner <ORG> --title "<Project Name>"` で空 Project を作り、出力の `Project URL` / `Project Number` を控える。その後 **Step 5 / 6 / 7 を全て通す** 必要がある。

### Step 4c: 既存 Project を取り込む

`gh project list --owner <ORG>` の一覧から対象を選んでもらい、その Number を控える。Step 4a-3 と同じ 4 つの assert スクリプト (`assert-status-options.sh` / `assert-iteration-field.sh` / `assert-workflows.sh` / `assert-views.sh`) を流して不足項目を検出 → 該当 Step (5/6/7) だけ降りる。全 OK なら Step 8 へ直行。

### Project ID と Status Field ID を取得 (4b / 4c の場合)

`gh project field-list <NUMBER> --owner <ORG> --format json` の出力から Project ID と Status フィールドの有無を控える (Status フィールドがあれば既存 Option を取り込み、なければ Step 5 で作成)。

---

## Step 5: Status オプション登録

agile-* スキルは以下の 8 オプションを Status フィールドの値として参照する:

```
In Planning → In Plan Refinement → In Plan Review → Ready → In Coding Progress
  → In Code Review → Awaiting sprint review → Done
```

`Awaiting sprint review` は子 Plan/Task が全 Done になった Story が受け入れ確認待ちで一時的に滞留する Status。`/agile-sprint-review` が verify して Done に進める。

### Status フィールド作成 / 既存チェック

同梱スクリプトで実行:

```bash
bash <skill-dir>/scripts/setup-status-field.sh \
  --owner <ORG> --project <NUMBER>
```

挙動:
- Status フィールドが未作成 → `gh project field-create` で 8 オプション一括登録
- Status フィールドが既存 → スキップ。期待される 8 オプション一覧を出力するので、不足があれば Web UI または GraphQL `updateProjectV2Field` で追加。既存 field に option を追加する場合、既存 option の id を引数に含めて全 option を渡し直す (id を渡さないと再生成される)

### Option ID の取得

オプション登録後にもう一度 `gh project field-list <NUMBER> --owner <ORG> --format json` を実行し、各オプションの `id` を控える。Step 8 でプレースホルダ置換に使う。

### Iteration フィールド作成 (Sprint View 用)

Sprint View は `iteration:@current` でスコープする設計なので、Project に Iteration field を 1 つ追加する。**期間 (duration) は 180 日 (約半年) 固定**。日付ベースの auto-advance を実質起こさないためで、preset 選択は行わない。

#### Iteration field 作成

同梱スクリプトで実行 (createProjectV2Field + 初回 iteration "Iteration 1" の生成を一括処理。start-date は今日、duration は 180 日がデフォルト):

```bash
eval "$(bash <skill-dir>/scripts/setup-iteration-field.sh --project-id "$PROJECT_ID")"
```

`ITERATION_FIELD_ID` / `CURRENT_ITERATION_ID` が env-var 形式で出力されるので `eval` で取り込み、Step 8 のプレースホルダ置換に使う。`exit 2` (field 作成失敗) / `exit 3` (初回 iteration 生成失敗) はエラー内容を提示して中断。

**future iteration は pre-create しない**: 180 日経って current iteration の期限が切れた時、`@current` は空になる (= Sprint Board 空)。次 iteration が必要になったら手動で作成する運用。これで「ユーザー操作以外で Story が動かない」設計が成立する。

> 補足: Web UI での作成は `browser-iteration-field.md` を参照。browser MCP がある環境では skill が代行できる。手動 fallback は `https://github.com/orgs/<ORG>/projects/<NUMBER>/settings` → New field → Iteration → duration を 180 に指定。

---

## Step 6: Workflows 設定

GitHub Projects 標準 Workflow を設定する。**ビュー作成 (Step 7) より先に実行する**: ビューの filter 設計が Workflow 挙動と整合している必要があるため。

GitHub Projects v2 の Workflow API は読み取り限定 (`deleteProjectV2Workflow` のみ存在し、enable / update mutation は未提供) なので、**Web UI 操作が必須**。

### 実行方法 (browser 操作が主、手動が fallback)

**Claude が browser で操作する** のが既定。実行前に `AskUserQuestion` でユーザーに「これから browser で Workflows 設定 (Item closed を有効化、Auto-add to project / Auto-close issue を無効化) を実行します。よろしいですか?」を確認してから着手する。

`Read` で `<skill-dir>/references/browser-workflows.md` を読み込み、`<ORG>` (Step 1 で確認した Owner) / `<NUMBER>` (Step 4 で確認した Project Number) を実値に置換して browser を操作。完了後、各 Workflow の有効/無効状態を screenshot で確認。

**手動 fallback**: browser が利用できない場合は、同じ `references/browser-workflows.md` を `Read` し、URL・各 Workflow の ON/OFF 設定手順と理由をそのままユーザーに手動手順として提示する (SKILL.md 側には転記しない。設定値の正は指示書側)。

それでも Workflow が使えない場合 (組織ポリシー等) は **手動運用に切り替え** を選ぶ: Status 更新は手動で行う運用にし、完了サマリーに「手動運用」と記載する。

---

## Step 7: 推奨ビュー作成案内

`gh` CLI / GraphQL API ともに View 作成・編集 mutation が未提供 (`createProjectV2View` 等が存在しない)。**Web UI 操作が必須**。

### 実行方法 (browser 操作が主、手動が fallback)

**Claude が browser で操作する** のが既定。実行前に `AskUserQuestion` でユーザーに「これから browser で 3 つのビュー (Backlog / Sprint / Overview) を作成します。よろしいですか?」を確認してから着手する。

`Read` で `<skill-dir>/references/browser-views.md` を読み込み、`<ORG>` (Step 1 で確認した Owner) / `<NUMBER>` (Step 4 で確認した Project Number) を実値に置換して browser を操作。指示書には既存 View の削除 / Parent issue フィールド存在チェック / Backlog / Sprint / Overview の 3 View 作成 (Layout / Group by / Filter / Show hierarchy の設定値含む) が含まれる。完了後、各 View URL を skill 呼び出し元に返す。

**手動 fallback**: browser が利用できない場合は、同じ `references/browser-views.md` を `Read` し、各 View の設定値 (Filter 文字列含む) と補足説明をそのままユーザーに手動手順として提示する。Filter 文字列は指示書の記載が正で、SKILL.md 側には転記しない (二重管理でズレるため)。

---

## Step 8: shared references 生成

`mrtry-lab/skills/shared/references/github-projects.json.template` を取得し、ここまでで集めた値で置換して `.claude/skills/references/github-projects.json` に書き出す。**Step 3 で team-context.json.template も同じディレクトリに配置済み**であることを確認する（未済なら Step 3 のコマンドを再実行）。

### 値の整理

これまでに集めた値:

| プレースホルダ | 値 |
|---|---|
| `<YOUR_PROJECT_NAME>` | Step 4 で確認した Project 名 |
| `<YOUR_GITHUB_ORG>` | Step 1 で確認した Org 名 |
| `<YOUR_PROJECT_NUMBER>` | Step 4 で確認した Number |
| `<YOUR_PROJECT_ID>` | Step 4-4 の `field-list` 出力 |
| `<YOUR_STATUS_FIELD_ID>` | 同上 |
| `<STATUS_OPTION_ID_IN_PLANNING>` 〜 `<STATUS_OPTION_ID_DONE>` | Step 5 終了後の `field-list` 出力 |
| `<STATUS_OPTION_ID_AWAITING_REVIEW>` | Step 5 終了後の `field-list` 出力 (Awaiting sprint review の option id) |
| `<YOUR_ITERATION_FIELD_ID>` | Step 5 の Iteration field 作成で控えた `ITERATION_FIELD_ID` |
| `<CURRENT_ITERATION_ID>` | Step 5 の Iteration 生成で控えた `CURRENT_ITERATION_ID` (8 桁 hex) |

### 置換と書き出し

同梱スクリプトに env var で値を渡して実行:

```bash
PROJECT_NAME="My Project" \
OWNER="my-org" \
NUMBER=1 \
PROJECT_ID="PVT_xxx" \
STATUS_FIELD_ID="PVTSSF_xxx" \
OPT_PLANNING="xxx" \
OPT_PLAN_REFINEMENT="xxx" \
OPT_PLAN_REVIEW="xxx" \
OPT_READY="xxx" \
OPT_CODING="xxx" \
OPT_CODE_REVIEW="xxx" \
OPT_AWAITING_REVIEW="xxx" \
OPT_DONE="xxx" \
ITERATION_FIELD_ID="PVTIF_xxx" \
CURRENT_ITERATION_ID="xxxxxxxx" \
  bash <skill-dir>/scripts/generate-github-projects-ref.sh

# 複数アプリ運用なら APP_NAME も付ける
APP_NAME="fieldnote" PROJECT_NAME=... bash <skill-dir>/scripts/generate-github-projects-ref.sh
# → .claude/skills/references/github-projects.fieldnote.json に出力
```

各値の取得元:
- `PROJECT_NAME` / `OWNER` / `NUMBER`: Step 4 で取得
- `PROJECT_ID` / `STATUS_FIELD_ID` / `OPT_*`: `gh project field-list <NUMBER> --owner <OWNER> --format json` の出力から抽出

GNU sed / BSD sed を自動判別。未置換のプレースホルダが残った場合は WARN を出して exit 1 する。

### user scope に置きたい場合

複数プロジェクトで使い回したい場合は出力先を `~/.claude/skills/references/github-projects.json` にする (`OUTPUT=~/.claude/skills/references/github-projects.json` を env で指定)。ただし Project ID 等が異なる別プロジェクトを跨ぐ場合はプロジェクト個別に project scope に置く方が安全。

---

## Step 9: agile-* スキルとドキュメントの一括取得

各 agile-* スキル本体と `docs/agile-workflow/` (判定基準・概念定義・用途マッピング・Status フロー) は対象プロジェクトに揃っている必要がある。これらを **`/agile-update-skills` に委譲して一括取得** する (同梱の `scripts/update.sh` が `gh skill install` ループと curl フェッチを実行)。

> 続けて `/agile-update-skills` を実行してください。このスキルは同梱スクリプト `scripts/update.sh` を呼び出し、以下を一括で行います:
> 1. 全 agile-* スキル (10 個 + agile-update-skills 自身) を `gh skill install` で配置
> 2. `docs/agile-workflow/` 配下 12 ファイル (README / setup / operations + concepts/ 9) を curl で取得 (配置先はユーザー指定、デフォルト `docs/agile-workflow/`)

`/agile-update-skills` は単独でも呼べる: agile-* の最新版に追従したいとき / `docs/agile-workflow/` を更新したいときに定期実行できる。詳細は `agile-update-skills/SKILL.md` 参照。

委譲後、配置完了をユーザーに確認して Step 10 へ。

---

## Step 10: 動作確認 (Smoke Test)

ここまでの設定が正しく動作するかを、各 Issue Type で test Issue を起票して検証する。Issue Type 登録 / Status 設定 / 親子リンク / ビューのフィルタ / Status 遷移を end-to-end でチェックする。

### 実施可否

`AskUserQuestion` で確認:

| 選択肢 | 内容 |
|---|---|
| 動作確認する (Recommended) | 4 つの Issue Type で test Issue を起票し、検証後 cleanup |
| スキップ | 後で `/agile-create-issue` 等を呼んで個別に確認する |

### 動作確認手順

ユーザーに「test 用に使う対象 repository は?」を質問し (`<owner>/<repo>` の形式)、以下を順に実行:

各 Issue の検証は **`assert-issue-state.sh`** で一括 assert する (Issue Type / Status / parent / iteration を 1 コマンドで)。失敗時は stdout に `MISMATCH_*` が出るので、ユーザーに提示して原因切り分け。

```bash
SCRIPT_DIR=<skill-dir>/scripts
bash $SCRIPT_DIR/assert-issue-state.sh <num> \
  --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type <ExpectedType> --status <ExpectedStatus> \
  [--parent <ParentNum>] [--has-iteration|--no-iteration]
```

#### 1. test Epic 起票

`/agile-create-issue` に委譲:
- Issue Type: `Epic`
- Title: `[smoke-test] Epic`
- Label: `smoke-test`
- Body: `agile-setup-project smoke test (削除予定)`

**検証**:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <epic-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> --type Epic
```

(Epic は Status を持たない設計なので type だけ check)

#### 2. test Story 起票 (Epic の sub-issue)

`/agile-create-issue` に委譲:
- Issue Type: `Story`
- Title: `[smoke-test] Story`
- 親 Issue: 上で起票した Epic
- Label: `smoke-test`

**検証**:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <story-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type Story --status "In Planning" --parent <epic-num> --no-iteration
```

#### 3. test Implementation Plan 起票 (Story の sub-issue)

`/agile-create-issue` に委譲:
- Issue Type: `Implementation Plan`
- Title: `[smoke-test] Implementation Plan`
- 親 Issue: 上で起票した Story
- Label: `smoke-test`

**検証**:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <plan-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type "Implementation Plan" --status "In Code Review" --parent <story-num> --has-iteration
```

(Plan は起票時に current iteration が auto-assign されるので `--has-iteration`)

加えて親 Story が `Ready` → `In Coding Progress` に自動遷移するかを確認:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <story-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type Story --status "In Coding Progress"
```

> 注: Refinement を経ていないと Story Status が `In Planning` のままで遷移は起きない (これも想定挙動)。事前に手動で Story を `Ready` に上げてから Plan を起票するのが本筋。

#### 4. test Task 起票 (Story の sub-issue)

`/agile-create-issue` に委譲:
- Issue Type: `Task`
- Title: `[smoke-test] Task`
- 親 Issue: 上で起票した Story
- Label: `smoke-test`

**検証**:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <task-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type Task --status Ready --parent <story-num> --has-iteration
```

#### 5-7. ビュー確認 (3 並列 subagent)

3 つのビュー (Backlog / Sprint / Overview) はそれぞれ独立した観点で見るため、**主エージェントは `Agent` ツールで 3 つのサブエージェントを並列起動** し、結果を集約してユーザーに提示する。各 subagent には対応する View URL と「期待される表示内容」を渡し、GraphQL API で View 設定と表示対象 Issue を取得 → 期待と一致するか報告する。並列化することで View 確認の context を主エージェントに溜めず、3 視点を独立に評価できる。

**Sub-agent A: Backlog ビュー検査**

URL: `https://github.com/orgs/<ORG>/projects/<NUMBER>/views/<BACKLOG_VIEW>`

期待:
- Story が Group by Parent issue (Epic) で Epic ごとの swimlane に並ぶ
- Epic 自体はグループヘッダーとして見える (item としては表示されない)
- Implementation Plan / Task は **表示されない** (type フィルタが効いている)
- Story を持たない Epic はヘッダーが生成されず Backlog に出ない (ノイズ排除)

**Sub-agent B: Sprint ビュー検査**

URL: `https://github.com/orgs/<ORG>/projects/<NUMBER>/views/<SPRINT_VIEW>`

期待:
- Implementation Plan / Task が Group by Parent issue (Story) で Story ごとの swimlane に並ぶ
- Story 自体はグループヘッダーとして見える (item としては表示されない)
- Epic は **表示されない** (type フィルタが効いている)
- 子 (Plan/Task) を持たない Story はヘッダーが生成されず Sprint に出ない (Refinement 完了済み・実装着手前 Story はノイズ排除)

**Sub-agent C: Overview ビュー検査**

URL: `https://github.com/orgs/<ORG>/projects/<NUMBER>/views/<OVERVIEW_VIEW>`

期待:
- Table レイアウトで全 Issue が Group by Type で並ぶ (Epic / Story / Implementation Plan / Task の各セクション)
- Show hierarchy が On なので Epic 配下の Story、Story 配下の Plan/Task がツリーで折りたたみ可能
- Sub-issues progress 列で各 Issue の完了率が見える (例: Epic は `1/1 100%`、Story は `1/2 50%` 等)
- Filter は空 (全件表示) なので、closed / Done の Issue も含めて Type 別階層に表示される

**結果統合 (主エージェント)**

3 視点の判定 (OK / 要確認 / NG) を分けて提示。Three Amigos と同じく、視点を勝手にマージしない。NG の View があれば該当 subagent を再起動して詳細を確認。

#### 8. Status 遷移コマンド確認

```bash
bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <task-number> "In Code Review"
```

(複数アプリ運用なら `[app-name]` も追加)

**期待**:
- スクリプトが `ok: Issue #X -> Status: In Code Review` を返す
- Sprint ビューで Task の Status が `In Code Review` に更新されている

#### 9. Cleanup

`AskUserQuestion`:

| 選択肢 | 内容 |
|---|---|
| Close + delete する (Recommended) | 4 つの test Issue を close → delete (Issue 数を清浄に保つ) |
| Close だけする | 一覧から消えるが、検索可能な状態で残す |
| 何もしない | smoke-test ラベルで後から手動 cleanup する |

選択に応じて実行 (Close + delete する場合は 4 件それぞれに `gh issue close <N> --reason "not planned"` の後 `gh issue delete <N> --yes`。Close だけなら `gh issue close` のみ。`gh issue close` に `--delete` フラグは存在しないため、削除は別コマンド `gh issue delete` を使う)。

### 検証結果サマリー

最後にユーザーに以下を提示:

```
動作確認結果:
  ✓ Epic 起票 + Project 追加 + type=Epic
  ✓ Story 起票 + Status In Planning + Epic の sub-issue
  ✓ Implementation Plan 起票 + Status In Code Review + Story の sub-issue
  ✓ Task 起票 + Status Ready + Story の sub-issue
  ✓ Backlog ビュー: Story が Epic ごとの swimlane に並ぶ。Story 不在の Epic は出ない
  ✓ Sprint ビュー: Implementation Plan / Task が Story ごとの swimlane に並ぶ。子不在の Story は出ない
  ✓ Overview ビュー: Type 別の階層 Table。Sub-issues progress で進捗が見える
  ✓ update-issue-status.sh: Task を In Code Review に遷移
  ✓ Cleanup 完了 (4 件 close + delete)
```

NG があれば原因候補:

| 症状 | 原因 |
|---|---|
| Issue Type が「未設定」で起票される | Org の Issue Types 未登録 (Step 2 を再実施) |
| Status が設定されない | github-projects.json のプレースホルダ未置換 (Step 8 を再実施) |
| Project に追加されない | Auto-add を完全に依存している (Step 6 のスキル明示追加が機能していないので、`agile-create-issue` を再確認) |
| Backlog ビューに Implementation Plan / Task や Epic 単体が表示される | Filter の `type:"Story"` が反映されていない (Step 7 で再設定) |
| Status 遷移コマンド失敗 | option ID 未置換 / Project Item ID 未解決 (github-projects.json と Project 整合を再確認) |

---

## Step 11: 完了サマリー

ユーザーに次の情報を提示して完了:

```
✓ Project: <Project URL>
✓ ビュー:
  - Backlog: <ビュー URL>
  - Sprint: <ビュー URL>
  - Overview: <ビュー URL>
✓ Workflows: <A: Item closed を有効化 + Auto-add to project / Auto-close issue を無効化 | B: 手動運用>
✓ 配置ファイル:
  - .claude/skills/references/github-projects.json
  - .claude/skills/references/team-context.json
  - <DOCS_DIR>/ (agile-workflow ドキュメント 12 ファイル)
✓ Issue Type 確認: Epic / Story / Implementation Plan / Task が登録済み
✓ 動作確認 (smoke test): <実施結果サマリー | スキップ>

次のステップ:
- 必要な agile-* スキルをインストール: gh skill install mrtry-lab/skills <skill-name> --agent claude-code --scope <user|project>
- Mermaid 検証を使うなら docs/agile-workflow/setup.md の「validate-mermaid スクリプトの配置」を参照
- 最初の Story 作成は /agile-craft-vision → /agile-create-epic → /agile-create-stories の順
```

`.claude/skills/references/github-projects.json` を git 管理下に置く方針なら `git add` してコミットを促す（Project ID 等は機密ではないので公開リポジトリでも問題ないが、ユーザー判断）。

---

## 決定境界

全体マップと Plan mode 活用の定型（ExitPlanMode 経由の承認 / 読み取り系はテキスト確認）は `docs/agile-workflow/concepts/ai-decision-boundary.md` の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **Org 選択 / Issue Type 登録** — Web UI 操作のため完全に人間。AI は手順を案内するだけ
- **Project 作成 vs 既存利用** — Step 4 の判断は人間。新規 Project URL を作るのは取り消しコストが高い操作
- **Status オプション登録** — `gh project field-create` 実行前に人間承認
- **Workflows 設定判断** — Step 6 の Workflows (Item closed を有効化 / Auto-add to project / Auto-close issue を無効化) を反映するかは人間判断 (Web UI 操作必須、API 自動化不可)
- **agile-update-skills 実行確認** — Step 9 で `/agile-update-skills` に委譲する判断 (ドキュメント配置先選択は委譲先の人間承認ゲート) は人間判断
- **動作確認の実施可否** — Step 10 で smoke test を回すか、cleanup ポリシーは人間判断
- **チームコンテキストとプリセット選択** — Step 3 の体制ヒアリングと「軽量 / 標準 / 集中」プリセット選択は人間判断。AI は提案するだけ

NEVER（次節）はこのゲートの違反を具体的に列挙している。

---

## エッジケース

| 状況 | 対応 |
|------|------|
| `gh auth status` で project スコープなし | `gh auth refresh -s project,read:org` を案内 |
| Org の Issue Type 設定権限がない | Org 管理者への依頼を案内し、Step 2 を保留してもユーザー判断で先に進める（Issue 作成時に失敗する旨を明示） |
| `gh project field-create` で Status オプションを一気に作れない（既存 Status フィールドが衝突等） | Web UI でフィールド削除 → 作り直し、または Web UI でオプション追加に切り替える |
| Project 既存で Option 名が微妙に違う（例: `In Coding` vs `In Coding Progress`） | スキル側がリテラル文字列でマッチするので、**Status 名を agile-* 規約に揃える**ことを推奨。リネームが難しい場合のみユーザー判断で例外運用 |
| 途中で中断 | 既に作った Project は残るので、再実行時は Step 4 で「既存を使う」分岐に進む。`.claude/skills/references/github-projects.json` は未完成でも残るので、必要なら削除して再生成 |

## NEVER — アンチパターン

- **絶対に** Status オプション名を勝手に変えない — agile-* スキルは `In Planning` / `In Plan Refinement` 等のリテラルでマッチする。リネームすると全スキルが壊れる
- **絶対に** プレースホルダ未置換のまま `.claude/skills/references/github-projects.json` を有効化しない — `<YOUR_GITHUB_ORG>` のような文字列がそのまま `gh` コマンドに渡って失敗する (`generate-github-projects-ref.sh` の終端チェックで防いでいる)
- **絶対に** Issue Type の登録ステップをスキップしない — Org に Issue Type がないと agile-create-issue が即座に失敗する。手戻りが大きい
- **絶対に** SKILL.md にインライン bash (`sed -i ... template.md` ループ等) を書き戻さない — 単一実行可能ファイル化 (`scripts/*.sh`) が本スキル設計の核。SKILL.md は対話と引数収集に専念する

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 📖 [アジャイルサムライ](https://www.amazon.co.jp/s?k=アジャイルサムライ)（Jonathan Rasmusson）— Inception Deck 思想（チームコンテキスト確認）
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — Strategy（チーム前提を揃える）
