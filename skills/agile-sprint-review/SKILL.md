---
name: agile-sprint-review
description: "Story の受け入れ確認 (acceptance verification) を一括処理するスキル。子 Plan/Task が全 Done になった Story を検出してユーザー承認を得て `Awaiting sprint review` に移動、各 Story の AC を子 Task の linked PR と突き合わせて checklist にチェック + evidence 追記、Awaiting sprint review にある Story 群のサマリーを表示。Story を Done に進めるかどうかは AC verify 結果を見たユーザーが個別に判定する (AC に現れない追加確認の余地を残すため)。Story を Done にしても issue は close せず Backlog View に残し、配下 Epic の全 Story が完了したタイミングで Epic close 可否をユーザーに確認、yes なら Epic + 配下 Story を cascade close する。Scrum セレモニーではなく「溜まった受け入れ確認を捌くツール」。Triggers: sprint review, acceptance verification, AC verify, ストーリー受け入れ確認, スプリントレビュー, Story Done 判定."
---

# Agile Sprint Review

> 🗣️ **ユーザーへの質問**: 不可逆操作 (Step 1 の Awaiting sprint review への移動, Step 5 の Done 化, Step 6 の Epic close) の前だけ `AskUserQuestion` を使う。AC verify とサマリー表示の途中で対話的判定は投げない。
> 📋 **進捗管理**: 対象 Story 件数が複数のときは `TaskCreate` で 1 件 1 task として進捗を可視化する。1-2 件なら省略可。
> 📐 **不可逆操作の承認**: Step 1 / Step 5 / Step 6 はそれぞれ `AskUserQuestion` で承認を取る (Status / close 変更は不可逆)。

**Story Done でも Backlog View に残る設計**: Story を Done に進めても issue は close しない (Backlog の `is:open` filter に残る)。Epic 配下の全 Story が完了したタイミングで Epic 自体を close するかどうかをユーザーに確認し、承認されたら Epic + 配下 Story を cascade close することで Backlog から一気に外す。これにより「Story Done = まだ open、Epic close = 完全に履歴送り」の 2 段運用ができる。

## When to Use

- 「そろそろ受け入れ確認しよう」と思ったタイミング。iteration 終わり目でも、Awaiting が溜まってきたタイミングでも都度回せる
- 子 Plan/Task が全 Done になっているのに親 Story の Status が `In Coding Progress` のまま放置されている (lazy scan で拾える)
- 過去 iteration から取り残された `Awaiting sprint review` をまとめて捌きたいとき
- Epic 配下の全 Story が Done になり、Epic を完了させたいとき

## When NOT to Use

- 個別の Story の AC を編集したい — `/agile-refine-story` で
- まだ実装中の Story を進めたい — `/agile-implement-task` 等で実装を続ける
- 受け入れ確認のために対話的に 1 件ずつ細かく判定したい — 本 skill は対話を投げない設計。判断はチャット表示の結果を見てユーザーが行う

## 前提条件

- 本スキルは **`agile-update-skills` 同梱の 3 スクリプト** (`check-story-completion.sh` / `update-issue-status.sh` / `clear-issue-iteration.sh`) に依存する。**本スキルを単体インストールしただけでは動かない** — 未導入なら `/agile-update-skills` で一式を導入する。探索手順は Step 1 冒頭の `$SCRIPTS_DIR` 解決を参照
- `.claude/skills/references/github-projects.json` (複数アプリ運用なら `github-projects.<app>.json`) が生成済みであること (`/agile-setup-project` で生成)

---

## 受け入れ確認の原則

本スキルは AC のチェックを機械的に埋めるが、その出力をどう読むかには前提が要る。

