---
name: skill
description: "Agent Skill を新規作成する全プロセスを統括する統合ワークフロー。skill-creator プラグイン (Claude 公式) で SKILL.md draft を生成し、skill-judge (softaworks/agent-toolkit) で 2 回の品質ゲート (早期 = Critical Issues 0 件まで致命傷潰し / 最終 = Grade A 108+/120 判定) を挟み込み、その間に skill-creator 本来の挙動評価ループ (with-skill subagent 並列実行 + assertion benchmark + eval-viewer + user review + iterate) を完走させる sandwich 構造。skill-creator 単体だと設計品質を rubric で測れず、skill-judge 単体だと挙動評価できないため、必ず両者を組み合わせる。Use when ユーザーが新しい Agent Skill / SKILL.md を作ろうとしているとき、既存 skill を Grade A まで品質改善したいとき、skill-judge スコアを目標値で管理したいとき、挙動と設計の両軸で再現性ある品質を担保したいとき、後で他人に渡す前提の skill を作るとき。skill 作成依頼が来たら、たとえユーザーが「skill-creator を使って」「skill-judge にかけて」などと個別ツール名を出していなくても、本スキルを起動して sandwich プロセスに乗せる方が品質が安定する。モデル別に書き分ける箇所がある skill や、Gemini (agy) / GPT (codex exec) へ移譲する箇所がある skill にも対応する。Triggers: スキル作成, skill作成, 新規スキル, スキル開発, create skill, build skill, new skill, スキル品質向上, スキルブラッシュアップ, skill 改善, skill-judge Grade A, スキルジャッジ通すまで, skill 反復改善, skill iteration, SKILL.md 作成, モデル別に最適化した skill, Gemini に移譲する skill, codex に移譲する skill."
---

# Create Skill (skill-creator × skill-judge sandwich)

> 🗣️ **ユーザーへの質問**: 有限選択は `AskUserQuestion` (2-4 個、推奨は先頭に `(Recommended)`)。skill のミッション / description 本文など、自由記述で書いてもらう箇所はテキスト対話。
> 📋 **進捗管理**: ループ回数が動的なので、各 Step を `TaskCreate` で起こし、「早期ゲート iter #N」「挙動評価 iter #N」「最終ゲート iter #N」を別タスクで管理する。中断時の再開ポイントが見える。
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
[skill-judge: 早期ゲート]  ← Critical Issues が消えるまで (致命傷潰し、Grade 未満でも OK)
       ↓
[skill-creator: 挙動評価ループ]  ← test prompts + benchmark + viewer + user review + iterate
       ↓
[skill-judge: 最終ゲート]  ← Grade A まで反復
       ↓
