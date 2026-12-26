/**
 * Trains the word model shipped in src/engine/model.json.
 *
 *   node training/train.ts <data-dir>
 *
 * See training/README.md for where the three datasets come from.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { features } from "../src/engine/tokenize.ts";
import { parseMail } from "../src/engine/mail.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: node training/train.ts <data-dir>");

export interface Doc { text: string; spam: boolean; src: number; split: "train" | "val" | "test" }

function readCsv(s: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// The Enron corpus ships pre-split ("$ 5 , 000", "don ' t"). Put it back together.
const reglue = (s: string) =>
  s.replace(/(\w) ' (s|t|re|ve|ll|d|m)\b/g, "$1'$2")
    .replace(/([$£€]) (?=\d)/g, "$1")
    .replace(/(\d) ([,.:]) (?=\d)/g, "$1$2")
    .replace(/(\d) %/g, "$1%")
    .replace(/https? : \/ \/ \S+(?: [./?=&-] \S+)*/g, "http://link.example/x")
    .replace(/\bwww \. \S+(?: [./] \S+)*/g, "www.link.example")
    .replace(/(\S+) @ (\S+) \. (com|net|org|edu)\b/g, "$1@$2.$3")
    .replace(/ ([,.!?;:])/g, "$1")
    .replace(/! (?=!)/g, "!");

function load(): Doc[] {
  const raw: { text: string; spam: boolean; src: number }[] = [];
  for (const line of readFileSync(join(dir, "sms.tsv"), "utf8").split("\n")) {
    const [label, text] = line.split("\t");
    if (text) raw.push({ text, spam: label === "spam", src: 0 });
  }
  for (const r of readCsv(readFileSync(join(dir, "enron/enron_spam_data.csv"), "utf8")).slice(1))
    if (r[3]) raw.push({ text: reglue(`${r[1]}\n${r[2]}`), spam: r[3] === "spam", src: 1 });
  const sa = join(dir, "sa/package/data");
  for (const folder of ["easy-ham-1", "easy-ham-2", "hard-ham-1", "spam-1", "spam-2"])
    for (const f of readdirSync(join(sa, folder))) {
      const m = parseMail(readFileSync(join(sa, folder, f), "latin1"));
      if (m.subject || m.text) raw.push({ text: `${m.subject}\n${m.text}`, spam: folder.startsWith("spam"), src: 2 });
    }
  // Bulk mail repeats. Keep one of each so no message sits on both sides of the split.
  const seen = new Set<string>();
  const docs: Doc[] = [];
  for (const d of raw) {
    const print = d.text.toLowerCase().replace(/[^a-z]/g, "").slice(0, 160);
    if (print.length < 8 || seen.has(print)) continue;
    seen.add(print);
    const n = createHash("sha1").update(print).digest()[0] % 10;
    docs.push({ ...d, split: n === 0 ? "test" : n === 1 ? "val" : "train" });
  }
  return docs;
}

const docs = load();
const train = docs.filter((d) => d.split === "train");
const feats = new Map(docs.map((d) => [d, [...features(d.text).keys()]]));

// A feature has to appear in at least two of the three corpora. That drops
// Enron staff names, mailing-list footers and other things true of one source only.
const df = new Map<string, number[]>();
for (const d of train) for (const f of feats.get(d)!) {
  let c = df.get(f);
  if (!c) df.set(f, (c = [0, 0, 0]));
  c[d.src]++;
}
const BLOCK = /enron|spamassassin|url #link|date #phone|\b(?:vince|jim|carlos|dave|kate|michelle|daren|kaminski|louise|rcs|gpg|eb|adr)\b|\b(?:ect|hou|razor|linux|perl|exmh|zdnet|cnet|houston|texas)\b/;
let vocab = [...df]
  .filter(([k, c]) => c[0] + c[1] + c[2] >= 12 && c.filter((n) => n >= 2).length >= 2 && !BLOCK.test(k))
  .map(([k]) => k);

const SCALE = 8;
function fit(vocab: string[], epochs = 14, l2 = 2e-6) {
  const id = new Map(vocab.map((v, i) => [v, i]));
  const w = new Float64Array(vocab.length), g2 = new Float64Array(vocab.length).fill(1e-6);
  let b = 0, bg = 1e-6, seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const X = train.map((d) => Int32Array.from(feats.get(d)!.flatMap((f) => id.get(f) ?? [])));
  // Every (source, class) pair counts, but small corpora are not allowed to dominate.
  const size = new Map<string, number>();
  for (const d of train) size.set(d.src + "" + d.spam, (size.get(d.src + "" + d.spam) ?? 0) + 1);
  const weight = train.map((d) => Math.min(3, Math.sqrt(9000 / size.get(d.src + "" + d.spam)!)));
  const order = train.map((_, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) {
      const x = X[i];
      if (!x.length) continue;
      const v = SCALE / Math.sqrt(x.length);
      let z = b;
      for (const f of x) z += w[f] * v;
      const err = (1 / (1 + Math.exp(-z)) - (train[i].spam ? 1 : 0)) * weight[i];
      bg += err * err; b -= (0.1 / Math.sqrt(bg)) * err;
      for (const f of x) { const g = err * v + l2 * w[f] * 1e2; g2[f] += g * g; w[f] -= (0.12 / Math.sqrt(g2[f])) * g; }
    }
  }
  return { w, b };
}

let m = fit(vocab);
const KEEP = 14000;
vocab = vocab.map((v, i) => [v, Math.abs(m.w[i])] as const).sort((a, b) => b[1] - a[1]).slice(0, KEEP).map((v) => v[0]).sort();
m = fit(vocab);

const max = m.w.reduce((a, x) => Math.max(a, Math.abs(x)), 0);
const step = max / 127;
const q = Int8Array.from(m.w, (x) => Math.round(x / step));
writeFileSync(
  new URL("../src/engine/model.json", import.meta.url),
  JSON.stringify({ bias: +m.b.toFixed(4), scale: SCALE, step, vocab: vocab.join("\t"), weights: Buffer.from(q.buffer).toString("base64") }),
);
writeFileSync(join(dir, "heldout.json"), JSON.stringify(docs.filter((d) => d.split !== "train")));
console.log({ docs: docs.length, train: train.length, vocab: vocab.length, bias: m.b, max });
const ranked = vocab.map((v, i) => [v, m.w[i]] as const).sort((a, b) => b[1] - a[1]);
console.log("spam:", ranked.slice(0, 60).map((r) => r[0]).join(", "));
console.log("ham:", ranked.slice(-60).map((r) => r[0]).join(", "));
