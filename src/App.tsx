import { useEffect, useMemo, useRef } from "react";
import "./App.css";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Navbar } from "./components/Navbar";
import { CompareRoute } from "./pages/CompareRoute";
import { FeedbackPage } from "./pages/Feedback";
import { GiftRoute } from "./pages/Gift";
import { ImportPage } from "./pages/Import";
import { LandingPage } from "./pages/Landing";
import { LibraryRoute } from "./pages/Library";
import { MenuRoute } from "./pages/MenuRoute";
import { PairPage } from "./pages/Pair";
import { SupportPage } from "./pages/Support";
import { SyncSettingsRoute } from "./pages/SyncSettingsRoute";
import { ConnectedTalkRoute } from "./pages/Talk";
import { platform } from "./platform";
import { useStorage } from "./providers/Storage";
import { GIFT_PATH } from "./sync/gift-link";
import { currentCampaign } from "./visit";

/** Landing page with the number of saved menus (for a "My menus" shortcut). */
const WrappedLandingPage = () => {
  const { documents } = useStorage();
  return <LandingPage savedCount={Object.keys(documents).length} />;
};

/**
 * Main application component: navigation bar, route table, privacy-safe page_view
 * analytics, and feedback footer.
 */
export const App = () => {
  const landingPage = useMemo(() => <WrappedLandingPage />, []);
  const libraryPage = useMemo(() => <LibraryRoute />, []);
  const menuPage = useMemo(() => <MenuRoute />, []);
  const comparePage = useMemo(() => <CompareRoute />, []);

  const location = useLocation();

  // The page before this one (origin + path), reported as this page's referrer.
  const previousPage = useRef<string | null>(null);
  useEffect(() => {
    // Report the page path only. The query string holds the menu itself (including
    // the person's answers) and must never be sent to analytics.
    const page = window.location.origin + location.pathname;
    // The first page view carries the visit's plain campaign tags, so GA can say
    // which post or link brought it (src/visit.ts); later ones don't need them.
    const campaign = previousPage.current === null ? currentCampaign() : "";
    // Every later event reports this page, not the one the app was first loaded on
    // (index.html's config). The first page keeps the referrer index.html set.
    const referrer = previousPage.current;
    window.gtag?.("set", {
      page_location: page + campaign,
      ...(referrer && referrer !== page ? { page_referrer: referrer } : {}),
    });
    window.gtag?.("event", "page_view", {
      page_path: location.pathname,
      page_location: page + campaign,
    });
    previousPage.current = page;
  }, [location.pathname]);

  return (
    <div className="app">
      <Navbar
        title="Wants & Won'ts"
        links={[
          { to: "/library", text: "Library" },
          { to: "/menu", text: "New menu" },
          { to: "/compare", text: "Compare" },
          ...(platform().support ? [{ to: "/support", text: "Support", state: { supportFrom: "nav" } }] : []),
        ]}
      />
      <Routes>
        <Route path="/" element={landingPage} />
        <Route path="/library" element={libraryPage} />
        <Route path="/menu" element={menuPage} />
        <Route path="/compare" element={comparePage} />
        <Route path="/discuss" element={<ConnectedTalkRoute />} />
        <Route path="/talk" element={<ConnectedTalkRoute />} />
        {platform().support && <Route path="/support" element={<SupportPage />} />}
        <Route path="/sync" element={<SyncSettingsRoute />} />
        <Route path="/pair" element={<PairPage />} />
        {platform().support && <Route path={GIFT_PATH} element={<GiftRoute />} />}
        <Route path="/import" element={<ImportPage />} />
        {platform().kind === "web" && <Route path="/feedback" element={<FeedbackPage />} />}
        <Route path="/about" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Testers' reports (src/pages/Feedback.tsx). Only on the website: it posts to its own server. */}
      {platform().kind === "web" && location.pathname !== "/feedback" && (
        <footer className="app-footer">
          <Link to="/feedback" state={{ feedbackFrom: location.pathname }}>
            Report a problem or suggest something
          </Link>
        </footer>
      )}
    </div>
  );
};