[skill-creator: description optimization (任意)]
```

これで skill-judge の本文改変要求 (D1/D2/D5/D6/D8 など、本文を書き換えろという指摘) を **早期ゲートで先に潰す** ことで、skill-creator の挙動評価結果を覆す手戻りを最小化する。

## 想定される失敗パターン (実体験ベース)

このワークフローを作る過程で実際に踏んだ / 想定された失敗:

1. **「skill-judge は description だけ見ている」と決めつけて後回し** — 実際は 120 点中 D4 (description) は 15 点しかなく、87.5% は本文 / 章構成 / scripts / references の書き換えを要求する。これに気付かず skill-creator の挙動評価を完走させると、skill-judge から「D5: scripts/ にこれを切り出せ」「D6: ここは AskUserQuestion ではなく自由記述」などの指摘が出て、benchmark.json の前提が崩れて再評価必須になる。**早期ゲートを置く根拠そのもの**

2. **skill-creator を「draft 用」と「挙動評価用」で 2 回呼ぶ必要に気付かない** — skill-creator の SKILL.md は一気通貫で test cases まで実行する設計なので、Step 2 で「draft だけほしい、test 実行は止めて」と明示しないと、まだ judge を通していない初版に対して挙動評価が始まってしまう

3. **Step 9 で本文改変を反映したのに Step 6 を巻き戻さず Step 7 直行** — 本文や同梱ファイルが変わると skill-creator が観測した挙動の前提が崩れる。Grade A が出ても「動くかわからない skill」が完成する

4. **skill-judge を 1 回しか通さず安心する** — 早期ゲートだけで Step 6 に進むと、挙動評価ループでの本文改変 (user feedback による improve) が judge 設計レビューを経ていない状態で固まる。最終ゲートが必須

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
  S3["3. skill-judge: 早期ゲート"]
  S3D{"Critical Issues<br/>0 件?"}
  S4["4. 早期指摘の取捨選択"]
  S5["5. 早期修正反映"]
  S6["6. skill-creator: 挙動評価ループ<br/>(test prompts + benchmark + viewer + iter)"]
  S7["7. skill-judge: 最終ゲート"]
  S7D{"Grade A?"}
  S8["8. 最終指摘の取捨選択"]
  S9["9. 修正反映"]
  S9D{"本文改変?"}
  S10["10. (任意) description<br/>optimization"]
  S11["11. 完了レポート"]
  S12["12. 上限到達: ユーザー判断"]

  S0 --> S1 --> S1H --> S2 --> S3 --> S3D
  S3D -- "No / early iter < 2" --> S4 --> S5 --> S3
  S3D -- "Yes / early iter == 2" --> S6 --> S7 --> S7D
  S7D -- "Yes" --> S10 --> S11
  S7D -- "No / iter < 2" --> S8 --> S9 --> S9D
  S7D -- "No / iter == 2" --> S12
  S9D -- "あり (D1/D2/D5/D6/D8)" --> S6
  S9D -- "なし (D4 のみ等)" --> S7
  S12 -- "もう1巡 (削る方向にだけ)" --> S8
  S12 -- "妥協終了" --> S10
  S12 -- "別アプローチ" --> S1
  S12 -- "中断" --> S11
```

---

## Step 0: Preflight — 依存検出

skill-creator (Claude プラグイン) と skill-judge (softaworks 製 skill) の両方を確認。

```bash
bash "${CLAUDE_PLUGIN_ROOT}/skills/skill/scripts/check-deps.sh"
```

- skill-judge: スクリプトが file 存在で自動判定
- skill-creator: シェルから検出不可なので、Skill tool 一覧 (system reminder) で `skill-creator:skill-creator` を目視確認 → OK なら `--no-creator` を渡して再実行

不足時は `AskUserQuestion` で「自動 install / 手元で install / 中断」を選ばせる。詳細手順:
- `references/install-skill-creator.md`
- `references/install-skill-judge.md`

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

これは skill-creator の workflow の Step 1-3 (Capture Intent / Interview / Write SKILL.md) までに相当。draft が出来たら次の早期ゲートへ。

**承認ゲート**: 新規ファイル作成なので、skill-creator が `ExitPlanMode` で計画提示してきたらユーザー承認を取る。

---

## Step 3: skill-judge — 早期ゲート

`Skill` ツールで `skill-judge` を呼び、Step 2 の draft を評価。

このゲートの **目的は Grade A ではなく、Critical Issues を 0 にすること**。理由は、skill-judge の指摘の 87.5% (D4 除く全 dimension) が本文・章構成・scripts/references の書き換えを要求するため、これを後回しにすると skill-creator の挙動評価結果を覆してしまうから。

抽出する項目:
- `Critical Issues` (must-fix リスト) — **このゲートでの主役**
- `Top 3 Improvements` — 参考、必須ではない
- 各 Dimension の点数 — D1/D2/D5/D6/D8 が極端に低い (40% 未満) なら警告

詳細 rubric は `references/grade-rubric.md` 参照。

### 出口条件
- Critical Issues が 0 件 → Step 6 へ進む
- 残っている → Step 4 へ (ただし早期ゲートは最大 2 iteration まで、それで潰せなければ Step 6 に進んでユーザーに通知)

---