**AC 全チェックは Output Done であって Outcome Done ではない。** 受入基準を満たすコードが書けたかどうかと、ユーザーの行動が変わったかどうかは別の問いで、後者はリリース後の観測でしか分からない。Step 4 のサマリーで Story の Outcome Done を併記し、観測待ちであることを可視化する。「観測しない（理由: ...）」が宣言されている Story は対象外（[concepts/outcome-done.md](../../docs/agile-workflow/concepts/outcome-done.md)）。

**価値はチームの外側で決まる。** AC の突き合わせは、作ると決めたものが作れたかの確認にとどまる。仮説が正しかったかは Outcome の観測結果を見て判断するので、AC が全部埋まったことを「価値が出た」と読み替えない。

**完成の定義を満たさないものを Done に進めない。** 一部の AC が未達の Story を「おおむねできている」で Done にすると、誤った期待が残り、次に見た人は完了したものとして扱う。未達があるなら Reject して `In Coding Progress` に戻し、追加 Task を起票する。

**確認するインクリメントが無いことを理由にスキップしない。** `Awaiting sprint review` に候補が無いなら回す必要は無いが、「今回は見せられるものが無いので飛ばす」は別の問題（Story が大きすぎるか、分割が縦に切れていないか）のサインとして扱う。

---

## Workflow

```mermaid
flowchart TB
  s1["Step 1: 移動候補列挙 (lazy scan, detect-only)\n候補があれば AskUserQuestion → 承認分を移動"]
  s2["Step 2: Awaiting sprint review の Story を取得"]
  empty{"件数 0?"}
  s3["Step 3: 各 Story の AC verify (ループ)\n3.1 AC 抽出 / 3.2 linked PR 突き合わせ / 3.3 checklist 更新"]
  s4["Step 4: サマリー出力 (Story 概要 + AC 状況)"]
  s5["Step 5: 各 Story の Done 化を確認 (AskUserQuestion)\n5.1 Done 化 / 5.2 差し戻し / 5.3 保留"]
  s6["Step 6: Epic 完了確認\n6.1 候補抽出 / 6.2 AskUserQuestion / 6.3 cascade close"]
  s7["Step 7: 完了サマリー"]

  s1 --> s2 --> empty
  empty -- "yes (対象なし)" --> s6
  empty -- no --> s3 --> s4 --> s5 --> s6 --> s7
```

---

## Step 1: Awaiting sprint review に移動する候補を列挙 (lazy scan, detect-only)

Plan/Task の Status を Done に変える経路が複数あり、特に PR merge による issue close → `Item closed` Workflow で Status=Done のルートは skill から検知できない。本 skill 起動時に **In Coding Progress の Story を全件 scan** して、子が全 Done のものを Awaiting sprint review に移動する候補として列挙する。Status 変更は **ユーザー承認後** に行う。

### 手順

1. `agile-update-skills` 同梱スクリプトのディレクトリを解決し、以降 `$SCRIPTS_DIR` として使う:
   - `<repo>/.claude/skills/agile-update-skills/scripts/` が存在すればそれを使う (project scope)
   - なければ `~/.claude/skills/agile-update-skills/scripts/` (user scope)
   - どちらにも無ければ前提条件未達 — `/agile-update-skills` での導入を案内して終了

2. 複数アプリ運用の場合は会話の文脈から対象アプリを特定し、以降のスクリプト呼び出しに `[app-name]` を渡す (単一アプリなら省略)

3. 本スキル同梱スクリプトで Status = `In Coding Progress` の Story を列挙する:

```bash
bash <skill-dir>/scripts/list-project-stories.sh "In Coding Progress" [app-name]
# 出力: <number>|<owner/repo>|<parent Epic number or "-">|<title> (1 行 1 Story)
```

4. 各 Story 番号に対して `--detect-only` で check-story-completion を呼ぶ:

```bash
bash "$SCRIPTS_DIR/check-story-completion.sh" <story-number> --detect-only [app-name]
```

stdout に `READY_TO_PROMOTE #N <title>` が出れば候補。子未完 / 子なし / Status 不一致は silent exit 0。

