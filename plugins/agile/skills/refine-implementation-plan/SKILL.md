---
name: refine-implementation-plan
description: "Story Refinement 完了後、Story の sub-issue として Implementation Plan Issue を作成・詳細化する。エンジニア視点の実装戦略 (技術詳細シーケンス図、API 仕様、データモデル、画面詳細、ロギング実装、テスト戦略、Task 分解、横断的判断) を確定させ、人間と AI コーディングエージェントの bridge ドキュメントとして永続化する。Use when Implementation Plan 作成、Implementation Plan Refinement、実装戦略の確定、技術仕様の詳細化。Triggers: 実装プラン作成, implementation plan, plan refinement, 実装戦略, 技術仕様詳細化, Implementation Plan Issue 作成, agile plan refinement."
---

# Agile Refine Implementation Plan

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

Story Refinement 完了後、Story の sub-issue として Implementation Plan Issue を作成し、エンジニア視点の戦略を詳細化する。Story の「What/Why」と Task の「PR 単位の作業」の間に挟まる "How の戦略" 層を可視化する。

> 閾値（リファインメントセッションのタイムボックス）は `.claude/skills/references/team-context.json` を参照する。設定がなければ「軽量プリセット」をデフォルトに動く。

## When to Use

- Story Refinement 完了後、Implementation Plan 作成パスと判定された Story の Implementation Plan を作る / 既存 Implementation Plan を再 Refinement する
- `/agile:refine-story` の次スキル案内ステップから誘導されたとき、または `/agile:refine-implementation-plan` で手動実行

## When NOT to Use

- Story の受入基準・Outcome がまだ未確定（→ `/agile:refine-story` を先に実行）
- 軽量パス (想定 Task 1-2 個 + 横断判断なし) → Implementation Plan は作らず `/agile:decompose-task-from-implementation-plan` で直接 Task 起票
- `nature:chaotic` の hotfix → Implementation Plan も Task 分解も不要、`/agile:implement-task` 直行
- Implementation Plan の責務マップは `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/concepts/implementation-plan.md` を参照

## コーチングの原則

- **Implementation Plan は使い捨てドキュメント** — Expansion Pack の「PBI can evolve anytime, even while Product Developers work on it」と整合。実装中に変わってよい余白を残す
- **What/Why は Story、How は Implementation Plan** — エンジニア視点の詳細だけを Implementation Plan に書く。受入基準・Outcome の妥当性議論は Story Refinement に戻す
- **「ついで対応」を防ぐ** — 「意図的に扱わないこと」セクションで実装スコープを明示。Implementation Plan のフォーカスを鋭く保つ
- テンプレの質問で詰まったら **GROW モデル** （Goal → Reality → Options → Will）の順で問いを組み立て直す

## Workflow

```mermaid
flowchart TB
  gate["1. 親 Story Status\nHard gate"]
  check["2. 副チェック\n(Implementation Plan 必要性再判定)"]
  read["3. Story 読み込み\n+ 既存実装探索"]
  seq["4. 技術詳細\nシーケンス図"]
  api["5. API 仕様詳細"]
  model["6. データモデル"]
  ui["7. 画面詳細仕様"]
  log["8. ロギング実装"]
  test["9. テスト戦略"]
  task["10. Task 分解計画"]
  cross["11. 横断的判断"]
  exclude["12. 意図的に\n扱わないこと"]
  score["13. 品質スコアリング\n(8 点)"]
  review["14. Three Amigos\n(Dev + PdO + QA)"]
  create["15. Implementation Plan Issue 起票\n/agile:create-issue 委譲"]
  next["16. 次スキル案内"]

  gate --> check --> read --> seq --> api --> model --> ui --> log --> test --> task --> cross --> exclude --> score --> review --> create --> next
```

---

## Step 1: 親 Story Status の Hard gate

Implementation Plan の起票は **親 Story が Refinement 完了 (`Ready` 以降) であることが前提**。本スキルは 3 つの適用モードのうち **Hard gate** (`Ready` 未満なら中断が既定) を適用する。

判定表 (完全版、`Awaiting sprint review` / `Done` の起票拒否文言含む)・Status 取得コマンド・中断時 `AskUserQuestion` の選択肢は `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/operations.md`「Plan / Task 起票の前提条件 (親 Story Status Gate)」を参照。

