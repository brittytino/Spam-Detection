import { createHmac } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
// @ts-expect-error Plain JavaScript, run by Vercel as it is.
import * as api from "../../api/check.js";
// @ts-expect-error Same.
import * as status from "../../api/status.js";
// @ts-expect-error Same.
import * as telegram from "../../api/telegram.js";
// @ts-expect-error Same.
import * as whatsapp from "../../api/whatsapp.js";
// @ts-expect-error Built from src/server.ts.
import * as built from "../../server/engine.js";
import { MODERN } from "../engine/modern.fixtures.ts";
import { check } from "../server.ts";
import { unzip, zip } from "../zip.ts";
import { readChat } from "./chat.ts";
import { fromGmail, fromGraph, validId } from "./mailboxes.ts";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const SCAM = "Your parcel is on hold. Pay the $1.99 redelivery fee: usps-redelivery.top/pay";
const post = (body: unknown, headers: Record<string, string> = {}) => new Request("http://x/api", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });

describe("WhatsApp export", () => {
  test("Android, day first, multi-line, notices skipped", () => {
    const got = readChat("13/02/26, 9:05 pm - Ana: first line here\nsecond line\n14/02/26, 10:00 - Ana added Bo\n14/02/26, 10:01 - Bo: <Media omitted>\n03/03/26, 10:02 - Bo: see you all tomorrow", 10);
    expect(got.map((d) => [d.fromName, d.text])).toEqual([["Ana", "first line here\nsecond line"], ["Bo", "see you all tomorrow"]]);
    expect(new Date(got[0].date).getHours()).toBe(21);
    expect(new Date(got[1].date).getMonth()).toBe(2);
  });
  test("iPhone, month first", () => {
    const [d] = readChat("[2/13/26, 9:05:10\u202fPM] ~\u202fAna: hello there everyone", 10);
    expect(d.fromName).toBe("Ana");
    expect(new Date(d.date).getDate()).toBe(13);
  });
  test("ordinary text is not a chat", () => expect(readChat("Hello: this is a note\n12/03 lunch", 10)).toEqual([]));
});

test("zip round trip, and damage is reported", async () => {
  const data = new TextEncoder().encode("héllo");
  const packed = await zip([{ name: "a.txt", data }, { name: "b.bin", data: new Uint8Array(0) }]).arrayBuffer();
  expect((await unzip(packed, () => true)).map((e) => e.name)).toEqual(["a.txt", "b.bin"]);
  expect((await unzip(packed, (n) => n === "a.txt"))[0].data).toEqual(data);
  await expect(unzip(new ArrayBuffer(40), () => true)).rejects.toThrow("damaged");
});

test("Gmail and Outlook messages become drafts", () => {
  const data = Buffer.from("<p>Zahlung für <a href='http://evil.example'>www.bank.com</a></p>").toString("base64url");
  const g = fromGmail({ id: "1", internalDate: "1790000000000", payload: { mimeType: "multipart/mixed", headers: [{ name: "From", value: "Zoë 日本 <Z@A.example>" }, { name: "Subject", value: "=?UTF-8?Q?Gr=C3=BC=C3=9Fe?=" }, { name: "Authentication-Results", value: "mx; dmarc=fail" }], parts: [{ mimeType: "text/html", body: { data } }, { mimeType: "application/pdf", filename: "a.pdf", body: {} }] } });
  expect(g).toMatchObject({ fromName: "Zoë 日本", fromEmail: "z@a.example", subject: "Grüße", text: "Zahlung für www.bank.com", authFailures: ["dmarc"], attachments: [{ name: "a.pdf" }], remote: { provider: "gmail", id: "1" } });
  expect(g.links).toEqual([{ href: "http://evil.example", label: "www.bank.com" }]);
  expect(fromGraph({ id: "2", subject: null, from: null, body: { contentType: "text", content: " hi " } })).toMatchObject({ subject: "", fromEmail: "", text: "hi", remote: { provider: "outlook", id: "2" } });
  expect(validId("gmail", "1-a.apps.googleusercontent.com")).toBe(true);
  expect(validId("outlook", "GOCSPX-secret")).toBe(false);
});

test("server bundle matches the source", () => {
  for (const [, text] of MODERN) expect(built.check(text)).toEqual(check(text));
});

describe("API and bots", () => {
  test("everything is off until it is configured", async () => {
    expect(await (await status.GET()).json()).toEqual({ telegram: null, whatsapp: null, api: false });
    for (const h of [api, telegram, whatsapp]) expect((await h.POST(post({}))).status).toBe(503);
    expect(whatsapp.GET(new Request("http://x/?hub.mode=subscribe&hub.verify_token=")).status).toBe(403);
  });
  test("API needs its key and valid text", async () => {
    vi.stubEnv("SPAM_SENTRY_API_KEY", "k");
    const auth = { authorization: "Bearer k" };
    expect((await api.POST(post({ text: SCAM }))).status).toBe(401);
    expect((await api.POST(post("nope", auth))).status).toBe(400);
    expect((await api.POST(post({ text: "a".repeat(200_001) }, auth))).status).toBe(413);
    expect(await (await api.POST(post({ text: SCAM }, auth))).json()).toMatchObject({ verdict: "spam" });
  });
  test("Telegram checks its secret and replies in private chats only", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "t");
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "s");
    const h = { "x-telegram-bot-api-secret-token": "s" };
    const message = { chat: { id: 5, type: "private" }, text: SCAM };
    expect((await telegram.POST(post({ message }))).status).toBe(401);
    expect(await (await telegram.POST(post({ message }, h))).json()).toMatchObject({ method: "sendMessage", chat_id: 5, text: expect.stringContaining("looks like spam") });
    expect(await (await telegram.POST(post({ message: { ...message, chat: { id: 5, type: "group" } } }, h))).json()).toEqual({ ok: true });
  });
  test("WhatsApp verifies the signature, then replies", async () => {
    for (const [k, v] of Object.entries({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "9", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v" })) vi.stubEnv(k, v);
    const calls = vi.fn(async (...args: [string, RequestInit]) => new Response(args.length ? "{}" : ""));
    vi.stubGlobal("fetch", calls);
    expect(await whatsapp.GET(new Request("http://x/?hub.mode=subscribe&hub.verify_token=v&hub.challenge=42")).text()).toBe("42");
    const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "9" }, messages: [{ id: "m", from: "447700900123", text: { body: SCAM } }] } }] }] });
    expect((await whatsapp.POST(post(body, { "x-hub-signature-256": "sha256=bad" }))).status).toBe(401);
    expect(calls).not.toHaveBeenCalled();
    const sig = `sha256=${createHmac("sha256", "s").update(body).digest("hex")}`;
    expect((await whatsapp.POST(post(body, { "x-hub-signature-256": sig }))).status).toBe(200);
    expect(calls.mock.calls[0][0]).toBe("https://graph.facebook.com/v27.0/9/messages");
    expect(JSON.parse(calls.mock.calls[0][1].body as string)).toMatchObject({ to: "447700900123", text: { body: expect.stringContaining("looks like spam") } });
  });
});
