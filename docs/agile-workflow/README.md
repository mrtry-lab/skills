# Agile 開発ワークフローガイド

`agile-*` スキル群は **GitHub Project (v2) をベースにしたプロダクト開発ワークフロー**。Epic → Story → Implementation Plan / Task → PR の 4 層 Issue 階層を GitHub の Issue Type / Status / Sub-issue / Workflows / Views (Backlog / Sprint / Overview) に直接マッピングし、Project 機能をフル活用してチケット駆動の開発を回す。アジャイル / XP の知見を取り入れつつ、**チームの稼働状況に応じて緩急をつけられる軽量な構成**にしてあり、閾値（タイムボックス、Epic 同時数、ペルソナ数等）は `agile-setup-project` で生成する `team-context.json` に集約されており、フルタイム / 混合 / 副業 のいずれの体制にも合わせられる。

---

## 目次

### 基礎

- **[setup.md](setup.md)** — 前提条件・チームコンテキスト・セットアップ手順・テンプレート解決ロジック
- **[operations.md](operations.md)** — Issue 分類体系・GitHub Projects ビュー・Status フロー・トラブルシューティング・Contributing

### 概念

- **[concepts/outcome-done.md](concepts/outcome-done.md)** — Definition of Outcome Done（Output Done と Outcome Done の二重化）
- **[concepts/example-mapping.md](concepts/example-mapping.md)** — 4 色マップによるビジネスルール網羅
- **[concepts/three-amigos.md](concepts/three-amigos.md)** — PdO / Dev / QA 3 視点の並列サブエージェント orchestration
- **[concepts/ai-decision-boundary.md](concepts/ai-decision-boundary.md)** — AI と人間の権限境界マスター表
- **[concepts/holistic-testing.md](concepts/holistic-testing.md)** — Discover → Understand → Build → Deploy → Observe の 5 段階
- **[concepts/cynefin.md](concepts/cynefin.md)** — Cynefin 4 区分と nature ラベル、判定不能時の分解、safe-to-fail プローブ
- **[concepts/strategy.md](concepts/strategy.md)** — Strategy 4 性質（Intent / Focus / Coherence / Memorability）
- **[concepts/quality-scoring.md](concepts/quality-scoring.md)** — 品質スコアリングの統一フォーマット
- **[concepts/implementation-plan.md](concepts/implementation-plan.md)** — Implementation Plan 層（Story と Task の間の bridge ドキュメント）
- **[concepts/backlog-health.md](concepts/backlog-health.md)** — バックログ 6 条件、分割の切り口、見積りを持たない理由、フィーチャーファクトリー化の兆候
- **[concepts/tidy-first.md](concepts/tidy-first.md)** — 振る舞いの変更と構造の変更の分離、整頓のタイミング

---

## 全体像

```mermaid
flowchart TB
  subgraph vision["① ビジョン策定"]
    v1["/agile-craft-vision"]
    v2["docs/vision/README.md"]
    v1 --> v2
  end

  subgraph epicdef["② Epic Issue 定義"]
    e1["/agile-create-epic"]
    e2["Epic Issue を作成"]
    e1 --> e2
  end

  subgraph planning["③ Story Issue 作成 — Status: In Planning"]
    b1["/agile-create-stories"]
    b2["Story Issue を作成"]
    b1 --> b2
  end

  subgraph refinement["④ Story リファインメント — Status: In Plan Refinement"]
    r1["/agile-refine-story\nStory Issue を PdO/QA 視点で詳細化"]
  end

  review["⑤ プランレビュー\nStatus: In Plan Review"]

  plan_decision{"Implementation Plan 必要?"}

  subgraph plan_phase["⑥ Implementation Plan 作成 (Implementation Plan 必要パスのみ)"]
    p1["/agile-refine-implementation-plan\nImplementation Plan Issue を Story の sub-issue として起票"]
    p2["Status: In Plan Refinement → Done"]
    p1 --> p2
  end

  subgraph taskphase["⑦ タスク分解 — Status: Ready"]
    t1["/agile-decompose-task-from-implementation-plan"]
    t2["Task Issue を作成 (Story の sub-issue)"]
    t1 --> t2
  end

  subgraph coding["⑧ 実装 — Status: In Coding Progress → In Code Review → Done"]
    c1["/agile-implement-task\nPlan mode → TDD → Draft PR"]
    c2["PR レビュー → マージ"]
    c1 --> c2
  end

  spike["⑥' スパイク実施\n(experimental は Implementation Plan で実験計画化)"]
  newstory["/agile-create-stories\n新たな Story Issue を作成"]
  pivot["ピボット or 破棄"]

  v2 --> e1
  e2 --> b1
  b2 --> r1
  r1 -- "検査通過" --> review --> plan_decision
  plan_decision -- "Implementation Plan 必要" --> p1
  plan_decision -- "Implementation Plan 不要 (軽量パス)" --> t1
  p2 --> t1
  t2 --> c1
  plan_decision -- "experimental" --> p1
  p2 --> spike
  spike -- "成功" --> newstory
  spike -- "失敗" --> pivot
  newstory --> b1
```