## Step 4: 早期指摘の取捨選択

`AskUserQuestion` (`multiSelect: true`) で Critical Issues を提示し、どれを反映するか選ばせる。

選択肢の組み立て方:
- Critical Issues を 1 件 = 1 選択肢として最大 4 件
- 5 件以上なら、本文改変が大きいもの順に上位 4 件を提示 (残りは「次 iteration の候補」としてテキストで列挙)
- 常に「全部スキップ (手動で対応する)」を選択肢に含める

選択結果を構造化:
```
- 指摘 ID: <judge レポート上の番号>
- 修正方針: <1-2 文>
- 影響範囲: <SKILL.md のセクション / 同梱ファイル>
```

---

## Step 5: 早期修正反映

選ばれた指摘を 1 件 = 1 Edit で反映する (一括置換禁止、副作用混入を防ぐため)。

判断:
- 軽微な書き換え (節の追加 / 表現修正) → そのまま Edit
- 章構成変更 / 新規同梱ファイル追加 → `ExitPlanMode` で計画提示 → 承認 → Edit

反映後、早期ゲート iteration をインクリメントして Step 3 へ戻る。

---

## Step 6: skill-creator — 挙動評価ループ

`Skill` ツールで `skill-creator:skill-creator` を **再度** 呼ぶ。今度は test 実行 + iteration を回してもらう。