本スキル固有の動き:

- `Ready` / `In Coding Progress` / `In Code Review` → Step 2 へ進む
- `Ready` 未満 (`In Planning` / `In Plan Refinement` / `In Plan Review`) は中断が既定。ユーザーが `AskUserQuestion` で「それでも Plan を作成」(緊急対応の例外) を明示的に選んだ場合のみ Step 2 へ続行

---

## Step 2: 副チェック (Implementation Plan 必要性再判定)

Step 1 を通過した (Story が `Ready` 以降) 前提で、本当に Implementation Plan が必要かを再判定する。判定フロー・閾値テーブル・team-context preset 補正は `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/concepts/implementation-plan.md`「Implementation Plan 必要性の判定基準」「判定は 3 箇所で実施」を参照 (本スキルの副チェックステップは、過剰な Implementation Plan 作成を防ぐ役割)。

本スキル固有の分岐:

- `nature:chaotic` → Implementation Plan 不要、軽量フロー継続を案内して終了
- 軽量パスの可能性が高い場合は確認する:
  > 「この Story なら Implementation Plan を作らず直接 Task 起票で十分そうです。それでも Implementation Plan を作りますか?」

  「作る」なら続行、「不要」なら `/agile:decompose-task-from-implementation-plan` (Story 入力モード) を案内して終了
- それ以外 → Implementation Plan 作成パス、Step 3 へ

---

## Step 3: Story 読み込み + 既存実装の探索

GitHub MCP の `issue_read` で対象 Story Issue を読み込み、以下を context として把握する:

- ユーザーストーリー文・概要
- 受入基準
- Outcome Done テーブル (観測指標・観測手段)
- ビジネスルール
- ユーザー体験フロー (概念レベルのシーケンス図)
- 未解決の質問

**既存実装の探索**: リポジトリ内の類似実装を Read / Grep で探索する。新規実装するのか既存パターンを踏襲するのかの判断材料を集める。

- 同種の API エンドポイント (例: `routes/*.ts`)
- 類似のデータモデル (例: 型定義、ER 図)
- 既存のテスト構造
- ADR (`docs/adr/`) の関連判断

**Status 遷移**: Implementation Plan Issue は Step 15 で起票するため、本ステップ時点では Issue 自体がまだ存在しない (Step 15 で `In Code Review` 起票)。

---

## Step 4: 技術詳細シーケンス図

Story の概念フロー図を基に、**実装視点のシーケンス図** を作成する。Story のフロー図とは別物として、より詳細なレベルで書く。

**Story の概念フロー図との違い**:

| 観点 | Story の概念フロー | Implementation Plan の技術詳細シーケンス |
|------|------------------|----------------------|
| 粒度 | ユーザー操作 → システム応答 | API 呼び出し、データフロー、内部処理 |
| Participant | actor + 主要システム | actor + FE / API / DB / External 等を細分化 |
| 異常系 | 「異常系: 入力エラー」など概念レベル | 具体的なエラーレスポンスコード、フォールバック |

**対話の流れ**:
1. Story の概念フロー図を読み込む
2. 各ステップを「実装視点で何が起きるか」に展開
3. 外部依存 (Vision API、DB、外部サービス) の呼び出しを追加
4. エラーパスを具体化 (タイムアウト、レート制限、認証エラー等)
5. mermaid `sequenceDiagram` で表現、`alt/opt` で正常系/異常系を統合

---

## Step 5: API 仕様詳細

シーケンス図で列挙した API 呼び出しすべてについて、具体的な仕様を決める。各エンドポイントにつき、エンドポイント / メソッド / リクエスト (ヘッダ・パラメータ・body スキーマ) / レスポンス / 認証・認可 / バリデーション / エラーレスポンス (エラーコード一覧 + body スキーマ) を漏れなく記述する。OpenAPI 形式で書いてもよい。

---

## Step 6: データモデル

新規エンティティの追加・既存エンティティの拡張がある場合、ER 図 (Mermaid `erDiagram`)・型定義 (TypeScript / Schema)・DB スキーマなど、対象に適した形式でデータモデルを定義する。新規データが不要な場合はこの Step をスキップし「該当なし」と明記。

