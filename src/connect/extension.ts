import { zip } from "../zip.ts";

const manifest = (origin: string) => ({
  manifest_version: 3, name: "Spam Sentry", version: "1.0.0", description: "Check selected text for scams in Spam Sentry.",
  permissions: ["contextMenus", "activeTab", "scripting"], background: { service_worker: "background.js" },
  action: { default_title: "Check in Spam Sentry" }, icons: { 192: "icon.png" }, homepage_url: origin,
});
const background = (origin: string) => `const SITE = ${JSON.stringify(origin)};
// The text travels after "#", which browsers never send to a server.
const open = (text) => chrome.tabs.create({ url: SITE + "/scan" + (text ? "#t=" + encodeURIComponent(text.slice(0, 8000)) : "") });
chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: "check", title: "Check in Spam Sentry", contexts: ["selection"] }));
chrome.contextMenus.onClicked.addListener((info) => open(info.selectionText));
chrome.action.onClicked.addListener(async (tab) => {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection()) });
    open(r.result);
  } catch { open(""); }
});
`;

/** Packs a small Chrome/Edge extension that points at whichever address this copy is running on. */
export async function buildExtension(origin: string): Promise<Blob> {
  const icon = new Uint8Array(await (await fetch("/icon-192.png")).arrayBuffer());
  const text = (s: string) => new TextEncoder().encode(s);
  return zip([
    { name: "manifest.json", data: text(JSON.stringify(manifest(origin), null, 2)) },
    { name: "background.js", data: text(background(origin)) },
    { name: "icon.png", data: icon },
  ]);
}
