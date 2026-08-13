---
name: agile-decompose-task-from-implementation-plan
description: "リファインメント済みの Implementation Plan Issue から Task Sub-issue を起票する。Implementation Plan の Task 分解計画を踏襲。Implementation Plan 不要の軽量パス Story の場合は Story 入力モードで直接 Task 起票も可能。Use when Implementation Plan から Task 起票、Implementation Plan ベースの Task 分解、軽量 Story の Task 直接起票。Triggers: Implementation Plan から Task 作成, Implementation Plan to Task, Task 起票, タスク分解, Sub-issue作成, 実装タスク分解, PR単位の分割."
---

# Agile Implementation Plan to Task

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

Refinement 完了済みの Implementation Plan Issue から Task Sub-issue を起票する。Implementation Plan の「Task 分解計画」セクションを踏襲して Task を作る。Implementation Plan 不要の軽量 Story では Story から直接 Task 起票する軽量モードも対応。

## When to Use

- Implementation Plan Issue が Done になり、Task Sub-issue を起票するとき (または軽量パス Story から直接起票するとき)
- `/agile-decompose-task-from-implementation-plan` で手動実行

## When NOT to Use

- Implementation Plan も Story も未 Refined（→ `/agile-refine-story` または `/agile-refine-implementation-plan`）
- Epic を Story に分解したい（→ `/agile-create-stories`）
- `nature:chaotic` Story → Task 分解不要、`/agile-implement-task` 直行
- 1 PR で完結する小さな Story → Sub-issue は不要、チェックリストで十分 (= 軽量パス)

## コーチングの原則

- **「何を成立させるか」で切れ** — 「frontend/backend/infra」を固定テンプレにしない。まず「何を成立させるタスクか」で切り、結果としてレイヤーに分かれるならOK
- **親の受入基準とのマッピングを先に考えろ** — 分解を始める前に、親 Story の受入基準を 1つずつ見て「この受入基準はどの Task でカバーされるか」をマッピングする。マッピングできない受入基準があれば分解軸が間違っている
- テンプレの質問で詰まったら **GROW モデル** （Goal → Reality → Options → Will）の順で問いを組み立て直す

## Workflow

```mermaid
flowchart TB
  input["1. 入力種別判定 + 親 Story Status Gate\n+ Implementation Plan 必要性判定"]
  plan_mode["2. Implementation Plan ベースモード\nでの Task 起票"]
  story_mode["2'. 軽量モードでの Task 起票"]
  decompose["3. 受入基準→Task マッピング\n+ 分解案の提示"]
  confirm["4. Sub-issue一覧の確定"]
  create["5. Task Issue作成\n+ 品質スコアリング"]
  verify["6. カバレッジ検証\n(サブエージェント)"]
  report["7. 完了報告"]

  input -- "Implementation Plan Issue 指定" --> plan_mode --> decompose
  input -- "Story Issue (軽量)" --> story_mode --> decompose
  input -- "chaotic" --> chaotic["中断:\n/agile-implement-task 案内"]
  input -- "Implementation Plan 必要だが未作成" --> need_plan["中断:\n/agile-refine-implementation-plan 案内"]
  decompose --> confirm --> create --> verify --> report
```

---

## Step 1: 入力種別判定 + 親 Story Status Gate + Implementation Plan 必要性判定

### 入力種別の判定

| 入力 | 判定 | 動作 |
|------|------|------|
| **Implementation Plan Issue 番号指定** | Implementation Plan ベースモード | 親 Story Status の Soft gate → Step 2 |
| **Story Issue だけ指定 + nature:chaotic** | 中断 | 「Task 分解不要。`/agile-implement-task` 直行を案内」 |
| **Story Issue だけ指定 + Implementation Plan 必要パス** | 中断 | 「先に `/agile-refine-implementation-plan` を呼んでください」 |
| **Story Issue だけ指定 + 軽量パス** | 軽量モード | 親 Story Status の Hard gate → Step 2' |

### 親 Story Status Gate

判定表 (完全版) と 3 つの適用モードは `docs/agile-workflow/operations.md` の「Plan / Task 起票の前提条件 (親 Story Status Gate)」を参照。本スキルの適用モード:

- **軽量モード (Story から直接起票)** — **Hard gate**: 親 Story が `Ready` 未満なら中断が既定、`/agile-refine-story` を案内
- **Implementation Plan ベースモード** — **Soft gate**: 原則続行。`Ready` 未満に戻されている異常ケースのみ警告 + `AskUserQuestion` でユーザー判断
- `Awaiting sprint review` / `Done` の**起票拒否は両モード共通** (例外なし)

