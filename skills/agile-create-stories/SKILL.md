---
name: agile-create-stories
description: "EpicをStory Mappingで分解し、Cynefinドメイン分類でnature:implementable/experimentalに仕分けてGitHub Issue（Issue Type: Story）を作成する。Use when EpicからStory分解、ストーリーマッピング、バックログ作成、リリーススライス定義。Triggers: バックログ作成, ストーリー分解, story mapping, ストーリーマッピング, backlog creation, epic分解, スライス, リリース計画, Cynefin, カネヴィン."
---

# Agile Create Stories

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: Issue 起票 / PR 作成 / Project Status 遷移 / Workflow 設定変更など外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。

Epic Issue を Story Mapping で分解し、Cynefin ドメイン分類を経て Story Issue を作成する。

## When to Use

- Epic を Story Mapping で分解し、リリーススライスを定義して Story Issue を起票するとき
- `/agile-create-stories` で手動実行

## When NOT to Use

- Epic 自体がまだない（→ `/agile-create-epic`）
- 個別 Story の詳細化・受入基準作成（→ `/agile-refine-story`）
- プロダクトの方向性が未定義（→ `/agile-craft-vision`）

## コーチングの原則

- **ストーリーは会話のトークン** — カードに書くのはキーワードだけ。詳細は対話で引き出す。共有理解を生むのは文書ではなく会話
- テンプレの質問で詰まったら **GROW モデル** （Goal → Reality → Options → Will）の順で問いを組み立て直す

（分割の切り方・Cynefin 分類の判断基準は NEVER 節と `references/cynefin-guide.md` に集約）

## Workflow

```mermaid
flowchart TB
  load["1. Epic読み込み\n(Opportunity Canvas確認)"]
  map["2. ストーリーマップ作成\n(横=活動の流れ, 縦=詳細度)"]
  explore["3. 探索\n(サブタスク・例外・代替パス)"]
  cynefin["4. Cynefinドメイン分類\n(implementable / experimental / chaotic)"]
  slice["5. リリーススライス\n(横断的に切る)"]
  score["6. 品質スコアリング\n(6点中5点以上で合格)"]
  issue["7. Story Issue登録\n(登録後にビジョン整合検査)"]

  load --> map --> explore --> cynefin --> slice --> score --> issue
```

---

## Step 1: Epic 読み込み

**Epic の特定**: ユーザーが Epic 番号を指定していない場合、GitHub MCP の `list_issues` で Epic 一覧を取得し、ユーザーに提示して選択してもらう。該当する Epic がない場合は `/agile-create-epic` での作成を案内する。

対象 Epic Issue を GitHub MCP の `issue_read` で読み込み、Opportunity Canvas の内容を確認する:
- ソリューションアイデア（何を作るか）
- ターゲットユーザー（誰のためか）
- ユーザーの課題（なぜ必要か）

## Step 2: ストーリーマップ作成

ユーザーの典型的な行動を左から右へ時系列で並べ、アクティビティ（大きな目標）の下にユーザータスク（動詞句）を並べる。

**バックボーン（横軸）構築の問い**:
- 主質問: 「このEpicのソリューションを使うとき、ユーザーは最初に何をして、次に何をして、最後に何をするか?」
- 深掘り: 「その流れを誰かに説明するとしたら、どんな順番で話すか?」

## Step 3: 探索（ブルースカイ）

各タスクの下にぶら下がる詳細を洗い出す:
- **サブタスク**: そのタスクをさらに分解すると?
- **代替パス**: 他のやり方はあるか?
- **異常パターン**: 何がうまくいかない可能性があるか?
- **UI詳細**: 画面やインタラクションのイメージは?

この段階ではスコープを気にしない。「あったらいいな」も含めて全部出す。スコープの絞り込みは Step 5 で行う。

## Step 4: Cynefin ドメイン分類

**このステップがパイプライン全体の分岐点。** 各ストーリー候補を以下の基準で分類する。

**MANDATORY**: 分類を始める前に `references/cynefin-guide.md` を読み込む。判断の核心・4 ドメインの分類例・判定フローチャート・よくある誤分類（「単に急ぎだから chaotic」の濫用禁止を含む）はすべてガイド側を正とする。

