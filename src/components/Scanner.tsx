import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import type { Result } from "../engine/classify.ts";
import { EXAMPLES } from "../examples.ts";
import { isImage, readMailFile, readPaste } from "../files.ts";
import { addMessages, input, reasonsOf, scan, teach, textDraft, update, type Draft, type Message } from "../store.ts";
import { messageOf, toast } from "../toast.ts";
import { percent, ResultView, WORD } from "./Verdict.tsx";

export function Scanner({ shared = false }: { shared?: boolean }) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<{ label: string; fraction?: number } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [image, setImage] = useState("");
  const [over, setOver] = useState(false);
  const [saved, setSaved] = useState<Message | null>(null);
  const [marked, setMarked] = useState<"spam" | "clean" | null>(null);
  const job = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLElement>(null);
  const navigate = useNavigate();

  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  const reset = () => {
    job.current++;
    setResult(null); setDraft(null); setError(""); setNote(""); setBusy(null); setSaved(null); setMarked(null);
  };

  const check = useCallback(async (d: Draft) => {
    const mine = ++job.current;
    setError(""); setSaved(null); setMarked(null);
    if (!input(d).text.trim()) return setError("There's no text to check yet.");
    try {
      const r = await scan(d);
      if (mine !== job.current) return;
      setDraft(d); setResult(r); setBusy(null);
      requestAnimationFrame(() => {
        const el = output.current;
        if (el && el.getBoundingClientRect().top > innerHeight * 0.7) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      });
    } catch {
      if (mine === job.current) { setBusy(null); setError("The detector couldn't load. Check your connection and try again."); }
    }
  }, []);

  const open = useCallback(async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    reset();
    const mine = job.current;
    try {
      if (isImage(file)) {
        setImage(URL.createObjectURL(file));
        setText("");
        setBusy({ label: "Opening the image" });
        const { readImage } = await import("../ocr.ts");
        const read = await readImage(file, (stage, fraction) => {
          if (mine === job.current) setBusy({ label: stage === "loading" ? "Getting the text reader ready" : "Reading the image", fraction });
        });
        if (mine !== job.current) return;
        setBusy(null);
        if (read.text.replace(/\W/g, "").length < 4) return setError("No readable text in that image. Try a sharper or larger screenshot.");
        setText(read.text);
        if (read.confidence < 65) setNote("Some of the image was hard to read. Fix any mistakes in the text, then check again.");
        await check(textDraft(read.text, "image"));
        return;
      }
      setImage("");
      setBusy({ label: "Opening the file" });
      const drafts = (await Promise.all(files.filter((f) => !isImage(f)).map(readMailFile))).flat();
      if (mine !== job.current) return;
      if (drafts.length > 1) {
        const added = await addMessages(drafts, (n) => setBusy({ label: `Checking ${n} of ${drafts.length}`, fraction: n / drafts.length }));
        toast(`${added.length} messages added to your mailbox`);
        navigate("/mailbox");
        return;
      }
      setText(input(drafts[0]).text);
      await check(drafts[0]);
    } catch (e) {
      if (mine === job.current) { setBusy(null); setError(messageOf(e)); }
    }
  }, [check, navigate]);

  // Text handed over by the bookmark button (#t=...) or the phone's share sheet.
  useEffect(() => {
    if (!shared) return;
    const fromHash = new URLSearchParams(location.hash.slice(1)).get("t");
    const viaShare = new URLSearchParams(location.search).has("shared");
    if (!fromHash && !viaShare) return;
    history.replaceState(history.state, "", "/scan");
    void (async () => {
      if (fromHash) { setText(fromHash); return check(readPaste(fromHash)); }
      const cache = await caches.open("shared");
      const [img, txt] = await Promise.all([cache.match("/shared-image"), cache.match("/shared-text")]);
      await caches.delete("shared");
      if (img) return open([new File([await img.blob()], "shared", { type: img.headers.get("content-type") ?? "image/png" })]);
      if (txt) { const t = await txt.text(); setText(t); return check(readPaste(t)); }
    })();
  }, [shared, check, open]);

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void open([...e.dataTransfer.files]);
  };

  async function say(spam: boolean) {
    if (!draft) return;
    const r = await teach(draft, spam);
    setResult(r);
    setMarked(spam ? "spam" : "clean");
    if (saved) void update([saved.id], { folder: spam ? "spam" : "inbox", restoreTo: spam ? "spam" : "inbox", marked: spam ? "spam" : "clean", verdict: r.verdict, probability: r.probability, reasons: reasonsOf(r) });
    toast(spam ? "Noted as spam. Similar messages will score higher." : "Noted as fine. Similar messages will score lower.");
  }
  async function save() {
    if (!draft) return;
    const [m] = await addMessages([draft]);
    if (!m) return toast("That message is already in your mailbox");
    if (marked) void update([m.id], { marked, folder: marked === "spam" ? "spam" : "inbox", restoreTo: marked === "spam" ? "spam" : "inbox" });
    setSaved(m);
    toast("Saved to your mailbox");
  }
  async function copy() {
    if (!result || !draft) return;
    const lines = [`Spam Sentry: ${WORD[result.verdict]} (${percent(result.probability)} likely to be spam)`, ...result.signals.map((s) => `- ${s.label}: ${s.detail}`), "", input(draft).text];
    try { await navigator.clipboard.writeText(lines.join("\n")); toast("Report copied"); }
    catch { toast("Your browser blocked copying", { bad: true }); }
  }

  return (
    <div className={result || busy ? "scanner has-result" : "scanner"}>
      <section
        className={over ? "slot over" : "slot"} aria-label="Message to check"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      >
        <label htmlFor="message">Message</label>
        <textarea
          id="message" value={text} placeholder="Paste a text or an email here, or drop in a screenshot or .eml file" spellCheck={false}
          onChange={(e) => { setText(e.target.value); if (result || error) reset(); }}
          onPaste={(e) => { const f = [...e.clipboardData.files].filter(isImage); if (f.length) { e.preventDefault(); void open(f); } }}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void check(readPaste(text)); }}
        />
        {image && <img className="thumb" src={image} alt="The image you added" />}
        <div className="actions">
          <button className="btn" disabled={!text.trim() || !!busy} onClick={() => { setNote(""); void check(readPaste(text)); }}>Check message</button>
          <button className="btn ghost" onClick={() => picker.current?.click()}>Add image or email</button>
          {(text || image) && <button className="link" onClick={() => { reset(); setText(""); setImage(""); }}>Clear</button>}
          <input ref={picker} type="file" hidden multiple accept="image/*,.eml,.mbox,.txt,.zip,message/rfc822" onChange={(e) => { void open([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </div>
        <div className="examples">
          <span>Or try one:</span>
          {EXAMPLES.map((x) => <button key={x.name} onClick={() => { reset(); setImage(""); setText(x.text); void check(textDraft(x.text)); }}>{x.name}</button>)}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {note && <p className="hint">{note}</p>}
      </section>
      {(result || busy) && (
        <section className="slot out" ref={output} aria-live="polite" aria-label="Result">
          {busy ? (
            <div className="busy"><p>{busy.label}</p><progress value={busy.fraction} max={1} /></div>
          ) : result && draft && (
            <>
              <ResultView result={result} text={input(draft).text} />
              <div className="actions">
                <button className="btn ghost" disabled={!!saved} onClick={save}>{saved ? "Saved" : "Save to mailbox"}</button>
                <button className="btn ghost" onClick={copy}>Copy report</button>
              </div>
              <div className="teach">
                <span>{marked ? "Thanks. It learns from this on your device." : "Did it get this right?"}</span>
                <button disabled={marked === "spam"} onClick={() => say(true)}>It's spam</button>
                <button disabled={marked === "clean"} onClick={() => say(false)}>It's fine</button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