`nature:chaotic` の Story は Step 2 軽量フローで Refinement → Ready → 直接 `/agile-implement-task` に直行する（Implementation Plan も Task 分解もスキップ。詳細は [concepts/cynefin.md](concepts/cynefin.md)）。

Implementation Plan 必要性の判定基準は [concepts/implementation-plan.md](concepts/implementation-plan.md) 参照。

---

## 開発スタイル

- アジャイル / XP の知見を活用するが、スクラムのフレームワークには縛られない
- 定例で「次にどの Story Issue をやるか」を決める程度の軽い計画
- 実装は CodingAgent が主体。Task Issue 単位で実装し、PR 単位で成果物が出る
- Issue 階層は **Epic → Story → (Implementation Plan + Task) の 3〜4 層**。Implementation Plan と Task は Story の直下 sub-issue として並列

---

## 10 のスキル

### 1. `/agile-craft-vision` — ビジョン策定

チームの前提認知を揃えるための `docs/vision/README.md` を対話的に作成・更新する。

**配置**: 本体は `docs/vision/README.md`。他のスキル (`/agile-create-epic` 等) が読むのもこのファイルだけ。`docs/vision/` 配下に参考資料 (PDF、インタビューメモ、調査ノート等) を自由に置いてよいが、これは **人間があとから見返すための保管場所** で、AI が自動 ingestion はしない:

```
docs/vision/
├── README.md          # 本体。他 skill が参照するのはここだけ
├── references/        # 参考資料 (任意、自由構成)
└── research/          # 調査メモ (任意)
```

**5 層構造**:
1. **Why**: ミッション、エレベーターピッチ、ビジョンステートメント
2. **Who**: ターゲットユーザー / ペルソナ、ステークホルダーマップ
3. **What**: ユーザーの課題と現在の解決策、Not-to-do リスト、成功指標
4. **How**: ソリューション概要、トレードオフスライダー
5. **When/Risk**: タイムライン見通し、リスクリスト、リソース見積もり

**更新頻度**: 四半期〜半年単位で定期実行。Strategy 4 性質点検（[concepts/strategy.md](concepts/strategy.md)）も毎回走る。

### 2. `/agile-create-epic` — Epic Issue 定義

Opportunity Canvas を用いて Epic Issue を作成・更新する。

**2 つのモード**:
- **0→1**: docs/vision/README.md から Epic Issue 候補を導出
- **1→N**: 新しいトリガー（ユーザーの声、データ等）から Epic Issue を追加

**4 リスクチェック**: 価値 / ユーザビリティ / 実現可能性 / 事業継続性

**注意**: アクティブな Epic Issue 数は team-context のプリセット上限に従う（軽量 2-3 / 標準 5-7 / 集中 10+）。

### 3. `/agile-create-stories` — Story Issue 作成

Epic Issue を Story Mapping で分解し、Cynefin ドメイン分類で仕分けて Story Issue を作成する。

**7 ステップ**:
1. Epic Issue 読み込み
2. ストーリーマップ作成
3. 探索（サブタスク・例外・代替パス）
4. **Cynefin ドメイン分類**
5. リリーススライス
6. 品質スコアリング
7. Story Issue 登録

詳細は [concepts/cynefin.md](concepts/cynefin.md) 参照。

### 4. `/agile-refine-story` — Story リファインメント (PdO/QA 視点)

Story Issue を **PdO/QA 視点 (What/Why)** で詳細化する。受入基準・Outcome 仮説・ビジネスルールを確定。技術詳細 (API 仕様・Task 分解等) は Implementation Plan に分離する。

**10 ステップ**:
1. Story Issue 読み込み
2. chaotic 軽量フロー (該当時のみ)
3. ビジョン整合レビュー (PdO 視点)
4. ユーザー体験フロー (概念レベル)
5. Outcome Done 定義
6. Example Mapping (ビジネスルール)
7. 受入基準生成
8. PdO + QA Three Amigos 並列網羅性検査
9. Implementation Plan 必要性判定
10. 次スキル案内

**判定後の分岐**:
- Implementation Plan 必要 → `/agile-refine-implementation-plan`
- Implementation Plan 不要 (軽量パス) → `/agile-decompose-task-from-implementation-plan` (Story 入力モード)
- chaotic → `/agile-implement-task` 直行

