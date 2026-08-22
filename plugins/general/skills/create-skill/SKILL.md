---
name: create-skill
description: "Agent Skill を新規作成する全プロセスを統括する統合ワークフロー。skill-creator プラグイン (Claude 公式) で SKILL.md draft を生成し、skill-judge (softaworks/agent-toolkit) で **Grade A (108+/120) が出るまで**評価と修正を繰り返してから、skill-creator 本来の実行テスト (with-skill subagent 並列実行 + assertion benchmark + eval-viewer + user review) を回す。実行結果を見て本文を直したら judge へ戻り、A を通し直してから完了する。skill-creator 単体だと設計品質を rubric で測れず、skill-judge 単体だと挙動を確認できないため、必ず両者を組み合わせる。Use when ユーザーが新しい Agent Skill / SKILL.md を作ろうとしているとき、既存 skill を Grade A まで品質改善したいとき、skill-judge スコアを目標値で管理したいとき、挙動と設計の両軸で再現性ある品質を担保したいとき、後で他人に渡す前提の skill を作るとき。skill 作成依頼が来たら、たとえユーザーが「skill-creator を使って」「skill-judge にかけて」などと個別ツール名を出していなくても、本スキルを起動して Grade A まで通すほうが品質が安定する。ただし雑に draft だけ欲しい / 既存 skill の小修正だけ、という依頼には使わない。モデル別に書き分ける箇所がある skill や、Gemini (agy) / GPT (codex exec) へ移譲する箇所がある skill にも対応する。Triggers: スキル作成, skill作成, 新規スキル, スキル開発, create skill, build skill, new skill, スキル品質向上, スキルブラッシュアップ, skill 改善, skill-judge Grade A, スキル評価, skill 反復改善, SKILL.md 作成, モデル別に最適化した skill, Gemini に移譲する skill, codex に移譲する skill."
---

# Create Skill (skill-creator × skill-judge sandwich)

> 🗣️ **ユーザーへの質問**: 有限選択は `AskUserQuestion` (2-4 個、推奨は先頭に `(Recommended)`)。skill のミッション / description 本文など、自由記述で書いてもらう箇所はテキスト対話。
> 📋 **進捗管理**: ループ回数が動的なので、各 Step を `TaskCreate` で起こし、「judge iter #N」「実行テスト iter #N」を別タスクで管理する。中断時の再開ポイントが見える。
> 📐 **不可逆操作の承認**: 初版 SKILL.md 生成前 / 章構成変更を伴う修正前は `ExitPlanMode` で計画提示。description だけ変えるような軽微な修正は Edit で直接反映してよい。

## 設計思想 (なぜ sandwich なのか)

`skill-creator` は **挙動評価** (with-skill subagent + benchmark + 人間 review) に強いが、設計品質を rubric で測らない。`skill-judge` は **設計評価** (D1-D8 / 120 点) に強いが、実行はしない。

そのままだと:
- skill-creator 単体: 動くが設計が雑な skill が完成する
- skill-judge 単体: 設計は綺麗だが実行確認なしの skill が完成する

sandwich 構造:

```
[skill-creator: draft]
       ↓
[skill-judge ゲート] ←──────────┐  ← Grade A (108+/120) が出るまで評価と修正を繰り返す
       ↓ A 到達                 │
[skill-creator: 実行テスト]      │  ← test prompts + benchmark + viewer + user review
       ↓                        │
[実行結果を見て修正]  ───────────┘  ← 修正したら judge へ戻る
       ↓ 修正なし
[skill-creator: description optimization (任意)]
```

**judge ゲートは実行テストより前に置き、Grade A に到達してからでないと実行テストへ進まない。** 理由は、skill-judge の指摘の多くが本文・章構成・scripts/references の書き換えを要求するためである。設計が固まる前に 1.5〜5 時間の実行テストを回すと、そのあとの本文改変で benchmark の前提が崩れて全部やり直しになる。

**実行結果を見て本文を直したら、judge ゲートへ戻る。** 直した版は評価を受けていないので、そのまま完了させない。