### Implementation Plan 必要性の判定 (Story Issue だけ指定の場合)

判定フロー・閾値テーブル・team-context preset 補正は `docs/agile-workflow/concepts/implementation-plan.md`（「Implementation Plan 必要性の判定基準」「判定は 3 箇所で実施」）を参照。判定結果をユーザーに提示し、確認を得てから進む (人間承認ゲート)。

---

## Step 2: Implementation Plan ベースモードでの Task 起票

GitHub MCP の `issue_read` で **Implementation Plan Issue** を読み込み、本文の「Task 分解 (PR 計画)」セクションを抽出。

Implementation Plan に書かれた Task 一覧をそのまま起票候補とする。Implementation Plan の Task ごとに以下を確認:

- タイトル (Implementation Plan の Task テーブルから取得)
- スコープ (Implementation Plan のスコープ列)
- 依存関係 (Implementation Plan の依存列)
- カバーする受入基準 (Implementation Plan の Strategy / 受入基準マッピングから推定)

Implementation Plan の Task が 10 個超えていたら Implementation Plan 自体に問題がある (`/agile-refine-implementation-plan` での見直しを案内)。

---

## Step 2': 軽量モードでの Task 起票

Story Issue を読み込み、Implementation Plan なしで Task を起票する。

**軽量モードの想定**: Task 数 1-2 個 (軽量プリセットなら 3 個まで許可) / 横断的判断なし / アーキ選択肢が決まっている。

**分割設定**: team-context.json の読み込み項目、分割パターン別の切り方 (`USE_CASE` / `LAYER` / `COMPONENT` / `VERTICAL_SLICE` / `CUSTOM` の「軽量モードでの切り方」列)、Infra 系改修の扱い (`INLINE` / `SEPARATE_PR` / `N_A`) は `docs/agile-workflow/operations.md` の「Task の粒度（1 PR 単位の定義）とタスク分割設定」を参照。未配置なら `USE_CASE` + `INLINE` をデフォルトとして仮定。

**親の受入基準を 1つずつ見て、どの Task でカバーするかをマッピングする。** 切り方は分割パターンに従う。`N_A` 設定で Infra 系の改修が出てきたら Story 自体を見直すサインとして中断。

軽量モードで Task が 3 個超えそうなら、「これは Implementation Plan 作成パスにすべきです」と提案し中断、`/agile-refine-implementation-plan` を案内する。

---

## Step 3: 受入基準→Task マッピング + 分解案の提示

Step 2 / 2' の出発点（Implementation Plan の Task 分解計画 / team-context の分割パターン）から、各 Task が親 Story のどの受入基準をカバーするかをマッピングする。

- 親 Story の Outcome Done に観測指標がある場合、[Telemetry] Task を分解末尾に追加する（粒度は独立 Sub-issue / 既存 Task に統合のどちらでも可）

**Sub-issue にすべきかの判断:**
- ① 担当者・レビュー・blocked状態を持たせる価値があるか
- ② 独立して完了条件を書けるか
- ③ レビュー単位として意味があるか
- 3つとも Yes なら Sub-issue。そうでなければチェックリストで十分

**粒度:** 1 Task = 1 PR、半日〜2日。分割パターン別の Task 数目安は `docs/agile-workflow/operations.md` の「Task の粒度（1 PR 単位の定義）とタスク分割設定」を参照。10超えたら Story 自体を分割すべき。

**構造の変更を独立 Task に切るかの判断:**

振る舞いを変えない構造の変更（既存コードの整理・共通化・分割）が必要な場合、それを独立 Task にするかどうかはレビューの認知コストで決める。振る舞いの変更と構造の変更が1つの diff に混ざると、レビュアーは差分の1行ごとに「意図した振る舞いの変更か、整頓のついでに混入したデグレか」を判定させられる。

| 構造変更の規模 | 扱い |
|---|---|
| 数分で終わる（ガード節・デッドコード削除・説明変数の抽出） | Task を分けない。直後の振る舞い変更 Task に含め、コミットだけ分ける |
| 半日以上かかる / 複数 Task が同じ土台を必要とする | 独立 Task に切り、依存の先頭に置く。完了条件は「既存テストが緑のまま通る」 |
| 将来その箇所を変更する見込みが無い | 切らない。結合削減はコストであり、変更の見込みが無ければ支出が正当化されない |

