---
name: review
description: >-
  能力の違う 3 体でコードを多視点レビューし、裁定まで返す。実行検証役 (Claude / Bash でテストを実際に
  走らせる)・静的レビュー役 (GPT / リポジトリを読める)・接地レビュー役 (Gemini / 差分だけを見る) を
  並列に当て、所見を JSON 契約で受け取り、引用が差分に実在するかをスクリプトで機械検証してから、
  レビュー監督が採用 / 却下 / エスカレーションに振り分けた review-verdict-v1 を返す。単体でも呼べるし、
  /workflow:coding の差し戻しループからも呼ばれる。
  Use when 単一モデルのレビューでは盲点が心配なとき、PR やブランチ差分を複数モデルで見たいとき、
  レビュー結果を機械可読な形で受け取りたいとき、指摘が本物か (引用が実在するか) を確かめたいとき、
  /workflow:coding のループから 1 巡ぶんのレビューを回すとき。差分を書き換える作業は含まない
  (修正は呼び出し元がやる)。1 モデルのレビューで足りる小さな変更には使わない (/code-review で足りる)。
  Triggers: マルチモデルレビュー, 複数モデルでレビュー, GPTとGeminiにレビューさせる, クロスレビュー,
  多視点レビュー, PR を複数モデルでレビュー, 差分レビュー, レビュー監督, workflow review.
---

# review（能力の違う 3 体で当てて、裁定まで返す）

> 🗣️ **ユーザーへの質問**: 選択肢が有限なら `AskUserQuestion` ツールを優先 (2-4 個の選択肢、推奨は先頭に `(Recommended)` を付ける)。自由記述が要る箇所はテキスト対話のまま。
> 📋 **進捗管理**: 5 Step あるので `TaskCreate` で起こし、着手時に `TaskUpdate` で `in_progress`、完了時に `completed` に遷移させる。
> 📐 **不可逆操作の承認**: レビュー対象の差分は書き換えない。ただし **`delegation.md` の差分表を更新するときだけ `ExitPlanMode` で承認を取る**（共有 references への永続的な変更なので）。外部 CLI に課金が発生するので、対象の規模も Step 2 で提示する。

## この skill が解こうとしている問題

単一のモデルにレビューさせると、**そのモデルの盲点がそのまま検査の穴になる**。文脈を新しくした subagent でも priors は共有されるので、同じ種類の欠陥を同じように見落とす。

だから **能力の違う 3 体** を当てる。3 体にする理由は「意見が 3 つあると安心だから」ではなく、**見られるものが違う** からである。Bash を持つ体だけが実際に走らせられ、リポジトリを読める体だけが周辺コードと突き合わせられ、差分だけを渡された体は周辺コードに引きずられずに済む。

そのうえで、**所見を読む前に機械で落とせるものを落とす**。引用が差分に実在しない指摘は、捏造か引用ミスのどちらかで、どちらにせよ直しようがない。

## When to Use

- PR / ブランチ差分 / 未コミットの変更を複数モデルで見たいとき
- レビュー結果を機械可読な形（`review-verdict-v1`）で受け取りたいとき
- `/workflow:coding` の差し戻しループから 1 巡ぶんのレビューを回すとき

## When NOT to Use

- 1 モデルのレビューで足りる小さな変更 — `/code-review` で足りる
- 差分を **書き換えたい** とき — この skill は裁定までしか返さない（修正は呼び出し元の仕事）
- 外部 CLI (`codex` / `agy`) が使えない環境 — Step 1 で検出する。**黙って Claude 単体へ縮退させない**
- 散文のレビュー — 契約が差分向け（照合が行単位、`kind` がコード向け）。散文は `/general:deep-interrogation` の検査を使う

## Workflow

```mermaid
flowchart TB
  S1["Step 1: 入力を確定する"]
  S2["Step 2: 対象を確定する"]
  S3["Step 3: 3 体で並列レビュー"]
  S4["Step 4: 実在検証と再現確認"]
  S5["Step 5: 裁定"]
  OUT["review-verdict-v1 を返す"]
  S1 --> S2 --> S3 --> S4 --> S5 --> OUT
  S4 -->|契約違反| S3
  S5 -->|立証になっていない却下| S5
```

## 資料の読み込み

**Step ごとに読むものが決まっている。着手時にまとめて全部読まない。**

