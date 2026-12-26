import { createHmac, timingSafeEqual, createHash } from "node:crypto";

export const env = (name) => process.env[name]?.trim() || "";
export const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
/** Compares secrets without leaking where they differ. */
export const same = (a, b) => timingSafeEqual(createHash("sha256").update(a ?? "").digest(), createHash("sha256").update(b ?? "").digest());
export const signed = (secret, body, header) => same(header, `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
/** The request body, or null when it is over the limit. */
export async function read(request, limit) {
  const body = Buffer.from(await request.arrayBuffer());
  return body.length > limit ? null : body;
}
export const parse = (buffer) => { try { return JSON.parse(buffer.toString("utf8")); } catch { return null; } };
