import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Header } from "./components/Chrome.tsx";
import { Toasts } from "./components/Toasts.tsx";
import { AutoSync } from "./connect/AutoSync.tsx";
import { Landing } from "./pages/Landing.tsx";

const Scan = lazy(() => import("./pages/Scan.tsx"));
const Mailbox = lazy(() => import("./pages/Mailbox.tsx"));
const Reports = lazy(() => import("./pages/Reports.tsx"));
const Connect = lazy(() => import("./pages/Connect.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));

const TITLES: Record<string, string> = {
  "/": "Spam Sentry: check a message for scams",
  "/scan": "Check a message · Spam Sentry",
  "/mailbox": "Mailbox · Spam Sentry",
  "/reports": "Reports · Spam Sentry",
  "/connect": "Connect · Spam Sentry",
  "/settings": "Settings · Spam Sentry",
};

function OnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = TITLES[pathname] ?? "Page not found · Spam Sentry";
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page notice">
        <h1>This page stopped working</h1>
        <p>Nothing you saved is lost. Reload to carry on.</p>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}

function NotFound() {
  return (
    <main className="page notice">
      <h1>Return to sender</h1>
      <p>There's no page at this address.</p>
      <a className="btn" href="/">Go to the start page</a>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <a className="skip" href="#main">Skip to content</a>
      <OnNavigate />
      <Header />
      <AutoSync />
      <Boundary>
        <div id="main" tabIndex={-1}>
          <Suspense fallback={<main className="page" aria-busy="true" />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/scan" element={<Scan />} />
              <Route path="/mailbox" element={<Mailbox />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/connect" element={<Connect />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/inbox" element={<Navigate to="/mailbox" replace />} />
              <Route path="/dashboard" element={<Navigate to="/reports" replace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
      </Boundary>
      <Toasts />
    </BrowserRouter>
  );
}
