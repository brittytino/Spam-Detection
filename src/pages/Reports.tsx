import { Link } from "react-router";
import { useStore, type Message } from "../store.ts";

const finalVerdict = (m: Message) => m.marked ?? m.verdict;
const SERIES = [["spam", "Spam"], ["unsure", "Unsure"], ["clean", "Clean"]] as const;

function tally(values: string[]): [string, number][] {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 7);
}

function Bars({ title, rows, empty }: { title: string; rows: [string, number][]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <section className="chart">
      <h2>{title}</h2>
      {rows.length === 0 ? <p className="none">{empty}</p> : (
        <table className="bars">
          <tbody>{rows.map(([name, n]) => <tr key={name} title={`${name}: ${n}`}><th scope="row">{name}</th><td><i style={{ width: `${(n / max) * 100}%` }} /><span>{n}</span></td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

function Scores({ messages }: { messages: Message[] }) {
  const bins = Array.from({ length: 10 }, (_, i) => messages.filter((m) => Math.min(9, Math.floor(m.probability * 10)) === i).length);
  const max = Math.max(1, ...bins);
  return (
    <section className="chart full">
      <h2>How sure it was</h2>
      <p>Messages by spam score. Clear cases sit at either end.</p>
      <ol className="columns">
        {bins.map((n, i) => (
          <li key={i} tabIndex={0} aria-label={`${i * 10} to ${i * 10 + 10}%: ${n} messages`}>
            <span className="tip">{i * 10}–{i * 10 + 10}%: {n}</span>
            <i className={i >= 8 ? "spam" : i >= 4 ? "unsure" : "clean"} style={{ height: `${(n / max) * 100}%` }} />
          </li>
        ))}
      </ol>
      <div className="axis" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
      <div className="legend">{[...SERIES].reverse().map(([k, name]) => <span key={k}><i className={k} />{name}</span>)}</div>
    </section>
  );
}

export default function Reports() {
  const { messages: all, ready } = useStore();
  if (!ready) return <main className="page" aria-busy="true" />;
  const messages = all.filter((m) => m.folder !== "trash");
  if (!messages.length)
    return (
      <main className="page">
        <h1>Reports</h1>
        <div className="empty">
          <h2>No messages to report on</h2>
          <p>Once your mailbox has messages, this page shows how much of it is spam, who sends it and what gives it away.</p>
          <div className="actions"><Link className="btn" to="/mailbox">Go to the mailbox</Link></div>
        </div>
      </main>
    );
  const spam = messages.filter((m) => finalVerdict(m) === "spam");
  const corrected = messages.filter((m) => m.marked).length;
  const parts = SERIES.map(([k, name]) => ({ k, name, n: messages.filter((m) => finalVerdict(m) === k).length }));
  return (
    <main className="page wide">
      <h1>{spam.length === 0 ? "None of your mail is spam" : `${Math.round((spam.length / messages.length) * 100)}% of your mail is spam`}</h1>
      <p className="lead">{spam.length} of {messages.length} {messages.length === 1 ? "message" : "messages"}, not counting the trash.{corrected > 0 && ` You've marked ${corrected} yourself.`}</p>
      <div className="split" role="img" aria-label={parts.map((p) => `${p.name}: ${p.n}`).join(", ")}>
        {parts.filter((p) => p.n).map((p) => <i key={p.k} className={p.k} style={{ flexGrow: p.n }} title={`${p.name}: ${p.n}`} />)}
      </div>
      <div className="legend">{parts.map((p) => <span key={p.k}><i className={p.k} />{p.name} <b>{p.n}</b></span>)}</div>
      <div className="charts">
        <Bars title="What gave spam away" rows={tally(spam.flatMap((m) => m.reasons))} empty="No rule checks matched yet. These were caught on their wording." />
        <Bars title="Where spam comes from" rows={tally(spam.map((m) => m.fromEmail.split("@")[1]).filter(Boolean))} empty="No sender addresses yet. Add email files to see them." />
        <Scores messages={messages} />
      </div>
    </main>
  );
}
