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
| `/antigravity:create-prompt` | Gemini 向けのプロンプトと agent 定義を作る。抑制ブロックの必須 4 項目を毎回埋め込む |

### `/antigravity:task` の主なフラグ

```
/antigravity:task --background --agent-file ./agents/reviewer.md この PR の設計判断を検証して
```

- `--background` / `--wait`: 実行をデタッチするか、その場で待つか。省略時はフォアグラウンド
- `--resume` / `--fresh`: ワークスペースに保存された会話を継続するか、新規に始めるか
- `--agent <name>`: Antigravity が既に知っている agent を指名する
- `--agent-file <path>`: markdown の agent 定義を渡す。詳細は次節
- `--agent-scope <workspace|global>`: `--agent-file` の配置先。既定は workspace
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
Antigravity は customization root の `agents/` ディレクトリから agent を探す。root は 2 つある。

| scope | 配置先 | 性質 |
| --- | --- | --- |
| `workspace` (既定) | `<リポジトリルート>/.agents/agents/` | プロジェクト単位。コミットしてチームで共有できる |
| `global` | `~/.gemini/config/agents/` | 全プロジェクトに効く |

どちらの root も `<name>.md` と `<name>/AGENT.md` の両形式を受け付ける。
companion は定義ファイルを `<name>.md` として配置し、その名前で `agy --agent` を起動する。
agent 名は frontmatter の `name:` から取り、なければファイル名から導出する。
同一内容の定義が既に置かれている場合は書き込みを行わないので、繰り返し実行しても作業ツリーは汚れない。
配置先は `ANTIGRAVITY_AGENTS_DIR` で上書きできる。

### 配置しただけでは足りない

Antigravity は信頼していないフォルダのワークスペース customization を読み込まない。
配置に成功しても agent が適用されず、既定の agent で黙って実行される事故が起きうる。

そこで companion は配置直後に `agy agents` を実行し、その名前が解決されるかを確認する。
解決されなければタスクの出力に注記を出し、フォルダを Antigravity で信頼するか `--agent-scope global` を使うよう促す。

`/antigravity:setup` でも同じ確認ができる。
両 root にある定義ファイルと、Antigravity が実際に解決している agent 名を突き合わせ、食い違いを警告として並べる。

プロジェクトルートの `AGENTS.md` は rule として扱われるプロジェクト側の資産なので、プラグインからは一切触らない。

## プロンプトと agent 定義を書く

`/antigravity:create-prompt` は、Gemini 系モデルに渡すプロンプトと agent 定義を作るスキル。

Gemini は旧世代と作法が違う。既定で簡潔に答え、凝ったプロンプト工学はかえって over-analyze を招く。一方で知識の限界に触れたときに棄権せず捏造する傾向が強い。AA-Omniscience では Gemini 3 Pro が正答率 55.9% と最高水準でありながら捏造率 88%、3.1 Pro でも 50% だった。

そこでこのスキルは、生成物に抑制ブロックを毎回埋め込む。必須は 4 項目で、棄権の許可と要求、根拠の添付と断定語の禁止、スコープ厳守、追従の抑制。要約や抽出のような接地タスクと、誤りが伝播する高リスク作業では条件付きブロックを足す。

「正確に答えて」型の訓戒は測定上ほとんど効果がないため、ブロックはすべて動作を指定する形で書いてある。根拠は `skills/create-prompt/references/gemini-failure-modes.md` に一次資料へのリンク付きでまとめてある。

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
確認を求めるはずのツールは `~/.gemini/antigravity-cli/settings.json` の `toolPermission` に従って処理され、`request-review` や `strict` のままだと soft-deny される。
つまり許可設定なしで `--write` を使うと、書き込みが黙って空振りしうる。

`/antigravity:setup` はこの設定ファイルの有無と `toolPermission` の値を検査する。
`--write` は `--mode=accept-edits` に対応づける。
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

## 検証済みの動作

agy 1.1.11 (macOS / Homebrew) に対して次を実機で確認している。

- companion が使う 11 個のフラグはすべて実在し、`--mode` は `accept-edits` と `plan` を取る
- 単発タスクが JSON 出力を返し、会話 ID とトークン使用量が取れる
- `--resume` が同じ会話 ID を継続し、前のターンの内容を保持する
- `--agent-scope global` で配置した定義が実際に適用される
- 未信頼フォルダでは workspace 配置の定義が適用されず、その場合は注記が出る

`agy` の `status` フィールドは `SUCCESS` のように大文字で返るため、成否判定は大小文字を区別しない。

### agy 1.2.6 で再確認したこと (2026-09-18)

- 11 個のフラグはすべて残っている。`--mode` の取る値も変わっていない
- `~/.gemini/config/agents/` に置いた定義は、frontmatter が `name` と `description` だけなら `agy agents` に出る。`model:` を 1 行足すと一覧から消える。**1.1.11 の観測がそのまま成り立つ**
- **headless の既定タイムアウトが 5 分から 0 (無制限) に変わった。** companion は前から 5 分 / 30 分を明示していたので挙動は変わらないが、`--print-timeout` を渡さない呼び出しは今や止まらない
- **agent や model API の失敗が構造化された。** stderr に `AGY_ERROR: {...}` を 1 行出して exit 3 で終わる。companion はこれを読んで結果の `error` に載せ、`UNAUTHENTICATED` はサインインの問題として分類する

## 制限

`agy agents` はまれに応答しなくなる。
companion の呼び出しには 15 秒の上限を設けてあり、超えた場合は「確認できなかった」として扱う。
配置に失敗したかのような誤った警告は出さない。

レビュー用のコマンド (`review` / `adversarial-review` 相当) は入れていない。
`--json-schema` で構造化レビュー出力は作れるので、拡張の候補として残している。

## 開発

```bash
cd plugins/antigravity && npm test
```

テストは `agy` を模したフィクスチャ (`tests/fake-agy.mjs`) に対して走る。
環境変数で最新ビルド、フラグの足りない旧ビルド、未認証、応答しない長時間実行を切り替えられる。
実際の Antigravity は必要としない。
