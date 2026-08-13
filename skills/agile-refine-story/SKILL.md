---
name: agile-refine-story
description: "Story Issue を PdO/QA 視点で詳細化する。ユーザー体験フロー (概念)・Outcome Done・ビジネスルール・受入基準を確定させる。技術詳細 (API 仕様・データモデル・テスト戦略・Task 分解) は Implementation Plan に委ねる。Story Refinement 完了後に Implementation Plan 必要性を判定し、次スキルを案内する。Use when Story 詳細化、リファインメント、受入基準作成、Outcome 仮説確定、ビジネスルール抽出。Triggers: バックログ詳細化, ストーリー詳細化, リファインメント, 受入基準作成, acceptance criteria, refine story, Outcome 仮説, ビジネスルール抽出."
---

# Agile Refine Story

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

Story Issue を **PdO/QA 視点 (What/Why)** で詳細化する。受入基準・Outcome 仮説・ビジネスルールを確定させ、Story を Ready 状態に持っていく。エンジニア視点の詳細 (API 仕様・データモデル・Task 分解等) は **Implementation Plan** に分離する。

> 閾値（リファインメントセッションのタイムボックス、Example Mapping のルール上限、未解決質問の上限）は `.claude/skills/references/team-context.json` を参照する。設定がなければ「軽量プリセット」（副業チーム想定 = refine 25-30 分、ルール 5 個、質問 3 個）をデフォルトに動く。

## When to Use

- Story Issue を PdO/QA 視点で詳細化し、受入基準・Outcome 仮説・ビジネスルールを確定させるとき (experimental Story の実験計画策定を含む)
- `/agile-refine-story` で手動実行

## When NOT to Use

- Epic の定義（→ `/agile-create-epic`）
- Epic から Story への分解（→ `/agile-create-stories`）
- 実装戦略・API 仕様・Task 分解の詳細化（→ `/agile-refine-implementation-plan`）
- リファインメント済み Story の Task 分解（→ `/agile-decompose-task-from-implementation-plan`）
- プロダクトの方向性が未定義（→ `/agile-craft-vision`）

## コア原則

- **What/Why は Story、How は Implementation Plan** — Story には「何を/なぜ」だけを書く。「どう実装するか」は Implementation Plan に分離する
- **Story = PdO/QA レビュー対象** — エンジニア視点の詳細を Story に書くと、PdO/QA レビュー時の認知負荷が増す
- **実装方法は書くな、振る舞いを書け** — どの関数・どのファイルを変更するかは Implementation Plan / CodingAgent の責務。Story には「何が起きるべきか」を書く
- **Implementation Plan の責務マップは `docs/agile-workflow/concepts/implementation-plan.md` 参照** — 何が Story で何が Implementation Plan に行くかの境界を確認
- テンプレの質問で詰まったら **GROW モデル** （Goal → Reality → Options → Will）の順で問いを組み立て直す

## Workflow

```mermaid
flowchart TB
  read["1. Story Issue読み込み"]
  chaotic_check{"nature?"}
  light["2. chaotic 軽量フロー\n(該当時のみ)"]
  value["3. ビジョン整合レビュー"]
  ux["4. ユーザー体験フロー\n(概念レベル)"]
  outcome["5. Outcome Done"]
  rules["6. Example Mapping\n(ビジネスルール)"]
  ac["7. 受入基準生成"]
  scoring["8. PdO + QA\nThree Amigos 並列網羅性検査\n(点数化合格基準つき)"]
  plan_decision["9. Implementation Plan 必要性判定"]
  next["10. 次スキル案内"]

  read --> chaotic_check
  chaotic_check -- "chaotic" --> light
  chaotic_check -- "implementable/experimental" --> value
  value --> ux --> outcome --> rules --> ac --> scoring --> plan_decision --> next
  light --> next
```

---

## Step 1: Story Issue 読み込み

