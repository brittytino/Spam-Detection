interface Toast { id: number; text: string; bad?: boolean; undo?: () => void }
let list: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const set = (l: Toast[]) => { list = l; listeners.forEach((f) => f()); };

export const toasts = {
  get: () => list,
  subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
  close: (id: number) => set(list.filter((t) => t.id !== id)),
};
export function toast(text: string, options: { bad?: boolean; undo?: () => void } = {}) {
  const id = next++;
  set([...list.slice(-2), { id, text, ...options }]);
  setTimeout(() => toasts.close(id), options.undo || options.bad ? 7000 : 4000);
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
