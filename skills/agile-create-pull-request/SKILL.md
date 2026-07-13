---
name: agile-create-pull-request
description: "Task Issue の実装完了後に Draft PR を作成する agile-* 共通スキル。`/agile-implement-task` の PR 作成 Step から呼び出される前提で、Task Issue 連携・GitHub Projects のステータス更新（In Code Review への遷移）・テンプレート埋め・セルフレビューコメント付与を一括実行する。単独利用には軽量な /create-pull-request を使う方が適切。Use when agile workflow で Task 完了 → PR 作成するとき。Triggers: agile PR作成, Task PR作成, agile プルリク, agile-create-pull-request, Task Issue PR, In Code Review へ移行."
---

# Create Pull Request

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

実装済みの変更から Draft PR を作成し、レビュワー向けのセルフレビューコメントを付ける。

**MANDATORY**: ステータス更新は `bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <issue-number> <status-name> [app-name]` を呼び出す。値の参照先は `.claude/skills/references/github-projects.json`。

## When to Use

- 実装が完了し Task 完了 PR を作成するとき（`/agile-implement-task` の PR 作成 Step からの委譲を含む）

## When NOT to Use

- まだ実装が途中 / テストが通っていないとき（先に実装・検証を完了させる）
- agile workflow 連携が不要で、軽くプルリクを作りたいだけのとき（→ `/create-pull-request`）

## Workflow

```mermaid
flowchart TB
  context["1. コンテキスト把握 + push"]
  pr["2. Draft PR 作成\n(テンプレート埋め)"]
  review["3. セルフレビューコメント"]
  status["4. ステータス更新"]
  register["5. 同梱テンプレ登録確認"]

  context --> pr --> review --> status --> register
```

---

## Step 1: コンテキスト把握 + push

PR に必要な情報を収集する:

- **対応する Task Issue** — ユーザーが指定、または現在のブランチ名・コミット履歴から推定
- **変更内容** — `git diff main...HEAD` と `git log main..HEAD --oneline` で把握
- **テスト結果** — 直近のテスト実行結果を確認。未実行ならプロジェクトの CLAUDE.md（モノレポなら `apps/*/CLAUDE.md` 等）に従い実行

未 push のコミットがあれば push してから次の Step へ進む。

---

## Step 2: Draft PR 作成

### テンプレートの解決順序

PR 本文のテンプレートを以下の順で探索する:

1. **リポジトリ設定を優先**: 利用先リポジトリの `.github/pull_request_template.md` が存在すれば、それを使う
2. **同梱デフォルトをフォールバック**: 1 が無ければ、本スキル同梱の `templates/pull_request_template.md` を使う（登録確認は Step 5 で行う）

### 本文作成と PR 作成

解決したテンプレートに従い本文を埋め、`/tmp/pr-body.md` に書き出してから `gh pr create --draft --body-file /tmp/pr-body.md` で Draft PR を作成する。**CLI にインラインで markdown を渡すとエスケープが壊れるため、必ずファイル経由で渡すこと。**

### 本文の書き方（MANDATORY）

PR 本文（概要 / 変更内容 / テスト方法 / タイトル）の書き方は `/create-pull-request` スキルの `references/body-writing-rules.md` に canonical 定義がある。**MANDATORY - READ ENTIRE FILE**: 本文を組み立てる前に、`~/.claude/skills/create-pull-request/references/body-writing-rules.md` を**全文**読む（`NEVER set any range limits`）。前提 → 問題 → 解決策 の 3 段、1 段深い proper ヘディング、AC 形式『〜できる』チェックリスト（LLM が事前に洗い出し・動作確認して `[x]` を埋め、確認不能項目は同グループ内に `[ ]` で残す）等の細則がすべてここにある。

**fallback（`/create-pull-request` 未導入環境）**: 上記ファイルが無い場合のみ、以下 3 点に沿って本文を書く。(1) 概要・変更内容の各項目は「前提 → 問題 → 解決策」の 3 段で書く（作業報告にしない）。(2) 見出しはボールドの擬似見出しでなく 1 段深い proper ヘディング（`### 見出し`）で区切る。(3) テスト方法は変更内容と一字一致する `### 見出し` でグルーピングし、AC を「〜できる」形式のチェックリストで書く（確認できたものは `[x]`、できないものは `[ ]`）。

**リポジトリ自前テンプレ（`.github/pull_request_template.md`）を使う場合**: そのセクション構成（見出しの並び・名称）は尊重しつつ、各セクション内部の書き方（概要・変更内容の「前提 → 問題 → 解決策」の 3 段、テスト方法の「〜できる」AC 形式）は body-writing-rules に従う。

### agile 固有の差分（body-writing-rules に上乗せ）