## 想定される失敗パターン (実体験ベース)

このワークフローを作る過程で実際に踏んだ / 想定された失敗:

1. **「skill-judge は description だけ見ている」と決めつけて後回し** — 実際は D4 (description) の配点は 15/120 で、**残り 105/120 は本文 / 章構成 / scripts / references を見る次元** に割り振られている。これに気付かず skill-creator の挙動評価を完走させると、skill-judge から「D5: scripts/ にこれを切り出せ」「D6: ここは AskUserQuestion ではなく自由記述」などの指摘が出て、benchmark.json の前提が崩れて再評価必須になる。**早期ゲートを置く根拠そのもの**

2. **skill-creator を「draft 用」と「挙動評価用」で 2 回呼ぶ必要に気付かない** — skill-creator の SKILL.md は一気通貫で test cases まで実行する設計なので、Step 2 で「draft だけほしい、test 実行は止めて」と明示しないと、まだ judge を通していない初版に対して挙動評価が始まってしまう

3. **Step 9 で本文改変を反映したのに Step 6 を巻き戻さず Step 7 直行** — 本文や同梱ファイルが変わると skill-creator が観測した挙動の前提が崩れる。Grade A が出ても「動くかわからない skill」が完成する

4. **skill-judge を 1 回しか通さず安心する** — 実行テストで本文が書き換わると、その版は judge を経ていない状態で固まる。**実行テストのあとに本文を直したら judge へ戻る**

## skill-creator と skill-judge の判定が矛盾したらどうするか

両者の評価軸は直交するため、稀に矛盾が起きる:

| ケース | 例 | 優先順位 |
|---|---|---|
| skill-creator: 挙動 OK / skill-judge: D8 低い | benchmark は pass するが workflow 節が薄い | **skill-judge 優先**。挙動は test prompts 3 件しか見てない一方、judge は再現性ある rubric。本文を補強 |
| skill-creator: 挙動 NG / skill-judge: Grade A | benchmark fail だが設計は綺麗 | **skill-creator 優先**。動かない skill は使えない。失敗した eval を詳細に見て指示を強化 |
| skill-creator: user feedback で「指示が硬すぎる」 / skill-judge: D6 で「もっと厳格に」 | freedom calibration の解釈差 | **ユーザーに聞く** (`AskUserQuestion`)。トレードオフなので判断を委ねる |

矛盾を観測したら **どちらかを黙って捨てない**。本スキル内のログに明示的に記録して、ユーザーが後で振り返れるようにする。

## When to Use

- 高品質な skill を計画的に作りたい (Grade A + 挙動評価両方通す)
- 後で他人に渡す前提で再現性ある品質を担保したい
- skill-judge を「最後に通せばいい」と思って後回しにした結果、本文を書き直す羽目になるのを避けたい

## When NOT to Use

- 雑に skill のドラフトだけほしい (→ `skill-creator:skill-creator` を直接呼ぶ)
- 既存 skill の小修正だけしたい (→ Edit で直接)
- 設計品質より速度優先で「動けばいい」(→ skill-creator 直叩き)

## Workflow

```mermaid
flowchart TB
  S0["0. Preflight 依存検出"]
  S1["1. 作成方針ヒアリング"]
  S1H["1.5 不変層の棚卸し<br/>(三層の割り当てを決める)"]
  S2["2. skill-creator: draft 生成<br/>(test 実行は止める)"]
  S3["3. skill-judge ゲート"]
  S3D{"Grade A?"}
  S4["4. 指摘の取捨選択"]
  S5["5. 修正反映"]
  S6["6. skill-creator: 実行テスト<br/>(test prompts + benchmark + viewer)"]
  S7{"7. 実行結果に<br/>直すところがあるか"}
  S8["8. 修正反映"]
  S9["9. (任意) description<br/>optimization"]
  S10["10. 完了レポート"]
  S11["11. Grade A 未達を知らせる"]

  S0 --> S1 --> S1H --> S2 --> S3 --> S3D
  S3D -- "No / iter < 5" --> S4 --> S5 --> S3
  S3D -- "No / iter == 5" --> S11
  S3D -- "Yes (108+/120)" --> S6 --> S7
  S7 -- "ある" --> S8 --> S3
  S7 -- "ない" --> S9 --> S10
  S11 -- "もう1巡 (承認つき)" --> S4
  S11 -- "妥協終了" --> S9
  S11 -- "別アプローチ" --> S1
  S11 -- "中断" --> S10
```