| Step | **MANDATORY: 全文を読む** | 読まない |
| --- | --- | --- |
| 1 | `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` | 他はまだ読まない |
| 3 | `${CLAUDE_PLUGIN_ROOT}/references/roles.md` + `${CLAUDE_PLUGIN_ROOT}/skills/review/templates/review-prompt.md` + `${CLAUDE_PLUGIN_ROOT}/skills/review/references/review-contract.md` | — |
| 4-5 | （Step 3 で読んだものを使う。読み直さない） | — |

**範囲を切って読まない。** どの資料も、抜き出した一節だけでは前提が落ちる（契約の要件は枠の外にも書いてある）。

---

## Step 1: 入力を確定する

**5 項目が揃わないと始められない。** 呼び出し元が渡していれば使い、足りなければ埋める。

| 項目 | 中身 | 足りないとき |
| --- | --- | --- |
| **対象** | リポジトリ / worktree のパスと、何と比べるか（base） | Step 2 で `AskUserQuestion` |
| **判断基準** | 受け入れ条件の全文 | **無しで回せる**（下記の縮退） |
| **出力先** | 所見と裁定を置くディレクトリ | 既定は `$(git rev-parse --git-dir)/workflow-review/<連番>/` |
| **立てる体** | 3 体のうちどれが使えるか | 下記の依存確認で決まる |
| **round** | 何巡目か。`review-verdict-v1` に載る | 単体呼び出しなら `1` |

### 依存の確認 — 無ければ止める

```bash
command -v codex && codex --version
command -v agy   && agy --version
command -v python3
git rev-parse --is-inside-work-tree
```

欠けていたら、**何が立たないかを伝えてユーザーに判断を仰ぐ**。`codex` が無ければ静的レビュー役が、`agy` が無ければ接地レビュー役が立たない。**1 体欠けた状態で回すかどうかは人間が決めることで、黙って縮退しない。**

**CLI が入っていても体が立たないことがある。** 実測では `agy` がクォータ切れ（`Individual quota reached`）で応答せず、しかも **exit code 0 を返した**。その後 `agy` は 1.2.6 でフラグ誤りを exit 1 / 2 で落とすようになったが、**クォータ切れが今も exit 0 かは再測できていない**（`references/delegation.md`）。存在確認だけでは足りない。以降の Step で失敗を検出したら、ここへ戻って同じ判断（欠いて回すか）を人間に仰ぐ。

立った体を **`ROLES` として持ち回る。** 以降の Step はこの値を使い、3 役をハードコードしない。

```bash
ROLES=(static grounding execution)   # 立たなかった役はここから外す
```

**配列で持つ。** 文字列にして `for r in $ROLES` と書くと、**zsh では語分割されず 1 語になって落ちる**（Claude Code の Bash ツールが起動するのは zsh。実測でこれを踏んだ）。`"${ROLES[@]}"` は zsh でも bash でも正しく分割される。

**MANDATORY**: `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` を **全文** `Read` し、**確認日を見る**。呼び出しのフラグには、省くと黙って別のモデルが応答する罠がある。

確認日が古ければモデル ID を `codex -m` / `agy models` で引き直す。**差分表を書き換える前に `ExitPlanMode` で承認を取る** — 引き直した ID と書き換える行を提示する。`delegation.md` は複数 skill が共有する references なので、更新は永続的なリポジトリ変更にあたる。

### 判断基準が無いときの縮退

受け入れ条件が渡されないことがある（「この PR を見て」だけで呼ばれる場合）。そのとき **`SPEC_DEVIATION` は判定できない**。仕様が無いのに逸脱は測れない。

- **`kind` から `SPEC_DEVIATION` を外し、3 つで回す**（`BROKEN` / `INCORRECT` / `INCONSISTENT`）
- レビュアーへのプロンプトに **「受け入れ条件は渡していない。仕様からの逸脱は判定しない」** と明示する
- 接地レビュー役は、差分内で完結する論理の誤りと、根拠のない断定（コメント・命名・ドキュメント文字列）だけを見る

**判断基準を推測で作らない。** 差分から受け入れ条件を逆算して渡すと、実装が仕様になり、逸脱は原理的にゼロになる。

## Step 2: 対象を確定する

3 体には **同じ 1 つのテキスト** を渡す。役ごとに対象を変えると `target_sha256` が意味を失い、所見を突き合わせられない。

呼び出し元がモードを指定していなければ `AskUserQuestion` で選ばせる。**選んだモードをそのまま `make-target.sh` の第 1 引数に渡す** — 表とコマンドを分けて書くと、どれを選んでも同じ差分が出る事故になる。

