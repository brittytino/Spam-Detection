import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Link } from "react-router";
import { Scanner } from "../components/Scanner.tsx";
import metrics from "../engine/metrics.json";
import { loadClassifier } from "../engine/load.ts";
import type { Signal } from "../engine/signals.ts";
import { PARCEL } from "../examples.ts";
import type { MailScene } from "../scene/scene.ts";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function Journey() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState<"" | "on" | "failed">("");
  const [signals, setSignals] = useState<Signal[]>([]);

  useEffect(() => {
    let scene: MailScene | undefined, gone = false;
    const el = stage.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scroll = () => scene?.setProgress(Math.min(1, Math.max(0, -el.getBoundingClientRect().top / (el.offsetHeight - innerHeight))));
    const move = (e: globalThis.PointerEvent) => { if (e.pointerType === "mouse") scene?.setPointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); };
    const seen = new IntersectionObserver(([e]) => scene?.setVisible(e.isIntersecting));
    void (async () => {
      try {
        const [detector, { createScene }] = await Promise.all([loadClassifier(), import("../scene/scene.ts"), document.fonts.load('800 40px "Archivo Variable"')]);
        const found = detector.classify({ text: PARCEL.text }).signals;
        if (gone) return;
        setSignals(found);
        scene = createScene({ canvas: canvas.current!, ...PARCEL, marks: found.flatMap((s) => s.spans), still });
        scroll();
        seen.observe(el);
        setReady("on");
      } catch {
        if (!gone) setReady("failed"); // No WebGL: the still picture stays.
      }
    })();
    addEventListener("scroll", scroll, { passive: true });
    addEventListener("pointermove", move, { passive: true });
    return () => {
      gone = true;
      scene?.dispose();
      seen.disconnect();
      removeEventListener("scroll", scroll);
      removeEventListener("pointermove", move);
    };
  }, []);

  return (
    <div className="journey" ref={stage}>
      <div className="backdrop" aria-hidden="true">
        <div className="stage">
          <canvas ref={canvas} className={ready} />
          {ready === "failed" && <img src="/hero.png" alt="" />}
        </div>
      </div>
      <section className="step first">
        <div>
          <h1>Is this message a scam?</h1>
          <p>Paste a text, drop in a screenshot or open an email. Spam Sentry gives you a verdict and shows you why.</p>
          <div className="actions">
            <Link className="btn" to="/scan">Check a message</Link>
            <Link className="btn ghost" to="/mailbox">Open the mailbox</Link>
          </div>
          <p className="small">Free, no account. Messages stay on your device.</p>
        </div>
      </section>
      <section className="step">
        <div>
          <h2>It opens the envelope first</h2>
          <p>Who really sent it, where replies would go, what's attached, and the true address behind every link. Those are the parts a scam has to fake.</p>
        </div>
      </section>
      <section className="step">
        <div>
          <h2>Then it reads every line</h2>
          <ul className="signals">
            {signals.map((s) => <li key={s.id} className="bad"><b>{s.label}</b><span>{s.detail}</span></li>)}
          </ul>
        </div>
      </section>
      <section className="step">
        <div>
          <h2>You get a straight answer</h2>
          <p>Spam, clean, or unsure. When the signs point both ways it tells you that, so you know to check with the sender.</p>
          <div className="actions"><a className="btn" href="#try">Try it on a message</a></div>
        </div>
      </section>
    </div>
  );
}

const WAYS = [
  { value: "Text", name: "Paste it", body: "An SMS, a chat message, or the full source of an email.", hue: "red", art: "M22 30h76M22 46h76M22 62h48" },
  { value: "PNG", name: "Screenshot it", body: "Text is read off the picture on your device, dark mode included.", hue: "blue", art: "M40 14h40v64H40zM48 28h24M48 40h24M48 52h14" },
  { value: "EML", name: "Open the email", body: "Checks the sender, reply address, attachments and hidden links too.", hue: "ink", art: "M20 22h80v52H20zM20 22l40 30 40-30" },
  { value: "MBOX", name: "Sort a mailbox", body: "Bring in up to 1,000 messages from a Gmail, Apple Mail or Thunderbird export.", hue: "gold", art: "M18 48h22l8 12h24l8-12h22v28H18zM30 48V20h60v28M42 32h36" },
];

function Stamps() {
  const tilt = (e: PointerEvent<HTMLLIElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--rx", `${((e.clientY - r.top) / r.height - 0.5) * -16}deg`);
    e.currentTarget.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 20}deg`);
  };
  const flat = (e: PointerEvent<HTMLLIElement>) => { e.currentTarget.style.removeProperty("--rx"); e.currentTarget.style.removeProperty("--ry"); };
  return (
    <section className="band ways">
      <h2>Four ways to post it in</h2>
      <ul>
        {WAYS.map((w) => (
          <li key={w.name} onPointerMove={tilt} onPointerLeave={flat}>
            <div className={`postage ${w.hue}`}>
              <div>
                <svg viewBox="0 0 120 92" aria-hidden="true"><path d={w.art} /></svg>
                <b>{w.value}</b>
              </div>
            </div>
            <h3>{w.name}</h3>
            <p>{w.body}</p>
          </li>
        ))}
      </ul>
      <div className="connects">
        <p>Or connect Gmail and Outlook and let it sort your inbox. There are WhatsApp and Telegram bots, a browser extension and an API too.</p>
        <Link className="btn" to="/connect">See the connections</Link>
      </div>
    </section>
  );
}

function Results() {
  const caught = Math.round(metrics.caught * 100);
  return (
    <section className="band results">
      <div>
        <h2>It catches {caught} in every 100 spam messages</h2>
        <p>Measured on {metrics.messages.toLocaleString("en")} real emails and texts it had never seen. It wrongly flagged {pct(metrics.falseAlarms)} of the genuine ones.</p>
        <p className="small">It works in English. Those test messages are mostly from the 2000s, so newer scams such as parcel fees and “Hi Mum” texts are covered by separate hand-written checks that this score doesn't measure. No filter catches everything.</p>
      </div>
      <div className="hundred" role="img" aria-label={`${caught} of 100 spam envelopes stamped, ${100 - caught} missed`}>
        {Array.from({ length: 100 }, (_, i) => <i key={i} className={i < caught ? "hit" : ""} style={{ "--i": i } as CSSProperties} />)}
      </div>
    </section>
  );
}

export function Landing() {
  return (
    <main className="landing">
      <Journey />
      <section className="band try" id="try">
        <h2>Try it now</h2>
        <Scanner />
      </section>
      <Stamps />
      <Results />
      <section className="band private">
        <h2>Nobody else reads your mail</h2>
        <div>
          <p>The detector downloads to your browser and does its work there. What you paste is never uploaded, and there's no account to make. If you connect Gmail or Outlook, mail comes straight from them to your browser.</p>
          <p>Saved messages live in this browser until you delete them. Once it has loaded, it works offline too.</p>
          <div className="actions"><Link className="btn" to="/scan">Check a message</Link></div>
        </div>
      </section>
      <footer>
        <span>Spam Sentry</span>
        <nav aria-label="Footer">
          <Link to="/scan">Check</Link><Link to="/mailbox">Mailbox</Link><Link to="/reports">Reports</Link><Link to="/settings">Settings</Link>
          <a href="https://github.com/brittytino/browser-spam-scam-detector">Source code</a>
          <a href="https://tinobritty.in">Made by Tino Britty</a>
        </nav>
      </footer>
    </main>
  );
}
