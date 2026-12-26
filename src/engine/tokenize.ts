/**
 * Splits a message into features. Training and the browser both import this
 * file, so a message is always read the same way in both places.
 */
export interface Token {
  /** Normalised form used as the model key, e.g. "free" or "#money". */
  key: string;
  start: number;
  end: number;
}

const MAX_CHARS = 20_000;

// Characters that render as nothing. Senders use them to split up trigger words.
const INVISIBLE = "\\u200b\\u200c\\u200d\\u2060\\ufeff\\u00ad";
export const INVISIBLE_RE = new RegExp(INVISIBLE.split(/(?=\\u)/).join("|"), "g");

const TOKEN_RE = new RegExp(
  [
    /(?<url>(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|info|biz|co|io|ly|me|top|xyz|shop|online|site|club|icu|click|link|live|vip|app|gg|uk|in|ru|cn)(?:\/[^\s<>"')\]]*)?(?![\w@.]))/,
    /(?<email>[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/,
    /(?<money>(?:[$£€₹¥]|\b(?:usd|eur|gbp|inr|rs\.?)\s?)\s?\d[\d,.]*(?:\s?(?:k|m|million|billion)\b)?|\b\d[\d,.]*\s?(?:dollars|pounds|euros|usd|eur|gbp|rupees)\b)/,
    /(?<percent>\b\d+(?:\.\d+)?\s?%)/,
    /(?<phone>\+?\d[\d\s().-]{8,16}\d)/,
    /(?<word>[\p{L}](?:[\p{L}\p{M}0-9$@INVIS]*[\p{L}\p{M}0-9])?(?:['’]\p{L}{1,3})?)/u,
    /(?<num>\d+)/,
    /(?<bang>!{2,}|\?{2,}|\${2,})/,
  ]
    .map((r) => r.source.replace("INVIS", INVISIBLE))
    .join("|"),
  "giu",
);

const LOOKALIKES: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", і: "i", ѕ: "s", ԁ: "d", ո: "n",
  α: "a", ο: "o", ρ: "p", ν: "v", ι: "i", κ: "k", τ: "t",
};
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

/** True when a word mixes Latin letters with Cyrillic or Greek lookalikes. */
export const mixesAlphabets = (w: string) => /[a-z]/i.test(w) && /[\u0370-\u03ff\u0400-\u04ff\u0500-\u058f]/.test(w);

/** True for "fr33" or "V1agra", false for "mp3", "h264" or "covid19". */
export const isDisguised = (w: string) => (/[a-z][01345@$]+[a-z]/i.test(w) || /^[a-z]{2,}(?:33|00)$/i.test(w)) && !/\d{3,}/.test(w) && !/[2689]/.test(w);

export function normaliseWord(raw: string): string {
  let w = raw.replace(INVISIBLE_RE, "").normalize("NFKC").toLowerCase().replace(/’/g, "'");
  if (mixesAlphabets(w)) w = w.replace(/./gu, (c) => LOOKALIKES[c] ?? c);
  if (isDisguised(w)) w = w.replace(/[013457@$]/g, (c) => LEET[c] ?? c);
  return w;
}

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.slice(0, MAX_CHARS).matchAll(TOKEN_RE)) {
    const g = m.groups!;
    const start = m.index;
    const end = start + m[0].length;
    let key: string;
    if (g.word) {
      key = normaliseWord(g.word);
      if (key.length > 24) key = "#gibberish";
    } else if (g.url) key = "#link";
    else if (g.email) key = "#address";
    else if (g.money) key = "#money";
    else if (g.percent) key = "#percent";
    else if (g.phone) key = "#phone";
    else if (g.num) key = g.num.length >= 4 && g.num.length <= 8 ? "#code" : "#num";
    else key = "#" + m[0][0].repeat(2);
    out.push({ key, start, end });
  }
  return out;
}

/** Unique single tokens and neighbouring pairs, each with the places it occurs. */
export function features(text: string): Map<string, [number, number][]> {
  const tokens = tokenize(text);
  const map = new Map<string, [number, number][]>();
  const add = (k: string, s: number, e: number) => {
    const spans = map.get(k);
    if (spans) spans.push([s, e]);
    else map.set(k, [[s, e]]);
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    add(t.key, t.start, t.end);
    const next = tokens[i + 1];
    if (next && next.start - t.end <= 3) add(`${t.key} ${next.key}`, t.start, next.end);
  }
  return map;
}