| 選択肢 | モード | 何を見るか |
| --- | --- | --- |
| 未コミットの変更 | `working` | 追跡済みの未コミット変更 **＋ 未追跡ファイル** |
| ブランチ差分 | `branch` | `<base>...HEAD`。**コミット済みの差分だけ** |
| 特定のコミット | `commit` | そのコミット |
| PR | `pr` | `gh pr diff` |

```bash
OUT="<出力先>"; mkdir -p "$OUT"
TARGET="<対象のディレクトリ>"

# 追加引数はモードによって変わる。**選んだモードの行だけを使う。**
bash "${CLAUDE_PLUGIN_ROOT}/scripts/make-target.sh" working "$TARGET" "$OUT/target.diff"
bash "${CLAUDE_PLUGIN_ROOT}/scripts/make-target.sh" branch  "$TARGET" "$BASE" "$OUT/target.diff"
bash "${CLAUDE_PLUGIN_ROOT}/scripts/make-target.sh" commit  "$TARGET" "$SHA_ARG" "$OUT/target.diff"
bash "${CLAUDE_PLUGIN_ROOT}/scripts/make-target.sh" pr      "$TARGET" "$PR_NUM" "$OUT/target.diff"

SHA="$(python3 "${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py" --hash "$OUT/target.diff")"
```

**プレースホルダを裸で書かない。** `<モード>` のような表記はシェルがリダイレクトとして解釈するので、書かれたとおりに叩くと構文エラーになる。変数に入れるか、実際の値を書く。

- **`working` は未追跡ファイルを拾う。** 実測で、新規作成されたファイルは `git diff HEAD` にも `git diff <base>...HEAD` にも現れず、**target.diff が 0 バイトになった**。スクリプトは未追跡を個別に差分化して足す（**呼び出し元の index は触らない**）
- **`branch` はコミット済みの差分しか見ない。** 呼び出し元が commit 前の worktree を `branch` で渡すと、必ず空になる
- **差分が空ならスクリプトが exit 1 で止める。** レビューするものが無い。**「所見なし」として先へ進めてはいけない** — 空になった原因（未コミットのまま `branch` で見ていないか）を切り分ける。スクリプトが手がかりを stderr に出す
- **行数をユーザーに提示する。** 3 体を走らせると外部 CLI に課金が発生するので、規模が分かってから進む（スクリプトが行数を返す）
- **数千行を超えるなら、対象を分けるようユーザーに勧める。** 接地レビュー役は差分を inline するしかないので、大きすぎると入らない。**要約して渡す選択肢は無い**（こちらの要約が相手の天井になる）

## Step 3: 3 体で並列レビュー

**MANDATORY**: 起動前に `${CLAUDE_PLUGIN_ROOT}/references/roles.md`・`${CLAUDE_PLUGIN_ROOT}/skills/review/templates/review-prompt.md`・`${CLAUDE_PLUGIN_ROOT}/skills/review/references/review-contract.md` を **全文** `Read` する。roles が「誰が何を見ないか」を、テンプレが役別ブロックの実文を、契約が 3 体すべてに貼る「レビュアーに貼る節」を持つ。

**roles とテンプレを読まずに組むと、3 体に同じ指示を出す失敗に落ちる。** そうすると一番弱い体に渡せるものが全体の天井になり、リポジトリを読める体の能力が捨てられる。**契約を貼り忘れると、こちらの機械検査が弾く条件を、弾かれる側が知らない状態になる。**

**同一メッセージ内でまとめて起動して、真の並列にする。** 逐次起動は遅いうえ、先に返った所見が後続の判断に混ざる余地を作る。

| 体 | 起動方法 | 出力先 |
| --- | --- | --- |
| 実行検証役 | `Agent` (`general-purpose`) — Bash でテスト / ビルド / 型検査を **実際に走らせる** | `findings-execution.json` |
| 静的レビュー役 | `Bash` で `codex exec --sandbox read-only --output-schema …` | `findings-static.json` |
| 接地レビュー役 | `Bash` で `agy --print`（差分を inline） | `findings-grounding.json` |

Gemini には `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` の抑制ブロック 2 つを毎回貼る。**貼り忘れると捏造が増える。**

**3 体それぞれに「渡していないもの」を書いて渡す。** 書かないと、渡されなかっただけの箇所を天井と誤判定した所見が返る。

### 接地レビュー役の出力は、そのままでは検証にかけられない

`agy --output-format=json` の応答は **agy 自身の envelope に包まれる**。`findings-v1` は `response` フィールドに文字列で入っているので、取り出してから保存する。**exit code の意味づけは版をまたいで動いた** ので、先に `status` を見る。