---

## Step 0: Preflight — 依存検出

skill-creator (Claude プラグイン) と skill-judge (softaworks 製 skill) の両方を確認。

```bash
bash "${CLAUDE_PLUGIN_ROOT}/skills/create-skill/scripts/check-deps.sh"
```

- skill-judge: スクリプトが file 存在で自動判定
- skill-creator: シェルから検出不可なので、Skill tool 一覧 (system reminder) で `skill-creator:skill-creator` を目視確認 → OK なら `--no-creator` を渡して再実行

不足時は `AskUserQuestion` で「自動 install / 手元で install / 中断」を選ばせる。詳細手順:
- `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/install-skill-creator.md`
- `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/install-skill-judge.md`

「自分で対応した、続行」が選ばれたら `check-deps.sh` を **必ず再実行** して検証。検出失敗のまま黙って先に進まない。

---

## Step 1: 作成方針ヒアリング

skill の輪郭を自由記述で固める (AskUserQuestion は使わない、質が落ちるため)。

質問項目:
1. 何をする skill か (1-2 文)
2. 想定ユーザーと対象タスク (Persona と "Use when" の元)
3. トリガー発話例 (description の `Triggers:` に入る)
4. 既存スキルとの差別化点 (重複起動防止のため description に書く)
5. 同梱したい資料 (templates / references / scripts のラフ構成)
6. **実行モデル** — Claude で完結するか、Gemini (`agy`) / GPT (`codex exec`) へ移譲する箇所があるか

整理:
```
- 仮 name: <kebab-case>
- 仮 description (案): <Use when ... + Triggers: ...>
- 主要 use case / 反主要 use case
- 既存類似 skill とその差別化軸
- 実行モデルと移譲先
```

---

## Step 1.5: 不変層の棚卸し — モデル別の調整より先にやる

**`${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` を読む。** 三層モデル (不変層 / ベンダー層 / 世代層) とモデル別の差分表がそこにある。

この Step を Step 2 より前に置く理由は、**改善余地の大半がモデル別の書き分けではなく不変層にある**ため。GPT-5 ガイドは既存プロンプトを矛盾と曖昧さの観点で見直しただけで性能が大きく改善した例を報告しており、Anthropic の Opus 5 / Fable 5 ガイドも主要な処方として追加ではなく **削除** を挙げる。ここを飛ばしてモデル別の分岐から書き始めると、効かない差分だけが増える。

Step 1 で固めた輪郭に対して確認する:

- [ ] **意図** — 何をさせたいかが一文で言えるか
- [ ] **成功条件** — 何をもって成功とするか。検証手段があるか (無いなら Step 6 の benchmark で作る)
- [ ] **接地の要求** — どのソースに接地すべきか、推測してよい範囲はどこか
- [ ] **範囲の境界** — やらないこと (`When NOT to Use`) が言えるか
- [ ] **矛盾の無さ** — 指示どうしが衝突していないか。**最も効く一手**
- [ ] **強調の棚卸し** — `CRITICAL:` `絶対に` の類を入れる予定がないか

埋まらない項目があれば Step 1 に戻る。ここが埋まっていない状態で draft を作ると、skill-judge の D1/D2/D8 で必ず指摘される。

### 三層の割り当てを決める

| 層 | この skill でどこに書くか |
| --- | --- |
| **不変層** (意図・成功条件・接地・境界・矛盾の無さ) | SKILL.md 本文。厚く書く |
| **ベンダー層** (制御ノブ・器と優先規則・区切り形式・配置規則) | 本文。変化が遅いので書き下してよい |
| **世代層** (自己検証の要否・subagent の増減・preamble・冗長性の符号) | **本文に埋めない。** `references/` の差分表に出典 URL と確認日つきで置き、本文からは参照だけする |

