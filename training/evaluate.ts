/** Scores the shipped classifier (word model plus rule checks) on held-out messages. node training/evaluate.ts <data-dir> */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Classifier, SPAM_AT, type ModelFile } from "../src/engine/classify.ts";
import { MODERN } from "../src/engine/modern.fixtures.ts";

const model: ModelFile = JSON.parse(readFileSync(new URL("../src/engine/model.json", import.meta.url), "utf8"));
const c = new Classifier(model);
const docs: { text: string; spam: boolean; src: number; split: string }[] = JSON.parse(readFileSync(join(process.argv[2], "heldout.json"), "utf8"));

function measure(rows: { p: number; spam: boolean }[], at = SPAM_AT) {
  const n = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const r of rows) n[r.p >= at ? (r.spam ? "tp" : "fp") : r.spam ? "fn" : "tn"]++;
  return { messages: rows.length, accuracy: (n.tp + n.tn) / rows.length, caught: n.tp / (n.tp + n.fn), falseAlarms: n.fp / (n.fp + n.tn), ...n };
}
const scored = docs.map((d) => ({ ...d, p: c.classify({ text: d.text }).probability }));
for (const split of ["val", "test"]) {
  const rows = scored.filter((d) => d.split === split);
  console.log(split);
  for (const at of [0.4, 0.5, 0.7, 0.8, 0.9]) console.log(" @", at, JSON.stringify(measure(rows, at)));
  ["sms", "enron", "spamassassin"].forEach((s, i) => console.log(" ", s, JSON.stringify(measure(rows.filter((r) => r.src === i)))));
}
const test = measure(scored.filter((d) => d.split === "test"));
const { messages, accuracy, caught, falseAlarms } = test;
writeFileSync(new URL("../src/engine/metrics.json", import.meta.url), JSON.stringify({ messages, accuracy, caught, falseAlarms, trainedOn: +process.argv[3] || undefined, vocabulary: c.size }, null, 2) + "\n");
for (const [spam, text] of MODERN) {
  const r = c.classify({ text });
  const ok = spam ? r.verdict !== "clean" : r.verdict === "clean";
  console.log(ok ? "ok  " : "MISS", spam ? "spam" : "ham ", r.verdict.padEnd(6), r.probability.toFixed(3), r.words.toFixed(1).padStart(5), r.signals.map((s) => s.id).join("+"), "|", text.slice(0, 60));
}
