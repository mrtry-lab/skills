# Gemini 系モデル向けプロンプトの書き方

Google の公式ガイドラインから、プロンプトを組むときに効く項目を抜いたもの。失敗モードへの対処は [gemini-failure-modes.md](./gemini-failure-modes.md) を参照。

## 前提: Gemini 3 は旧世代と作法が違う

Gemini 3 は直接的で簡潔な指示に最もよく反応する。旧世代向けに積み上げた凝ったプロンプト工学は、over-analyze を招いて逆効果になりうる。

具体的には次を **書かない**。

- 「ステップバイステップで考えて」のような思考誘導。thinking level に任せる
- 説得的な前置き、強調の重ね掛け、大げさな役割付与
- 同じ制約の言い換えによる繰り返し

既定で簡潔な回答を返す点にも注意する。会話的なトーンや詳しい説明が欲しいなら、明示的に要求する必要がある。

## 構造

役割、手順、制約、コンテキスト、タスクの順に置く。区切りは XML タグか Markdown 見出しのどちらかに統一し、混ぜない。

```
<role>       専門領域と立場
<instructions> 実行手順
<constraints>  冗長度、トーン、曖昧なときの扱い
<context>      データ、背景
<task>         具体的な依頼
```

**長文脈があるときは順序を変える。** データを先に置き、指示と問いを最後に置く。そのうえで「前述の情報に基づいて」と書き出して推論をデータに固定する。

## 制約の書き方

曖昧さへの対処ルールを先に決めておくと、不要な確認質問が減る。「情報が足りない場合は停止して要求する」のように、詰まったときの動作を指定しておく。

否定形だけを並べない。禁止と併せて、代わりに何をするかを書く。「〜しない」だけでは、その状況で何をすべきかが決まらない。

## 例示

few-shot は有効だが、数を増やしすぎない。過学習して例に引きずられる。例を入れるなら、構造と書式を全ての例で揃える。

## ツールを使わせるとき

呼び出しの前に、なぜそのツールを呼ぶのか、何が得られる見込みかを一文で述べさせる。無駄な探索が減る。

エラーが返ったときの動作も指定する。原因を述べて代替手段を試す、と書いておかないと黙って止まる。

## パラメータ

**temperature は既定の 1.0 のまま使う。** Gemini 3 系では公式に強く推奨されている。下げるとループや数学タスクの劣化を招く。捏造対策として温度を下げるのは効果がないうえ副作用がある。

**thinking level / effort はタスクの種類で選ぶ。** 難しさではない。開放的な分析や診断は high、要約・抽出・翻訳のような接地タスクは low。接地タスクで思考を厚くすると、原文にない推論が混ざって悪化する。

Antigravity CLI では `--effort low|medium|high` で指定する。

## Antigravity の agent 定義

`agy --agent <name>` が解決する定義ファイルは、customization root の `agents/` に置く。

- workspace: `<リポジトリルート>/.agents/agents/`
- global: `~/.gemini/config/agents/`

`<name>.md` と `<name>/AGENT.md` の両形式を受け付ける。

**frontmatter は `name` と `description` の 2 つだけ。** それ以外のキーを書くと定義全体が読み込まれない。agy 1.1.11 で実測したところ、`model` / `effort` / `tools` はもちろん、未知のキーが 1 つあるだけで `agy agents` の一覧から消える。1.2.6 でも同じで、`model:` を 1 行足した定義は一覧に出なかった。symlink 経由の配置は問題なく解決される。

Claude Code の subagent 定義（`model:` や `tools:` を持つ）をそのまま置くと読み込まれないので、変換が要る。

`description` は「いつこの agent を使うか」を三人称で書く。Antigravity はこの記述を見て発火を判断するため、能力の説明より発火条件を優先する。

## 出典

- [Prompt design strategies](https://ai.google.dev/gemini-api/docs/prompting-strategies)
- [Gemini 3 Developer Guide](https://ai.google.dev/gemini-api/docs/gemini-3)
- [Gemini 3 Prompting: Best Practices](https://www.philschmid.de/gemini-3-prompt-practices)
- [Antigravity CLI best practices](https://antigravity.google/docs/cli/best-practices)
- Antigravity CLI 同梱ドキュメント: `~/.gemini/antigravity-cli/builtin/skills/agy-customizations/`
