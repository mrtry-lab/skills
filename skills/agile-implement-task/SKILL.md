---
name: agile-implement-task
description: "Task Issueを読み込み、XPペアプロ体制（ユーザー=ナビゲーター、Claude=ドライバー）でPlan mode計画→TDD実装まで一気通貫で実行する。PR作成は /agile-create-pull-request に委譲。Use when Task Issueの実装、コーディング開始。Triggers: 実装して, implement, コーディング, task実装, ペアプロ, 開発開始, このタスクやって."
---

# Agile Task Implementation

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

Task Issue → Plan mode 計画 → TDD 実装 → Draft PR 作成（Draft PR とセルフレビューコメントの付与は `/agile-create-pull-request` に委譲）。

**役割**: ユーザー = ナビゲーター（戦略判断）、Claude = ドライバー（コード記述）

**MANDATORY**: ステータス更新は `bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <issue-number> <status-name> [app-name]` を呼び出す。値の参照先は `.claude/skills/references/github-projects.json`。

## When to Use

- Task Issue を実装するとき
- 「実装して」「このタスクやって」と指示されたとき

## When NOT to Use

- Story の詳細化（→ `/agile-refine-story`）
- Implementation Plan の作成・詳細化（→ `/agile-refine-implementation-plan`）
- Implementation Plan → Task 分解（→ `/agile-decompose-task-from-implementation-plan`）

## Workflow

```mermaid
flowchart TB
  read["1. Task Issue 読み込み + 関連 Implementation Plan 確認\nStatus → In Coding Progress"]
  plan["2. 実装計画（Plan mode）"]
  score["3. 品質スコアリング"]
  nav["4. ナビゲーター承認"]
  impl["5. TDD 実装\n意味単位でコミット"]
  verify["6. 検証"]
  pr["7. PR 作成\n/agile-create-pull-request に委譲"]

  read --> plan --> score --> nav
  nav -- "承認" --> impl --> verify
  nav -- "修正指示" --> plan
  verify -- "失敗" --> impl
  verify -- "成功" --> pr
```

---

## Step 1: Task Issue 読み込み + 関連 Implementation Plan 確認

**Task Issue の特定**: ユーザーが Issue 番号や URL を指定していない場合、`.claude/skills/references/github-projects.json` のコマンドテンプレートで **Status "Ready"** のアイテムを抽出し一覧提示。0 件なら「Ready のチケットがありません。Issue 番号を直接指定してください」と案内。

GitHub MCP の `issue_read` で Task Issue を読み込み、以下を確認:

- **Issue Type が Task であること** — Task でなければ「`/agile-decompose-task-from-implementation-plan` で Task 分解してください」と案内して中断
- **依存** — `blocked by #XX` が未解決なら警告し、ナビゲーターに判断を仰ぐ
- **振る舞い仕様・テスト設計・完了条件・技術メモ** を把握

**関連 Implementation Plan の取得 (重要)**:

親 Story の sub-issue 一覧から **Issue Type=Implementation Plan** を抽出し、存在すれば Implementation Plan Issue 本文も読み込む。Implementation Plan は実装戦略 / API 仕様詳細 / データモデル / 画面詳細 / ロギング実装 / テスト戦略 / 横断的判断 / 意図的に扱わないこと を含むので、Task 実装時の参照ドキュメントとなる。

- Implementation Plan が **ある** 場合: Implementation Plan 本文を context として読み込み、Task の実装方針を Implementation Plan の Strategy / 横断的判断と整合させる
- Implementation Plan が **ない** 場合 (軽量パス): Task 本文と親 Story の情報だけで進める

**ステータス → "In Coding Progress"**: `bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <issue-number> "In Coding Progress" [app-name]` を実行。失敗時は手動更新を案内して作業を続行。

---

## Step 2: 実装計画（Plan mode）

Plan mode に入り、Task Issue の内容をもとに計画を起草する。計画は **Step 3 の 6 観点を満たすよう** 起草する（変更対象ファイル特定・実装順序・テスト戦略・ADR 準拠・エスカレーション識別・完了条件の判定可能性）。技術メモの「対象モジュール」を起点にコードベースを探索し、「関連 ADR」を読み込んで設計制約を確認する。