- **Issues 行**: 対応する Task Issue がある場合のみ `Closes #XX` を記載。ユーザーが Issue 番号を明示した場合に限る（自動推測しない）。該当なしなら「なし」と明記し空欄で残さない
- **Task Issue 連携**: テスト方法の AC は、Task Issue のテスト設計「受入確認」セクションを起点に洗い出す（body-writing-rules の AC 形式に整える）
- **手動確認項目のチャット転記**: LLM 側で確認できなかった `- [ ]` 項目は PR 本文に「人間が確認」と書かず、PR 作成完了報告のチャットで「以下はあなた側で動作確認してください」と一覧化して伝える

---

## Step 3: セルフレビューコメント

Draft PR 作成直後、Claude が diff を読み直し、レビュワーが迷いそうな箇所（設計判断・トレードオフ・注意して見てほしい変更）にセルフレビューコメントを付ける。レビュワーの読み順を助け、意図が伝わりにくい変更に先回りで説明を添えるための Step。

- **行 / ファイル単位のコメント**: 該当ファイルの該当行に `gh api` で PR インラインコメントを付ける（設計判断の理由、代替案を採らなかった理由、注意して見てほしい変更）
- **全体コメント**: 特定行に紐づかない補足（レビューの着目ポイント、既知の未対応事項）は `gh pr comment` で PR 全体にコメントする
- コメントは「なぜこうしたか」「どこを重点的に見てほしいか」に絞る。diff を読めば分かる事実の再掲はしない

---

## Step 4: ステータス更新

対応する Task Issue の Status を **"In Code Review"** に更新する: `bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <task-issue-number> "In Code Review" [app-name]`

---

## Step 5: 同梱テンプレート登録の確認（Step 2 でフォールバックを使った場合のみ）

Step 2 で同梱デフォルトテンプレートを使った場合、ここで登録確認をユーザーに行う:

> 「リポジトリに `.github/pull_request_template.md` がなかったため、同梱テンプレートを使いました。これをリポジトリに登録しますか？」

- **Yes** → 同梱テンプレ（`templates/pull_request_template.md`）をプロジェクトの `.github/pull_request_template.md` に書き出し、`git add` を実行してコミットコマンドを案内する。既に同名ファイルがある場合は上書き可否を確認する
- **No** → 何もしない（次回フォールバック時も再度確認する）

---

## 決定境界

全体マップと Plan mode 定型は `docs/agile-workflow/concepts/ai-decision-boundary.md` の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **Draft → Ready 切り替え** — Release 判断。AI は明示指示なしに `--draft` を外さない
- **マージ** — 本スキルの責務外。マージは常に人間判断
- **Closes #N の追記** — 自動推測しない。Issue 紐付けはユーザーが Issue 番号を明示した場合のみ

---

## エッジケース

| 状況 | 対応 |
|------|------|
| Task Issue が特定できない | ユーザーに Issue 番号を聞く |
| テストが通っていない | PR 作成前にテスト実行を促す |
| 既に同じブランチの PR が存在 | 既存 PR を更新（`gh pr edit`）するか確認 |
| main との conflict がある | ユーザーに報告し、rebase/merge の判断を仰ぐ |
| リポジトリ・同梱とも PR テンプレートが見つからない | 汎用構造（概要 / Issues / 変更内容 / テスト方法）で生成する旨を案内し続行 |
| 同梱テンプレ登録時に既に同名ファイルが存在 | 上書きするかをユーザーに確認 |

## NEVER — アンチパターン

- **絶対に** テスト未実行で PR を出さない — CI 失敗が確定している PR はレビュワーの時間を奪う
- **絶対に** テンプレートのセクションを空欄で残さない — 該当なしなら「なし」と明記。空欄はレビュワーに「書き忘れか意図的か」を判断させる
- **絶対に** `Closes #N` を自動推測しない — Issue 番号は人間が明示した場合のみ追記する。ブランチ名やコミット履歴からの推測で無関係な Issue が誤クローズされると後追い修正コストが高い
- **絶対に** Draft を自動で Ready に切り替えない — `--draft` を外す判断はレビュー依頼するタイミングの人間判断。AI が自動で切り替えると、まだ確認したいレビュワーに通知が飛んで割り込みコストを生む
- **絶対に** PR をマージしない — マージは本スキルの責務外。Release 判断・コンフリクト解消・最終承認は常に人間
- **絶対に** ステータス更新に失敗しても PR 作成をロールバックしない — Status 更新は補助情報。PR 作成自体は成功させ、Status 更新失敗はユーザーに報告するに留める

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 📄 `/create-pull-request` の `references/body-writing-rules.md` — PR 本文（概要 / 変更内容 / テスト方法 / タイトル）の書き方 canonical。**Step 2 で MANDATORY 全文読込**
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — AI and Scrum（決定境界: Draft → Ready 切り替え / マージは人間判断）