5. 候補をユーザーに列挙して提示。**1 件もなければ Step 2 へスキップ** (ユーザー確認不要)。

```
以下の Story は子 Plan/Task が全部 Done になっています:

- #N1 [title 1]
- #N2 [title 2]

これらを Awaiting sprint review に移動しますか?
```

6. `AskUserQuestion` で 3 択:

| label | description |
|---|---|
| はい、Awaiting sprint review に移動する (Recommended) | 候補全件を Awaiting sprint review に遷移、Step 2 へ |
| 移動せず Step 2 に進む | 何もせず Step 2 (Awaiting の Story だけ処理) |
| キャンセル | skill を終了 |

7. 「はい」なら各候補 Story に対して `--detect-only` 無しで呼んで移動を実行:

```bash
for n in $candidates; do
  bash "$SCRIPTS_DIR/check-story-completion.sh" "$n" [app-name]
done
```

何件移動したかをユーザーに報告。

---

## Step 2: Awaiting sprint review の Story を取得

本スキル同梱スクリプトで Status = `Awaiting sprint review` の Story を全件取得する (current iteration の縛りは付けない — 過去 iteration から取り残されたものも拾えるように):

```bash
bash <skill-dir>/scripts/list-project-stories.sh "Awaiting sprint review" [app-name]
```

- 件数 0 → 「受け入れ確認対象の Story はありません」と案内し、Step 3-5 をスキップして Step 6 へ (既存 Done な Story から Epic close 可能なケースがあるため)
- 件数 ≥ 1 → 全件をユーザーに一覧表示 (番号 + タイトル) してから Step 3 のループへ。出力 3 列目の parent Epic 番号を控えておく (Step 6 で使う)

3 件以上ある場合は `TaskCreate` で進捗を可視化する。

---

## Step 3: 各 Story の AC verify + checklist 自動更新 (ループ)

候補 Story を 1 件ずつ処理する。**AskUserQuestion は使わない**。Skill が機械的に AC と PR を突き合わせて checklist を更新する。

### Step 3.1: Story / 関連 Implementation Plan の AC を抽出

`gh issue view <story-number> --repo <owner/repo>` で Story body を取得。AC は以下のパターンで markdown checklist として記述されている前提:

```markdown
### 受入基準

- [ ] AC item 1
- [ ] AC item 2
```

セクション名は `受入基準` / `Acceptance Criteria` / `AC` のいずれか。本文中の最初に見つかったチェックリストを AC として扱う。

子の Implementation Plan があれば、その body も同様に取得し、Plan 側の AC も別途抽出する (Plan は Story の補足として独自の AC を持つことがある)。**Implementation Plan の AC は Story の AC と区別して扱う** (それぞれ別に更新する)。

### Step 3.2: 子 Task の linked PR と AC を突き合わせ

子 Plan/Task の番号と linked PR を取得:

```bash
gh issue view <story-number> --repo <owner/repo> --json subIssues --jq '.subIssues[].number'

# 各子 Issue について
gh issue view <child-number> --repo <owner/repo> --json title,closedByPullRequestsReferences
```

各 PR について `gh pr view <pr-number> --repo <owner/repo> --json title,body` で詳細を取得。PR title / body / 子 Issue title を見て、AC 項目との対応関係を判定する。

判定は LLM (skill 内の Claude) が行う:
- AC 項目 1 件ずつに対して「どの PR (or どの子 Issue) が満たしている可能性が高いか」を考える
- 明確に対応が取れた AC は evidence 付きで verified 扱い
- linked PR が無いが対応する子 Task が Done なら、Task 番号を evidence として使う fallback も可
- 対応が曖昧 / 不明 / 該当 PR / Task なし → unverified のまま残す

### Step 3.3: Issue body の AC checklist を更新

verified な AC は `- [ ] AC item 1` → `- [x] AC item 1 (#1192で対応済み)` に書き換える (複数 evidence なら `(#1192, #1195 で対応済み)`)。unverified な AC は `- [ ]` のまま変更しない (evidence なし)。