skill-creator に渡す指示の骨子:
```
SKILL.md の draft は <絶対パス> に完成済み。skill-judge による早期設計レビューも反映済み。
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

これは skill-creator の workflow の Step 4-6 (Test Cases / Run / Improve) に相当。description optimization はまだ実行しない (Step 10 で扱う)。

**注意**: skill-creator の挙動評価ループ自体は本スキルから干渉しない (skill-creator の judgment を尊重)。本スキルが介入するのは「完了報告を受けたら次の Step 7 に進む」だけ。

### 移譲先がある skill の追加検証

Step 1 で Gemini / GPT への移譲があると答えた場合、skill-creator の評価は Claude 上の挙動しか見ていない。移譲部分は別途確認する。

```bash
agy --print --effort medium "<skill が渡す想定のプロンプト>"
codex exec --sandbox read-only "<skill が渡す想定のプロンプト>"
```

確認する項目:

- 移譲先が認証済みで実際に応答するか (`codex` は trusted directory 外だと `--skip-git-repo-check` が要る)
- **必要な文脈がプロンプト文字列に全部入っているか**。移譲先には会話履歴が無いので、Claude 側で自明だった前提が落ちる
- 出力形式が呼び出し元でパースできるか (`agy` は `--output-format json` / `--json-schema` が使える)
- モデル別の書き分けが効いているか。とくに **Gemini は既定が簡潔なので詳しい出力が要るなら明示的に要求する**、**GPT には JSON 形式の出力指定を避ける** (成績が落ちる)

詳細は `${CLAUDE_PLUGIN_ROOT}/references/model-optimization.md` の「移譲時のプロンプトの書き分け」。

### コスト目安

skill-creator の挙動評価ループは時間がかかる。事前にユーザーに伝えてから着手すること:

| 内訳 | 目安 |
|---|---|
| evals/evals.json 作成 | 5-10 分 |
| with-skill + baseline subagent 並列実行 (3 prompts × 2) | 5-15 分 (tokens / complexity に依存) |
| assertion ドラフト + grader | 5-10 分 |
| viewer 起動 + user review | **ユーザー時間 10-30 分** (test cases を読む時間) |
| improve + 次 iteration | 5-15 分 |
| **1 iteration 計** | **30-60 分** |
| **典型完走 (3-5 iter)** | **1.5-5 時間** |

Step 9 で「本文改変あり → Step 6 巻き戻し」が必要になると、これがもう一度走る。**だから Step 3 の早期ゲートで Critical Issues を 0 にしてから Step 6 に入るのが重要**。

---

## Step 7: skill-judge — 最終ゲート

`Skill` ツールで `skill-judge` を呼び、skill-creator が完了報告した SKILL.md を評価。

抽出項目:
- Total Score (X/120)
- Grade (A-F)
- Dimension scores
- Critical Issues
- Top 3 Improvements
- Detailed Analysis (80% 未満の dim)

### 判定 (Step 7-D)

| 条件 | 次 |
|---|---|
| Grade A (108+/120) | Step 10 (description optimization) へ |
| Grade < A かつ 最終ゲート iter < 2 | Step 8 |
| Grade < A かつ iter == 2 | Step 12 (ユーザー判断) |

### 上限が 2 巡である理由 (実測)

deep-interrogation を作った際、最終ゲートを 4 巡回した結果がこれである。

| 巡 | codex (Luna) | Claude subagent | 見つかったものの性質 |
|---|---|---|---|
| 1 → 2 | 104 → **110** | 105 → 105 | 章構成・ゲート設計・スクリプト不在。**構造的** |
| 2 → 3 | 110 → 104 | 105 → 103 | 継ぎ目の不整合 |
| 3 → 4 | 104 → 103 | 103 → 102 | 引用符の打ち方で挙動が変わる水準 |

**直しているのに点が下がる。** 機構は 2 つある。第一に、指摘に応えるたびに本文が伸びる (165 → 346 行、2.1 倍)。D1 は密度、D5 は常駐サイズ、D7 は分量規律を見るので、**指摘を潰すと別の次元が下がる**。第二に、**足した記述が既存の記述と衝突して新しい欠陥を生む**。4 巡目に見つかった「採点者への指示が矛盾している」は、3 巡目の修正が作った欠陥だった。

判定者どうしの差 (102〜110) が巡ごとの変化幅と同じなので、3 巡目以降の数字は雑音に埋もれる。

**この上限は skill-judge のような「規則の文書」を採点する場合の話である。** 対象が主張のツリーなら話が違う (直し方が枝の作り直しなので本文が伸びず、巡ごとに違う階層の欠陥が出る)。上限を他の作業へ持ち出さない。

---

## Step 8: 最終指摘の取捨選択

Step 4 と同じ要領で `AskUserQuestion` (`multiSelect`)。ただし今回は **Critical Issues + Top 3 Improvements** の両方を候補に入れる (Grade A まで詰める段階なので)。

最大 4 件まで、`(Recommended)` を最も score 押し上げ効果が高いものに付ける。

### 修正ラウンドの規律

上限 2 のもとでは、**この Step は既定で 1 回しか通らない** (judge 1 回目 → Step 8 → judge 2 回目 → Grade A なら Step 10、そうでなければ Step 12)。だからここは構造的な指摘を遠慮なく潰す場である。

**規律が要るのは、Step 12 で `+1` を承認されたときの追加ラウンドである。** そこでは応答を変える。

- **成果物を誤りにする指摘だけ直す。** 「改善の余地がある」型の指摘は直さない
- 直し方は **まず削除か言い換えを試す**。新しい節を足すのは最後の手段
- 直さないと決めたものは「既知の限界」として 1 行書いて閉じる
- **通しで 3 割以上長くなっていたら**(暫定の閾値。未測定)**、その 1 巡は足すのではなく削ることに使う**

止める基準は **「誤りが残っているか」であって「指摘が尽きたか」ではない**。敵対的に読めば何かは必ず見つかるので、後者では終わらない。

なお本文では「巡」と `iter` を同義で使う。`iter` は skill-judge を 1 回走らせて修正を 1 回反映するまでを 1 とする。

---

## Step 9: 修正反映 — 本文改変判定が重要

選ばれた指摘を 1 件ずつ Edit。**反映後の遷移先は、本文改変が含まれるかで分岐する**:

| 指摘の種類 | 影響 dim | 反映後の遷移先 |
|---|---|---|
| frontmatter description のみ書き換え | D4 | Step 7 (judge 再評価のみ) |
| 章構成 / 本文の追記・書き換え | D1/D2/D3/D5/D6/D7/D8 | **Step 6 (skill-creator 挙動評価ループ巻き戻し)** |
| scripts/references の追加・改変 | D5 | **Step 6 (巻き戻し)** |

判定ロジック:
- 指摘 1 件でも本文改変系が含まれる → Step 6 に戻る
- すべて description だけの書き換え → Step 7 に直行

**理由**: 本文や同梱ファイルが変わると skill-creator の挙動評価の前提が崩れる。新しい benchmark.json を取らないと挙動を保証できない。

`AskUserQuestion` で「巻き戻す? それともユーザー判断で skip?」を必ず確認する (skill-creator の再実行はコストが高いため)。

### 巻き戻し前のチェックリスト

Step 6 への巻き戻しは 30-60 分/iter × 数 iter のコストがかかる。実行前に以下を確認:

- [ ] **本当に本文改変が必要か?** description だけの書き換えで指摘の意図を満たせないか再検討する (例: 「本文に NEVER 節追加」より「description に NOT to use を盛る」で済まないか)
- [ ] **修正が test prompts の出力を変えるか?** 変えないなら巻き戻し不要 (例: typo 修正、章タイトル変更のみ)
- [ ] **修正が同梱 scripts の挙動を変えるか?** 変えないなら巻き戻し不要 (例: scripts のコメント追記)
- [ ] **既存の evals/evals.json で本当に検証できる範囲か?** 変更が大きすぎて test cases そのものを増やす必要があるなら、Step 6 ではなく Step 1 まで戻して方針再検討

これらをチェックして「巻き戻し不要 / Step 7 直行で OK」と判断したら、その判断理由をユーザーに提示してから進む。

---

## Step 10: (任意) description optimization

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

## Step 11: 完了レポート

```markdown
# Skill 作成完了: <skill 名>