### 判断フレームワーク

ユーザーに以下の質問を順に投げかける:

> 1. 「いま行動を起こさないと事業や顧客に深刻な被害が出る状況ですか?」
> 2. （No なら）「このストーリーについて、受入基準（{状況}のとき、{操作}したら、{結果}になる）を今すぐ書けますか?」

| 1 への回答 | 2 への回答 | 分類 | ラベル | 意味 |
|---|---|---|---|---|
| Yes | — | Chaotic | `nature:chaotic` | 本番障害・セキュリティインシデント・データ損失等。仕様化を待つより**先に行動して安定化**することを最優先（act → sense → respond） |
| No | 「書ける」または「調べればわかる」 | Clear / Complicated | `nature:implementable` | 因果関係が明確。ベストプラクティスや専門知識で解決可能 |
| No | 「やってみないとわからない」 | Complex | `nature:experimental` | 因果関係が事後にしか見えない。実験（Safe-to-Fail プローブ）が必要 |

**どちらの問いにも答えられない場合**: ラベルを推測で貼らない。判定できないまま3択のどれかへ寄せるのは、Cynefin の混乱（Confused）ドメインに自覚なくとどまることにあたり、実務では「とりあえず implementable」に倒れて未確定の仕様が実装へ流れる。対処は Story の分解で、「答えの出せる部分」と「出せない部分」に割ってから断片ごとに問いをかけ直す（手順は `docs/agile-workflow/concepts/cynefin.md` の「どのドメインか決められないとき」）。割った断片が Story として成立するなら Step 5 のスライスに乗せ、成立しないほど小さいなら大きい側の Story に吸収して判定根拠に書き添える。分解しても判定できない断片は experimental に倒す。

**判定根拠は Story 本文に1行残す**。ラベルだけが残ると、後から読む人はそれを所与の分類として扱い、状況が変わっても再判定されない。

**分類後の後続フロー**（詳細は `references/cynefin-guide.md`）:

- `nature:implementable` → `/agile-refine-story` で仕様書レベルまで詳細化 → CodingAgent へ
- `nature:experimental` → `/agile-refine-story` で実験計画を設計 → 人間がスパイクを実施 → 結果をもとに `/agile-create-stories` で新たな Story を作成
- `nature:chaotic` → `/agile-refine-story` の **軽量フロー**（受入基準のみ）→ `/agile-implement-task` で hotfix → 安定化後に postmortem を別 Issue で記録

---

## Step 5: リリーススライス

ストーリーマップを **横断的に** 水平線で切り、リリース単位を定義する。

- 主質問: 「最小限のユーザー体験として成立するストーリーの組み合わせはどれか?」
- 深掘り: 「もし半分の期間しかなかったら、どのストーリーだけで最初のリリースを作るか?」

**スライスの考え方**:
- **Opening Game（歩く骨格）**: 最もシンプルな動作バージョン。全レイヤーを貫通する最小セット。ここでアーキテクチャとユーザー体験を早期検証
- **Mid Game**: 主要機能を充実させる。ユーザーテストのフィードバックを反映
- **End Game**: リリース前の仕上げ。想定外の作業が出ることを前提にバッファを持つ

各スライスに名前・ターゲットアウトカム・成功指標を設定する。

## Step 6: 品質スコアリング

Story Issue を登録する **前に**、各 Story 候補について以下の 6 点スコアリングで提案品質をチェックする:

| # | 観点 | 合格基準 |
|---|------|---------|
| 1 | **ストーリーマップ整合** | アクティビティ → タスク → 詳細 の階層が成立しており、Step 2 のマップ上で位置が明確 |
| 2 | **nature 分類妥当** | Cynefin 4 区分（Clear / Complicated / Complex / Chaotic）のいずれかに明確に当てはまる。判定根拠を提示できる |
| 3 | **リリーススライス整合** | Opening Game / Mid Game / End Game のいずれに属するかが Step 5 で決まっている |
| 4 | **Epic との対応明示** | 親 Epic を sub-issue としてリンクできる状態（Epic Issue 番号が確定） |
| 5 | **ビジョン整合** | `docs/vision/README.md` のミッションに貢献し、Not-to-do リストに該当しない（起票後に Step 7 のサブエージェント検査で再検証する） |
| 6 | **INVEST 性質** | Independent / Negotiable / Valuable / Estimable / Small / Testable のチェックを通過 |