世代層を本文に埋めると必ず陳腐化する。例えば「確定前に自己検証せよ」は Opus 5 では二重検証になって無駄だが、Fable 5 の長時間実行では推奨される。**同じ一文がモデルによって過剰にも必須にもなる。**

---

## Step 2: skill-creator で draft 生成 (test は止める)

`Skill` ツールで `skill-creator:skill-creator` を呼ぶ。**重要: test cases / benchmark / iteration まで一気に走らせない**。

skill-creator に渡す指示の骨子:
```
Step 1 の情報をもとに、SKILL.md の draft (frontmatter + 本文 + 必要なら bundled resources の骨組み) まで作成してほしい。
test cases (evals/evals.json) の作成と with-skill subagent 実行は、こちらの判断で後から進めるので、今回は実施しないでほしい。
draft 完成後、SKILL.md の絶対パスだけ報告してほしい。

本文を書くときは以下を守ってほしい (Step 1.5 で決めた三層の割り当て):
- 不変層 (意図・成功条件・接地の要求・範囲の境界) を厚く書く
- 世代層の処方 (自己検証の要否・subagent の増減・preamble の要否・冗長性の符号) は
  本文に埋めず、references/ の差分表に出典 URL と確認日つきで置いて本文からは参照だけする
- `CRITICAL:` `絶対に` のような強調は使わない (字義解釈が強いモデルでは過剰起動を招く)
- 指示どうしの矛盾を作らない (矛盾の調停に推論トークンが費やされる)
```

これは skill-creator の workflow の Step 1-3 (Capture Intent / Interview / Write SKILL.md) までに相当。draft が出来たら Step 3 の judge ゲートへ。

**承認ゲート**: 新規ファイル作成なので、skill-creator が `ExitPlanMode` で計画提示してきたらユーザー承認を取る。

---

## Step 3: skill-judge ゲート — Grade A まで回す

`Skill` ツールで `skill-judge` を呼び、現在の SKILL.md を評価する。

**目標は Grade A (108+/120)。届くまで Step 4 → 5 → 3 を繰り返す。** ここを通らないと Step 6 の実行テストへ進まない。設計が固まる前に 1.5〜5 時間の実行テストを回すと、そのあとの本文改変で benchmark の前提が崩れるからである。

抽出する項目:

- Total Score (X/120) と Grade
- Dimension scores (D1-D8)
- Critical Issues
- Top 3 Improvements
- Detailed Analysis (80% 未満の dim)

詳細 rubric は `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/grade-rubric.md`。

**採点は生成した本人以外にやらせる。** 自分で書いたものを自分で採点すると甘くなる。`skill-judge` を別 context の subagent に読ませるか、別ベンダーのモデル (`codex exec` / `agy`) にかける。**2 系統以上でかけると、片方が見落とした欠陥がもう片方から出る** (実測: 判定者ごとに挙げる箇所が違った)。

### 判定

| 条件 | 次 |
|---|---|
| Grade A (108+/120) | **Step 6 (実行テスト) へ** |
| Grade < A かつ iter < 5 | Step 4 |
| Grade < A かつ iter == 5 | **Step 11 (ユーザーに知らせる)** |

**5 巡で Grade A に届かなければ、黙って先へ進まない。** Step 11 でユーザーに伝えて判断を仰ぐ。

---

## Step 4: 指摘の取捨選択

`AskUserQuestion` (`multiSelect: true`) で **Critical Issues + Top 3 Improvements** を提示し、どれを反映するか選ばせる。

- 1 件 = 1 選択肢として最大 4 件。5 件以上なら影響の大きいもの順に上位 4 件を出し、残りはテキストで列挙
- `(Recommended)` を最も score 押し上げ効果が高いものに付ける
- 常に「全部スキップ (手動で対応する)」を選択肢に含める

