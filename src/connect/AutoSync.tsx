import { useEffect } from "react";
import { messageOf, toast } from "../toast.ts";
import { connected, NAMES, preferences, sync, useMailboxes, type Provider } from "./mailboxes.ts";

const EVERY = 5 * 60_000;

/** Checks connected mailboxes for new mail while the app is open, for people who turned that on. */
export function AutoSync() {
  const version = useMailboxes();
  useEffect(() => {
    const on = (["gmail", "outlook"] as Provider[]).filter((p) => connected(p) && preferences(p).auto);
    if (!on.length) return;
    const run = () => on.forEach((p) => sync(p).then((added) => {
      const spam = added.filter((m) => m.folder === "spam").length;
      if (added.length) toast(`${NAMES[p]}: ${added.length} new, ${spam} of them spam`);
    }, (e) => toast(messageOf(e), { bad: true })));
    const timer = setInterval(run, EVERY);
    return () => clearInterval(timer);
  }, [version]);
  return null;
}
