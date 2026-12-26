import { CanvasTexture, SRGBColorSpace } from "three";

const INK = "#16130c", RED = "#d4231b", AIR = "#17429b", PAPER = "#fffefa";
const FONT = '"Archivo Variable", "Arial Narrow", Arial, sans-serif';

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}
function texture(c: HTMLCanvasElement) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The red and blue parallelograms around an airmail envelope. */
function airmailEdge(g: CanvasRenderingContext2D, w: number, h: number, band: number) {
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.rect(band, band, w - band * 2, h - band * 2);
  g.clip("evenodd");
  const step = band * 1.5;
  for (let i = -Math.ceil(h / step) - 1, n = 0; i * step < w + h; i++, n++) {
    if (n % 2) continue;
    g.fillStyle = n % 4 ? AIR : RED;
    g.beginPath();
    g.moveTo(i * step, h);
    g.lineTo(i * step + step, h);
    g.lineTo(i * step + step + h, 0);
    g.lineTo(i * step + h, 0);
    g.fill();
  }
  g.restore();
}

export function inkStamp(g: CanvasRenderingContext2D, word: string, x: number, y: number, size: number, angle: number, color = RED) {
  const [c, k] = canvas(size * 3.6, size * 1.9);
  k.font = `900 ${size}px ${FONT}`;
  const w = Math.min(k.measureText(word).width, size * 2.7);
  k.strokeStyle = k.fillStyle = color;
  k.lineWidth = size * 0.09;
  k.translate(c.width / 2, c.height / 2);
  k.beginPath();
  k.roundRect(-w / 2 - size * 0.3, -size * 0.62, w + size * 0.6, size * 1.24, size * 0.14);
  k.stroke();
  k.textAlign = "center";
  k.textBaseline = "alphabetic";
  k.fillText(word, 0, size * 0.36, w);
  // Uneven ink: a repeatable scatter of gaps.
  k.globalCompositeOperation = "destination-out";
  let s = 11;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 420; i++) {
    k.globalAlpha = r() * 0.8;
    k.beginPath();
    k.arc((r() - 0.5) * c.width, (r() - 0.5) * c.height, r() * size * 0.026, 0, 7);
    k.fill();
  }
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.drawImage(c, -c.width / 2, -c.height / 2);
  g.restore();
}

/** Address side: stamp, postmark, address. Junk mail in the flock gets marked. */
export function addressSide(spam: boolean, size = 1024) {
  const [c, g] = canvas(1024, 700);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, 1024, 700);
  airmailEdge(g, 1024, 700, 34);
  // Postage stamp
  g.save();
  g.translate(790, 84);
  g.fillStyle = "#fff";
  g.shadowColor = "rgba(0,0,0,.25)";
  g.shadowBlur = 8;
  g.fillRect(0, 0, 150, 184);
  g.shadowBlur = 0;
  g.fillStyle = spam ? AIR : RED;
  g.fillRect(12, 12, 126, 160);
  g.fillStyle = "#ffcc00";
  g.beginPath();
  g.moveTo(34, 66); g.lineTo(116, 66); g.lineTo(116, 122); g.lineTo(34, 122);
  g.fill();
  g.strokeStyle = spam ? AIR : RED;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(34, 66); g.lineTo(75, 98); g.lineTo(116, 66);
  g.stroke();
  g.fillStyle = PAPER;
  for (let i = 0; i < 9; i++) for (const y of [0, 184]) { g.beginPath(); g.arc(9 + i * 16.5, y, 4.6, 0, 7); g.fill(); }
  for (let i = 0; i < 11; i++) for (const x of [0, 150]) { g.beginPath(); g.arc(x, 9 + i * 16.6, 4.6, 0, 7); g.fill(); }
  g.restore();
  // Postmark
  g.strokeStyle = g.fillStyle = "rgba(22,19,12,.72)";
  g.lineWidth = 4;
  for (const r of [70, 50]) { g.beginPath(); g.arc(690, 170, r, 0, 7); g.stroke(); }
  g.font = `700 24px ${FONT}`;
  g.textAlign = "center";
  g.fillText("08:15", 690, 179);
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    for (let x = 0; x <= 210; x += 6) g.lineTo(762 + x, 126 + i * 22 + Math.sin(x / 17) * 6);
    g.stroke();
  }
  // Address
  g.textAlign = "left";
  g.fillStyle = INK;
  g.font = `600 44px ${FONT}`;
  ["You", "Your inbox", "The internet"].forEach((l, i) => g.fillText(l, 330, 400 + i * 62));
  g.fillStyle = "rgba(22,19,12,.45)";
  g.font = `500 26px ${FONT}`;
  g.fillText(spam ? "From: a “friend”" : "From: a friend", 76, 104);
  if (spam) inkStamp(g, "SPAM", 250, 545, 118, -0.16);
  if (size === 1024) return texture(c);
  const [small, s] = canvas(size, Math.round(size * 0.684));
  s.drawImage(c, 0, 0, small.width, small.height);
  return texture(small);
}