**Story の特定**: ユーザーが Issue 番号や URL を指定していない場合、`.claude/skills/references/github-projects.json` のコマンドテンプレートで **Status "In Plan Refinement"** のアイテムを抽出し、チケット名の一覧をユーザーに提示して選択してもらう。0 件の場合は **Status "In Planning"** で再検索し、「In Plan Refinement のチケットが 0 件ですが、In Planning のものを Refinement しますか？」とチケット名の一覧を提示。In Planning も 0 件の場合は「対象のチケットがありません。Issue 番号を直接指定してください」と案内する。

対象の Story Issue のステータスが "In Plan Refinement" でない場合、`bash ~/.claude/skills/agile-update-skills/scripts/update-issue-status.sh <story-issue-number> "In Plan Refinement" [app-name]` を実行する。

対象の Story Issue を GitHub MCP の `issue_read` で読み込み、以下を確認する:
- `nature` ラベル (implementable / experimental / chaotic)
- 親 Epic の Opportunity Canvas（背景の確認）
- 既に埋まっているセクションと TBD のセクション

**MANDATORY** : テンプレート構造の確認のため、Story テンプレートを次の順で解決する:

1. リポジトリ側 `.github/ISSUE_TEMPLATE/story.md` を最優先
2. 無ければ `agile-create-issue/templates/story.md`（起票側 canonical テンプレート）を参照する

Issue 本文が解決したテンプレートに沿っていない場合は、テンプレートの構造に合わせて整形してから詳細化を開始する。新 Story テンプレは PdO/QA 視点に絞られているので、既存 Issue にエンジニア視点セクション (API 仕様等) が含まれる場合は、本 Refinement での扱いをユーザーに確認: 「これらは Implementation Plan に移しますか? それとも Story から削除しますか?」

**nature ラベルがない場合**: 「このストーリーの受入基準（{状況}のとき、{操作}したら、{結果}になる）を今すぐ書けますか?」と聞き、Cynefin 分類を実施してラベルを付与してから詳細化を開始する。Chaotic の判定（事業継続への深刻な影響の有無）も同時に確認する。

---

## Step 2: nature:chaotic の場合の軽量フロー（該当時のみ）

Story が `nature:chaotic` ラベルを持つ場合、通常の Step 3 〜 Step 10 を流すと時間がかかりすぎ、Cynefin Chaotic ドメインの原則（`act → sense → respond`）に反する。安定化を最優先するため、以下の最小限で完了とする。

**実施するステップ**:
- **Step 7 受入基準のみ**: hotfix 完了の判定条件を最小限で記述（例: 「ユーザー X が再ログインできる」「エラー率が Y% 以下に戻る」）
- **PdO 視点 1 サブエージェントだけ走らせる**（Step 8 の Sub-agent A 相当のみ）: 「事業影響観点で hotfix 内容が妥当か」だけ検査

**スキップするステップ**:
- Step 3 ビジョン整合レビュー
- Step 4 ユーザー体験フロー
- Step 5 Outcome Done（緊急対応の Outcome は「事業継続」一択で自明）
- Step 6 Example Mapping
- Step 8 通常の Three Amigos 並列検査（PdO 視点だけで完了）
- Step 9 Implementation Plan 必要性判定 (chaotic は常に Implementation Plan 不要)

**完了後**:
- Status を **"Ready"** に直接設定
- `/agile-implement-task` に直結 (Task 分解もスキップ)
- 「Chaotic でも CI green は守る」: TDD を妥協しない

**事後 — 必ず実施**:
安定化後、別 Issue として **postmortem** を記録する。詳細は `docs/agile-workflow/concepts/cynefin.md` 参照。

`nature:chaotic` でない通常の Story は Step 3 へ進む。

---

## Step 3: ビジョン整合レビュー（PdO 視点サブエージェント — 事前判定）

**サブエージェントを起動** し、PdO 視点で refinement に着手すべきストーリーかを **事前判定** する。Step 8 の事後検証とは別目的（分担の詳細は `docs/agile-workflow/concepts/three-amigos.md` の「ビジョン整合レビューとの分担」参照）。メインのコンテキストを圧迫しないよう、評価はサブエージェントに委譲する。