**6 点中 5 点以上で合格。4 点以下は書き直し。** ユーザーに各 Story のスコアを一覧で提示し、書き直しが必要な Story は Step 3-5 を再開する。合格した Story 群について Step 7 で起票する。

## Step 7: Story Issue 登録

ユーザーの指示で Story Issue を作成する。**Issue 作成は `/agile-create-issue` スキルに委譲する**。テンプレート解決（リポジトリ側 → 本スキル同梱 `templates/story.md` フォールバック）・全セクション保持・登録確認・Mermaid 検証・ステータス設定（In Planning）・親子リンクはすべて `/agile-create-issue` が処理する。

**委譲パラメータ**:
- Issue Type: `"Story"`
- ラベル: `nature:implementable` / `nature:experimental` / `nature:chaotic`（Step 4 の分類結果）
- 親 Issue: Epic Issue（sub-issue としてリンク）
- **タイトル**: ストーリー文（「{ユーザー種別}として、{目標}のために、{アクション}したい」）を適度に短縮したユーザーストーリー形式にする。単なるToDoの動詞句（例:「依頼を作成する」）ではなく、誰が・なぜ・何をするかがわかる形にする（例:「依頼者として助けてくれる人を見つけるために依頼を投稿したい」→「助けてくれる人を見つけるために依頼を投稿する」）。`nature:experimental` の場合は「〇〇について実験する」「〇〇を検証する」のように調査・実験であることがタイトルだけでわかる形にする

**Do NOT Load**: Step 1〜5 の対話フェーズでは `templates/story.md` を読むな。ストーリー候補の発散がテンプレートの枠に引きずられることを防ぐ。

**対話の流れ**（全 nature 共通）:
1. まず必須項目を聞く: ストーリー文・概要・受入基準（粗い観点）
2. 必須項目を埋めた後に「画面遷移やデザインリンクなど、今の段階で埋められるものはありますか?」とオプショナルに聞く
3. テンプレートのTBDセクションは無理に埋めない。 `/agile-refine-story` で詳細化する

### 登録後: ビジョン整合検査（サブエージェント）

Story Issue 登録後、**サブエージェントを起動** して作成した Story 群とビジョンの整合を検査する。

**サブエージェントへの指示**:
```
以下の Story Issue 一覧と docs/vision/README.md を読み込み、整合性を検査してください。

検査観点:
1. 各 Story はビジョンのミッションに貢献するか
2. Not-to-do リストに該当する Story がないか
3. ビジョンの成功指標に紐づかない Story がないか

NG の Story がある場合は、具体的にどの Story がどの観点で不整合かを報告してください。
```

サブエージェントの結果に NG がある場合はユーザーに報告し、Story の修正・削除を検討する。

---

## 決定境界

全体マップと「Plan mode の活用」定型は `docs/agile-workflow/concepts/ai-decision-boundary.md` を参照。本スキル固有の人間承認ゲート:

- **nature 分類確定（implementable / experimental / chaotic）** — 「受入基準を今すぐ書けるか / やってみないとわからないか」の判定は人間。AI は質問を投げるだけ
- **リリーススライスの境界決定** — Opening Game / Mid Game / End Game をどこで切るかは人間判断
- **Story 起票実行** — `/agile-create-issue` への委譲前の最終確認

---

## エッジケース

