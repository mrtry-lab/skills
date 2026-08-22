#!/usr/bin/env node
/**
 * Mermaid 構文バリデーター (Claude Code hook 用)
 *
 * 2 つの入力形式を扱う:
 *   - Markdown (.md / .markdown / .mdx) — ```mermaid フェンスを抽出して 1 つずつ検証
 *   - 単体ファイル (.mmd / .mermaid)    — ファイル全体を 1 つの図として検証
 *
 * 使い方:
 *   node validate.mjs <file>          # 拡張子で自動判別
 *   node validate.mjs --mmd < in.mmd  # stdin を単体図として検証
 *   node validate.mjs --md  < in.md   # stdin を markdown として検証
 *
 * 終了コード:
 *   0: 全て有効 / Mermaid ブロックなし
 *   1: 1 つ以上のバリデーションエラー
 *   3: 実行環境の不備 (依存欠落など)。呼び出し側は検証スキップとして扱ってよい
 */

import { readFileSync } from "node:fs";
import path from "node:path";

const MARKDOWN_EXT = new Set([".md", ".markdown", ".mdx"]);
const MERMAID_EXT = new Set([".mmd", ".mermaid"]);

// --- 入力の解決 ---
const args = process.argv.slice(2);
let mode = null;
let file = null;
for (const a of args) {
  if (a === "--md") mode = "markdown";
  else if (a === "--mmd") mode = "mermaid";
  else if (!a.startsWith("-")) file = a;
}

if (!mode && file) {
  const ext = path.extname(file).toLowerCase();
  if (MARKDOWN_EXT.has(ext)) mode = "markdown";
  else if (MERMAID_EXT.has(ext)) mode = "mermaid";
  else process.exit(0); // 対象外の拡張子は何もしない
}
if (!mode) mode = "markdown";

let source;
try {
  source = file ? readFileSync(file, "utf-8") : readFileSync(0, "utf-8");
} catch (e) {
  console.error(`読み込めません: ${e.message}`);
  process.exit(3);
}

// --- 検証対象ブロックの切り出し ---
/** @returns {{content: string, line: number, label: string}[]} */
function collectBlocks(text, kind) {
  if (kind === "mermaid") {
    return text.trim() ? [{ content: text.trim(), line: 1, label: "ファイル全体" }] : [];
  }
  const blocks = [];
  // ```mermaid に続く情報文字列 (```mermaid title=... 等) も許容する
  const regex = /^([ \t]*)```mermaid[^\n]*\n([\s\S]*?)^\1```/gm;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const line = text.slice(0, match.index).split("\n").length;
    blocks.push({ content: match[2].trim(), line, label: `ブロック ${blocks.length + 1}` });
  }
  return blocks;
}

const blocks = collectBlocks(source, mode);
if (blocks.length === 0) process.exit(0);

// --- mermaid のロード (DOM が要るので jsdom を先に立てる) ---
let mermaid;
try {
  const { JSDOM } = await import("jsdom");
  const createDOMPurify = (await import("dompurify")).default;
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, writable: true });
  globalThis.DOMParser = dom.window.DOMParser;
  globalThis.SVGElement = dom.window.SVGElement || class SVGElement {};
  globalThis.DOMPurify = createDOMPurify(dom.window);
  mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false });
} catch (e) {
  console.error(`mermaid を読み込めません (検証スキップ): ${e.message}`);
  process.exit(3);
}

// --- 検証 ---
const rel = file ? path.relative(process.cwd(), file) : "";
const where = file ? (rel && !rel.startsWith("..") ? rel : file) : "(stdin)";
const failures = [];
for (const block of blocks) {
  try {
    await mermaid.parse(block.content);
  } catch (e) {
    const message = e.message || String(e);
    const hit = message.match(/(?:Parse|Syntax) error[\s\S]*?(?:\n\n|$)/);
    failures.push({ ...block, error: (hit ? hit[0] : message).trim() });
  }
}

if (failures.length === 0) process.exit(0);

console.error(`Mermaid 構文エラー: ${where}`);
for (const f of failures) {
  console.error(`\n[${f.label} / ${where}:${f.line}]`);
  console.error(f.error);
}
process.exit(1);
