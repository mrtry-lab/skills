# general

特定のワークフローに縛られない汎用スキルをまとめたプラグイン。agile 運用のような文脈を前提にせず、どのリポジトリでも単体で使えるものを置く。

## インストール

```
/plugin marketplace add mrtry-lab/skills
/plugin install general@mrtry-lab
```

## skill

| skill | 用途 |
| --- | --- |
| `/general:create-issue` | `.github/ISSUE_TEMPLATE/` があれば使い、無ければ素の構造で Issue を起票する軽量版 |
| `/general:create-pull-request` | `.github/pull_request_template.md` を使って Draft PR を作成、または既存 PR の本文を書き直す |
| `/general:create-skill` | Agent Skill を作る。skill-creator で draft → skill-judge で早期ゲート → 挙動評価ループ → 最終ゲート (Grade A) の sandwich 構造 |
| `/general:create-agent` | Claude Code の subagent 定義 (`.claude/agents/*.md`) を作る。役割 → tools → model の順に決める |
| `/general:skill-judge` | Agent Skill の設計品質を 8 次元 120 点で評価する。`create-skill` が Grade A 判定に使う |
| `/general:deep-interrogation` | 結論を出す前に理解を掘り切る思考規範。対象をツリーに展開し Why so? / Why not so? を繰り返して症状から病因まで下げ、深さ / 広さ / 構造 / 時間の 4 視点で掘り残しを検査する |

`create-issue` と `create-pull-request` はテンプレを同梱せず、リポジトリ側の `.github/ISSUE_TEMPLATE/` や `pull_request_template.md` があればそれを使う。チケットの状態も動かさない。agile workflow を運用しているリポジトリで Epic / Story / Task を扱う場合は `agile` プラグインを使う（Issue Type ごとのテンプレを同梱し、Issue Type の強制・GitHub Projects のステータス管理・親子リンクまで行う）。

## create-skill / create-agent が共有している設計

`create-skill` と `create-agent` は、指示を三層に分けて置く。

| 層 | 中身 | どこに書くか |
| --- | --- | --- |
| 不変層 | 意図、成功条件、接地の要求、範囲の境界、矛盾の無さ | 本文に厚く。**改善余地の大半はここ** |
| ベンダー層 | 制御ノブの割り当て、指示の器と優先規則、区切り形式、長文脈の配置規則 | 本文に書き下す |
| 世代層 | 既定挙動との差分（自己検証の要否、subagent の増減、preamble、冗長性の符号） | **本文に埋めず差分表へ**。出典 URL と確認日つき |

根拠は「プロンプトは既定挙動への差分符号であり、前世代でプロンプトが補っていた挙動は次世代で post-training に取り込まれる」という機構にある。だから昨日の処方が明日の反パターンになり、世代層を本文に埋め込むと必ず陳腐化する。

差分表は `references/model-optimization.md` にあり、**確認日を持つ**。古くなっていたら各社公式の索引を引き直す。

- Anthropic: <https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview>（URL に `.md` を付けると生 Markdown）
- OpenAI: <https://developers.openai.com/cookbook/llms.txt>
- Google: <https://ai.google.dev/gemini-api/docs/llms.txt>（`.md.txt` で生 Markdown）

## 他モデルへの移譲

`model:` frontmatter に Gemini や GPT は書けない（Claude Code は Anthropic API 互換のエンドポイントしか話さない）。移譲する場合も定義形式は Claude Code の agent 形式のままで、最適化の効き所は移譲先に渡すプロンプト文字列の側になる。

- **Gemini** — `antigravity` プラグインを使う。プロンプトと agent 定義の生成は `/antigravity:create-prompt`、実行は `/antigravity:task`
- **GPT** — `codex exec` を直接呼ぶ（外部の `openai/codex-plugin-cc` が同等の役割を持つ）

## 依存

`/general:create-skill` は skill-creator（Claude 公式プラグイン）と skill-judge を使う。Step 0 の `scripts/check-deps.sh` が検出し、不足していればインストール手順を案内する。

`skill-judge` は本プラグインに同梱している（`skills/skill-judge/`）。実体は [softaworks/agent-toolkit](https://github.com/softaworks/agent-toolkit) から取得したもので、出所は SKILL.md の frontmatter (`github-repo` / `github-tree-sha`) に記録してある。更新するときは同じ場所から取り直す。

```bash
gh skill install softaworks/agent-toolkit skill-judge --agent claude-code --scope user
```
