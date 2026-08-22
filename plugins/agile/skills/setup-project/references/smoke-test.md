# 動作確認 (Smoke Test) 指示書

`/agile:setup-project` の動作確認ステップの詳細手順。各 Issue Type で test Issue を起票し、Issue Type 登録 / Status 設定 / 親子リンク / ビューのフィルタ / Status 遷移を end-to-end で検証する。

## 準備

ユーザーに「test 用に使う対象 repository は?」を質問する (`<owner>/<repo>` の形式)。

各 Issue の検証は **`assert-issue-state.sh`** で一括 assert する (Issue Type / Status / parent / iteration を 1 コマンドで)。失敗時は stdout に `MISMATCH_*` が出るので、ユーザーに提示して原因切り分け。

```bash
SCRIPT_DIR="${CLAUDE_PLUGIN_ROOT}/skills/setup-project/scripts"
bash $SCRIPT_DIR/assert-issue-state.sh <num> \
  --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> \
  --type <ExpectedType> --status <ExpectedStatus> \
  [--parent <ParentNum>] [--has-iteration|--no-iteration]
```

## 1. test Epic 起票

`/agile:create-issue` に委譲:
- Issue Type: `Epic`
- Title: `[smoke-test] Epic`
- Label: `smoke-test`
- Body: `/agile:setup-project smoke test (削除予定)`

**検証**:
```bash
bash $SCRIPT_DIR/assert-issue-state.sh <epic-num> --repo <owner/repo> \
  --project-owner <ORG> --project-number <NUMBER> --type Epic
```

(Epic は Status を持たない設計なので type だけ check)

## 2. test Story 起票 (Epic の sub-issue)

`/agile:create-issue` に委譲:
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

## 3. test Implementation Plan 起票 (Story の sub-issue)

`/agile:create-issue` に委譲:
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

## 4. test Task 起票 (Story の sub-issue)

`/agile:create-issue` に委譲:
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

## 5-7. ビュー確認 (3 並列 subagent)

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
- Filter は空 (全件俯瞰の役割) なので、closed / Done な Issue **も表示される**。`is:open` が付いていて closed が消えている場合は逆に NG (`references/browser-views.md` の Overview 定義とズレている)

**結果統合 (主エージェント)**

3 視点の判定 (OK / 要確認 / NG) を分けて提示。Three Amigos と同じく、視点を勝手にマージしない。NG の View があれば該当 subagent を再起動して詳細を確認。

## 8. Status 遷移コマンド確認

```bash
bash ${CLAUDE_PLUGIN_ROOT}/scripts/update-issue-status.sh <task-number> "In Code Review"
```

(複数アプリ運用なら `[app-name]` も追加)

**期待**:
- スクリプトが `ok: Issue #X -> Status: In Code Review` を返す
- Sprint ビューで Task の Status が `In Code Review` に更新されている

## 9. Cleanup

`AskUserQuestion`:

| 選択肢 | 内容 |
|---|---|
| Close + delete する (Recommended) | 4 つの test Issue を close → delete (Issue 数を清浄に保つ) |
| Close だけする | 一覧から消えるが、検索可能な状態で残す |
| 何もしない | smoke-test ラベルで後から手動 cleanup する |

選択に応じて 4 件それぞれに実行 (close と delete は別コマンド。`gh issue close` に delete フラグは存在しない):

```bash
# Close
gh issue close <N> --repo <owner/repo> --reason "not planned"

# delete まで行う場合は close 後に別コマンドで (要 admin 権限・取り消し不可)
gh issue delete <N> --repo <owner/repo> --yes
```

## 検証結果サマリー

最後にユーザーに以下を提示:

```
動作確認結果:
  ✓ Epic 起票 + Project 追加 + type=Epic
  ✓ Story 起票 + Status In Planning + Epic の sub-issue
  ✓ Implementation Plan 起票 + Status In Code Review + Story の sub-issue
  ✓ Task 起票 + Status Ready + Story の sub-issue
  ✓ Backlog ビュー: Story が Epic ごとの swimlane に並ぶ。Story 不在の Epic は出ない
  ✓ Sprint ビュー: Implementation Plan / Task が Story ごとの swimlane に並ぶ。子不在の Story は出ない
  ✓ Overview ビュー: Type 別の階層 Table。closed 含む全件 + Sub-issues progress で進捗が見える
  ✓ update-issue-status.sh: Task を In Code Review に遷移
  ✓ Cleanup 完了 (4 件 close + delete)
```

NG があれば原因候補:

| 症状 | 原因 |
|---|---|
| Issue Type が「未設定」で起票される | Org の Issue Types 未登録 (Issue Type 確認ステップを再実施) |
| Status が設定されない | github-projects.json のプレースホルダ未置換 (shared references 生成ステップを再実施) |
| Project に追加されない | Auto-add に依存している (skill 明示追加が機能していないので `/agile:create-issue` を再確認) |
| Backlog ビューに Implementation Plan / Task や Epic 単体が表示される | Filter の `type:"Story"` が反映されていない (ビュー作成ステップで再設定) |
| Status 遷移コマンド失敗 | option ID 未置換 / Project Item ID 未解決 (github-projects.json と Project 整合を再確認) |
