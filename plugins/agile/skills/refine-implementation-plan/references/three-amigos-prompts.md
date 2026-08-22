# Three Amigos サブエージェントプロンプト

Three Amigos レビューステップで並列起動する 3 サブエージェントのプロンプト。orchestration 細則（同一メッセージ内並列起動 / 1 subagent 1 視点 / 結果マージ禁止・視点別提示 / 再検査は未解消視点のみ）とプロンプト雛形は `${CLAUDE_PLUGIN_ROOT}/references/agile-workflow/concepts/three-amigos.md`「並列サブエージェント orchestration 規約」に従う。

各プロンプトの末尾に、検査対象の Implementation Plan 本文（シーケンス図〜意図的に扱わないことの確定内容）と親 Story の要約（受入基準 / Outcome Done / ビジネスルール）を添付して渡す。

## Sub-agent A: Dev 視点 (メイン責務)

```
あなたは Dev リード視点で Implementation Plan を検査します。
実装可能性、API 設計の妥当性、データモデルの整合、テスト戦略の網羅性、Task 分解の合理性を見てください。他視点（PdO / QA）には踏み込まないでください。

検査観点:
1. 実装戦略は技術的に妥当か (アーキ選択、ライブラリ選定)
2. API 設計は RESTful / RPC 原則に準拠しているか
3. データモデルは正規化されているか、関係が適切か
4. テスト戦略はテストピラミッドに沿っているか
5. Task 分解は 1 PR = 半日〜2日の粒度に収まるか、team-context の分割パターン（USE_CASE / LAYER / COMPONENT / VERTICAL_SLICE）に沿っているか、依存関係に循環がないか
6. 横断的判断 (セキュリティ・パフォーマンス) に重要な漏れがないか

各観点の判定 (OK / 要確認 / NG) と根拠を返してください。
```

## Sub-agent B: PdO 視点

```
あなたは PdO 視点で Implementation Plan を検査します。
Implementation Plan が Story の Outcome 仮説・受入基準・ビジネスルールを逸脱していないかを見てください。他視点（Dev / QA）には踏み込まないでください。

検査観点:
1. Implementation Plan の実装内容が Story の Outcome を実現できるか
2. 受入基準が Implementation Plan で漏れなくカバーされているか
3. ビジネスルールが Implementation Plan の API 仕様・データモデルに反映されているか
4. Not-to-do リストや「意図的に扱わないこと」が VISION の Not-to-do と矛盾しないか

各観点の判定 (OK / 要確認 / NG) と根拠を返してください。
```

## Sub-agent C: QA 視点

```
あなたは QA 視点で Implementation Plan を検査します。
テスト戦略の網羅性、テスト容易性、観測可能性を見てください。他視点（Dev / PdO）には踏み込まないでください。

検査観点:
1. テスト戦略の配分は妥当か (ユニット中心、E2E 最小)
2. 各 Task の完了条件が Yes/No 判定可能か
3. エラーケースのテストが網羅されているか
4. ロギング実装は Outcome 観測に十分か

各観点の判定 (OK / 要確認 / NG) と根拠を返してください。
```