更新手順: `gh issue view <n> --repo <owner/repo> --json body --jq '.body'` で body を一時ファイルに落とし、`Edit` でチェック / evidence を書き込み、`gh issue edit <n> --repo <owner/repo> --body-file <一時ファイル>` で書き戻す。Implementation Plan の AC も同様に Plan 本体の body を更新する。

ループは Step 3.3 まで。**Story 単位の Status 変更はしない** (= Done への自動遷移はしない)。

---

## Step 4: サマリー出力

ループ完了後、Awaiting sprint review にある全 Story について 1 件ずつ以下の構造でチャットに出力する:

1. 区切り線 + `Story #N: [title]`
2. Story body 冒頭の概要を 1-3 行で抜粋
3. 【受入基準】— 更新後の AC checklist をそのまま (verified は `- [x] ... (#1192で対応済み)`、unverified は `- [ ] ... (evidence なし)`)
4. Plan があり AC を持つときのみ【Implementation Plan #M の受入基準】を同形式で
5. 【Outcome Done】— Story body の Outcome Done テーブルから観測指標と観測タイミングを 1 行で抜粋し、`観測待ち` と添える。「観測しない（理由: ...）」が宣言されている Story はその 1 行をそのまま出す。テーブル自体が無い Story は本項目を省く

Outcome Done を併記するのは、AC 全チェックが Output Done でしかないことを判断の場に残すためにある。ここで観測結果を待つわけではない（観測はリリース後）。

冗長な情報 (関連 PR 一覧、リンク等) は載せない — checklist の evidence (`#1192`) からたどれる。サマリーは「**この Story を Done に進めていいか**」を判断するための最小情報に絞る。全 Story を出力したら Step 5 へ。

---

## Step 5: 各 Story について Done 化を確認 (AskUserQuestion)

サマリーを見せた後、Story 1 件ずつ `AskUserQuestion` で Done 化可否を聞く。**AC 全 verified でも自動 Done にはしない** — AC に現れない追加確認 (デザイン的な好み、運用面の懸念) があるかもしれないため。

```
Story #N をどうしますか?
```

| label | description |
|---|---|
| Done に進める (Recommended for 全 AC verified) | Story Status=Done に遷移、配下 Plan/Task の iteration をクリア (Sprint Board から外れる)。**Story 自身は close しない** (Backlog View に残る、Epic close 時に cascade close される予定) |
| Awaiting のままにする | Status は変えない。追加対応が必要、または後で再判定する場合 |
| In Coding Progress に戻す | 差し戻し。追加 Task 起票が必要なケース。`/agile-decompose-task-from-implementation-plan` を案内 |

Recommended ラベルは AC 状況に応じて切り替える:
- 全 AC verified の Story → "Done に進める" に `(Recommended)` を付ける
- 一部 unverified の Story → "Awaiting のままにする" に `(Recommended)` を付ける

### Step 5.1: Done 化処理 (ユーザーが選択した分のみ)

```bash
bash "$SCRIPTS_DIR/update-issue-status.sh" <story-number> "Done" [app-name]
# Story の Status を Done に。Auto-close issue Workflow は OFF にしておく前提なので、issue 自体は open のまま (Backlog に残る)

# Story の子全部から iteration field をクリア
CHILD_NUMS=$(gh issue view <story-number> --repo <owner/repo> --json subIssues --jq '.subIssues[].number')
for child in $CHILD_NUMS; do
  bash "$SCRIPTS_DIR/clear-issue-iteration.sh" "$child" [app-name]
done
```

**前提**: 本 skill 群の運用では `Auto-close issue` Workflow を **OFF** にしておく (Story の Status=Done で issue が自動 close されないように)。`agile-setup-project` の Workflows 設定ステップでこの設定を案内する。Auto-close を ON のままだと Story Done で即 issue close → Backlog から消えて Epic 全 Story 完了の確認ができなくなる。

