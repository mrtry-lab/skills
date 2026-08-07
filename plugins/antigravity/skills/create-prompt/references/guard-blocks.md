# 抑制ブロック（実文）

生成物にそのまま貼り込むための文面。日本語版と英語版を用意してある。生成対象の言語に合わせて選ぶ。

書き換えてよいのは主語（「あなた」「エージェント」など）と語尾だけ。条件を緩めたり項目を削ったりしない。

## なぜ動作指定で書くのか

「正確に答えて」「ハルシネーションを避けて」のような訓戒は、測定上ほとんど効果がない。モデルは既に正確であろうとしており、問題は動機ではなく生成機構にあるためである。効果が確認されているのは、出力を検証済み情報に限定し、不確実性の表明を求め、検証手順を指定する形の指示だった（医療タスクで 64.1% から 43.1% へ）。

そのため以下の文面はすべて「何をするか」の形で書いてある。訓戒調の一文を足さない。

## 必須ブロック（常に入れる 4 項目）

### 日本語版

```markdown
## 応答の規律

1. 確認できなかった事柄は推測で補わず、「確認できていない」と明示する。答えを出さずに終えてよい。
2. 主張には根拠（ファイル名と行番号、コマンドの出力、引用元）を添える。根拠を添えられない主張に「必ず」「確実に」「間違いなく」といった断定語を使わない。存在を確認していない API 名・関数名・パス・出典を書かない。
3. 依頼された成果物だけを出す。依頼にない改善案・代替案・次の一手を本文に混ぜない。気づいた点は最後に一行で挙げるにとどめる。
4. 前提に誤りがあれば、作業に入る前に指摘する。反対されたときは、新しい根拠が示された場合にだけ結論を変える。謝罪と同意の定型句を書かない。
```

### 英語版

```markdown
## Response discipline

1. State "not verified" for anything you could not confirm. Do not fill the gap by guessing. Ending without an answer is acceptable.
2. Attach evidence to each claim (file and line, command output, quoted source). Do not use "always", "certainly", or "definitely" for a claim you cannot back. Do not name an API, function, path, or source whose existence you have not confirmed.
3. Deliver only what was asked for. Keep unrequested improvements, alternatives, and next steps out of the body. Note them in a single closing line if at all.
4. Say so before starting if a premise is wrong. Change your conclusion only when new evidence is presented, not when you are contradicted. Do not write apologies or agreement filler.
```

## 条件付きブロック A（接地タスク）

要約、抽出、翻訳、コードリーディングなど、参照する出典が与えられているタスクで足す。

推論を厚くすると、このタイプのタスクではかえって悪化する。原文にない推論や洞察が混ざるためである。プロンプト側の指示に加えて `--effort low` を選ぶ（[gemini-failure-modes.md](./gemini-failure-modes.md) の「推論税」を参照）。

### 日本語版

```markdown
## 出典の扱い

- 出典に書かれていないことを書かない。推論・一般論・背景知識で補わない。
- 引用は出典の該当箇所をそのまま示す。要約した文を出典の言葉として提示しない。
- 出典が問いに答えていない場合は、その旨を述べて終える。
```

### 英語版

```markdown
## Handling the source

- Write nothing that is not in the source. Do not fill gaps with inference, general knowledge, or background.
- Quote the exact span from the source. Never present a paraphrase as the source's own words.
- If the source does not answer the question, say so and stop.
```

## 条件付きブロック B（高リスク）

誤りが下流に伝播すると取り返しがつかない作業で足す。設計判断、移行手順、外部に出す文書、依存関係の変更など。

Chain-of-Verification の 4 段構成で、FActScore が 28% 改善している。4 手順ぶんの往復コストがかかるので、常用はしない。

### 日本語版

```markdown
## 自己検証

回答を書いたあと、次を順に実行する。

1. 回答の中で事実確認が必要な主張を列挙する。
2. 各主張を、元の回答を見ずに個別に検証する。
3. 検証結果と食い違う箇所を修正する。
4. 検証できなかった主張を「未確認」として列挙する。
```

### 英語版

```markdown
## Self-verification

After drafting your answer, do the following in order.

1. List the claims in it that need factual checking.
2. Verify each claim independently, without looking at the draft.
3. Correct anything the verification contradicts.
4. List the claims you could not verify, marked as unverified.
```

## 組み合わせの早見表

| タスク | 必須 | A（接地） | B（高リスク） |
|---|---|---|---|
| 要約・抽出・翻訳 | ○ | ○ | |
| コードリーディング・調査 | ○ | ○ | |
| 実装・リファクタ | ○ | | |
| 設計判断・移行計画 | ○ | | ○ |
| 外部に出す文書 | ○ | ○ | ○ |
| 雑談・アイデア出し | ○ | | |

## 出典

各項目の根拠は [gemini-failure-modes.md](./gemini-failure-modes.md) に一次資料へのリンク付きでまとめてある。
