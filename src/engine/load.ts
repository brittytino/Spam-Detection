import type { Classifier } from "./classify.ts";

let pending: Promise<Classifier> | null = null;

/** The word model is its own download, fetched the first time something needs it. */
export function loadClassifier(): Promise<Classifier> {
  pending ??= Promise.all([import("./classify.ts"), import("./model.json")])
    .then(([m, file]) => new m.Classifier(file.default))
    .catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}
