import { features } from "./tokenize.ts";
import { findSignals, SCRIPTED, type Signal, type SignalInput } from "./signals.ts";

export interface ModelFile {
  bias: number;
  scale: number;
  step: number;
  vocab: string;
  weights: string;
}
export type Verdict = "clean" | "unsure" | "spam";
export interface Evidence {
  key: string;
  label: string;
  /** Contribution to the log-odds. Positive is towards spam. */
  weight: number;
  spans: [number, number][];
}
export interface Result {
  verdict: Verdict;
  /** 0 to 1. */
  probability: number;
  /** Log-odds from the word model alone. */
  words: number;
  signals: Signal[];
  evidence: Evidence[];
  /** How many features the model recognised. Low means low confidence. */
  known: number;
}
export type Corrections = Record<string, number>;

export const SPAM_AT = 0.8;
export const UNSURE_AT = 0.4;
export const verdictOf = (p: number): Verdict => (p >= SPAM_AT ? "spam" : p >= UNSURE_AT ? "unsure" : "clean");
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

const NAMES: Record<string, string> = {
  "#link": "a link", "#address": "an email address", "#money": "an amount of money", "#percent": "a percentage", "#phone": "a phone number",
  "#num": "a number", "#code": "a long number", "#gibberish": "an overlong word", "#!!": "!!", "#??": "??", "#$$": "$$",
};
export const labelOf = (key: string) => key.split(" ").map((k) => NAMES[k] ?? k).join(" ");

export class Classifier {
  private index: Map<string, number>;
  private weights: Int8Array;
  private model: ModelFile;

  constructor(model: ModelFile) {
    this.model = model;
    this.index = new Map(model.vocab.split("\t").map((w, i) => [w, i]));
    this.weights = Int8Array.from(atob(model.weights), (c) => c.charCodeAt(0));
  }

  get size() {
    return this.index.size;
  }

  private read(text: string) {
    return [...features(text)].flatMap(([key, spans]) => {
      const i = this.index.get(key);
      return i === undefined ? [] : [{ key, spans, base: this.weights[i] * this.model.step }];
    });
  }

  classify(input: SignalInput, corrections: Corrections = {}, extra: Signal[] = []): Result {
    const found = this.read(input.text);
    const unit = found.length ? this.model.scale / Math.sqrt(found.length) : 0;
    let words = this.model.bias;
    const evidence: Evidence[] = found.map(({ key, spans, base }) => {
      const weight = (base + (Object.hasOwn(corrections, key) ? corrections[key] : 0)) * unit;
      words += weight;
      return { key, label: labelOf(key), weight, spans };
    });
    const signals = [...findSignals(input), ...extra];
    if (signals.some((s) => SCRIPTED.has(s.id))) words = Math.max(words, -1.5);
    const probability = sigmoid(signals.reduce((z, s) => z + s.weight, words));
    evidence.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
    return { verdict: verdictOf(probability), probability, words, signals, evidence, known: found.length };
  }

  /** Nudges the weights of this message's words until it lands on the side the person chose. */
  learn(input: SignalInput, spam: boolean, corrections: Corrections): Corrections {
    const next = { ...corrections };
    const found = this.read(input.text);
    if (!found.length) return next;
    const unit = this.model.scale / Math.sqrt(found.length);
    for (let i = 0; i < 40; i++) {
      const p = this.classify(input, next).probability;
      if (spam ? p >= SPAM_AT + 0.05 : p <= UNSURE_AT - 0.1) break;
      const step = ((spam ? 1 : 0) - p) * unit * 0.05;
      // Capped, so one odd message can't overturn the trained model.
      for (const f of found) next[f.key] = Math.max(-0.6, Math.min(0.6, (next[f.key] ?? 0) + step));
    }
    return next;
  }
}