**MANDATORY**: サブエージェント起動前に `references/subagent-prompts.md` を Read し、「ビジョン整合レビュー（PdO 視点 — 事前判定）」のプロンプトをそのまま渡す。

検査観点は 4 つ: 価値の単一性 / ミッション整合 / Not-to-do 整合 / 成功指標への紐づき。

**サブエージェントの結果に基づく対応**:
- 全てOK → Step 4 に進む
- 要確認/NG がある → ユーザーに結果を提示し、「進めてよいですか?」と確認

---

## Step 4: ユーザー体験フロー (概念レベル)

ユーザーがゴールに到達するまでの **概念レベル** の体験フローを mermaid `sequenceDiagram` で表現する。Story のフロー図と Implementation Plan の技術詳細シーケンス図の粒度の違いは `docs/agile-workflow/concepts/implementation-plan.md` の「Story と Implementation Plan の責務マップ」を参照。

**Story 側で書くこと**:
- ユーザー操作の流れ
- システムからの応答 (成功時 / 失敗時の概念)
- 画面遷移の有無
- 異常系のパターン (バリデーション失敗、権限不足、一時的障害) を概念レベルで

**Story 側で書かないこと (Implementation Plan に委ねる)**:
- API のリクエスト/レスポンスの具体構造
- DB アクセスや外部呼び出しの順序
- エラーレスポンスコードの詳細
- 内部処理の分岐

**対話の流れ**:
1. 「このストーリーのメインユーザーは誰ですか?」
2. 「ユーザーがゴールに到達するまでにどんな画面 / システムと相互作用しますか?」
3. 正常系の流れを概念レベルで組み立てる
4. 異常系のパターン (概念レベル) を `alt` / `opt` ブロックで統合する

参加者は `actor` + 主要システム (FE / Backend 等) に留める。図を作成したらユーザーに提示し、「この体験フローで漏れはありませんか?」と確認する。

---

## Step 5: Outcome Done の定義

受入基準（Step 7）が **Output Done**（実装が完了した状態）を定義するのに対し、ここでは **Outcome Done**（このストーリー完了でどの指標がどう動けば価値が出たと判断できるか）を定義する。

**対話の流れ**:
1. 親 Epic の Outcome 仮説テーブルを参照する
2. Story 単位の Outcome Done を以下フォーマットで記述する:

   | 観測指標 | 期待する変化 | 観測タイミング | 観測手段 |
   |---|---|---|---|
   | {指標名} | {例: 完了率が現状 X% → Y% に上昇} | {即時 / 数日 / 数週 / 次回観測サイクル} | {既存ロギング / Implementation Plan のロギング実装で追加 / 手動集計} |

3. 「観測手段」欄が現実的か確認する。**観測手段を持たない指標は仮説として無効** — 削除するか、Implementation Plan で観測実装を追加する前提にする
4. 「動かなかったときに何を学びとするか」を一行で記述する（仮説の反証も学習として扱う）

**安全弁**:
- 観測コストが投資に見合わないストーリーは `> 観測しない（理由: ...）` で残してよい
- 探索系（`nature:experimental`）の Story は実験計画セクションが Outcome Done を兼ねる

### `nature:experimental` の実験計画

experimental Story では本 Step が実験計画の設計に置き換わる。単発のスパイクを1本立てるのは、因果が事前に見えない領域で1つの正解を予測して選ぶことにあたるので、成り立ちうる仮説それぞれに小さなプローブを **並行して** 立てる。

以下のフォーマットで「実験計画」セクションに記述する:

| # | 検証する仮説 | プローブ（何をやるか） | 成功と判定する条件 | 撤退条件 | 失敗しても得られる知見 |
|---|---|---|---|---|---|
| 1 | {仮説} | {最小の試行} | {増幅に進む条件} | {打ち切る条件} | {棄却されたとき手元に残るもの} |

満たすべき性質:

- **仮説は複数立てる**。互いに矛盾する仮説を同時に検証してよい。矛盾は排除する対象ではなく探索の幅そのもの
- **失敗が封じ込められる範囲に収める**。判定基準は「**プローブが1つも失敗しないなら安全側に寄りすぎている**」で、全プローブ成功は設計が保守的すぎたことのサインになる
- **撤退条件を実験の前に書く**。後から決めると、投じたコストが判断を歪める
- **失敗しても何かが学べる**。仮説が棄却されたときに残る知見を、設計の時点で言える状態にする

実験対象の絞り込みは3問で決める。何を変えられるか。そのうち変化の影響を監視できるのはどこか。さらにそのうち、成功を容易に増幅し失敗を容易に減衰できるのはどこか。3問目まで残った箇所がプローブの置き場所になる。

実験後に `nature:implementable` へ畳むときの検証条件は `docs/agile-workflow/concepts/cynefin.md` の「experimental を implementable に畳む」を参照。

**Implementation Plan との分担**:
- 観測指標の **存在 / 期待値 / 観測手段の方針** は Story (本 Step) で確定
- 観測手段の **具体実装** (GA event 名、カスタムイベント実装の詳細) は Implementation Plan Refinement のロギング実装ステップで確定
- experimental Story では、**仮説とプローブと撤退条件** は Story (本 Step) で確定し、各プローブの **実行手順** (スパイクの実装範囲、計測の仕込み、環境) は Implementation Plan で確定する

---

## Step 6: Example Mapping によるビジネスルール抽出

Story のビジネスルール (誰がいつ何を許可されるか、どの値が有効か、状態遷移の制約) を Example Mapping で網羅する。4 色マップ（黄 = Story 題目 / 青 = Rules / 緑 = Examples / 赤 = Questions）と Story 各セクションの対応は `docs/agile-workflow/concepts/example-mapping.md` の「4 色マップと Story の各セクション」を参照。青は本ステップで「ビジネスルール」欄に記録、緑は Step 7 で受入基準に展開、赤は「未解決の質問」欄に `> TBD` で残す。

**対話の流れ**（タイムボックス 25 分目安）:

ルール列挙時、漏れを防ぐために PdO / QA の 2 視点で問う:
- **PdO 視点**: 「このルールはユーザー価値を損なわないか? ビジネス上の制約はないか?」
- **QA 視点**: 「このルールはテストできるか? 境界値や異常系を観測できるか?」

(Dev 視点の「実装可能性」「どのレイヤーで判定するか」は Implementation Plan Refinement の Three Amigos ステップで扱う)

1. **ルール列挙（青）**: 「このストーリーで許可すべき条件 / 拒否すべき条件 / 入力の制約 / 状態遷移の制約は?」
   - 体験フロー図の alt/else から抽出されるもの + 図に出てこない暗黙のもの（権限、上限値、業務時間、レート制限など）
   - 例: 「金額は 1 円以上、上限は会員ランク依存」「キャンセルは依頼者本人のみ可能」
2. **具体例（緑）**: 各ルールに対して 1〜3 個の具体例（典型値・境界値・エッジケース）
3. **質問（赤）**: 解決できない論点は質問として記録

**判断基準**（閾値は `team-context.json` のプリセットに従う。下記カッコ内は軽量プリセット値）:

- ルール **上限超え（軽量: 5 個 / 標準: 7 個 / 集中: 10 個）** → Story の責務が広がりすぎ。`/agile-create-stories` に戻って Story 分割を検討
- 質問 **上限超え（軽量: 3 個 / 標準: 5 個 / 集中: 8 個）** → リファインメント完了とせず、依頼元（PdO・法務など）への確認を先行
- タイムボックス **超過（軽量: 25 分 / 標準: 30-60 分 / 集中: 60-90 分）** → ルールが複雑すぎる兆候。同上

---

## Step 7: 受入基準生成

Step 4 のユーザー体験フローと **Step 6 のルール / 具体例** から受入基準を生成する:

```
- [ ] {状況}のとき、{操作}したら、{結果}になる
```

- 正常 / 異常パターンそれぞれに対応する基準を作り、1 基準 = 1 振る舞い、**Yes/No 判定可能** なレベルで書く
- 実装の詳細は書かない (それは Implementation Plan へ)