独立 Task にした構造変更は、受入基準をカバーしない Task になる（Step 6 のカバレッジ検証 #2「どの受入基準もカバーしていない Task がないか」の例外）。Step 4 の一覧では「カバーする受入基準」列に `—（構造変更）` と書き、後続 Task の土台であることを依存列で示す。

判断の背景は `docs/agile-workflow/concepts/tidy-first.md` を参照。

分解軸が明確なら単案で提示。迷う場合は2-3パターンを提示する。

## Step 4: Sub-issue一覧の確定

以下の形式で一覧を提示して承認を得る。

| # | タイトル | 依存 | カバーする受入基準 |
|---|---|---|---|
| 0 | [Tidy] 送信処理を呼び出し元から分離 | なし | —（構造変更） |
| 1 | [Schema] APIスキーマ定義 | なし | — |
| 2 | [BE] エンドポイント実装 | #1 | AC1, AC3 |
| 3 | [FE] フォーム画面実装 | #1 | AC2, AC4 |
| 4 | [Test] E2Eテスト | #2, #3 | AC1〜AC4 |
| 5 | [Telemetry] 観測イベント追加と確認 | #2, #3 | Outcome Done の観測指標 |

**タイトル:** `[軸] 動詞 + 対象`。軸はレイヤーに限らない（`[Flow]`, `[Validation]`, `[Migration]`, `[Telemetry]` 等もOK）。親 Story のタイトルを繰り返さない。

## Step 5: Task Issue作成 + 品質スコアリング

**作成手順:** `/agile-create-issue` スキルに委譲する。Issue Type: `"Task"`、親 Issue: 対象の Story Issue を指定。テンプレート解決（リポジトリ側 `.github/ISSUE_TEMPLATE/task.md` 優先、無ければ本スキル同梱の `templates/task.md`）・登録確認・親子リンクは `/agile-create-issue` が処理する。

**Do NOT Load**: 分解案の提示フェーズ (Step 3) ではテンプレートを読むな。分解の思考がテンプレートの枠に引きずられることを防ぐ。

**各 Task の本文を作成したら、Issue に書き込む前に以下の 8 点スコアリングで品質チェックする:**

| # | 観点 | 合格基準 |
|---|------|---------|
| 1 | **概要の具体性** | 何をするかが1〜2文で明確。スコープの境界がわかる |
| 2 | **振る舞い仕様の網羅性** | 親 Story の受入基準（正常系・異常系）から、この Task に関連する振る舞いが漏れなく抜粋・具体化されている |
| 3 | **完了条件の判定可能性** | 「振る舞い仕様の全行が実装されている」「CI green」を含み、Yes/No で判定可能 |
| 4 | **テストピラミッドの設計** | ユニットテストが大部分を占め、統合テストは外部依存がある場合のみ、E2E は最小限という構成になっている |
| 5 | **受入確認の明示** | PdO/QA が手動で確認するシナリオが書かれている（自動テストでカバーしにくい UI・文言・操作感等） |
| 6 | **親の受入基準との対応** | カバーする受入基準が明示され、この Task の存在理由が明確 |
| 7 | **着手可能性** | 対象モジュール・参考実装・ADR が明記され、CodingAgent が「どこから手をつけるか」迷わない |
| 8 | **Outcome Done の観測保証** | 親 Story の Outcome Done に観測指標がある場合、その観測手段（イベント追加・ダッシュボード作成・ログ送信）が Task として明示されている。「観測しない」と明示されている Story は対象外（観点スキップ可） |

**8 点中 7 点以上で合格。6 点以下は書き直し。** ユーザーに各 Task のスコアを提示して承認を得てから Issue を作成する。

### 親 Story の Status 自動更新 (初回のみ)

最初の Task Issue 起票完了後の判定表・更新コマンド・リトライ規約は `docs/agile-workflow/operations.md` の「Story の `Ready` → `In Coding Progress` 自動遷移」を参照。複数 Task をまとめて起票する場合も Status 更新コマンドは 1 回だけ実行する（一度遷移したら以降の Task 起票では更新不要）。

## Step 6: カバレッジ検証（サブエージェント）

**サブエージェントを起動**し、親の受入基準カバレッジと各 Task の品質を検証する。

