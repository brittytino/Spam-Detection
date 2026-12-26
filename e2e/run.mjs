// Drives the production build in a real browser. Needs Playwright and `npm run build` first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const PORT = 4199, URL_ = `http://localhost:${PORT}`;
const server = spawn(process.execPath, [new URL("../scripts/serve.mjs", import.meta.url).pathname], { env: { ...process.env, PORT }, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch();
const file = (name, mimeType, body) => ({ name, mimeType, buffer: Buffer.from(body) });
const eml = (from, subject, body, extra = "") => `From: ${from}\r\nSubject: ${subject}\r\nDate: Tue, 03 Mar 2026 10:15:00 +0000\r\n${extra}Content-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`;
const PHISH = eml("PayPal <help@paypa1-secure.com>", "Account limited", "Your account has been limited. Verify your identity at https://paypa1-secure.com/x");
const HAM = eml("Asha <asha@studio.example>", "Café on Friday", "Hey, are we still on for dinner on Friday? I booked a table for 7:30.");

async function open(path, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  const page = await context.newPage();
  const problems = [], outside = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith(URL_) && outside.push(r.url()));
  await page.goto(URL_ + path);
  return { page, context, done: async () => { assert.deepEqual(problems, []); assert.deepEqual(outside, [], "contacted another server"); await context.close(); } };
}
const verdict = (page) => page.locator(".result .stamp").innerText();

const tests = {
  async "text: spam, clean and markup shown as text"() {
    const { page, done } = await open("/scan");
    const box = page.getByLabel("Message", { exact: true });
    await box.fill('Claim your FREE prize now!! <img src=x onerror="document.title=1"> http://bit.ly/x');
    await page.getByRole("button", { name: "Check message" }).click();
    await page.waitForSelector(".result");
    assert.equal(await verdict(page), "Spam");
    assert.equal(await page.locator(".marked img").count(), 0);
    await page.getByRole("button", { name: "Dinner plans" }).click();
    await page.locator(".stamp.clean").waitFor();
    await done();
  },
  async "screenshots: light and dark images are read"() {
    const { page, context, done } = await open("/scan");
    for (const [bg, fg] of [["#fff", "#111"], ["#111", "#eee"]]) {
      const art = await context.newPage();
      await art.setViewportSize({ width: 700, height: 300 });
      await art.setContent(`<body style="background:${bg};color:${fg};font:26px Arial;padding:20px">Your parcel is on hold. Pay the $1.99 redelivery fee within 24 hours at usps-redelivery.top/pay`);
      const buffer = await art.screenshot();
      await art.close();
      await page.setInputFiles("input[type=file]", { name: "sms.png", mimeType: "image/png", buffer });
      await page.locator(".result").waitFor({ timeout: 45000 });
      assert.match(await page.getByLabel("Message", { exact: true }).inputValue(), /redelivery fee/i);
      assert.equal(await verdict(page), "Spam");
      await page.getByRole("button", { name: "Clear" }).click();
    }
    await done();
  },
  async "mailbox: import, file, search, learn, undo, persist"() {
    const { page, done } = await open("/mailbox");
    const box = `From a Mon Jan 1 00:00:00 2026\n${eml("Sam <sam@home.example>", "Saturday", "Mum says bring the big cooler on Saturday, we're leaving at nine.")}\nFrom b Mon Jan 1 00:00:00 2026\n${eml("Win <a@prizes.top>", "You won", "You have been selected to receive a free iPhone, claim your prize now")}`;
    await page.setInputFiles("input[type=file]", [file("a.eml", "message/rfc822", PHISH), file("b.eml", "message/rfc822", HAM), file("c.mbox", "application/mbox", box)]);
    await page.getByText("4 added, 2 of them spam").waitFor();
    await page.setInputFiles("input[type=file]", file("a.eml", "message/rfc822", PHISH));
    await page.getByText("1 were already here").waitFor();
    assert.equal(await page.locator(".listing li").count(), 2);
    await page.getByRole("searchbox").fill("café");
    await page.waitForFunction(() => document.querySelectorAll(".listing li").length === 1);
    await page.getByRole("searchbox").fill("");
    await page.getByRole("button", { name: /^Spam 2/ }).click();
    await page.locator(".listing li button", { hasText: "Account limited" }).click();
    await page.getByText("Sender address imitates PayPal").first().waitFor();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: /^Spam 2/ }).waitFor();
    await page.locator(".listing li button", { hasText: "You won" }).click();
    await page.getByRole("button", { name: "Not spam" }).click();
    await page.getByRole("button", { name: /^Inbox 3/ }).waitFor();
    await page.waitForTimeout(300);
    await page.reload();
    await page.getByRole("button", { name: /^Inbox 3/ }).waitFor();
    await page.goto(URL_ + "/reports");
    await page.getByText("1 of 4 messages").waitFor();
    await page.goto(URL_ + "/settings");
    await page.getByText("Your answers changed the weight").waitFor();
    await done();
  },
  async "senders, backup and erase"() {
    const { page, done } = await open("/mailbox");
    page.on("dialog", (d) => d.accept());
    await page.setInputFiles("input[type=file]", file("b.eml", "message/rfc822", HAM));
    await page.locator(".listing li button").click();
    await page.getByRole("button", { name: "Block" }).click();
    await page.getByRole("button", { name: /^Spam 1/ }).click();
    await page.locator(".listing li button").click();
    await page.locator(".reader .stamp.spam").waitFor();
    await page.goto(URL_ + "/settings");
    await page.getByText("asha@studio.example").waitFor();
    const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
    const path = await saved.path();
    await page.getByRole("button", { name: "Delete everything" }).click();
    await page.getByText("0 messages saved").waitFor();
    await page.setInputFiles("input[type=file]", file("x.json", "application/json", '{"app":"other"}'));
    await page.getByText("isn't a Spam Sentry backup").waitFor();
    await page.setInputFiles("input[type=file]", path);
    await page.getByText("1 message saved").waitFor();
    await page.getByText("asha@studio.example").waitFor();
    await done();
  },
  async "Gmail: connect, sort, move spam, and refuse a forged return"() {
    const { page, context } = await open("/connect");
    const sent = [];
    const b64 = (s) => Buffer.from(s).toString("base64url");
    const mail = {
      a: { id: "a", internalDate: "1790000000000", payload: { mimeType: "text/plain", headers: [{ name: "From", value: "PayPal <x@paypa1-secure.com>" }, { name: "Subject", value: "Account limited" }], body: { data: b64("Your account has been limited. Verify your identity now.") } } },
      b: { id: "b", internalDate: "1790000100000", payload: { mimeType: "text/plain", headers: [{ name: "From", value: "José <jose@home.example>" }, { name: "Subject", value: "Café" }], body: { data: b64("Hey, are we still on for dinner on Friday? I booked a table.") } } },
    };
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    await context.route("https://accounts.google.com/**", (r) => {
      const q = new URL(r.request().url()).searchParams;
      assert.match(q.get("scope"), /gmail\.modify$/);
      return r.fulfill({ status: 302, headers: { location: `${q.get("redirect_uri")}#state=${q.get("state")}&access_token=T1&expires_in=3599&scope=${q.get("scope")}` } });
    });
    await context.route("https://gmail.googleapis.com/**", (r) => {
      const url = new URL(r.request().url()), id = url.pathname.split("/").pop();
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      assert.equal(r.request().headers().authorization, "Bearer T1");
      if (id === "batchModify") { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 204, headers: cors }); }
      return r.fulfill({ headers: cors, json: id === "messages" ? { messages: [{ id: "a" }, { id: "b" }] } : mail[id] });
    });
    page.on("dialog", (d) => d.accept());
    const gmail = page.getByRole("region", { name: "Gmail" });
    await gmail.getByText("One-time setup").click();
    await gmail.getByLabel("Client ID").fill("123-abc.apps.googleusercontent.com");
    await gmail.getByRole("button", { name: "Save client ID" }).click();
    await gmail.getByLabel(/own spam folder/).check();
    await gmail.getByRole("button", { name: "Connect Gmail" }).click();
    await gmail.getByRole("button", { name: "Check my inbox" }).click();
    await page.getByText("2 new messages, 1 of them spam").waitFor();
    assert.equal(new URL(page.url()).hash, "", "token left in the address bar");
    await gmail.getByRole("button", { name: "Check my inbox" }).click();
    await page.getByText("No new messages").waitFor();
    await gmail.getByRole("button", { name: "Move to Gmail spam" }).click();
    await page.getByText("1 moved to spam in Gmail").waitFor();
    assert.deepEqual(sent, [{ ids: ["a"], addLabelIds: ["SPAM"], removeLabelIds: ["INBOX"] }]);
    await page.goto(URL_ + "/mailbox");
    await page.getByText("José").waitFor();
    await page.goto("about:blank");
    await page.goto(URL_ + "/connect#state=forged&access_token=EVIL&scope=gmail.readonly");
    await page.getByText("didn't start here").waitFor();
    await context.close();
  },
  async "Outlook: connect with PKCE and sort"() {
    const { page, context } = await open("/connect");
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    let challenge = "";
    await context.route("https://login.microsoftonline.com/**", async (r) => {
      const url = new URL(r.request().url());
      if (url.pathname.endsWith("/authorize")) {
        challenge = url.searchParams.get("code_challenge");
        return r.fulfill({ status: 302, headers: { location: `${url.searchParams.get("redirect_uri")}#code=C1&state=${url.searchParams.get("state")}` } });
      }
      const form = new URLSearchParams(r.request().postData());
      assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"), challenge);
      return r.fulfill({ headers: cors, json: { access_token: "T2", expires_in: 3600, scope: "https://graph.microsoft.com/Mail.Read" } });
    });
    await context.route("https://graph.microsoft.com/**", (r) => {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      if (r.request().url().includes("/attachments")) return r.fulfill({ headers: cors, json: { value: [{ name: "invoice.pdf.exe", contentType: "application/octet-stream" }] } });
      return r.fulfill({ headers: cors, json: { value: [{ id: "x", subject: "Invoice", from: { emailAddress: { name: "DHL", address: "a@parcel.top" } }, replyTo: [], receivedDateTime: "2026-12-01T10:00:00Z", hasAttachments: true, body: { contentType: "html", content: "<p>Your parcel is on hold, pay the fee</p>" } }] } });
    });
    const outlook = page.getByRole("region", { name: "Outlook" });
    await outlook.getByText("One-time setup").click();
    await outlook.getByLabel("Client ID").fill("11111111-2222-3333-4444-555555555555");
    await outlook.getByRole("button", { name: "Save client ID" }).click();
    await outlook.getByRole("button", { name: "Connect Outlook" }).click();
    await outlook.getByRole("button", { name: "Check my inbox" }).click();
    await page.getByText("1 new messages, 1 of them spam").waitFor();
    await context.close();
  },
  async "WhatsApp export and extension download"() {
    const { page, done } = await open("/connect");
    await page.setInputFiles('input[aria-label="Exported chat"]', file("chat.txt", "text/plain", "12/11/26, 10:15 - Messages are end-to-end encrypted\n13/11/26, 10:16 - +44 7700 900123: Hi Mum, I dropped my phone, this is my new number. Can you pay a bill for me?\n13/11/26, 10:17 - Sam: Are we still leaving at nine on Saturday?"));
    await page.getByText("2 chat messages checked").waitFor();
    const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download extension" }).click()]);
    assert.equal(saved.suggestedFilename(), "spam-sentry-extension.zip");
    if (process.env.KEEP_EXTENSION) await saved.saveAs(process.env.KEEP_EXTENSION);
    await done();
  },
  async "bad files explain themselves"() {
    const { page, done } = await open("/scan");
    await page.setInputFiles("input[type=file]", file("x.bin", "application/octet-stream", "\x00\x01\x02"));
    await page.getByText("isn't an email, a mailbox or an image").waitFor();
    await page.setInputFiles("input[type=file]", file("x.png", "image/png", "nope"));
    await page.getByText("couldn't be opened").waitFor();
    await done();
  },
  async "bookmark hand-off, old addresses and unknown pages"() {
    const { page, done } = await open("/scan#t=" + encodeURIComponent("Your verification code is 482913. Do not share this code with anyone."));
    await page.locator(".stamp.clean").waitFor();
    assert.equal(new URL(page.url()).hash, "");
    await page.goto(URL_ + "/inbox");
    assert.equal(new URL(page.url()).pathname, "/mailbox");
    await page.goto(URL_ + "/dashboard");
    assert.equal(new URL(page.url()).pathname, "/reports");
    await page.goto(URL_ + "/nowhere");
    await page.getByText("Return to sender").waitFor();
    await done();
  },
  async "landing: scene runs, demo is clickable, nothing overflows"() {
    for (const viewport of [{ width: 1440, height: 810 }, { width: 360, height: 700 }]) {
      const { page, done } = await open("/", { viewport });
      await page.waitForSelector("canvas.on", { timeout: 20000 });
      await page.getByRole("button", { name: "Parcel fee" }).click();
      await page.locator(".stamp.spam").waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const path of ["/connect", "/settings", "/mailbox"]) {
        await page.goto(URL_ + path);
        await page.locator("h1").waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} overflows at ${viewport.width}`);
      }
      await done();
    }
  },
  async "reduced motion and missing WebGL still work"() {
    const { page, done } = await open("/", { reducedMotion: "reduce" });
    await page.waitForSelector("canvas.on", { timeout: 20000 });
    await done();
    const context = await browser.newContext({ serviceWorkers: "block" });
    const p = await context.newPage();
    await p.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await p.goto(URL_);
    await p.locator(".stage img").waitFor({ state: "attached" });
    await context.close();
  },
  async "offline, and the phone share sheet"() {
    const { page, context } = await open("/scan", { serviceWorkers: "allow" });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.evaluate(() => {
      const f = Object.assign(document.createElement("form"), { method: "post", action: "/share", enctype: "multipart/form-data" });
      f.append(Object.assign(document.createElement("input"), { name: "text", value: "Unpaid toll of $6.99. Pay now: https://ezpass-toll.icu/pay" }));
      document.body.append(f);
      f.submit();
    });
    await page.locator(".stamp.spam").waitFor();
    await context.setOffline(true);
    await page.goto(URL_ + "/mailbox");
    await page.getByText("Load sample messages").click();
    await page.locator(".listing li").first().waitFor();
    await context.close();
  },
};
const only = process.argv[2];
const results = await Promise.all(
  Object.entries(tests).filter(([n]) => !only || n.includes(only)).map(async ([name, run]) => {
    try { await run(); console.log("ok   " + name); return true; }
    catch (e) { console.log("FAIL " + name + "\n" + String(e.message).slice(0, 900)); return false; }
  }),
);
await browser.close();
server.kill();
process.exit(results.every(Boolean) ? 0 : 1);