### Step 5.2: In Coding Progress 差し戻し処理

```bash
bash "$SCRIPTS_DIR/update-issue-status.sh" <story-number> "In Coding Progress" [app-name]
```

子 Plan/Task の iteration はクリアしない (= 引き続き Sprint Board に残り、追加作業の動線が見える)。「追加 Task が必要なら `/agile-decompose-task-from-implementation-plan <story-number>` で起票してください」と案内。

### Step 5.3: Awaiting のまま

何もしない (Status は Awaiting sprint review のまま)。次回 sprint-review 起動時にまた候補に並ぶ。

---

## Step 6: Epic 完了確認 + Epic close (cascade close)

Step 5 で Done に進めた Story (or 既存の Done な Story を含む) について、**配下 Story が全 Done になった Epic** が無いかをチェックする。

### Step 6.1: 候補 Epic の抽出

Step 2 で控えた parent Epic 番号 (重複排除) について、それぞれの Epic 配下の Story の Status を確認する。Step 2 が 0 件だった場合は `bash <skill-dir>/scripts/list-project-stories.sh "Done" [app-name]` で Done な Story の parent Epic を候補にする。

```bash
gh issue view <epic-number> --repo <owner/repo> --json subIssues
```

各 sub-issue (Story) について Project の Status を取得 (`gh api graphql ... ProjectV2ItemFieldSingleSelectValue`)。

判定:
- Epic が open かつ Type=Epic である
- 配下 Story (sub-issues) が **全部 Status=Done** である
- 1 件でも Status が Done でない / unset の Story があれば候補から外す

候補 Epic が 0 件なら Step 6 全体をスキップして Step 7 へ。

### Step 6.2: Epic close 確認 (AskUserQuestion)

候補 Epic 1 件ずつに対して `AskUserQuestion` で確認:

```
Epic #E [title] の配下 Story (#X, #Y, #Z) はすべて Done になりました。
Epic を close しますか?
(close すると配下 Story も cascade で close され、Backlog View から外れます)
```

| label | description |
|---|---|
| はい、Epic を close する (Recommended) | Epic + 配下 Story を cascade で close。Backlog View から消える |
| いいえ、Epic は open のままにする | 何もしない (まだ追加 Story を起こす予定がある場合など) |

### Step 6.3: cascade close 処理

「はい」を選んだ Epic に対して:

```bash
# 1. 配下の Story を順に close
CHILD_STORIES=$(gh issue view <epic-number> --repo <owner/repo> --json subIssues --jq '.subIssues[].number')
for s in $CHILD_STORIES; do
  gh issue close "$s" --repo <owner/repo> --reason completed
done

# 2. Epic 本体を close
gh issue close <epic-number> --repo <owner/repo> --reason completed
```

完了後、ユーザーに何件 close したか報告。

---

## Step 7: 完了サマリー

全 Story / Epic 処理後、最終結果を箇条書きで提示する:

- Step 1 の移動実績 — 候補 / 承認 / 移動の各件数
- Done に進めた Story — 件数 + 番号一覧 (issue は open のまま Backlog に残る旨を添える)
- Awaiting のまま保留 / In Coding Progress に差し戻した Story — 各 件数 + 番号一覧
- close した Epic — 件数 + 番号一覧 (配下 Story も cascade close した旨を添える)

---

## 決定境界

Plan mode の活用など共通定型は docs/agile-workflow/concepts/ai-decision-boundary.md の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **Step 1 の Awaiting sprint review への移動** — `AskUserQuestion` で承認を取る (Status 変更は不可逆)
- **Step 3.3 の AC checklist 更新** — Story / Plan の body を書き換える操作だが、LLM 判定で機械的に行う (手動 revert 可能、AC verify 結果の視覚化が目的なので permissive)
- **Step 5 の Done 化** — 全 Story について `AskUserQuestion` で 3 択を聞く。全 AC verified でも自動 Done にしない
- **Step 6 の Epic close** — 配下 Story 全 Done の Epic 1 件ずつに対して `AskUserQuestion` で確認。cascade close は不可逆 (再 open は手動で全部やり直し) なので必ず通す