---

## Step 7: 画面詳細仕様

Story のユーザー体験フローから派生する各画面の **実装詳細** を記述。

各画面について:

| 項目 | 内容 |
|------|------|
| DOM 構造 | 主要コンポーネント階層 |
| 状態管理 | local state / global state / server state の方針 |
| コンポーネント分割 | 再利用可能なコンポーネントの単位 |
| デザインリンク | Figma 等のリンク |

画面が複数あればテーブル / セクションを繰り返す。

BE のみの Story (API だけ) ではこの Step をスキップ可。

---

## Step 8: ロギング実装

Story の Outcome Done テーブル「観測手段」欄と整合する形で、ロギング実装方針を確定する。

**判定**:

| インタラクション | 収集方法 |
|-----------------|---------|
| 画面遷移 / スクロール / クリック | GA 自動収集 (実装不要) |
| login, sign_up, purchase 等 | GA 推奨イベント (実装済み前提) |
| 上記でカバーできない測定したいインタラクション | カスタムイベント (新規実装) |
| 改善に役立たない | ロギング不要 |

カスタムイベントが必要な場合、イベント名・パラメータ・送信タイミングを具体化。

**Story の Outcome Done との整合性**: 観測手段欄に書かれた指標すべてに、ここで対応するロギング実装方針が紐づいているか確認。整合しなければ Story に戻して修正提案。

---

## Step 9: テスト戦略

ユニット / 統合 / E2E の配分と方針を決める。テストピラミッドに従い、ユニットを厚く、E2E を薄く。種別ごとに範囲・モック方針・配分目安を明示し、具体的なテストツール (Jest / Vitest / Playwright 等) も明記する。

---

## Step 10: Task 分解計画

実装単位の PR (Task) に分解する。これは後段 `/agile:decompose-task-from-implementation-plan` の **入力になる重要な成果物**。

粒度の基本ルール (1 Task = 1 PR / 半日〜2日 / 10 個超は Story 分割のサイン)、team-context.json「タスク分割単位」の読み込み項目、分割パターン別ガイダンス (`USE_CASE` / `LAYER` / `COMPONENT` / `VERTICAL_SLICE` / `CUSTOM` の Task 数目安・切り方・prefix 規約)、基盤・インフラ系改修の扱い (`INLINE` / `SEPARATE_PR` / `N_A`)、未配置時のデフォルトは `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/operations.md`「Task の粒度（1 PR 単位の定義）とタスク分割設定」を参照。取得した分割パターンに沿って Task を切る。

### Task 一覧の形式