```bash
agy ... --print "$(cat prompt-grounding.md)" > "$OUT/grounding.raw"
if [ "$(jq -r .status "$OUT/grounding.raw")" = "ERROR" ]; then
  jq -r .error "$OUT/grounding.raw" >&2   # クォータ切れ・フラグ誤りなどの理由
  # 接地レビュー役は立たなかった。ROLES から外し、**抽出はしない。**
  # 欠いて回すかは Step 1 と同じ判断でユーザーに聞く。
  NEW=(); for r in "${ROLES[@]}"; do [ "$r" = grounding ] || NEW+=("$r"); done
  ROLES=("${NEW[@]}")
else
  jq -r .response "$OUT/grounding.raw" > "$OUT/findings-grounding.json"
fi
```

**`&&` と `{ }` で書かない。** その形だと ERROR のときも直後の抽出行へ進んでしまい、空や `null` を所見として保存することになる（実測でこの誤りを書いた）。`if` / `else` で経路を分ける。

- **生出力 (`grounding.raw`) と検証にかける `findings-grounding.json` は別物である。** 生出力も残す（レビュアーの返答は一字も変えずに保存する、の要件はこちらが満たす）
- `codex` は `-o` で最終メッセージだけを落とすので、この抽出は要らない

## Step 4: 実在検証と再現確認

**読んで判断する前に、機械で落とせるものを落とす。**

**Step 1 で決めた `ROLES` を使う。3 役をハードコードしない。**

```bash
for r in "${ROLES[@]}"; do
  python3 "${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py" "$OUT/findings-$r.json" "$OUT/target.diff"
done
case " ${ROLES[*]} " in *" execution "*)
  python3 "${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py" --list-repro "$OUT/findings-execution.json" ;;
esac
```

- **契約違反で落ちたら、そのレビュアーに再提出させる。** 手で直さない。手直しは検査の外側に出る
- **`--list-repro` が出したコマンドを実際に再実行する。** `exit_code` が一致しない `BROKEN` は裁定に回さず落とす。**再現しない失敗報告は、読んで判断する対象ではない**
- 実在しない引用を含む所見は落とすか、引用のやり直しを求める

**exit 0 は「引用が実在した」であって「所見が正しい」ではない。** 採否は Step 5 で決める。

### 体を欠いて回すとき、何が外れるか

`ROLES` から外れた役は、検証にも裁定にも入らない。**外れた役が担当していた観点は、誰も見ていない。**

| 欠けた役 | 見られなくなるもの |
| --- | --- |
| `execution` | **動くかどうか。** `BROKEN` は 1 件も出ない（他の 2 体は走らせないため） |
| `static` | 周辺コードとの整合。差分の外を根拠にする指摘 |
| `grounding` | 差分と受け入れ条件だけで判定する視点。**`SPEC_DEVIATION` の検出が薄くなる** |

**これは裁定で埋められない**（監督は新しい所見を足さない）。返すものに「何が見られていないか」を必ず書く。

### 立った体すべてが所見 0 件だったとき

差分が本当に正しいか、**指示が届いていない**かのどちらかである。**「良いコードだった」と読む前に、届いていたかを確かめる。**

- `target.diff` が空でないこと
- 各体の申告した `target_sha256` がこちらの計算値と一致すること（一致しなければスクリプトが落としている）
- 実行検証役が実際にコマンドを走らせた形跡があること
- **外部 CLI が黙って失敗していないこと** — `agy` は ERROR を exit code に載せないことがあり、空の出力を残す。空ファイルは契約違反として落ちるので、`findings-*.json` のサイズを見る

確かめたうえで 0 件なら、`converged: true` の裁定として扱ってよい。

## Step 5: 裁定

`Agent` ツールで `subagent_type: "workflow:review-supervisor"` を起動する。渡すものは agent 定義の「渡されるもの」の表にある。**再現しなかった `BROKEN` は渡さない。**

**`acceptance_passed` と `acceptance_sha256` を必ず渡す。**

```bash
ACC_SHA="$(python3 "${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py" --hash "<受け入れ条件のファイル>")"
```

- **`acceptance_passed` は監督が判断するものではない。** 必須の受け入れ条件がすべて満たされているかを、**こちらが実際に走らせて確かめた事実**として渡す。**所見がゼロでもこれが `false` なら収束ではない**
- 判断基準が渡されていないときは `acceptance_sha256` を空文字、`acceptance_passed` を `true` にする

