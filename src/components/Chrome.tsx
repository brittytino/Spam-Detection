import { Settings2 } from "lucide-react";
import { Link, NavLink } from "react-router";
import { useStore } from "../store.ts";

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="Spam Sentry, start page">
      <svg viewBox="8 14 52 44" width="38" height="32" aria-hidden="true">
        <path d="M10 18h44v30H10z" fill="#fffefa" />
        <path d="M10 48V18l22 17 22-17v30zM10 18h44" fill="none" stroke="#16130c" strokeWidth="4.5" strokeLinejoin="round" />
        <circle cx="48" cy="46" r="10" fill="#d4231b" />
        <path d="m44 42 8 8m0-8-8 8" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      </svg>
      <span>Spam Sentry</span>
    </Link>
  );
}

export function Header() {
  const unread = useStore().messages.filter((m) => m.folder === "inbox" && !m.read).length;
  return (
    <header className="top">
      <Logo />
      <nav aria-label="Main">
        <NavLink to="/scan">Check</NavLink>
        <NavLink to="/mailbox">Mailbox{unread > 0 && <b aria-label={`${unread} unread`}>{unread}</b>}</NavLink>
        <NavLink to="/reports">Reports</NavLink>
        <NavLink to="/connect">Connect</NavLink>
        <NavLink to="/settings" aria-label="Settings" title="Settings"><Settings2 /></NavLink>
      </nav>
    </header>
  );
}