選択結果を構造化:
```
- 指摘 ID: <judge レポート上の番号>
- 修正方針: <1-2 文>
- 影響範囲: <SKILL.md のセクション / 同梱ファイル>
```

### 2 巡目以降の応答規律

1 巡目は構造的な指摘を遠慮なく潰してよい。**2 巡目からは応答を変える。**

- **成果物を誤りにする指摘を優先する。** 「改善の余地がある」型は後回し
- 直し方は **まず削除か言い換えを試す**。新しい節を足すのは最後の手段
- 直さないと決めたものは「既知の限界」として 1 行書いて閉じる
- **通しで 3 割以上長くなっていたら** (暫定の閾値。未測定)**、足すのではなく削る方向に使う**

実測では、指摘に応えるたびに本文が伸び、伸びた分だけ D1 (密度) / D5 (常駐サイズ) / D7 (分量規律) が下がった。さらに、足した記述が既存の記述と衝突して新しい欠陥を生んだ。**回数を許すぶん、応答を規律で締める。** 根拠は `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/iteration-evidence.md`。

---

## Step 5: 修正反映

選ばれた指摘を **1 件 = 1 Edit** で反映する (一括置換禁止、副作用混入を防ぐため)。

判断:
- 軽微な書き換え (節の追加 / 表現修正) → そのまま Edit
- 章構成変更 / 新規同梱ファイル追加 → `ExitPlanMode` で計画提示 → 承認 → Edit

**反映したら iter を +1 して Step 3 へ戻る。** 直した版は採点を受けていないので、そのまま先へ進まない。

**修正が本文全体に伝播しているかを確認する。** 1 箇所だけ直して他を放置すると、次の巡で「伝播していない」と指摘される (実測で 2 度起きた)。数値・節名・上限を変えたら、その語で grep して全箇所を洗う。

---

## Step 6: skill-creator — 実行テスト

**Grade A に到達してから入る。**

`Skill` ツールで `skill-creator:skill-creator` を **再度** 呼ぶ。今度は test 実行 + iteration を回してもらう。

skill-creator に渡す指示の骨子:
```
SKILL.md は <絶対パス> に完成済み。skill-judge で Grade A まで設計レビューを通してある。
ここから skill-creator 本来の挙動評価ループを回してほしい。具体的には:
  - evals/evals.json (2-3 個の realistic prompt) を作成
  - with-skill / baseline 両方の subagent を並列実行
  - assertion をドラフトし grader で採点
  - aggregate_benchmark.py で benchmark.json 生成
  - generate_review.py で viewer 起動
  - user feedback を読み込んで improve
  - 満足するまで iteration を回す
完了したら最終 SKILL.md のパスと workspace の場所を報告してほしい。
```

description optimization はまだ実行しない (Step 9 で扱う)。

**注意**: skill-creator の挙動評価ループ自体は本スキルから干渉しない (skill-creator の judgment を尊重)。

### 移譲先がある skill の追加検証

Step 1 で Gemini / GPT への移譲があると答えた場合、skill-creator の評価は Claude 上の挙動しか見ていない。移譲部分は別途確認する。

```bash
agy --model=<model-id> --print "<skill が渡す想定のプロンプト>"
codex exec --sandbox read-only -m <model-id> -c model_reasoning_effort=high "<プロンプト>"
```

確認する項目:

- 移譲先が認証済みで実際に応答するか (`codex` は trusted directory 外だと `--skip-git-repo-check` が要る)
- **必要な文脈がプロンプト文字列に全部入っているか**。移譲先には会話履歴が無いので、Claude 側で自明だった前提が落ちる
- 出力形式が呼び出し元でパースできるか
- **実行条件をログで確認する。** 応答が返ったことは、モデル指定や effort が効いた証拠にならない

詳細は `${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` の「移譲時のプロンプトの書き分け」。

### コスト目安

skill-creator の実行テストは時間がかかる。事前にユーザーに伝えてから着手すること (以下すべて **暫定**。1 回の実施から起こした概算)。