**レビュアーへ「既知なので再報告は要りません」と書くとき、除外してよいのは「既に解決したこと」だけである。** 「既知だが未解決」を除外すると、**未達の受け入れ条件が所見に上がらず、3 体そろってゼロ件になる**（実測でこれが起き、偽の収束信号が出た）。未解決のものは、既知であっても報告させる。

**立たなかった体があれば、それを監督に伝える。** 伝えないと、監督が存在しない所見を指す裁定を書き、整合検査で落ちる。

返ってきた JSON を `$OUT/verdict.json` に保存し、整合を検査する。**`ROLES` に無い役の引数は渡さない** — スクリプトは渡された役だけを検査するので、2 役でも 1 役でも通る。

```bash
PAIRS=()
for r in "${ROLES[@]}"; do PAIRS+=("$r=$OUT/findings-$r.json"); done
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py" \
  --verdict "$OUT/verdict.json" "$OUT/target.diff" "${PAIRS[@]}"
```

裁定されていない所見・存在しない所見への参照・**渡していない役を指す裁定**・`converged` の矛盾は、ここで落ちる。落ちたら監督に再提出させる。

**`converged` は `accepted` と `escalate` が空で、かつ `acceptance_passed` が `true` のときだけ `true`。** 所見がゼロでも受け入れ条件に未達なら、ここで落ちる。

**却下の理由が妥当かはスクリプトが見ていない。** `rejected` は読む。立証になっていない却下（「軽微」「意図的だと思われる」「後で直せる」）を見つけたら、監督に差し戻す。

## 返すもの

呼び出し元へ返すのは 2 つである。

1. **`$OUT/verdict.json`**（`review-verdict-v1`）— 機械可読。`accepted` / `rejected` / `escalate` / `converged`
2. **人間向けの要約** — 次を **マージせずに** 並べる

   - どの体が何を指したか（体ごとに分けて出す。**所見をマージしない**）
   - 採用された指摘とその `must_verify`
   - 却下された指摘とその立証
   - `escalate` があれば、人間が何を決めればよいか
   - 立てられなかった体があれば、**何が見られていないか**

**「レビューを通過しました」と書かない。** 通ったのは引用の実在検証であって、コードの正しさではない。

## 詰まったときの分岐

| 症状 | 何が起きているか | すること |
| --- | --- | --- |
| **同じ体が 2 回続けて契約違反** | プロンプトに契約が貼れていないか、モデルが構文を守れていない | **3 回目を投げない。** その体を欠いて回すかをユーザーに聞く（Step 1 と同じ判断で、黙って縮退しない）。欠いたまま返すなら、**何が見られていないかを報告に書く** |
| **`agy` が差分を受け取れない** | 差分が大きすぎる。接地レビュー役は inline しか使えない | 対象を分けるようユーザーに勧める。**要約して渡す選択肢は無い**（こちらの要約が相手の天井になる） |
| **`codex` / `agy` がタイムアウト** | 打ち切りの上限を渡していない。**`agy` 1.2.6 の `--print-timeout` は既定が 0（無制限）で、明示しないと返らないまま待ち続ける** | `--print-timeout` を付けて 1 度だけ再実行する。2 度目も落ちるなら対象が大きすぎる可能性を疑い、Step 2 へ戻す |
| **`agy` の出力が空なのに exit 0** | **クォータ切れでも `agy` は exit 0 を返した**（agy 1.1.17 実測。1.2.6 では未再測） | `--output-format=json` の `status` フィールドを見る。`ERROR` なら `error` に理由が入っている。**exit code だけで成否を判定しない** |
| **立った体すべてが所見 0 件** | 差分が正しいか、**指示が届いていない**か | Step 4 の確認手順を踏む。**確かめる前に「良いコードだった」と読まない** |
| **`converged: true` なのに `accepted` がある** | 監督が整合を壊した | スクリプトが落とす。**監督に再提出させる**。こちらで `converged` を書き換えない |
| **`rejected` の理由が立証になっていない** | 「軽微」「意図的だと思われる」「後で直せる」 | 監督に差し戻す。**却下は却下する側に立証責任がある** |
| **`target.diff` が空** | レビューする対象が無い | 止めて呼び出し元に返す。**空の差分に対して「所見なし」を返さない** |

## 決定境界

**AI が決めてよいこと**: レビュアーへのプロンプトの組み立て、所見の実在検証、再現確認、裁定の一次判断、契約違反の再提出要求。

