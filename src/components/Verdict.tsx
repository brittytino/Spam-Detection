import type { Evidence, Result, Verdict } from "../engine/classify.ts";
import type { Signal } from "../engine/signals.ts";

export const WORD: Record<Verdict, string> = { spam: "Spam", unsure: "Unsure", clean: "Clean" };
const ADVICE: Record<Verdict, string> = {
  spam: "Don't tap any links, reply or call the number. If it claims to be a company you use, go to their site or app yourself.",
  unsure: "There are signs both ways. Check with the sender through a number or site you already know before you act on it.",
  clean: "Nothing here stands out as spam. If it still asks for money or a code, check with the sender first.",
};
export const percent = (p: number) => (p > 0.99 ? "over 99%" : p < 0.01 ? "under 1%" : `${Math.round(p * 100)}%`);

export const Tag = ({ verdict }: { verdict: Verdict }) => <span className={`tag ${verdict}`}>{WORD[verdict]}</span>;

type Tone = "bad" | "word" | "good" | "";
const RANK: Record<Tone, number> = { bad: 3, word: 2, good: 1, "": 0 };

/** The message with flagged stretches marked. Always rendered as text, never as HTML. */
export function Marked({ text, signals, evidence }: { text: string; signals: Signal[]; evidence: Evidence[] }) {
  const ranges: { a: number; b: number; tone: Tone }[] = [
    ...signals.flatMap((s) => s.spans.map(([a, b]) => ({ a, b, tone: (s.weight > 0 ? "bad" : "good") as Tone }))),
    ...evidence.filter((e) => e.weight > 0.35).slice(0, 14).flatMap((e) => e.spans.map(([a, b]) => ({ a, b, tone: "word" as Tone }))),
  ];
  const cuts = [...new Set([0, text.length, ...ranges.flatMap((r) => [r.a, r.b])])].sort((x, y) => x - y);
  const parts: { text: string; tone: Tone }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const tone = ranges.reduce<Tone>((t, r) => (r.a <= cuts[i] && r.b >= cuts[i + 1] && RANK[r.tone] > RANK[t] ? r.tone : t), "");
    const piece = text.slice(cuts[i], cuts[i + 1]);
    const last = parts.at(-1);
    if (last?.tone === tone) last.text += piece;
    else parts.push({ text: piece, tone });
  }
  return <p className="marked" tabIndex={0} aria-label="Message with flagged parts marked">{parts.map((p, i) => (p.tone ? <mark key={i} className={p.tone}>{p.text}</mark> : p.text))}</p>;
}

export function ResultView({ result, text }: { result: Result; text: string }) {
  const { verdict, probability, signals, evidence, known } = result;
  const ordered = [...signals].sort((a, b) => b.weight - a.weight);
  const words = evidence.filter((e) => Math.abs(e.weight) > 0.25).slice(0, 8);
  const max = Math.max(1, ...words.map((w) => Math.abs(w.weight)));
  return (
    <div className="result">
      <div className="verdict">
        <div className={`stamp ${verdict}`} key={text}>{WORD[verdict]}</div>
        <div>
          <p className="odds"><strong>{percent(probability)}</strong> likely to be spam</p>
          <div className="meter" aria-hidden="true"><i className={verdict} style={{ width: `${Math.max(2, probability * 100)}%` }} /></div>
        </div>
      </div>
      <p className="advice">{ADVICE[verdict]}</p>
      {known < 5 && <p className="hint">This is very short, so there's little to go on. Paste the whole message if you can.</p>}
      {ordered.length > 0 && (
        <>
          <h3>What gives it away</h3>
          <ul className="signals">
            {ordered.map((s) => (
              <li key={s.id} className={s.weight > 0 ? "bad" : "good"}><b>{s.label}</b><span>{s.detail}</span></li>
            ))}
          </ul>
        </>
      )}
      <h3>The message</h3>
      <Marked text={text} signals={signals} evidence={evidence} />
      {words.length > 0 && (
        <details>
          <summary>Words that counted most</summary>
          <div className="words">
            <div className="ends" aria-hidden="true"><span>Towards clean</span><span>Towards spam</span></div>
            {words.map((w) => (
              <div className="row" key={w.key} title={`${w.weight > 0 ? "+" : ""}${w.weight.toFixed(2)} log-odds`}>
                <span className="track left">{w.weight < 0 && <i style={{ width: `${(-w.weight / max) * 100}%` }} />}</span>
                <span className="name">{w.label}<span className="sr"> pushes towards {w.weight > 0 ? "spam" : "clean"}</span></span>
                <span className="track right">{w.weight > 0 && <i style={{ width: `${(w.weight / max) * 100}%` }} />}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
