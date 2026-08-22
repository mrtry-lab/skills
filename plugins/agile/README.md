# agile

GitHub Project (v2) 上でプロダクト開発を回す 11 skill をまとめたプラグイン。Vision から Epic / Story / Implementation Plan / Task へ降ろし、実装・PR・受け入れ確認まで一本の流れとして扱う。

全 skill が共通の資料とスクリプトを参照するため、skill 単体配布ではなく plugin にしている。`gh skill install` の配布単位は `skills/<name>/` なので、その外にある資料は付いてこない。

- `references/agile-workflow/` — 概念定義・Status フロー・判定基準 13 ファイル
- `scripts/` — Status 更新・iteration 操作・Story 完了検知の共通シェル

## インストール

```
/plugin marketplace add mrtry-lab/skills
/plugin install agile@mrtry-lab
```

導入後 `/agile:setup-project` を実行すると、GitHub Project の用意 (Template コピー / 新規作成 / 既存取り込み)、Status オプション登録、`github-projects.json` と `team-context.json` の生成までが 1 セッションで終わる。

更新は `/plugin update agile`。

## skill

| skill | 用途 |
| --- | --- |
| `/agile:setup-project` | 初回セットアップ。Project 用意・Status 登録・設定ファイル生成 |
| `/agile:craft-vision` | `docs/vision/README.md` を Why/Who/What/How/When-Risk の 5 層で作成・更新 |
| `/agile:create-epic` | Opportunity Canvas で Epic Issue を作成。4 リスクを並列サブエージェントで評価 |
| `/agile:create-stories` | Epic を Story Mapping で分解し、Cynefin ドメインで `nature:` を仕分けて起票 |
| `/agile:refine-story` | Story を PdO/QA 視点で詳細化。体験フロー・Outcome Done・ビジネスルール・受入基準を確定 |
| `/agile:refine-implementation-plan` | Story の sub-issue として実装戦略を確定。API 仕様・データモデル・テスト戦略・Task 分解 |
| `/agile:decompose-task-from-implementation-plan` | Implementation Plan (または軽量 Story) を 1 PR 単位の Task Sub-issue へ分解 |
| `/agile:implement-task` | Task Issue を XP ペアプロ体制で実装。Plan mode 計画 → TDD |
| `/agile:create-issue` | Issue Type 付き起票の共通 skill。他の agile skill から呼ばれる |
| `/agile:create-pull-request` | Task 完了時の Draft PR 作成の共通 skill。他の agile skill から呼ばれる |
| `/agile:sprint-review` | 溜まった受け入れ確認を一括処理。AC verify・Done 判定・Epic の cascade close |

`/agile:create-issue` と `/agile:create-pull-request` を直接呼ぶ必要はない。他の skill から呼ばれる。

`general` プラグインの `/general:create-issue` / `/general:create-pull-request` とは責務が違う。あちらはテンプレを同梱せず (`.github/ISSUE_TEMPLATE/` があれば使う)、Issue Type も Projects の Status も親子リンクも触らない軽量版。こちらは 4 種の Issue テンプレを同梱し、Issue Type を強制した上で Status 設定・iteration セット・sub-issue リンクまで行う。agile workflow を敷いていないリポジトリで軽く起票したいときだけ `general` 側を使う。

## 利用者リポジトリ側に置く資産

skill 本体と `references/` は plugin に同梱されているので配置は不要。一方、次の 2 つは利用者リポジトリに実体を置く。

| 資産 | 配置先 | 置く理由 |
| --- | --- | --- |
| `docs/agile-workflow/` 13 ファイル | `docs/agile-workflow/` | チームの人間が Claude Code 抜きで読めるようにするため。skill 自身は plugin 同梱の同一ファイルを読むので、配置しなくても skill は動く |
| `github-projects.json` / `team-context.json` | `.claude/skills/references/` | Project ID・Status option ID・チームの稼働前提はリポジトリ固有の設定なので、plugin ではなく利用先が持つ |

前者は `/agile:setup-project` の Step 9、または同梱スクリプトで配置する。

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/fetch-docs.sh"
```

## ドキュメント

- [references/agile-workflow/README.md](references/agile-workflow/README.md) — ワークフロー全体像と skill の呼び出し順
- [references/agile-workflow/setup.md](references/agile-workflow/setup.md) — セットアップ手順と前提条件
- [references/agile-workflow/operations.md](references/agile-workflow/operations.md) — Status フロー / ビュー / 用語マッピング
- [references/agile-workflow/concepts/](references/agile-workflow/concepts/) — Cynefin / Three Amigos / Outcome Done / Implementation Plan 等の概念定義
