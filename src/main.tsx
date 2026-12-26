import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

// After a new deploy, a tab left open may ask for a file that no longer exists. Reload once.
window.addEventListener("vite:preloadError", () => {
  const last = Number(sessionStorage.getItem("reloaded") ?? 0);
  if (Date.now() - last < 30_000) return;
  sessionStorage.setItem("reloaded", String(Date.now()));
  location.reload();
});
if (import.meta.env.PROD && "serviceWorker" in navigator)
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

createRoot(document.getElementById("root")!).render(<App />);