- 最終 Grade: A (X/120, Y%)
- 早期ゲート iteration: N1 回
- 挙動評価 iteration: N2 回 (skill-creator 内部)
- 最終ゲート iteration: N3 回
- description optimization: 実施 / skip

## 生成物
- SKILL.md (絶対パス)
- 同梱ファイル一覧
- evals/evals.json + workspace 配下の benchmark/feedback

## Dimension 推移 (初版 → 早期ゲート後 → 最終)
(D1-D8 の点数表)

## 主な改善履歴
1. 早期ゲートで反映: <要約>
2. 挙動評価で反映 (user feedback): <要約>
3. 最終ゲートで反映: <要約>

## 次のアクション
- git にコミット
- (該当すれば) 利用者リポジトリにインストール
```

---

## Step 12: 上限到達 — ユーザー判断

最終ゲート iter == 2 かつ Grade < A の場合。`AskUserQuestion`:

| 選択肢 | 帰着 |
|---|---|
| (Recommended) この grade で妥協終了 | Step 10 (description optimization) へ |
| もう 1 巡だけ試す | iter 上限を +1 して Step 8 へ。**+1 まで。それ以上は勧めない** |
| 別アプローチ (方針見直し) | Step 1 へ巻き戻し |
| 中断 | 現状の SKILL.md を残してセッション終了 |

「もう 1 巡」を選ばれた場合、その前に「効いた / 効かなかった指摘パターン」を要約してから次のループに入る (同じ指摘の往復防止)。**その 1 巡は削る方向にだけ使う。**

### iter カウンタの管理規約

本スキル内で **3 種類の iter カウンタ** を区別して管理する。`TaskCreate` のタスク命名で識別:

| カウンタ | 上限 | 管理タスク名 | リセット契機 |
|---|---|---|---|
| 早期ゲート iter | 2 | `早期ゲート iter #N` | Step 6 進入時にリセット |
| 挙動評価 iter (skill-creator 内部) | skill-creator 任せ (通常 3-5) | `挙動評価 iter #N` (報告ベース) | Step 6 完了時に確定 |
| 最終ゲート iter | **2** (Step 12 で +1 のみ可) | `最終ゲート iter #N` | Step 6 巻き戻し時もリセットしない (累積) |