| 内訳 | 目安 |
|---|---|
| evals/evals.json 作成 | 5-10 分 |
| with-skill + baseline subagent 並列実行 (3 prompts × 2) | 5-15 分 |
| assertion ドラフト + grader | 5-10 分 |
| viewer 起動 + user review | **ユーザー時間 10-30 分** |
| improve + 次 iteration | 5-15 分 |
| **1 iteration 計** | **30-60 分** |
| **典型完走 (3-5 iter)** | **1.5-5 時間** |

---

## Step 7: 実行結果を見て、直すところがあるか判断する

skill-creator の完了報告と、benchmark / viewer / user feedback を読む。

判断:

| 観測 | 次 |
|---|---|
| user feedback に具体的な不満がある | **Step 8 (修正)** |
| assertion が落ちている / with-skill が baseline を下回る | **Step 8 (修正)** |
| skill-creator の improve で本文が書き換わった | **Step 8 (記録して Step 3 へ)** — 書き換わった版は採点を受けていない |
| すべて問題なし、本文も変わっていない | Step 9 へ |

**skill-creator の improve ループが本文を書き換えた場合も Step 3 に戻る。** 「skill-creator が直したから大丈夫」とは扱わない。設計品質を見ているのは judge だけである。

### 実行結果の読み方

- **pass rate の差が標準偏差の内側なら、優位とは言わない。** n=3 程度では差は雑音に埋もれる
- **assertion が記号の有無しか見ていないなら、通っても意味がない。** 「見出しがある」「マークが付いている」型の assertion は、中身が空でも通る
- **時間とトークンも見る。** 効果が同じなら安いほうがよい

---

## Step 8: 実行結果にもとづく修正

Step 5 と同じ要領で **1 件 = 1 Edit**。反映したら **Step 3 (judge ゲート) へ戻る**。

戻る理由は Step 5 と同じで、**直した版が採点を受けていないから**である。ここで judge を飛ばして完了させると、「実行は確認したが設計は未評価」の skill が出来上がる。

**この往復は収束する。** Step 3 で A が出て、Step 6 で直すところが無ければ終わりである。何度回っても収束しないなら、それは個別の指摘ではなく方針の問題なので Step 1 に戻る。

---

## Step 9: (任意) description optimization

Grade A 到達後、`skill-creator:skill-creator` の **description optimization パス** を呼び出す選択肢を `AskUserQuestion` で提示。

- (Recommended) 実行する — `scripts.run_loop` が 5 iter まで自動で description を最適化、trigger 精度が上がる
- skip する — 既に Grade A なので、現状の description でも実用上問題ない

実行を選んだ場合、skill-creator に以下を依頼:
```
description optimization パスを実行してほしい。
20 個の trigger eval (8-10 should-trigger / 8-10 should-not-trigger) を作成し、
user に HTML で review してもらい、scripts.run_loop で最大 5 iter 回し、
best_description を SKILL.md に反映してほしい。
```

---

## Step 10: 完了レポート

```markdown
# Skill 作成完了: <skill 名>

- 最終 Grade: A (X/120, Y%)
- judge iteration: N1 回
- 実行テスト iteration: N2 回 (skill-creator 内部)
- description optimization: 実施 / skip

## 生成物
- SKILL.md (絶対パス)
- 同梱ファイル一覧
- evals/evals.json + workspace 配下の benchmark/feedback

## Dimension 推移 (初版 → 各 judge 巡)
(D1-D8 の点数表)

## 主な改善履歴
1. judge ゲートで反映: <要約>
2. 実行テストで反映 (user feedback): <要約>

## 次のアクション
- git にコミット
- (該当すれば) 利用者リポジトリにインストール
```

---

## Step 11: Grade A に届かなかったことを知らせる

Step 3 を 5 巡しても Grade < A の場合。**まず未達を伝える。** 黙って妥協して完了報告しない。

伝える内容:

- 現在の Total Score と Grade、5 巡の推移
- **どの次元が足を引っ張っているか** (80% 未満の dim を名指し)
- 巡ごとに何が見つかったか (性質が変わっているか、同じ指摘が往復していないか)
- 直さなかった指摘と、その理由

そのうえで `AskUserQuestion`:

| 選択肢 | 帰着 |
|---|---|
| (Recommended) もう 1 巡試す | iter 上限を +1 して Step 4 へ。**+1 ごとに承認を取る。無条件に続けない** |
| この grade で妥協終了 | Step 9 へ。**完了レポートには実際の Grade を書く。A と偽らない** |
| 別アプローチ (方針見直し) | Step 1 へ巻き戻し |
| 中断 | 現状の SKILL.md を残してセッション終了 |

「もう 1 巡」を選ばれた場合、その前に「効いた / 効かなかった指摘パターン」を要約してから次のループに入る (同じ指摘の往復防止)。**5 巡を過ぎた追加ラウンドは、足す方向ではなく削る方向に使う。**

### iter カウンタの管理規約

`TaskCreate` のタスク命名で識別する。**初回を #1 とする。**

| カウンタ | 開始値 | +1 する時点 | 上限 | 備考 |
|---|---|---|---|---|
| **judge iter** | 1 (Step 3 初回) | Step 5 / Step 8 の反映直後 | **5** (Step 11 で +1 ずつ、承認つき) | 実行テストから戻ってもリセットしない (累積) |
| 実行テスト iter | skill-creator 管理 | skill-creator 管理 | skill-creator 任せ (通常 3-5) | Step 6 完了時に確定 |

**judge iter は累積である。** Step 6 → Step 8 → Step 3 と戻ってきたときも 1 に戻さない。戻すと 5 巡の上限が意味を失い、無限に回せてしまう。

タスク名は `judge iter #N` / `実行テスト iter #N`。Step 11 で「+1」を選ばれたら `judge iter #6` 以降のタスクを生やし、内部カウンタの上限値だけを上書きする (既存タスクは残す、何が起きたか可視化のため)。

## このスキル自身を直したとき (自己適用)

**このファイルを直したら、直した版を自分で通してから使う。** 他の skill に課している検査を自分だけ免除しない。

1. **skill-judge をかけ、Grade A を目指す。** 上限は Step 3 と同じ 5 巡。届かなければユーザーに知らせる (他の skill に A を課しながら、自分にだけ緩い基準を使わない)
2. **Step 6 (実行テスト) は免除する。** 理由は原理的な不可能性ではなく **コスト** である — 挙動を測るには対象となる skill を 1 つ実際に作る必要があり、1 回 1.5〜5 時間かかる。**免除していることを承知のうえで免除している**、と読めるようにここに書いておく
3. **代わりに、次に実際にこのスキルを使ったセッションが挙動評価になる。** 使い終わったら下記を振り返る

### 数値の指示は、従ってみるまで害が見えない

このスキルは回数・上限・閾値を指示する (judge ゲート 5 巡、Grade A 108+)。**これらの妥当性は、従ったセッションの中でしか観測できない。** 文書を読んでいるだけでは分からない。

実例。judge ゲートの上限を 2 巡に下げたことがあるが、それは「Grade A に届かなくても打ち切る」という副作用を持っていた。逆に上限を緩めれば、直すたびに本文が伸びて密度が下がる。**どちらの数字も、その回数を実際に回してみるまで害を出さなかった。**

だから、このスキルを使ったあとは次を確認する。

- 指示した回数を実際に回して、**後半の巡が価値を出していたか**
- 成果物が **どれだけ長くなったか**
- 指示に従った結果として **新しく作られた欠陥** がなかったか (前の巡の修正が次の巡の指摘を生んでいないか)

観測した内容は `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/iteration-evidence.md` に追記する。**根拠のない数字を本文に残さない。**

### 一般化を適用先ごとに切る

ある作業で測った回数を、別の作業へそのまま持ち出さない。**規則の文書を採点する場合と、主張のツリーを採点する場合で、巡ごとの収穫の減り方が違った** (実測は上記 reference)。いずれも n が小さく一般則にはできない。数値を書くときは **どの種類の対象で何件測ったか** を添える。

