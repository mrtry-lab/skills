---
name: agile-update-skills
description: "agile-* スキル群と関連ドキュメント (docs/agile-workflow/) を一括で最新化する。同梱の scripts/update.sh が `gh skill install` で 12 スキルを上書きインストール、`docs/agile-workflow/` 全 15 ファイル (README / setup / operations + 12 concepts) を curl で取得、共有スクリプト validate-mermaid.mjs を `.claude/scripts/` に取得する。Use when agile-* を初期導入したとき、定期的に最新版に追従したいとき、`docs/agile-workflow/` を消してしまったとき。Triggers: agile アップデート, agile-* 更新, スキル更新, agile skills update, docs/agile-workflow 再取得, agile セットアップ後の更新, agile スキル最新化."
---

# Agile Update Skills

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: Workflow が 5 つ以上の Step を持つ場合、各 Step を `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。途中中断時の再開ポイントが示せ、並列サブエージェント (Three Amigos 等) の進捗も可視化できる。
> 📐 **不可逆操作の承認**: スキル / docs / scripts の上書きインストールなど外部状態を変える操作の前に、`ExitPlanMode` で計画を提示し人間の承認を取る (Plan mode 経由)。本スキルに Issue / PR 起票は存在しない — 実ゲートは Step 2 の上書き許可。

agile-* スキル群一式と関連ドキュメント (`docs/agile-workflow/`)、共有スクリプト (`validate-mermaid.mjs`) を一括で最新化する。実体は同梱の `scripts/update.sh` で、(1) `gh skill install` の上書きインストール、(2) `docs/agile-workflow/` 配下 15 ファイルの curl フェッチ、(3) `validate-mermaid.mjs` の `.claude/scripts/` への curl フェッチを順次実行する。

## When to Use

- `agile-setup-project` 後、各 agile-* スキルとドキュメントを一括で揃えるとき
- 既に運用中のプロジェクトで、agile-* の最新版に追従したいとき (定期実行想定: 月 1 回程度)
- `docs/agile-workflow/` を誤って削除したとき / git で取り込んだ後に最新化したいとき

## When NOT to Use

- agile-* スキルを単発でカスタマイズしたい場合 — このスキルは上書きインストールするので、ローカル編集分は失われる
- 初回セットアップで Project / Status / Workflow の構成も含めて整えたい場合 — `/agile-setup-project` を先に呼ぶ

## Workflow

```mermaid
flowchart TB
  args["1. 引数確認\n(scope / docs-dir / scripts-dir)"]
  warn["2. ローカル編集の有無確認\n(上書き許可ゲート)"]
  run["3. scripts/update.sh 実行\n(skills install + docs fetch + scripts fetch)"]
  report["4. 完了報告"]

  args --> warn --> run --> report
```

---

## Step 1: 引数確認

ユーザーに以下を確認 (デフォルト値で進めて良いか聞く):

| 引数 | デフォルト | 意味 |
|---|---|---|
| `--scope` | `user` | `gh skill install` の配置先。`user` = `~/.claude/skills/`、`project` = `<project>/.claude/skills/` |
| `--docs-dir` | `docs/agile-workflow` | `docs/agile-workflow/` の配置先 (プロジェクトルートからの相対パス) |
| `--scripts-dir` | `.claude/scripts` | 共有スクリプト (`validate-mermaid.mjs`) の配置先 |
| `--skip-install` | (なし) | スキル install を飛ばす |
| `--skip-docs` | (なし) | docs 取得を飛ばす |
| `--skip-scripts` | (なし) | 共有スクリプト取得を飛ばす |

初回 `agile-setup-project` 実行時に選択したスコープと揃えるのが基本。配置先のデフォルト (`docs/agile-workflow/` / `.claude/scripts/`) は各 SKILL.md の参照パスと一致するため、変更非推奨。

---

## Step 2: ローカル編集の有無確認 (上書き許可ゲート)

`docs/agile-workflow/` 配下にローカル編集があると上書きで失われる。実行前に確認:

```bash
# 既存ファイルがあるか、git で差分があるかをチェック
ls "$DOCS_DIR" 2>/dev/null && \
  git diff --quiet -- "$DOCS_DIR" 2>/dev/null || \
  echo "WARN: $DOCS_DIR に変更あり (上書きで失われる可能性)"