**技術メモが不足している場合**: コードベースを探索して補完し、発見した内容をナビゲーターに報告して確認を取る。

---

## Step 3: 品質スコアリング

Plan mode を抜けてナビゲーターに提示する **前に**、以下の 6 点スコアリングで計画品質をチェックする:

| # | 観点 | 合格基準 |
|---|------|---------|
| 1 | **変更対象ファイル特定** | 技術メモの「対象モジュール」起点に過不足なく列挙されている |
| 2 | **実装順序の妥当性** | 意味単位 / レイヤー単位で依存順に並び、コミット粒度がイメージできる |
| 3 | **テスト戦略** | 振る舞い仕様の各行 → テストケースへのマッピングが具体的 |
| 4 | **ADR 準拠** | 関連 ADR を読み込み、設計制約への適合を確認済み |
| 5 | **エスカレーション識別** | 計画外 API / インフラ変更 / ADR 矛盾など Step 5 で停止すべきリスクを事前列挙 |
| 6 | **完了条件の判定可能性** | Task Issue の完了条件を Yes/No で判定可能と確認 |

**6 点中 5 点以上で合格。4 点以下は書き直し。** AI が自己採点した結果（各観点の判定と理由）を Step 4 でナビゲーターに提示する。承認/差し戻しはナビゲーターが判断する。

---

## Step 4: ナビゲーター承認

Plan mode を抜けてナビゲーターに計画のレビューを求める。修正指示 → Step 2 へ。承認 → Step 5 へ。

---

## Step 5: TDD 実装

計画承認後、ドライバーとして一気通貫で実装。TDD（テスト先行）、意味単位でコミット。思考を声に出しながら進める。

### 整頓と振る舞いの変更を分ける

コードへの変更は **振る舞いの変更**（Task の完了条件を満たす変更）と **構造の変更**（振る舞いを変えずに将来の変更を安くする変更）に割れる。混ぜると、レビュアーは差分の1行ごとに「意図した振る舞いの変更か、整頓のついでに混入したデグレか」を判定させられる。

- **整頓は振る舞いの変更の直前に、必要な分だけ行う** — 直前なら何を整頓すべきかが正確に分かり、やり過ぎを避けられる
- **コミットを分ける** — 整頓のコミットと振る舞い変更のコミットを混ぜない。整頓のコミットは既存テストが緑のまま通ることで裏づける
- **テストが無い箇所は構造を触らない** — 振る舞いが変わっていないことを保証する手段が無い変更は、整頓ではなく賭けになる。先にテストを足すか、Task の範囲外として報告する

**閾値**: 振る舞いの変更に入る前の整頓が **1時間を超えたら手を止める**。必要な最小の構造変更を見失っているサインなので、ナビゲーターに報告して、別 Task に切り出すか範囲を絞るかを判断してもらう。

判断の背景と4分岐（整頓しない / 改めて整頓 / あとに整頓 / 先に整頓）は `docs/agile-workflow/concepts/tidy-first.md` を参照。

**フロント / バックエンドの実装委譲（任意）**: プロジェクトに領域特化のスキル（例: `frontend-implement-feature` のようなフロント実装ルータ）が用意されていて、変更がその領域に該当する場合は、そのスキルを Skill tool で呼んで実装を委ねる。該当スキルがない場合や領域横断的な変更の場合は本スキル内でそのまま進める。

### ナビゲーターへのエスカレーション判断

| エスカレーションする | そのまま進める |
|-------------------|--------------|
| Task Issue にない API エンドポイントが必要と判明 | テストのアサーション詳細・import 整理 |
| テストセットアップにインフラ変更が必要 | 既存パターンに従ったコード記述 |
| 実装が既存 ADR と矛盾する | リファクタリングの判断（計画の範囲内） |
| 残作業が計画の 2 倍以上に膨らむ見込み | 軽微なエッジケースの処理方法 |
| 振る舞い変更前の整頓が 1 時間を超えた | 数分で終わる整頓（ガード節・デッドコード削除・説明変数の抽出） |
| 振る舞い仕様の記述が曖昧で複数解釈できる | 構文エラー・型エラーの修正 |

---