### 5. `/agile-refine-implementation-plan` — Implementation Plan 作成 (Dev リード視点)

Story Refinement 完了後、**Story の sub-issue として Implementation Plan Issue を作成**。エンジニア視点の戦略 (技術詳細シーケンス図、API 仕様、データモデル、画面詳細、ロギング実装、テスト戦略、Task 分解、横断的判断) を確定させる。

**16 ステップ**:
1. 親 Story Status の Hard gate
2. 副チェック (Implementation Plan 必要性再判定)
3. Story 読み込み + 既存実装探索
4. 技術詳細シーケンス図
5. API 仕様詳細
6. データモデル
7. 画面詳細仕様
8. ロギング実装
9. テスト戦略
10. Task 分解計画
11. 横断的判断
12. 意図的に扱わないこと
13. 品質スコアリング (8 点、7 点以上で合格)
14. Three Amigos レビュー (Dev + PdO + QA、Dev がメイン責務)
15. Implementation Plan Issue 起票
16. 次スキル案内

Implementation Plan の責務・判定基準は [concepts/implementation-plan.md](concepts/implementation-plan.md) 参照。

### 6. `/agile-decompose-task-from-implementation-plan` — タスク分解

Implementation Plan から Task Issue を起票。Implementation Plan の「Task 分解 (PR 計画)」を踏襲。

**2 つのモード**:
- **Implementation Plan ベースモード**: Implementation Plan Issue を入力に、Implementation Plan の Task 分解を踏襲して Task 起票
- **軽量モード**: Implementation Plan 不要の軽量 Story の場合、Story から直接 Task 起票

- 1 Task = 1 PR 単位、半日〜2日、3-6 個目安
- Outcome Done に観測指標がある Story には `[Telemetry]` Task を必ず含める（[concepts/holistic-testing.md](concepts/holistic-testing.md)）

### 7. `/agile-implement-task` — 実装

Task Issue を XP ペアプログラミング体制で実装し、Draft PR を作成する。

- **役割分担**: ユーザー = ナビゲーター（戦略判断）、Claude = ドライバー（コード記述）
- **フロー**: Task Issue 読み込み + 関連 Implementation Plan 確認 → Plan mode で計画 → 計画品質スコアリング → ナビゲーター承認 → TDD 実装 → 検証 → Draft PR
- 関連する Implementation Plan があれば本文を context として参照する

### 8. `/agile-sprint-review` — 受け入れ確認

子 Plan/Task が全 Done になった Story (`Awaiting sprint review` Status) を 1 件ずつ AC / Outcome / 関連 PR を walkthrough しながら verify するスキル。

- skill 起動時に `In Coding Progress` の Story を全 scan し、子が全 Done のものを `Awaiting sprint review` に拾い上げる (lazy scan / 取りこぼし回収)
- 各 Story を 1 件ずつ提示し、`AskUserQuestion` で OK / Reject / Skip を判定
- OK → Story Status=Done に進めて子 Plan/Task の iteration を外す (Sprint Board から落とす)
- Reject → Story Status=In Coding Progress に戻し、追加 Task 起票を案内
- Skip → 保留、次回再候補

「Scrum セレモニーとして固定で回す」のではなく、「`Awaiting sprint review` が溜まってきたタイミングで都度回す」運用前提。

### 9. `/agile-setup-project` — プロジェクトセットアップ

`agile-*` スキル群が前提とする GitHub Project (v2) の構成を、対話で 1 回流すだけで揃える。