---

## 決定境界 (人間承認が必要なゲート)

| ゲート | 何を承認 | ツール |
|---|---|---|
| Step 0 | 不足依存の自動 install | `AskUserQuestion` |
| Step 2 | 新規ファイル作成計画 | skill-creator 内部の `ExitPlanMode` または本スキル側の確認 |
| Step 4 | 反映する指摘の選定 | `AskUserQuestion` (multiSelect) |
| Step 5 / 8 (大規模時) | 章構成変更 / 同梱ファイル追加 | `ExitPlanMode` |
| Step 6 | 実行テストの着手 (1.5〜5 時間かかる) | コスト提示のうえ確認 |
| Step 9 | description optimization の実行可否 | `AskUserQuestion` |
| Step 11 | 5 巡で Grade A 未達のときの方針 (まず未達を知らせる) | `AskUserQuestion` |

---

## NEVER アンチパターン

- ❌ **Step 0 をスキップ** — 依存欠落のまま Step 2 以降に進むと黙って失敗する
- ❌ **Step 2 で skill-creator に test 実行まで一気に走らせる** — judge ゲートを挟む意味が消え、judge 指摘で後から本文を書き換える羽目になる
- ❌ **Step 6 の skill-creator 実行テストに介入** — subagent 実行 / benchmark.json / viewer 等を本スキル側から触らない。skill-creator の judgment を尊重
- ❌ **Grade A を通す前に Step 6 へ進む** — 設計が固まる前に 1.5〜5 時間を使い、そのあとの本文改変で benchmark の前提が崩れる
- ❌ **実行テストのあとに本文を直して、judge を通さず完了させる** — 直した版は採点を受けていない。Step 8 からは必ず Step 3 へ戻る
- ❌ **「skill-judge の指摘は description 周りだけ」と決めつけ** — D4 の配点は 15/120 のみ。残り 105/120 は本文・章構成・scripts/references を見る次元
- ❌ **一括 Edit** — `replace_all` 等で複数指摘をまとめて反映しない。1 指摘 = 1 Edit (副作用追跡のため)
- ❌ **Grade A 達成後の勝手なループ継続** — Step 6 の実行テストへ進む
- ❌ **skill-creator を迂回して自前で SKILL.md を書く** — 重複実装 + skill-creator の進化に乗れない
- ❌ **このスキル自身の修正を、gate を通さずに使い始める** — 他の skill に課している検査を自分だけ免除することになる
- ❌ **Grade A に届かないまま黙って完了報告する** — 5 巡で届かなければ Step 11 でユーザーに知らせる。妥協は本人の判断であって、こちらが勝手に決めない
- ❌ **5 巡を過ぎて承認なしに巡を足し続ける** — 3 巡目以降は本文が伸びて密度が下がり、足した記述が新しい矛盾を作る。+1 ごとに承認を取る
- ❌ **回数や閾値を、根拠なしに書く / 別種の作業から流用する** — 数値の害は従ってみるまで見えないので、測った対象の種類とセットで書く

---

## References

- [skill-creator (Claude プラグイン) 公式](https://docs.claude.com/en/docs/claude-code/plugins) — 詳細は `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/install-skill-creator.md`
- [softaworks/agent-toolkit](https://github.com/softaworks/agent-toolkit) — skill-judge の本家。詳細は `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/install-skill-judge.md`
- [Agent Skills Specification](https://agentskills.io/specification) — skill-judge の rubric が依拠する仕様
- `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/grade-rubric.md` — skill-judge の 8 次元 / 120 点 / A-F の早見表 + 各 dim の本文改変要求度
- `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/references/iteration-evidence.md` — 巡数・閾値の実測記録。**上限や閾値を変えるときだけ読む。通常は読まない**
- `${CLAUDE_PLUGIN_ROOT}/skills/create-skill/scripts/check-deps.sh` — 依存検出スクリプト
