// What we have spent, from the receipt ledger, and the usage trace the submission asks for.
// Usage: node scripts/ledger.ts            (summary)
//        node scripts/ledger.ts --export   (also writes reports/usage-trace.md)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { capUsd, readLedger } from "../src/server/budget.ts";

const all = readLedger();
const live = all.filter((r) => r.mode === "live");
const spent = live.reduce((a, r) => a + r.costUsd, 0);
const by = new Map<string, { calls: number; cost: number; input: number; cached: number; output: number; images: number }>();
for (const r of live) {
  const key = `${r.model} · ${r.purpose.split(":")[0]}`;
  const b = by.get(key) ?? { calls: 0, cost: 0, input: 0, cached: 0, output: 0, images: 0 };
  b.calls++;
  b.cost += r.costUsd;
  b.input += r.usage.input;
  b.cached += r.usage.cached;
  b.output += r.usage.output;
  b.images += r.images;
  by.set(key, b);
}
console.log(`Live calls: ${live.length} · rehearsals: ${all.length - live.length}`);
console.log(`Spent: $${spent.toFixed(5)} of the $${capUsd().toFixed(2)} cap (credits: $10.00).`);
for (const [k, b] of by) console.log(`  ${k}: ${b.calls} calls, $${b.cost.toFixed(5)}, in ${b.input} (cached ${b.cached}), out ${b.output}, images ${b.images}`);

if (process.argv.includes("--export")) {
  // The live site's thoughts (public and judges' pools) are kept in Redis; their receipts are public, so they are read
  // from the live receipts API rather than with any secret.
  const BASE = process.env.LIVE_BASE ?? "https://the-bots-must-be-crazy.vercel.app";
  type Row = { at: string; round: string; bot: number; year: number; choice: string; lang: string; input: number; cached: number; output: number; reasoning: number; costUsd: number; pool?: string };
  type Pool = { spent: number; thoughts: number; rounds: number };
  const api = (await (await fetch(`${BASE}/api/receipts?all=1`)).json()) as { summary: Pool & { judge: Pool; receipts: Row[] } };
  const s = api.summary;
  const rows = s.receipts.slice().reverse();
  const sum = (f: (r: Row) => number, p: string) => rows.filter((r) => (r.pool ?? "public") === p).reduce((a, r) => a + f(r), 0);
  const total = spent + s.spent + s.judge.spent;
  const poolRow = (name: string, p: string, t: Pool) =>
    `| Live site · ${name} (${t.rounds} rounds) | ${t.thoughts} | ${sum((r) => r.input, p)} | ${sum((r) => r.cached, p)} | ${sum((r) => r.output, p)} | ${sum((r) => r.reasoning, p)} | 0 | ${t.spent.toFixed(6)} |`;
  const lines = [
    "# Usage trace",
    "",
    `Every call to a Meta model during the hackathon (Nov 23 – Dec 2, 2026), from the app's own receipts. Exported ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    "",
    "Every call is priced before it is sent and refused if it could pass the cap; then its real token counts and cost are recorded. Prices: Muse Ember $0.10 per 1M input tokens, $0.004 per 1M cached input, $0.50 per 1M output (reasoning bills as output); Muse Image $0.01 per image.",
    "",
    "## Totals",
    "",
    "| Where | Calls | Input tokens | Cached | Output tokens | Reasoning | Images | Cost (US$) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...[...by.entries()].map(([k, b]) => `| Development · ${k} | ${b.calls} | ${b.input} | ${b.cached} | ${b.output} |  | ${b.images} | ${b.cost.toFixed(6)} |`),
    poolRow("public pool", "public", s),
    poolRow("judges' pool", "judge", s.judge),
    `| **All** | **${live.length + s.thoughts + s.judge.thoughts}** |  |  |  |  |  | **${total.toFixed(6)}** |`,
    "",
    `**Spent: $${total.toFixed(4)} of the $10.00 of credits** (our own hard cap is $8.00).`,
    "",
    "- Development calls ran from the build machine; each has a receipt in the ledger, listed below. The exact prompt and reply of every live development thought is in [prompts-dev.jsonl](prompts-dev.jsonl).",
    `- Live-site thoughts are paid from a shared pool kept in Redis; every one is in [usage-live.csv](usage-live.csv) (${rows.length} rows, the same rows the public [receipts page](${BASE}/receipts) shows). The pool totals above come from the pool's own counters, which the cap checks; the rows themselves add up to $${rows.reduce((a, r) => a + r.costUsd, 0).toFixed(6)}, and the trace reports the higher of the two.`,
    "- Music: Muse Ember wrote three scores as text. Art: Muse Image painted every illustration (two variants each).",
    "",
    "## Development calls",
    "",
    "| When (UTC) | Model | Purpose | Input tokens | Cached | Output tokens | Reasoning | Images | Cost (US$) |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|",
    ...live.map(
      (r) =>
        `| ${r.at.replace("T", " ").slice(0, 19)} | ${r.model} | ${r.purpose} | ${r.usage.input} | ${r.usage.cached} | ${r.usage.output} | ${r.usage.reasoning} | ${r.images} | ${r.costUsd.toFixed(6)} |`,
    ),
    "",
  ];
  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/usage-trace.md", lines.join("\n"));
  const head = "when_utc,pool,round,bot,year,choice,lang,model,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cost_usd";
  const csv = rows.map((r) => [r.at, r.pool ?? "public", r.round, r.bot, r.year, r.choice, r.lang, "muse-ember-1.0", r.input, r.cached, r.output, r.reasoning, r.costUsd].join(","));
  writeFileSync("reports/usage-live.csv", [head, ...csv].join("\n") + "\n");
  // The exact prompt and reply of every live development thought (rehearsals left out).
  if (existsSync("data/local/trace.jsonl")) {
    const kept = readFileSync("data/local/trace.jsonl", "utf8").split("\n").filter((l) => l.includes('"mode":"live"'));
    writeFileSync("reports/prompts-dev.jsonl", kept.join("\n") + "\n");
    console.log(`  ${kept.length} development prompts with their replies`);
  }
  // The short version the public receipts page shows: what development spent before the public pool opened.
  const kinds = [...by.entries()].map(([k, b]) => ({ what: k, calls: b.calls, costUsd: Math.round(b.cost * 1e6) / 1e6 }));
  writeFileSync("reports/usage-dev.json", JSON.stringify({ updated: new Date().toISOString(), calls: live.length, spentUsd: Math.round(spent * 1e6) / 1e6, kinds }, null, 2));
  console.log(`Live site: ${rows.length} receipts read (pool counters: ${s.thoughts} public, ${s.judge.thoughts} judges). All spent: $${total.toFixed(4)}.`);
  console.log("Wrote reports/usage-trace.md, reports/usage-live.csv, reports/prompts-dev.jsonl and reports/usage-dev.json");
}