---

## Step 8: PdO + QA Three Amigos 並列網羅性検査

**2 つのサブエージェントを並列起動** し、PdO 視点と QA 視点で網羅性を検査する。Dev 視点の詳細検査は Implementation Plan Refinement の Three Amigos ステップに移管されている。

並列起動・結果の視点別提示・再検査の細則は `docs/agile-workflow/concepts/three-amigos.md` の「並列サブエージェント orchestration 規約」に従う（同一メッセージ内並列起動 / 1 subagent 1 視点 / 結果マージ禁止・視点別提示・矛盾は論点として提示 / 再検査は未解消視点のみ）。

**MANDATORY**: サブエージェント起動前に `references/subagent-prompts.md` を Read し、「Sub-agent A: PdO 視点（事後検証）」「Sub-agent B: QA 視点（テスタビリティ）」のプロンプトをそのまま渡す。

各視点の検査観点:

- **Sub-agent A（PdO・事後検証）** — 4 観点: ビジョン整合（事後）/ Outcome Done の妥当性 / Not-to-do 違反の混入 / 価値の単一性維持
- **Sub-agent B（QA・テスタビリティ）** — 5 観点: 受入基準の対応 / 異常系対処の完全性 / ビジネスルール網羅 / Outcome Done の観測タイミング妥当性 / 受入確認シナリオ

### 視点別の合格基準（点数化）

| 視点 | 観点総数 | 合格ライン |
|---|---:|---|
| Sub-agent A（PdO） | 4 | **4 点中 3 点以上 OK で合格** |
| Sub-agent B（QA） | 5 | **5 点中 4 点以上 OK で合格** |

**2 視点すべて合格で Story Refinement 完了**。1 視点でも不合格なら追加質問。

### 結果に基づく対応

- **いずれかの視点で不合格 / 未定義 / 要確認 / NG**: ユーザーに提示し追加質問。回答を反映後、**該当視点のサブエージェントだけ** 再起動する
- **2 視点すべて合格**: Issue 本文を `issue_write` で更新する **前に** Mermaid 構文を検証する:
  ```bash
  echo "{Issue本文}" | node .claude/scripts/validate-mermaid.mjs
  ```
  バリデーションエラーがあれば Mermaid 図を修正してから更新する。Story Status を **"In Plan Review"** に自動更新し、Step 9 へ進む。

---

## Step 9: Implementation Plan 必要性判定

`docs/agile-workflow/concepts/implementation-plan.md` の「Implementation Plan 必要性の判定基準」（判定フロー・閾値テーブル・team-context preset 補正）を適用し、Implementation Plan を作るか軽量パスかを判定する。判定基準本文はそちらが single source なので、本スキルでは再掲しない。

本スキル固有の差分:
- `nature:chaotic` は Step 2 で対応済みのため、ここには来ない
- 実際の閾値は `team-context.json` の「Implementation Plan 作成パスの想定 Task 数閾値」「横断的判断閾値」を参照

**人間承認ゲート**: AI が判定根拠と結論をユーザーに提示し、最終決定は人間。「この Story は Implementation Plan 作成パスです」「軽量パスです」をユーザーが承認。

---

## Step 10: 次スキル案内

判定結果に基づき次スキルを案内:

- **Implementation Plan 必要** → 「次は `/agile-refine-implementation-plan` を実行してください。Implementation Plan Issue を Story の sub-issue として起票します。」
- **Implementation Plan 不要 (軽量パス)** → 「次は `/agile-decompose-task-from-implementation-plan` を実行してください (Story 入力モード)。Story から直接 Task Issue を起票します。」
- **chaotic** (Step 2 経由) → 「Status を Ready に設定済みです。`/agile-implement-task` で hotfix 実装に進んでください。」

---

## 決定境界