## Step 6: 検証

プロジェクトの CLAUDE.md（モノレポなら `apps/*/CLAUDE.md` 等）記載のコマンドでテスト・lint・型チェックを実行し、Task Issue の完了条件チェックリストを照合する（失敗 → 修正して再実行）。

---

## Step 7: PR 作成

`/agile-create-pull-request` スキルに委譲する。Draft PR 作成、テンプレート埋め、ステータス更新に加え、Draft PR 作成直後の **セルフレビューコメント**（Claude が diff を読み直し、レビュワーが迷いそうな設計判断・トレードオフ・注意して見てほしい変更に PR インラインコメントを付与する）も委譲先の「セルフレビューコメント」Step で実行される。本スキルはセルフレビューコメントの実装を持たない。

---

## 決定境界

全体マップと Plan mode の活用定型は `docs/agile-workflow/concepts/ai-decision-boundary.md` の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **Plan mode の計画承認** — ナビゲーター承認 (Step 4) なしに TDD 実装 (Step 5) に進まない（既存の運用と一致）
- **エスカレーション該当時の停止** — Step 5 のエスカレーション表に該当する状況（API 設計が必要 / ADR と矛盾 / 計画 2 倍超 / 仕様曖昧）は AI が独断せずナビゲーターに報告
- **Draft PR 提出** — `/agile-create-pull-request` への委譲時。Ready 切り替えはそちらでさらに人間承認

---

## エッジケース

| 状況 | 対応 |
|------|------|
| Issue Type が Task でない | 「`/agile-decompose-task-from-implementation-plan` で Task 分解してください」と案内 |
| 依存が未解決 | ナビゲーターに判断を仰ぐ（先に依存を実装 or 依存なし範囲で進行） |
| 技術メモが不足 | コードベース探索で補完 → ナビゲーターに確認 |
| 実装中に受入基準の曖昧さ発見 | 実装を止めてナビゲーターに確認。勝手に解釈しない |
| 既存テストが壊れる | 影響範囲を報告し、意図的な変更か確認 |
| ブランチ名が既存と衝突 | サフィックス付きで別名作成 |
| ステータス更新が失敗 | 手動更新を案内して実装は続行（ステータス更新で実装をブロックしない） |
| CI が PR 作成後に失敗 | 失敗原因を調査・修正し、PR を更新 |

## NEVER — アンチパターン

- **絶対に** 計画未承認のまま実装を始めない — ナビゲーターの設計意図を反映しないコードは手戻りが確定する。承認が実装開始の前提条件
- **絶対に** テストより先にプロダクションコードを書かない — このプロジェクトでは振る舞い仕様がテストの設計書。先にテストを書くことで仕様の曖昧さを早期に発見できる
- **絶対に** 受入基準の解釈をナビゲーターに確認せず決めない — 「たぶんこういう意味だろう」で実装すると、PR レビューで全面書き直しになる
- **絶対に** 振る舞い仕様にない機能を追加しない — スコープは Task Issue が定義する。「ついでに直す」はスコープクリープの入口
- **絶対に** 整頓と振る舞いの変更を同じコミットに混ぜない — 混ざった diff は、レビュアーに1行ごとの意図判定を強いる。整頓は既存テストが緑のまま通ることで裏づけ、単独のコミットとして積む
- **絶対に** テストの無い箇所を「ついでに」整頓しない — 振る舞いが変わっていないことを保証する手段が無い。先にテストを足すか、Task の範囲外として報告する

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 📖 [エクストリームプログラミング入門](https://www.amazon.co.jp/s?k=エクストリームプログラミング)（Kent Beck）— XP ペアプログラミング・TDD・ナビゲーター/ドライバー役割
- 📖 [Clean Agile](https://www.amazon.co.jp/s?k=Clean+Agile+Robert+Martin)（Robert C. Martin）— TDD・Clean Code・Definition of Done
- 📖 [Tidy First?](https://www.amazon.co.jp/s?k=Tidy+First+Kent+Beck)（Kent Beck）— 振る舞いの変更と構造の変更の分離、整頓のカタログとタイミング
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — AI and Scrum（決定境界）/ Software Engineering Practices（Engineering Constraints / Small Steps）
