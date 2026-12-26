import { describe, expect, test } from "vitest";
import { PARCEL } from "../examples.ts";
import { samples } from "../samples.ts";
import { Classifier } from "./classify.ts";
import { decodeHeader, htmlToText, looksLikeRawMail, parseMail, splitMbox } from "./mail.ts";
import model from "./model.json";
import { MODERN } from "./modern.fixtures.ts";
import { hostOf, imitates } from "./signals.ts";
import { features, tokenize } from "./tokenize.ts";

const c = new Classifier(model);
const ids = (input: Parameters<Classifier["classify"]>[0]) => c.classify(input).signals.map((s) => s.id);

describe("classifier", () => {
  test.each(MODERN)("spam=%s: %s", (spam, text) => {
    const { verdict } = c.classify({ text });
    if (spam) expect(verdict).not.toBe("clean");
    else expect(verdict).toBe("clean");
  });
  test("landing page example is spam with three reasons", () => {
    const r = c.classify({ text: PARCEL.text });
    expect(r.verdict).toBe("spam");
    expect(r.signals.map((s) => s.id).sort()).toEqual(["fee", "lookalike", "threat"]);
  });
  test("sample mailbox is filed as intended", () => {
    const got = samples().map((m) => c.classify({ ...m, text: `${m.subject}\n\n${m.text}` }).verdict);
    // The appointment reminder really is borderline: it stays in the inbox, flagged.
    expect(got).toEqual(["spam", "clean", "spam", "unsure", "spam", "clean", "spam", "clean", "spam", "clean"]);
  });
  test("spans point at the matching text", () => {
    const text = "Dear friend,\nclaim your FREE prize at bit.ly/abc now!!";
    for (const e of c.classify({ text }).evidence) for (const [a, b] of e.spans) expect(text.slice(a, b).length).toBeGreaterThan(0);
    expect(tokenize(text).map((t) => text.slice(t.start, t.end))).toContain("bit.ly/abc");
  });
  test("empty and hostile input is harmless", () => {
    for (const text of ["", " ", "<img src=x onerror=alert(1)>", "constructor __proto__ toString", "a".repeat(50_000), "!".repeat(30_000), "1 ".repeat(20_000)]) {
      const p = c.classify({ text }).probability;
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
  test("learning flips a verdict without breaking others", () => {
    const text = "Weekly offer from the bakery: buy one loaf, get 50% off cakes. Order now on our site, limited time only!!";
    const before = c.classify({ text }).probability;
    const learned = c.learn({ text }, false, {});
    expect(c.classify({ text }, learned).probability).toBeLessThan(before);
    expect(c.classify({ text }, c.learn({ text }, true, {})).probability).toBeGreaterThanOrEqual(before);
    const wrong = MODERN.filter(([spam, t]) => (c.classify({ text: t }, learned).verdict !== "clean") !== spam);
    expect(wrong.length).toBeLessThanOrEqual(1);
  });
});

describe("signals", () => {
  test("lookalike domains", () => {
    expect(imitates("paypa1-secure.com")).toBe("paypal");
    expect(imitates("secure.netflix.billing-help.com")).toBe("netflix");
    expect(imitates("arnazon.com")).toBe("amazon");
    for (const real of ["paypal.com", "mail.google.com", "amazon.co.uk", "ups.com", "groups.io", "pineapple.com", "startups.com", "example.com", "chaser.io"]) expect(imitates(real)).toBeNull();
    expect(hostOf("https://WWW.Example.com:8080/a?b")).toBe("example.com");
  });
  test("sender, reply address, link and attachment checks", () => {
    expect(ids({ text: "hi", fromName: "PayPal", fromEmail: "help@random.example" })).toContain("sender");
    expect(ids({ text: "hi", fromName: "PayPal", fromEmail: "service@paypal.com" })).toEqual([]);
    expect(ids({ text: "hi", fromEmail: "boss@corp.example", replyTo: "boss@gmail.com" })).toContain("replyto");
    expect(ids({ text: "hi", links: [{ href: "http://evil.example/x", label: "www.mybank.com" }] })).toContain("mismatch");
    expect(ids({ text: "hi", links: [{ href: "https://mail.mybank.com/x", label: "mybank.com" }] })).toEqual([]);
    expect(ids({ text: "hi", attachments: [{ name: "invoice.pdf.exe" }] })).toContain("file");
  });
  test("disguised letters", () => {
    expect([...features("fr33 V1agra pаypal").keys()]).toEqual(expect.arrayContaining(["free", "viagra", "paypal"]));
    expect(ids({ text: "cheap V1agra" })).toContain("disguise");
    expect(ids({ text: "the mp3 and h264 files, covid19 rules" })).not.toContain("disguise");
  });
});

describe("mail", () => {
  const raw = [
    "From: =?UTF-8?B?UGF5UGFs?= <a@b.example>", "Reply-To: x@gmail.com", "Subject: =?utf-8?q?Caf=C3=A9?=", " =?utf-8?q?_time?=",
    "Date: Tue, 03 Mar 2026 10:15:00 +0100 (CET)", "Authentication-Results: mx; spf=softfail; dkim=pass; dmarc=fail", "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="X"', "", "--X", 'Content-Type: multipart/alternative; boundary="Y"', "", "--Y",
    "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: quoted-printable", "",
    '<style>p{}</style><p>Pay =C2=A35 <a href=3D"http://evil.example/p">www.bank.com</a></p><script>x</script>', "--Y--", "--X",
    'Content-Type: application/pdf; name="bill.pdf"', "Content-Disposition: attachment", "", "JVBERi0=", "--X--", "",
  ].join("\r\n");
  test("reads a multipart message", () => {
    expect(parseMail(raw)).toEqual({
      fromName: "PayPal", fromEmail: "a@b.example", replyTo: "x@gmail.com", to: "", subject: "Café time", date: "2026-03-03T09:15:00.000Z",
      text: "Pay £5 www.bank.com", links: [{ href: "http://evil.example/p", label: "www.bank.com" }],
      attachments: [{ name: "bill.pdf", type: "application/pdf" }], authFailures: ["spf", "dmarc"],
    });
  });
  test("splits an mbox", () => {
    const box = `From a@b Mon Jan 1 00:00:00 2026\nFrom: a@b.example\nSubject: One\n\n>From the start\n\nFrom c@d Tue Jan 2 00:00:00 2026\nFrom: c@d.example\nSubject: Two\n\nBody\n`;
    const parts = splitMbox(box, 10).map(parseMail);
    expect(parts.map((p) => p.subject)).toEqual(["One", "Two"]);
    expect(parts[0].text).toBe("From the start");
  });
  test("tells raw email from ordinary text", () => {
    expect(looksLikeRawMail(raw)).toBe(true);
    expect(looksLikeRawMail("Subject: hello\n\njust a note")).toBe(false);
    expect(decodeHeader("plain")).toBe("plain");
    expect(htmlToText("<p>a &lt;b&gt; &#8364;</p>").text).toBe("a <b> €");
  });
});