| 状況 | 対応 |
|------|------|
| Epic の Opportunity Canvas が不十分 | 「Epic の Problem Space を先に埋めましょう」と `/agile-create-epic` に誘導 |
| ストーリーが大きすぎる（1スプリントに収まらない） | INVEST の S（Small）を満たすまで縦切りで分割する。切り口は `docs/agile-workflow/concepts/backlog-health.md` 参照 |
| nature 分類の問いに答えられない | ラベルを推測で貼らない。Step 4 の分解手順で「答えの出せる部分 / 出せない部分」に割ってから判定し直す |
| ストーリーが小さすぎる（単独でユーザー価値がない） | 隣のストーリーと統合する。タスクレベルまで分解しない |
| Cynefin 分類で意見が割れる | experimental 寄りに倒す。検証コストは実装の手戻りコストより常に安い |
| Issue Type `Story` が Organization に未設定 | Organization Settings → Planning → Issue types で `Story` を作成するようユーザーに案内する |

## NEVER — アンチパターン

- **NEVER: 技術レイヤーで切るな** — 「フロントエンド Story」「バックエンド Story」は NG。判定の問いは「この Story だけをリリースしたとき、誰かからフィードバックが得られるか」。実際に使える切り口（ワークフローのステップ / ビジネスルール / ハッピーパスと例外 / データの種類 / 操作の一部）は `docs/agile-workflow/concepts/backlog-health.md` の「分割はフィードバックを得られる単位で切る」を参照
- **NEVER: 画面単位で切るな** — 1画面が複数のビジネスルールを含むと Story が肥大化し、1つのルールが複数画面にまたがると分割が不自然に割れる
- **NEVER: 捨てる判断を先送りするな** — 起票は誰でもでき、削除は誰も自分の判断だと思いたくない。捨てないバックログはゴミ箱になり、並び順の維持もリファインメント対象の選別も破綻する
- **NEVER: 全ストーリーを implementable にするな** — experimental が0件の Story 群は、未検証の前提の上に実装を積み上げている。最も危険な状態
- **NEVER: この段階で Story の下に Task を作るな** — Implementation Plan と Task は Story の sub-issue として、Refinement 完了後に `/agile-refine-implementation-plan` または `/agile-decompose-task-from-implementation-plan` が起票する。Story Mapping の段階で実装タスクまで割ると、まだ確定していない実装方針に分解が引きずられる
- **NEVER: スコープを探索フェーズ（Step 3）で絞るな** — 探索は発散のフェーズ。収束はリリーススライス（Step 5）で行う。早すぎるスコープ削減はイノベーションを殺す
- **NEVER: ストーリーマップの精密さにこだわるな** — マップは会話の道具であって、正式な仕様書ではない。完璧なマップより、チームの共有理解のほうが100倍価値がある

---

## References

このスキルが参考にしている書籍・記事・フレームワーク:

- 🌐 [Story Map Concepts](https://www.jpattonassociates.com/wp-content/uploads/2015/03/story_mapping.pdf)（Jeff Patton, PDF）— Story Mapping・バックボーン・Walking Skeleton・Opening/Mid/End Game リリーススライス
- 📖 [不確実な世界を確実に生きる カネヴィンフレームワークへの招待](https://www.amazon.co.jp/s?k=不確実な世界を確実に生きる+カネヴィン)（コグニティブ・エッジ / 田村洋一）— Cynefin 4 区分（Clear / Complicated / Complex / Chaotic）
- 🌐 [Cynefin Domains](https://cynefin.io/wiki/Cynefin_Domains) — 制約による区分、混乱（Confused）ドメイン、分類ではなく文脈化
- 🌐 [ryuzee.com](https://www.ryuzee.com/)（吉羽龍太郎）— プロダクトバックログリファインメント Deep Dive（フィードバックを得られる単位での分割、捨てる判断、画面単位 PBI を避ける）
- 🌐 [Agile Story Essentials](https://www.jpattonassociates.com/wp-content/uploads/2015/03/story_essentials_quickref.pdf)（Jeff Patton, PDF）— INVEST 性質
- 📖 [アートオブアジャイルデベロップメント](https://www.amazon.co.jp/s?k=アートオブアジャイルデベロップメント)（Jim Shore）— リリース計画
- 📦 [Scrum Guide Expansion Pack](https://scrumexpansion.org/) — Complexity 拡張（Cynefin 4 区分の現代解釈）
