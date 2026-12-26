import { useSyncExternalStore } from "react";
import { toasts } from "../toast.ts";

export function Toasts() {
  const list = useSyncExternalStore(toasts.subscribe, toasts.get);
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={t.bad ? "toast bad" : "toast"}>
          <span>{t.text}</span>
          {t.undo && <button onClick={() => { t.undo!(); toasts.close(t.id); }}>Undo</button>}
        </div>
      ))}
    </div>
  );
}