**人間が決めること**:

| 場面 | Step |
| --- | --- |
| 1 体欠けた状態で回すかどうか | Step 1 |
| **`delegation.md` の差分表の更新**（`ExitPlanMode` で承認を取る） | Step 1 |
| 対象の切り方（モードの選択、大きすぎるとき分けるか） | Step 2 |
| `escalate` された論点 | Step 5 の後 |
| 採用された指摘を実際に直すかどうか | **この skill の外**（修正は呼び出し元の仕事） |

## NEVER

- ❌ 3 体に同じ指示を出す — 一番弱い体に渡せるものが全体の天井になる
- ❌ 対象の選択肢と生成コマンドを別々に書く — **どれを選んでも同じ差分が出る**。選んだモードを `make-target.sh` にそのまま渡す
- ❌ 外部 CLI の成否を exit code だけで判定する — **`agy` の exit code の意味づけは版をまたいで動いた**。1.1.17 はクォータ切れでも exit 0 を返し、空の出力を残した（実測）
- ❌ 検証ループや `--verdict` の引数に 3 役をハードコードする — 体を欠いて回す経路が完走しなくなる
- ❌ 所見をマージして 1 本の指摘リストにする — どの体が何を見て言ったかが消え、重みづけができなくなる
- ❌ 所見の数を体どうしで比べる — 多いほうが優れているわけではない。重ならないから 3 体に当てている
- ❌ 再現しなかった `BROKEN` を裁定に回す — 読んで判断する対象ではない
- ❌ 契約違反の所見を手で直して通す — その手直しが検査の外側に出る
- ❌ 差分を要約してレビュアーに渡す — こちらの要約が相手の天井になる
- ❌ 判断基準が無いときに差分から受け入れ条件を逆算する — 実装が仕様になり、逸脱は原理的にゼロになる
- ❌ 3 体とも所見 0 件を「良いコードだった」と読む — **指示が届いていない場合と区別がつかない**
- ❌ レビュアーへ「既知なので再報告不要」と書いて、**未解決の受け入れ条件違反まで除外する** — 除外してよいのは既に解決したことだけ。未解決を除外すると 3 体そろってゼロ件になり、**偽の収束信号**が出る（実測）
- ❌ 契約違反の引用を手で直して通す — **上限超過はスクリプトが機械的に切り詰める。** 手直しは検査の外側に出る
- ❌ 外部 CLI が無いときに Claude 単体へ縮退する — それは `/code-review` であってこの skill ではない
- ❌ 「レビューを通過しました」と報告する — 通ったのは引用の実在検証であって、コードの正しさではない
- ❌ この skill で差分を書き換える — 裁定までが責務。修正は呼び出し元がやる
- ❌ モデル ID をこの本文に書く — 世代が変わった時点で古い処方が固定される。`${CLAUDE_PLUGIN_ROOT}/references/delegation.md` から引く

## References

読み込むタイミングは「資料の読み込み」表にある。ここは所在の索引である。

| ファイル | 何の定義か |
| --- | --- |
| `${CLAUDE_PLUGIN_ROOT}/references/roles.md` | 役の定義と能力の非対称。誰が何を見ないか |
| `${CLAUDE_PLUGIN_ROOT}/references/delegation.md` | `codex` / `agy` の呼び出し規約、世代層の差分表、実測と未検証 |
| `${CLAUDE_PLUGIN_ROOT}/skills/review/references/review-contract.md` | `review-findings-v1` と `review-verdict-v1` の契約 |
| `${CLAUDE_PLUGIN_ROOT}/skills/review/templates/review-prompt.md` | レビュアーへのプロンプト。共通の骨子と役別ブロック |
| `${CLAUDE_PLUGIN_ROOT}/schemas/` | 2 つの契約の JSON Schema（`--output-schema` / `--json-schema` に渡す） |
| `${CLAUDE_PLUGIN_ROOT}/scripts/make-target.sh` | 対象の差分を作る。**未追跡ファイルを拾い、呼び出し元の index を触らない** |
| `${CLAUDE_PLUGIN_ROOT}/scripts/verify-findings.py` | 実在検証。**契約の唯一の定義**。散文向けの派生元と違い、照合は行単位 |

外部:

- `/workflow:coding` — この skill を差し戻しループの中から呼ぶ側
- `/general:deep-interrogation` — 外部レビューの設計と `findings-v1` 契約の原典。散文の検査はこちら
- `/antigravity:create-prompt` — Gemini 向け抑制ブロックの原典