Step 12 で「+1」を選ばれたら、TaskList 上に `最終ゲート iter #3` のタスクを生やし、内部カウンタの上限値だけを上書きする (既存タスクは残す、何が起きたか可視化のため)。

---

## このスキル自身を直したとき (自己適用)

**このファイルを直したら、直した版を自分で通してから使う。**

かけるのは **早期ゲート相当の 1 段だけ** で、Step 6 の挙動評価と Step 7 の最終ゲートは通さない。理由は下記 2 のとおり、このスキルの挙動評価は専用の eval では作れないためである。**免除していることを承知のうえで免除している**、と読めるようにここに書いておく。

1. **skill-judge をかけ、Critical Issues を 0 にする。** Grade は問わない。**上限は Step 3 と同じ 2 iteration**。2 巡で 0 にならなければ、残りを既知の限界として書いて先へ進む (自分にだけ上限を外さない)
2. **次に実際にこのスキルを使ったセッションが、挙動評価そのものになる**。専用の eval は作らない。作っても、指示に従った結果は実際に従ってみないと出ないため
3. 使い終わったら、**そのセッションで自分の指示が害を出さなかったかを振り返る**。とくに下記

### 数値の指示は、従ってみるまで害が見えない

このスキルは回数・上限・閾値を指示する (最終ゲート 2 巡、早期ゲート 2 巡、Grade A 108+)。**これらの妥当性は、従ったセッションの中でしか観測できない。** 文書を読んでいるだけでは分からない。

実例。最終ゲートの上限はもともと 5 巡で、Step 12 には「もう 5 回試す」という選択肢まであった。deep-interrogation を作る際にその指示どおり 4 巡回したところ、**直すたびに本文が伸び (165 → 346 行、2.1 倍)、点は上がらなかった** (codex 104→110→104→103、Claude subagent 105→105→103→102)。上限を 2 巡に改めたのはこの観測による。**5 という数字は、5 巡回してみるまで害を出さなかった。**

数字の読み方に注意する。**4 巡通した正味はほぼ横ばい (〜3 点減) であって、暴落ではない。** 上限 2 を支えている主な根拠は点数ではなく、**見つかったものの性質が巡ごとに軽くなること** (構造的 → 継ぎ目の不整合 → 引用符の打ち方) と、**本文が 2.1 倍に伸びたこと** である。判定者どうしの差 (102〜110) が巡ごとの変化幅と同じなので、点数だけでは何も言えない。

だから、このスキルを使ったあとは次を確認する。

- 指示した回数を実際に回して、**後半の巡が価値を出していたか**
- 成果物が **どれだけ長くなったか**。3 割を超えていたら、その回数指示は多すぎる
- 指示に従った結果として **新しく作られた欠陥** がなかったか (前の巡の修正が次の巡の指摘を生んでいないか)

観測した内容は、数値の隣に実測として書き残す。**根拠のない数字を残さない。**

### 一般化を適用先ごとに切る

ある作業で測った回数を、別の作業へそのまま持ち出さない。

観測は 2 件ある。**規則の文書を採点する場合** (このスキルの最終ゲート、上表) は逓減した。**主張のツリーを採点する場合** —— deep-interrogation が自分の生成物を採点させた 3 ケース —— は逓減しなかった。3 ケースの巡数は 1 / 1 / 3 で、3 巡回した回は **1 巡目=構造の欠陥、2 巡目=材料の手落ち、3 巡目=全枝が乗っていた未確認の前提** と、巡ごとに違う階層の欠陥が出ている。**3 巡目が最も重い指摘だった。**

いずれも n が小さく、**「逓減する/しない」を一般則として主張できる量ではない**。言えるのは、直し方が「文章を足す」になる対象では伸びが効いて逓減しやすい、という機構だけである。数値を書くときは **どの種類の対象で何件測ったか** を添える。

### 数値の出所