/** Flap side, shared by the pocket and the flap. */
export function plainSide() {
  const [c, g] = canvas(1024, 700);
  g.fillStyle = "#fbf9f2";
  g.fillRect(0, 0, 1024, 700);
  airmailEdge(g, 1024, 700, 34);
  return texture(c);
}

export interface Sheet { texture: CanvasTexture; draw(progress: number, stamped: boolean): void }

/** The letter. Marks are drawn over the exact characters the detector flagged. */
export function letterSheet(head: string, text: string, marks: [number, number][]): Sheet {
  const W = 1280, H = 880, left = 84, size = 57, lead = 86, top = 268;
  const [c, g] = canvas(W, H);
  const font = `560 ${size}px ${FONT}`;
  g.font = font;
  // Wrap by hand to know where every character lands.
  const lines: { start: number; text: string }[] = [];
  let start = 0, line = "";
  for (const m of text.matchAll(/\S+\s*/g)) {
    if (line && g.measureText((line + m[0]).trimEnd()).width > W - left * 2) {
      lines.push({ start, text: line });
      line = "";
      start = m.index;
    }
    line += m[0];
  }
  lines.push({ start, text: line });
  const boxes = marks.flatMap(([a, b]) =>
    lines.flatMap((l, row) => {
      const s = Math.max(a, l.start), e = Math.min(b, l.start + l.text.trimEnd().length);
      if (s >= e) return [];
      const x = left + g.measureText(l.text.slice(0, s - l.start)).width;
      return [{ x, w: g.measureText(l.text.slice(s - l.start, e - l.start)).width, row }];
    }),
  );
  const tex = texture(c);
  let last = "";
  return {
    texture: tex,
    draw(progress, stamped) {
      const y = progress * H;
      const shown = boxes.filter((b) => top + b.row * lead < y).length;
      const state = `${shown}${stamped}`;
      if (state === last) return;
      last = state;
      g.fillStyle = PAPER;
      g.fillRect(0, 0, W, H);
      g.fillStyle = INK;
      g.fillRect(left, 158, W - left * 2, 4);
      g.font = `800 40px ${FONT}`;
      g.fillText(head, left, 122);
      for (const b of boxes) {
        const by = top + b.row * lead;
        if (by >= y) continue;
        g.fillStyle = "#ffcc00";
        g.fillRect(b.x - 7, by - 56, b.w + 14, 74);
        g.fillStyle = RED;
        g.fillRect(b.x - 7, by + 12, b.w + 14, 7);
      }
      g.fillStyle = INK;
      g.font = font;
      lines.forEach((l, i) => g.fillText(l.text, left, top + i * lead));
      if (stamped) inkStamp(g, "SPAM", 905, 700, 190, -0.17);
      tex.needsUpdate = true;
    },
  };
}
