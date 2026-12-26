import type { Worker } from "tesseract.js";

export type OcrProgress = (stage: "loading" | "reading", fraction: number) => void;

let worker: Promise<Worker> | null = null;
let report: OcrProgress = () => {};

function getWorker(): Promise<Worker> {
  worker ??= import("tesseract.js")
    .then(({ createWorker }) =>
      createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr",
        workerBlobURL: false,
        logger: (m) => report(m.status === "recognizing text" ? "reading" : "loading", m.progress),
      }),
    )
    .catch((e) => {
      worker = null; // Let the next attempt start over, e.g. after going back online.
      throw e;
    });
  return worker;
}

/** Greyscale, sensible size, dark text on light: what the reader was trained on. */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This image couldn't be opened. Try a PNG, JPG or WebP.");
  });
  const long = Math.max(bitmap.width, bitmap.height);
  const scale = long > 3000 ? 3000 / long : bitmap.width < 1000 ? Math.min(2, 3000 / long) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] = d[i + 1] = d[i + 2] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  if (sum / (d.length / 4) < 110) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export async function readImage(file: Blob, onProgress: OcrProgress): Promise<{ text: string; confidence: number }> {
  report = onProgress;
  onProgress("loading", 0);
  const canvas = await prepare(file);
  const w = await getWorker().catch(() => {
    throw new Error("The text reader couldn't load. Check your connection and try again.");
  });
  const { data } = await w.recognize(canvas);
  return { text: data.text.replace(/\n{3,}/g, "\n\n").trim(), confidence: data.confidence };
}