**サブエージェントへの指示:**
```
親 Story Issue と作成した Task Sub-issue 一覧を読み、検証してください。

検査観点:
1. 親 Story の全受入基準（正常系・異常系）が、いずれかの Task の振る舞い仕様でカバーされているか
2. どの受入基準もカバーしていない Task がないか（スコープ外の混入）。「カバーする受入基準」が `—（構造変更）` の Task は例外で、後続 Task の土台であることが依存関係で示されているかを確認する
3. Task 間の依存関係に循環がないか
4. 各 Task の振る舞い仕様に、CodingAgent が TDD を開始できるだけの具体性があるか
5. テスト設計がテストピラミッドに沿っているか（ユニットテスト中心、E2E 最小限）
6. 手動の受入確認シナリオが書かれているか
7. Outcome Done の観測保証: 親 Story の Outcome Done に観測指標がある場合、その実装 Task（イベント追加 / ダッシュボード作成 / ログ送信）が存在しているか。「観測しない」が明示されている Story はこの観点は対象外

未カバーの受入基準 / 情報不足の Task / 観測実装の欠落があれば報告。
```

**結果に基づく対応:**
- 未カバーの受入基準 → 追加 Task を提案
- Task の関連仕様が不足 → 親 Story から該当仕様を抜粋して補完
- 受入基準が曖昧で落とせない → `/agile-refine-story` に差し戻し提案
- 全受入基準カバー + 全 Task 品質合格 → Step 7 へ

## Step 7: 完了報告

起票した Task の一覧（タイトル / Issue 番号 / 依存）と、親 Story の Status 更新結果をまとめて報告する。

---

## 決定境界

全体マップと「Plan mode の活用」定型は `docs/agile-workflow/concepts/ai-decision-boundary.md` を参照。本スキル固有の人間承認ゲート:

- **分解粒度の確定** — Step 5 の 8 点品質スコアリング後、各 Task の採否は人間
- **テスト戦略選択** — ユニット / 統合 / E2E の配分は人間判断（テストピラミッドの解釈）
- **Task 起票実行** — `/agile-create-issue` への委譲前の最終確認

---

## エッジケース

| 状況 | 対応 |
|------|------|
| 親 Story の受入基準が TBD | `/agile-refine-story` に誘導 |
| Sub-issue が 10 個以上 | Story の分割を提案 |
| 1 PR で完結する小さな Story | Sub-issue 不要、チェックリストで十分と案内 |
| 1つの受入基準を複数 Task が部分カバー | 各 Task の完了条件に担当範囲を明示し、合算で受入基準を満たすことを検証 |
| MCP ツール利用不可 | 一覧と本文テンプレをユーザーに提示し作成を委ねる |

## NEVER — アンチパターン

- **NEVER: 親の受入基準をそのままコピーするな** — Task の完了条件は実装視点で書き直す。コピーすると「何をテストすれば閉じてよいか」が曖昧になる
- **NEVER: 単なる作業メモを Sub-issue にするな** — 独立してレビューできない作業はチェックリストで十分
- **NEVER: 構造の変更を振る舞いの変更 Task に紛れ込ませるな（規模が大きい場合）** — 半日以上かかる構造変更が振る舞い変更 Task に混ざると、PR の diff でレビュアーが1行ごとに意図を判定させられる。数分で済む整頓は逆に Task を分けない
- **NEVER: 変更の見込みが無い箇所の構造変更を Task にするな** — 結合削減はコストであり、将来その箇所を変更する見込みがあるときにだけ支出が正当化される
- **NEVER: カバレッジ検証を省略するな** — 全 Task 完了しても親の受入基準が満たせない事態を防ぐ唯一の手段
- **NEVER: Implementation Plan を作るべき複雑度の Story を軽量モードで強引に処理するな** — Task 数が想定より増えそうなら中断し、`/agile-refine-implementation-plan` を案内する
- **NEVER: Implementation Plan ベースモードで Implementation Plan の Task 分解計画を勝手に書き換えるな** — Implementation Plan が確定済みの分解計画は踏襲する。変更が必要なら Implementation Plan を再 Refinement する

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 🌐 [Agile Story Essentials](https://www.jpattonassociates.com/wp-content/uploads/2015/03/story_essentials_quickref.pdf)（Jeff Patton, PDF）— INVEST・Task 分解粒度
- 📖 [アジャイル型プロジェクトマネジメント](https://www.amazon.co.jp/s?k=アジャイル型プロジェクトマネジメント)（Jim Highsmith）— Task 設計
- 📖 [Tidy First?](https://www.amazon.co.jp/s?k=Tidy+First+Kent+Beck)（Kent Beck）— 振る舞いの変更と構造の変更の分離、結合削減が正当化される条件
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — Holistic Testing Observe 段階（Telemetry Task 必須化、品質スコアリング #8）