```

差分があればユーザーに「上書きしていいですか?」と確認。退避が必要なら一度中断して `git stash` 等を案内。

---

## Step 3: scripts/update.sh 実行

スクリプトを実行する。SKILL のディレクトリは `gh skill install` で `~/.claude/skills/agile-update-skills/` または `<project>/.claude/skills/agile-update-skills/` に配置されているので、そこから呼ぶ:

```bash
# user scope の場合
bash ~/.claude/skills/agile-update-skills/scripts/update.sh \
  --scope user --docs-dir docs/agile-workflow

# project scope の場合
bash .claude/skills/agile-update-skills/scripts/update.sh \
  --scope project --docs-dir docs/agile-workflow
```

スクリプトは 3 段で処理する:
1. `SKILLS` 配列の 12 スキル (`agile-craft-vision` 〜 `agile-sprint-review` 〜 `agile-update-skills` 自身) を順次インストール
2. `docs/agile-workflow/` 配下 15 ファイル (README / setup / operations + 12 concepts) を curl 取得
3. 共有スクリプト `validate-mermaid.mjs` を `--scripts-dir` (デフォルト `.claude/scripts/`) に curl 取得

失敗があれば標準出力に `FAIL: <skill>` が出るので、ユーザーに見せて手動再実行を案内する。

なお本スキルの `scripts/` には agile-* 共通スクリプト (`update-issue-status.sh` / `set-issue-iteration.sh` / `clear-issue-iteration.sh` / `check-story-completion.sh`) と共通ライブラリ `lib.sh` が同梱されている。`gh skill install` はスキルディレクトリを丸ごと配布するため、`lib.sh` は常に各スクリプトと同ディレクトリに揃う (欠けた場合は各スクリプトが再インストールを案内して exit する)。

---

## Step 4: 完了報告

update.sh の実行出力 (`ok:` / `FAIL:` / `[skip]` 行) を source of truth としてそのまま報告する。スキル一覧やファイル数を SKILL.md 側の雛形から再掲しない (スクリプトとのドリフト防止)。取得した docs を git 管理するかどうかだけ一言添える。

---

## 決定境界

Plan mode 定型は `docs/agile-workflow/concepts/ai-decision-boundary.md` の「Plan mode の活用（各スキル「決定境界」節の共通定型）」を参照。本スキル固有の人間承認ゲート:

- **上書きインストール承認** — Step 2 の確認後、update.sh 実行 (スキル / docs / scripts の上書き) 前に `ExitPlanMode` で計画を提示して承認を取る
- **インストールスコープ / 配置先選択** — Step 1 の `--scope` / `--docs-dir` / `--scripts-dir` は人間判断 (デフォルト推奨)
- **ローカル編集の退避判断** — Step 2 で未コミット変更が見つかった場合、上書きか `git stash` 等での退避かは人間が決める

---

## エッジケース

| 状況 | 対応 |
|---|---|
| `gh skill install` が「既にインストール済み」エラーを出す | スクリプトは個別 install を `|| true` 相当で処理して継続。失敗が複数なら手動で `rm -rf ~/.claude/skills/<skill>` してから再実行 |
| curl が 404 を返す (ファイル名変更があった) | スクリプトは `set -e` で停止する。リポジトリの最新の docs 構成を確認するよう案内 |
| `docs/agile-workflow/` 配下にローカル編集があった | Step 2 で必ず確認。`git stash` 等で退避してから実行 |
| カスタムパスを選んだが SKILL の参照と合わない | SKILL.md の `docs/agile-workflow/...` を読みに行く設計なので、デフォルトに戻すか symlink を張る方法を提示 |

## NEVER — アンチパターン

- **絶対に** ユーザーのローカル編集分を確認なしに上書きしない — Step 2 のローカル編集確認は省略不可
- **絶対に** `agile-update-skills` 自身の上書きインストールを除外しない — スクリプト内 `SKILLS` 配列に含まれている。除外すると次回以降このスキル自体が古くなる
- **絶対に** スクリプトを書き換えてインライン bash を SKILL.md に貼り直さない — スクリプトの単一実行可能ファイル化が本スキル設計の核 (テスト・修正が容易)
- **絶対に** 完了報告でスキル数・ファイル数を SKILL.md 側にハードコードしない — update.sh の出力が唯一の正
- **絶対に** `scripts/lib.sh` を削除して共通処理を各スクリプトに書き戻さない — 4 スクリプトの二重管理に戻る

---

## References

- 📦 GitHub CLI `gh skill` コマンド (2026-04 リリース) — `gh skill install <repo> <name> --agent claude-code --scope <user|project>`
- 📦 [mrtry-lab/skills](https://github.com/mrtry-lab/skills) — 本スキル群のリポジトリ