| # | Task タイトル | スコープ | 依存 | 想定 PR 数 |
|---|--------------|---------|------|----------|
| 1 | [Schema] API スキーマ定義 | apps/api/openapi/*.yaml | なし | 1 |
| 2 | [BE] エンドポイント実装 | apps/api/src/routes/*.ts | #1 | 1 |
| 3 | [FE] 撮影 UI | apps/web/src/*.tsx | #1 | 1 |
| 4 | [Test] E2E シナリオ | apps/e2e/*.spec.ts | #2, #3 | 1 |
| 5 | [Telemetry] 観測イベント | apps/api/src/metrics/* | #2, #3 | 1 |

**依存グラフ**: Mermaid `flowchart` で依存関係を可視化。循環なし。

---

## Step 11: 横断的判断

Task 単位では扱いにくい、Story 全体にまたがる判断を明示する。

- **セキュリティ**: 認証認可、データ保護、入力検証、画像/ファイル取扱い
- **パフォーマンス**: p95 レイテンシ目標、負荷想定、最適化方針
- **リトライ / フォールバック**: 外部依存への対応、サーキットブレーカー
- **運用 (ログ・監視・アラート)**: SRE 観点、メトリクス、SLI/SLO

「該当なし」も明記してよい。

---

## Step 12: 意図的に扱わないこと

実装スコープを明示的に絞り、「ついで対応」を防ぐ。Expansion Pack の Focus Value (やらないこと) と同じ精神。

例:
- 「Redis 永続化はしない、MVP は in-memory」
- 「認識結果キャッシングは Outcome 検証後に再評価」
- 「リトライ機構は SDK 内蔵に任せ、明示実装しない」
- 「画像のサムネイル生成は別 Story で扱う」

これがあると AI が Task 実装中に「ついで」を提案する頻度が激減する。

---

## Step 13: 品質スコアリング

Implementation Plan Issue を起票する **前に**、以下の 8 点スコアリングで完成度をチェックする:

| # | 観点 | 合格基準 |
|---|------|---------|
| 1 | **Strategy 明確性** | 全体方針が 3-5 行で説明可能 |
| 2 | **技術詳細シーケンス図** | 正常系/異常系の全パターンを網羅 |
| 3 | **API 仕様完備** | リクエスト/レスポンス/エラー/認証/バリデーション全記述 |
| 4 | **データモデル** | 必要なら ER 図 or 型定義あり (該当なしも OK) |
| 5 | **テスト戦略** | ユニット / 統合 / E2E の配分が明示 |
| 6 | **Task 分解整合** | PR 単位 (半日〜2日)、team-context の分割パターンに沿った Task 数、依存循環なし |
| 7 | **横断的判断** | セキュリティ / パフォーマンス / リトライ / 運用が記述 |
| 8 | **意図的に扱わないこと** | 明示されている (Focus の鋭さ) |

**8 点中 7 点以上で合格。6 点以下は書き直し。** ユーザーに各観点のスコアを提示して承認を得てから Step 14 へ。

---

## Step 14: Three Amigos レビュー (Dev + PdO + QA)

**3 つのサブエージェントを並列起動** し、Implementation Plan を多角的に検査する。orchestration 細則 (同一メッセージ内並列起動 / 1 subagent 1 視点 / 結果マージ禁止・視点別提示 / 再検査は未解消視点のみ) とプロンプト雛形は `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/concepts/three-amigos.md`「並列サブエージェント orchestration 規約」に従う。

**MANDATORY**: サブエージェント起動前に `references/three-amigos-prompts.md` を Read し、記載の 3 プロンプトをそのまま使う (Do NOT Load: 本 Step より前にこのファイルを読み込まない)。

| Sub-agent | 視点 | 検査観点 |
|---|---|---|
| A | Dev (メイン責務) | 実装戦略の技術的妥当性 / API 設計 / データモデル整合 / テスト戦略 / Task 分解の粒度・依存 / 横断的判断の漏れ |
| B | PdO | Story の Outcome 実現性 / 受入基準カバレッジ / ビジネスルール反映 / VISION の Not-to-do との矛盾 |
| C | QA | テスト配分の妥当性 / Task 完了条件の Yes/No 判定可能性 / エラーケース網羅 / ロギングの Outcome 観測十分性 |

要確認 / NG の項目があれば対話で解消し、修正後は該当視点だけ再起動する。

---

## Step 15: Implementation Plan Issue 起票

`/agile:create-issue` スキルに委譲する。以下のパラメータを渡す:

- **Issue Type**: `"Implementation Plan"`
- **タイトル**: 「Implementation Plan for Story #{N}: {Story タイトル}」
- **本文**: Step 4-12 で確定した内容。Implementation Plan テンプレートは本スキルには同梱せず、`/agile:create-issue` 側が同梱テンプレを解決して本文構造を適用する
- **親 Issue**: 対象 Story (sub-issue としてリンク)
- **ラベル**: Story の nature ラベルを継承 (`nature:implementable` / `nature:experimental`)

`/agile:create-issue` がテンプレート解決・親子リンクを実行する。**起票時の Status は `In Code Review`** (Step 1-14 で Refinement 完了済みの内容を起票するため、レビュー待ち状態に乗せる)。レビュー承認後に `Done` に遷移。再 Refinement が必要なら `In Coding Progress` に戻して編集 → `In Code Review` に戻す。

Implementation Plan は Task と同じ 4 Status (`Ready` / `In Coding Progress` / `In Code Review` / `Done`) を使う。これにより Sprint ビューで Implementation Plan も Story 配下に Task と並んで表示され、レビュー進捗を統一的に追える。

### 親 Story の Status 自動更新

起票完了後、親 Story の `Ready` → `In Coding Progress` 自動遷移を適用する。判定表・更新コマンド・リトライ規約 (失敗時 1 回リトライ → 手動更新案内で作業続行) は `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/operations.md`「Story の `Ready` → `In Coding Progress` 自動遷移」を参照。

---

## Step 16: 次スキル案内

Implementation Plan Issue 起票完了後、ユーザーに次スキルを案内する:

```
✓ Implementation Plan Issue 起票完了: #{Implementation Plan Issue 番号}
✓ Status: In Code Review (レビュー承認後 Done に遷移)
✓ 親 Story: #{Story Issue 番号} (Status: In Coding Progress に更新)

次のステップ:
- Implementation Plan のレビュー完了 → /agile:decompose-task-from-implementation-plan で Task 起票
- 必要なら Implementation Plan の内容を修正してから Task 起票に進む
```

`/agile:decompose-task-from-implementation-plan` には Implementation Plan Issue 番号を渡す。Implementation Plan の Task 分解セクションを読んで Task Issue 群を起票する。

---

## 決定境界

全体マップは `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/concepts/ai-decision-boundary.md` を参照。Plan mode の使い分けは同ドキュメント「Plan mode の活用（各スキル「決定境界」節の共通定型）」に従う。本スキル固有の人間承認ゲート:

- **Implementation Plan 必要性の最終判断** — Step 2 副チェックで「Implementation Plan 不要かも」と提案されたとき、Implementation Plan を作るかどうかは人間判断
- **API 設計・データモデルの確定** — Step 5-6 の技術選択は AI が提案、人間が決定
- **テスト戦略の配分** — Step 9 のテストピラミッド解釈は人間判断
- **Task 分解粒度の確定** — Step 10 の Task 数・依存関係は人間承認
- **Implementation Plan Issue 起票実行** — Step 15 の `/agile:create-issue` 委譲前の最終確認 (`ExitPlanMode` 経由)

---

## エッジケース

| 状況 | 対応 |
|------|------|
| Story の受入基準が TBD | `/agile:refine-story` に戻して受入基準を確定してから Implementation Plan 作成 |
| Story の Outcome Done が未定義 | 同上 (Implementation Plan の観測手段が定まらない) |
| Task 想定が 10 個超 | Story が大きすぎる、`/agile:create-stories` で Story 分割を提案 |
| 既存実装の探索で類似パターンが見つからない | 「新規実装」を Implementation Plan に明記、ADR 作成を提案 |
| Dev 視点レビューで実装不可と判定 | Implementation Plan を作り直し、または Story Refinement に戻して受入基準を緩める |
| Implementation Plan の規模が大きすぎる (5000 行超) | Story 分割か Implementation Plan 分割を検討 |
| MCP ツール利用不可 | 一覧と本文テンプレをユーザーに提示し作成を委ねる |

---

## NEVER — アンチパターン

- **絶対に** Story の責務 (受入基準・Outcome 仮説・ビジネスルール) を Implementation Plan に重複させない — Story と Implementation Plan の責務分離が崩れる
- **絶対に** Implementation Plan で PR を出さない — Implementation Plan はドキュメントなので PR は出ない。ただし Status 自体は Task と同じ 4 Status を使う (`In Code Review` は「Implementation Plan ドキュメントのレビュー」を意味)
- **絶対に** Implementation Plan を Task の親 Issue にしない — Implementation Plan と Task はどちらも Story の sub-issue として並列
- **絶対に** 軽量パス基準に該当する Story に Implementation Plan を作らない — オーバースペック。Step 2 副チェックで判定
- **絶対に** Three Amigos 並列検査をスキップしない — 3 視点で多角的に検査することが Implementation Plan の品質保証の中核
- **絶対に** Implementation Plan を Story の前に作らない — Implementation Plan の前提は Story の受入基準・Outcome 仮説。Story Refinement を先に終わらせる

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — Sprint Backlog "actionable plan for the Increment" / AI and Scrum (Implementation Plan 作成への AI 活用)
- 📖 [INSPIRED](https://www.amazon.co.jp/s?k=INSPIRED+Marty+Cagan)（Marty Cagan）— Discovery → Delivery への引き渡しドキュメント
- 📖 [アジャイル型プロジェクトマネジメント](https://www.amazon.co.jp/s?k=アジャイル型プロジェクトマネジメント)（Jim Highsmith）— 実装戦略の設計