| 数値 | 裏づけ |
|---|---|
| 最終ゲート 2 巡 | 実測 (Step 7 の 4 巡表、判定者 2 系統) |
| 早期ゲート 2 iteration | **暫定 (未測定)** |
| 「3 割以上長くなったら」 | **暫定 (未測定)**。実測事例は 2.1 倍 = 110% 増で、30% とは無関係 |
| 「D1/D2/D5/D6/D8 が 40% 未満なら警告」 | **暫定 (未測定)** |
| Step 6 のコスト目安 (30-60 分/iter 等) | **暫定**。1 回の実施から起こした概算 |
| Grade A = 108+/120、D4 = 15/120 | skill-judge 由来 (rubric の定義) |

---

## 決定境界 (人間承認が必要なゲート)

| ゲート | 何を承認 | ツール |
|---|---|---|
| Step 0 | 不足依存の自動 install | `AskUserQuestion` |
| Step 2 | 新規ファイル作成計画 | skill-creator 内部の `ExitPlanMode` または本スキル側の確認 |
| Step 4 / 8 | 反映する指摘の選定 | `AskUserQuestion` (multiSelect) |
| Step 5 / 9 (大規模時) | 章構成変更 / 同梱ファイル追加 | `ExitPlanMode` |
| Step 9 | 本文改変系の指摘を反映する=Step 6 に巻き戻す決定 | `AskUserQuestion` (再実行コスト確認) |
| Step 10 | description optimization の実行可否 | `AskUserQuestion` |
| Step 12 | ループ上限到達後の方針 | `AskUserQuestion` |

---

## NEVER アンチパターン

- ❌ **Step 0 をスキップ** — 依存欠落のまま Step 2 以降に進むと黙って失敗する
- ❌ **Step 2 で skill-creator に test 実行まで一気に走らせる** — 早期ゲートを挟む意味が消え、judge 指摘で後から本文を書き換える羽目になる
- ❌ **Step 6 の skill-creator 挙動評価に介入** — subagent 実行 / benchmark.json / viewer 等を本スキル側から触らない。skill-creator の judgment を尊重
- ❌ **Step 9 で本文改変したのに Step 7 直行** — 挙動評価の前提が崩れる。「巻き戻し前チェックリスト」を必ず通る
- ❌ **「skill-judge の指摘は description 周りだけ」と決めつけ** — D4 (description) は 15/120 = 12.5% のみ。残り 87.5% は本文改変要求
- ❌ **一括 Edit** — `replace_all` 等で複数指摘をまとめて反映しない。1 指摘 = 1 Edit (副作用追跡のため)
- ❌ **Grade A 達成後の勝手なループ継続** — Step 10/11 へ進んで完了させる
- ❌ **skill-creator を迂回して自前で SKILL.md を書く** — 重複実装 + skill-creator の進化に乗れない
- ❌ **このスキル自身の修正を、gate を通さずに使い始める** — 他の skill に課している検査を自分だけ免除することになる
- ❌ **Grade が上がらないからと巡を足し続ける** — 3 巡目以降は本文が伸びて密度が下がり、足した記述が新しい矛盾を作る。実測で点が下がっている
- ❌ **回数や閾値を、根拠なしに書く / 別種の作業から流用する** — 数値の害は従ってみるまで見えないので、測った対象の種類とセットで書く

---

## References

- [skill-creator (Claude プラグイン) 公式](https://docs.claude.com/en/docs/claude-code/plugins) — 詳細は `references/install-skill-creator.md`
- [softaworks/agent-toolkit](https://github.com/softaworks/agent-toolkit) — skill-judge の本家。詳細は `references/install-skill-judge.md`
- [Agent Skills Specification](https://agentskills.io/specification) — skill-judge の rubric が依拠する仕様
- `references/grade-rubric.md` — skill-judge の 8 次元 / 120 点 / A-F の早見表 + 各 dim の本文改変要求度
- `scripts/check-deps.sh` — 依存検出スクリプト
