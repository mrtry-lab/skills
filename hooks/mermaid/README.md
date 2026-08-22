# Mermaid 検証 hook

Claude Code が書いた Mermaid 図の構文を、書き込み直後に自動検証する `PostToolUse` hook。壊れた図が Issue や PR やドキュメントに残るのを、Claude が検証を忘れたかどうかに関係なく止められる。

CLAUDE.md に「Mermaid を書いたら検証しろ」と書く形では、Claude がその指示を読んで従うかどうかに依存する。hook は harness 側が実行するので、モデルの判断を経由しない。

## 何を検知するか

| 拡張子 | 扱い |
| --- | --- |
| `.md` / `.markdown` / `.mdx` | ` ```mermaid ` フェンスを抽出し、1 ブロックずつ検証。ブロック番号と行番号を報告する |
| `.mmd` / `.mermaid` | ファイル全体を 1 つの図として検証 |
| その他 | 何もしない |

`.md` はフェンスが無ければ `grep` の段階で抜けるので、通常の書き込みで node が起動することはない。

## セットアップ

`node_modules` は約 180MB になる。ホーム 1 箇所に置けば全プロジェクトで共有できるので、プロジェクトごとに devDependencies を持つ必要はない。

```bash
mkdir -p ~/.claude/hooks/mermaid
cp hooks/mermaid/{validate.mjs,hook.sh,package.json} ~/.claude/hooks/mermaid/
chmod +x ~/.claude/hooks/mermaid/{validate.mjs,hook.sh}
(cd ~/.claude/hooks/mermaid && npm install)
```

`~/.claude/settings.json` の `hooks.PostToolUse` に追記する（既存の配列を消さないこと）。

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "bash \"$HOME/.claude/hooks/mermaid/hook.sh\"",
            "timeout": 30,
            "statusMessage": "Mermaid を検証中"
          }
        ]
      }
    ]
  }
}
```

追記後、`/hooks` を一度開くか Claude Code を再起動すると設定が読み直される。

## 動作

構文エラーがあると exit 2 と stderr で Claude に差し戻され、こう届く。

```
Mermaid 構文エラー: docs/design.md

[ブロック 1 / docs/design.md:3]
Parse error on line 2:
flowchart TB  a[[[x --> b
-----------------^
Expecting 'TAGEND', 'STR', 'MD_STR', 'UNICODE_TEXT', 'TEXT', 'TAGSTART', got 'SQS'
```

node や依存が見つからない環境では黙って素通りする。検証できないことを理由に編集をブロックはしない。

## 手動実行

hook を通さず単体でも使える。

```bash
node ~/.claude/hooks/mermaid/validate.mjs path/to/file.md
node ~/.claude/hooks/mermaid/validate.mjs --mmd < diagram.mmd
```

`hook.sh` は自分の隣の `validate.mjs` を呼ぶので、`~/.claude/hooks/` 以外に置いても、このリポジトリの `hooks/mermaid/` から直接叩いても動く（その場所に `node_modules` があれば）。

## なぜ jsdom が要るのか

`mermaid.parse()` はブラウザ向けに書かれていて、内部で DOMPurify を呼ぶ。DOMPurify は `window` が無いと `addHook` を持たないオブジェクトに縮退するため、flowchart の検証が DOM 無しでは通らない（sequenceDiagram だけはスタブでも通る）。そのため jsdom で最小の DOM を用意してから mermaid を読み込んでいる。
