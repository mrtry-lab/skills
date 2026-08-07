# antigravity-plugin-cc

Claude Code から Google Antigravity CLI (`agy`) を呼び出すプラグイン。
タスクを委譲し、agent 定義を渡して実行させ、長い作業はバックグラウンドジョブとして回収する。

[openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc) と同じ構成を踏襲している。
Codex 版が常駐 broker で app-server プロトコルを喋るのに対し、こちらは `agy` の headless 実行だけで完結する。
常駐プロセスを持たないぶん、状態は会話 ID とジョブレコードの 2 つに絞られる。

## 前提

`agy` がインストール済みで、認証がキャッシュされていること。

```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
agy   # 初回だけ対話ターミナルで起動して OAuth を通す
```

headless 実行はキャッシュ済み認証を再利用する。
未認証の状態で `-p` を叩くと `authentication required` で落ちるので、サインインだけは対話環境で済ませておく必要がある。

## インストール

```
/plugin marketplace add mrtry-lab/skills
/plugin install antigravity@mrtry-lab
```

導入したら最初に `/antigravity:setup` を実行する。
バイナリの有無、認証の可否、インストールされているビルドが持つフラグを一度に検査する。

## コマンド

| コマンド | 用途 |
| --- | --- |
| `/antigravity:setup` | バイナリ、認証、フラグ、権限設定の検査 |
| `/antigravity:task` | タスクの委譲。フォアグラウンド実行とバックグラウンド実行を選べる |
| `/antigravity:status` | このワークスペースのジョブ一覧、または単一ジョブの詳細 |
| `/antigravity:result` | 完了したジョブの出力を回収する。引数を省くと直近のジョブ |
| `/antigravity:cancel` | 実行中のジョブを止める |

### `/antigravity:task` の主なフラグ

```
/antigravity:task --background --agent-file ./agents/reviewer.md この PR の設計判断を検証して
```

- `--background` / `--wait`: 実行をデタッチするか、その場で待つか。省略時はフォアグラウンド
- `--resume` / `--fresh`: ワークスペースに保存された会話を継続するか、新規に始めるか
- `--agent <name>`: Antigravity が既に知っている agent を指名する
- `--agent-file <path>`: markdown の agent 定義を渡す。詳細は次節
- `--model <slug>` / `--effort <low\|medium\|high>`: モデルと推論量。指定しなければ Antigravity の既定に従う
- `--json-schema <schema>`: 構造化出力を強制する
- `--write` / `--read-only`: 書き込みを許すか、レビューや調査に留めるか
- `--prompt-file <path>`: コマンドラインに収まらない長いタスク文をファイルから読む
- `--timeout <duration>`: 実行上限。既定はフォアグラウンド 5 分、バックグラウンド 30 分

フォアグラウンド実行の上限が 5 分なのは、Claude Code の Bash ツールのタイムアウト内に収める必要があるため。
それより長くかかる見込みの作業は `--background` に回す。

## agent 定義の渡し方

Antigravity 側の agent 指定には 2 つの経路がある。

**既存 agent の指名** は `--agent <name>` をそのまま `agy --agent` に渡す。

**定義ファイルの投入** は `--agent-file <path>` で行う。
companion が定義ファイルをワークスペースの `.agents/skills/<name>.md` に配置してから、その名前で `agy --agent` を起動する。
agent 名は frontmatter の `name:` から取り、なければファイル名から導出する。
同一内容の定義が既に置かれている場合は書き込みを行わないので、繰り返し実行しても作業ツリーは汚れない。

配置先は `ANTIGRAVITY_AGENTS_DIR` で上書きできる。
Antigravity 側が将来ディレクトリを変えた場合の逃げ道として用意してある。

プロジェクトルートの `AGENTS.md` はプロジェクト側の資産として扱い、プラグインからは一切触らない。

## 仕組み

すべてのコマンドは `scripts/agy-companion.mjs` という 1 つの Node スクリプトを叩く。
slash command は薄い前段で、`/antigravity:task` だけが転送用 subagent (`antigravity:agy-task`) を経由する。
subagent は companion を 1 回呼んで stdout をそのまま返すだけで、リポジトリを自分で調べたり結果を要約したりはしない。
Antigravity の答えが Claude の言い換えを挟まずユーザーに届く。

### フラグの実行時検出

Antigravity CLI はまだ若く、headless 用フラグの綴りがリリース間で動いている。
`--output-format` を持たないビルドの報告があり、書き込み許可のフラグも版によって異なる。

そこで companion は起動時に `agy --help` を読み、実際に広告されているフラグだけで argv を組み立てる。
検出結果はバージョンごとにキャッシュする。
サポートされないフラグは黙って落とすのではなく、出力に注記として残す。
「`--model` を指定したのに効いていない」という状態がユーザーから見えるようにするためで、`/antigravity:setup` でも同じ検出結果を一覧できる。

### 権限

headless モードには対話プロンプトがない。
確認を求めるはずのツールは `~/.gemini/antigravity-cli/settings.json` の `permissions.allow` に従って処理され、該当する許可がなければ soft-deny される。
つまり許可設定なしで `--write` を使うと、書き込みが黙って空振りしうる。

`/antigravity:setup` はこの設定ファイルの有無と許可ルール数を検査する。
`--write` は検出できた範囲の許可フラグしか付けない。
全許可をスキップする `--dangerously-skip-permissions` は `--yolo` を明示したときだけ付き、`--write` から自動で昇格することはない。

### 状態の保存先

`~/.claude/antigravity/` 配下に置く (`ANTIGRAVITY_PLUGIN_HOME` で変更可能)。

- `sessions/` — ワークスペースごとの直近の会話 ID。`--resume` の対象
- `jobs/` — ジョブレコードとログ

会話の単位はリポジトリのルート。
サブディレクトリから実行しても同じ会話に戻る。
Claude Code が `CLAUDE_SESSION_ID` を渡す環境では、それも鍵に含めて別スレッド同士が会話を奪い合わないようにしている。

ジョブレコードが「実行中」と主張していても、プロセスが既に死んでいることはある。
読み出しのたびに pid の生死と突き合わせ、食い違えば `orphaned` に落とす。

## 制限

実装時点で `agy` の実機検証は行っていない。
公式の headless ドキュメントに沿って組み、フラグ差分は実行時検出で吸収する設計にしてある。
未確認の点は次の 2 つ。

- **書き込み許可のフラグの綴り**。ドキュメント間で `--mode=accept-edits` と `--dangerously-skip-permissions` の記述が食い違っている。companion は `--mode` を検出できたときだけ `--mode=accept-edits` を付け、検出できなければ注記を出して settings.json の許可設定に委ねる
- **agent 定義の探索パス**。`.agents/skills/` を既定にしているが、`agy inspect` で実際の読み込み先を確認したうえで必要なら `ANTIGRAVITY_AGENTS_DIR` で調整する

レビュー用のコマンド (`review` / `adversarial-review` 相当) は入れていない。
`--json-schema` で構造化レビュー出力は作れるので、拡張の候補として残している。

## 開発

```bash
cd plugins/antigravity && npm test
```

テストは `agy` を模したフィクスチャ (`tests/fake-agy.mjs`) に対して走る。
環境変数で最新ビルド、フラグの足りない旧ビルド、未認証、応答しない長時間実行を切り替えられる。
実際の Antigravity は必要としない。