全体マップと Plan mode 活用の定型（ExitPlanMode 経由の承認 / 読み取り系はテキスト確認）は `docs/agile-workflow/concepts/ai-decision-boundary.md` の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **Example Mapping のルール抽出** — Step 6 のビジネスルール列挙はドメイン知識が必要で、AI は問いを投げるだけ
- **Outcome Done の確定** — Step 5 の観測手段・期待する変化は人間判断（観測コストと学習価値のトレードオフ）
- **Story Refinement 完了** — Status: In Plan Review への遷移は人間承認
- **Implementation Plan 必要性の最終判断** — Step 9 で AI が判定するが、最終決定は人間
- **質問 3 個超時の差し戻し** — 「依頼元への確認待ち」とするか、強行するかは人間判断

---

## エッジケース

| 状況 | 対応 |
|------|------|
| nature ラベルがない | Cynefin 分類を実施してラベルを付与してから詳細化を開始 |
| 既存 Story にエンジニア視点セクションが含まれる (API 仕様等) | ユーザーに確認: 「Implementation Plan に移しますか? Story から削除しますか?」 |
| 対話中に Story が大きすぎることが判明 | `/agile-create-stories` に戻って分割を提案 |
| 未解決の疑問が残る | 該当箇所に `> TBD: {疑問内容}` を残し、リファインメント完了としない |
| 体験フローで「実装方法を書きたい衝動」が出る | Implementation Plan に書く、Story には書かない (責務分離を守る) |

## NEVER — アンチパターン

- **NEVER: Story にエンジニア視点の詳細を書くな** — API 仕様詳細・データモデル・画面 DOM 構造・ロギング実装は Implementation Plan の責務。Story にこれらを書くと PdO/QA レビューの認知負荷が上がる
- **NEVER: リファインメント未完了の Story を Ready 状態にするな** — Step 8 の検査を通過していない Story を Ready にすると、後工程で実装中の手戻りが多発する
- **NEVER: 実装方法を書くな** — 「UserServiceのloginメソッドを修正」のような指示は書かない。Story には「何が起きるべきか」だけを書く
- **NEVER: 未定義のパターンを残したまま Ready 状態にするな** — CodingAgent / Implementation Plan は未定義パターンに遭遇すると自己判断で実装するが、その判断がビジネスルールと合わない場合、本番で初めて問題が発覚する
- **NEVER: ユーザー体験フローを省略するな（複数アクターが関わる場合）** — 図なしでパターンを列挙すると見落としが発生する
- **NEVER: Claude が洗い出したパターンだけで完了とするな** — LLM は一般的なパターンは網羅できるが、ドメイン固有の業務ルールは知り得ない。必ずユーザーに確認する
- **NEVER: Implementation Plan 必要性判定を独断で決めるな** — Step 9 の判定は人間承認ゲート。AI が「Implementation Plan 不要」と判断しても、人間が「Implementation Plan を作りたい」と言えばそれに従う

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 🌐 Painless Functional Specifications by Joel Spolsky — 仕様書記法 (PdO/QA 視点の What/Why に絞り込んだ部分)
  - [Part 1: Why Bother?](https://www.joelonsoftware.com/2000/10/02/painless-functional-specifications-part-1-why-bother/)
  - [Part 2: What's a Spec?](https://www.joelonsoftware.com/2000/10/03/painless-functional-specifications-part-2-whats-a-spec/)
- 🌐 [Agile Story Essentials](https://www.jpattonassociates.com/wp-content/uploads/2015/03/story_essentials_quickref.pdf)（Jeff Patton, PDF）— Refinement・受入基準・INVEST
- 📖 [INSPIRED](https://www.amazon.co.jp/s?k=INSPIRED+Marty+Cagan)（Marty Cagan）— Refinement の進め方
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — Holistic Testing（Definition of Outcome Done / Example Mapping / Three Amigos）/ PBI フォーマット自由
- 🌐 [Safe to fail probes](https://cynefin.io/wiki/Safe-to-fail_probes) — experimental Story の実験計画（並行ポートフォリオ、増幅と減衰、設計の 3 問）
- 🌐 [ryuzee.com](https://www.ryuzee.com/)（吉羽龍太郎）— プロダクトバックログリファインメント Deep Dive（上位ほど小さく具体的に、すべてを事前に決めきらず開発者の設計余地を残す）