- Issue Type の登録確認 (Epic / Story / **Implementation Plan** / Task) — `assert-issue-types.sh` で自動検査
- **GitHub Project (v2) の用意 — 3 経路 (Recommended は Template コピー)**:
  - **Template からコピー (Recommended)**: 公開済み Template Project `mrtry-lab/Agile Project Sample` (https://github.com/orgs/mrtry-lab/projects/3) を `copyProjectV2` mutation で 1 リクエスト複製。Status 8 options / Iteration field 180 日 / 3 Views / Workflows が**初期状態で揃った状態**で立ち上がる
  - 新規作成: 空 Project を作って Status / Iteration field / Workflows / Views を手動 setup
  - 既存 Project の取り込み: 既に手動構成した Project を使う
- 引き継ぎ状況の自動検査 (Template 経路) — Status options / Iteration field / Workflows / Views を `assert-*.sh` 4 種類で個別 assert、不足項目だけ手動 fallback に降りる
- `team-context.json` の生成

> 注: Issue / PR の作成自体は内部的に `/agile-create-issue` / `/agile-create-pull-request` に委譲される。これらは個別に呼ぶ必要はないが、`gh skill install` 時には個別インストールが必要。

### 10. `/agile-update-skills` — 一括最新化

agile-* スキル群と `docs/agile-workflow/` を一括で最新化する。`agile-setup-project` の Step 9 から委譲呼び出しされる他、定期実行 (月 1 回程度) で agile-* の最新版に追従できる。

- `gh skill install` で 12 スキル (11 + 自己) を上書きインストール
- `docs/agile-workflow/` 配下 15 ファイルを curl で取得 (配置先は対話で確認、デフォルト `docs/agile-workflow/`)

---

## 日常の回し方

```
定例（軽い同期）
  ├── 完了した Story Issue の確認
  ├── 次に取り組む Story Issue のピック
  ├── 必要なら Story リファインメント (/agile-refine-story)
  ├── 必要なら Implementation Plan 作成 (/agile-refine-implementation-plan)
  └── 新しい気づきがあれば Epic / VISION の見直しを提案
```

CodingAgent に渡した後は Task Issue 単位で PR が出てくるので、レビュー → マージの流れ。

---

## Story Issue テンプレート

`agile-create-stories` と `agile-refine-story` で共通のテンプレートを使い、段階的に TBD を埋めていく。Story は **PdO/QA 視点 (What/Why)** に絞られている。

テンプレートの解決順序は agile-* 系の 3 段階解決ロジックに従う（[setup.md](setup.md) 参照）:

1. リポジトリの `.github/ISSUE_TEMPLATE/story.md` を最優先
2. 無ければ `agile-create-stories/templates/story.md`（同梱）をフォールバック
3. フォールバック使用時はリポジトリへの登録確認を行う

**create-stories 段階で埋める項目**: ストーリー文、概要、粗い受入基準、ラベル

**refine-story 段階で埋める項目**: ユーザー体験フロー (概念)、Outcome Done、ビジネスルール、未解決の質問、詳細な受入基準

> エンジニア視点の詳細 (技術詳細シーケンス図、API 仕様、データモデル、画面詳細、ロギング実装、テスト戦略、Task 分解、横断的判断) は **Implementation Plan** に分離されている。Implementation Plan が必要な Story はその起票時に `/agile-create-issue` が `templates/implementation-plan.md` を使う。

## Implementation Plan Issue テンプレート

Story の sub-issue として起票される Implementation Plan Issue は、エンジニア視点の戦略を集約する:

1. リポジトリの `.github/ISSUE_TEMPLATE/implementation-plan.md` を最優先
2. 無ければ `agile-create-issue/templates/implementation-plan.md`（同梱）をフォールバック

詳細は [concepts/implementation-plan.md](concepts/implementation-plan.md) 参照。

---

## References

ワークフロー全体にわたって効いている横断ソース。個別概念の References は各 `concepts/*.md` 末尾に記載している。

- 📦 [Scrum Guide Expansion Pack v1.0 (June 2025)](https://scrumexpansion.org/) — Holistic Testing / Definition of Outcome Done / Strategy as Empirical Capability / AI and Scrum / Complexity（Cynefin）など現代的拡張章を網羅
- 📄 [The New New Product Development Game](https://hbr.org/1986/01/the-new-new-product-development-game)（Hirotaka Takeuchi & Ikujiro Nonaka, HBR 1986）— Scrum の起源論文（Self-organizing teams / Overlapping development phases）
- 📖 [SCRUMMASTER THE BOOK](https://www.amazon.co.jp/s?k=SCRUMMASTER+THE+BOOK)（Zuzana Šochová）— #ScrumMasterWay モデル、サーバントリーダーシップ
- 📖 [コーチング・アジャイル・チームス](https://www.amazon.co.jp/s?k=コーチング・アジャイル・チームス)（Lyssa Adkins）— アジャイルコーチング、Three Amigos のファシリテーション
- 🌐 [cynefin.io](https://cynefin.io/) — Cynefin 原典 wiki。制約によるドメイン定義、混乱（Confused）と Aporetic、ダイナミクス、safe-to-fail probes、アンチパターン集
- 🌐 [ryuzee.com](https://www.ryuzee.com/)（吉羽龍太郎）— 各スクラムイベント / 作成物の Deep Dive スライド群。スクラムガイドの規定と「実装の1つ」を腑分けし、バックログ運用・見積り・スプリントレビューの判断基準を与える
- 📖 [Tidy First?](https://www.amazon.co.jp/s?k=Tidy+First+Kent+Beck) / [newsletter.kentbeck.com](https://newsletter.kentbeck.com/)（Kent Beck）— 振る舞いの変更と構造の変更の分離、結合とコストの等式、整頓のタイミング