---

## エッジケース

| 状況 | 対応 |
|---|---|
| Story body に AC セクションが無い | AC verify をスキップ、サマリーで「AC セクションなし、手動判定してください」と表示。Status は変えない |
| AC の文言と PR の対応関係が判定不能 | unverified として残す (チェックを入れない)。ユーザーが結果を見て判断 |
| Implementation Plan が無い | Plan AC の処理はスキップ、Story AC だけ verify |
| 子 Task に linked PR が無い | linked PR が無くても子 Task が closed/Done なら Task 番号を evidence に使う fallback。それも無ければ unverified のまま |
| AC checklist の markdown 形式が崩れている | parse 不能の場合は warnings を出して当該 Story を skip、Status は触らない |
| Step 1 候補が 0 件 | AskUserQuestion を飛ばして Step 2 へ直行 |
| Step 2 候補が 0 件 | 「対象なし」を案内し Step 3-5 をスキップ、ただし Step 6 (Epic close 確認) はそれでも回す (既存 Done な Story から Epic close 可能なケース) |
| Story の parent (Epic) が取得できない | Step 6 の候補から外す。Story が単独で存在するケース (Epic 無しで起票) で発生 |
| Auto-close issue Workflow が ON のままで Story Done で issue close されてしまった | 本来は OFF にしておくべき。Backlog から先に消えてしまうので Step 6 の Epic 候補抽出から漏れる可能性あり。`agile-setup-project` の Workflows 設定ステップで OFF を案内する |

---

## NEVER — アンチパターン

- **絶対に** 「決定境界」の承認ゲート (Step 1 の移動 / Step 5 の Done 化 / Step 6 の Epic close) を `AskUserQuestion` なしで実行しない
- **絶対に** AC 内容 (文言) を skill 起動中に書き換えない — checklist のチェック / evidence 追記以外の本文編集はしない。AC 文言の見直しは `/agile-refine-story` の責務
- **絶対に** Story を Done にしたタイミングで issue を close しない — 本 skill は Status=Done のみ、close は Step 6 の Epic close から cascade で行う
- **絶対に** PR との対応関係を雑に判定して evidence を間違って付けない — 確証が無ければ unverified のまま残す
- **絶対に** Step 4 のサマリーに不要情報を入れない — Story 概要 + AC 状況のみ。関連 PR 一覧やリンク等は evidence からたどれるので省略
- **絶対に** 本スキルを「Scrum セレモニーとして強制」しない — 起動頻度は決め打ちせず、ユーザー裁量で都度実行
- **絶対に** AC 全 verified を「価値が出た」と読み替えない — AC が確認するのは Output Done まで。Outcome はリリース後の観測でしか分からない
- **絶対に** 未達の AC がある Story を「おおむねできている」で Done に進めない — 誤った期待が残り、次に見た人は完了したものとして扱う。Reject して追加 Task を起票する

---

## References

このスキルが参考にしている書籍 / 概念:

- 📖 [アジャイルサムライ](https://www.amazon.co.jp/s?k=アジャイルサムライ) — Inception Deck / 受入確認の文化
- 🌐 [ryuzee.com](https://www.ryuzee.com/)（吉羽龍太郎）— スプリントレビュー Deep Dive（承認会議・デモ会ではない、未完成のものは提示しない、価値はチームの外側で決まる）
- `docs/agile-workflow/concepts/outcome-done.md` — Outcome Done の概念 (AC verify と切り分け)
- `docs/agile-workflow/operations.md` — Status フロー / iteration の運用ルール
