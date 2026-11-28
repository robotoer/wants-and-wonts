import { startApp } from "./start";
import { startAnalytics } from "./analytics-bootstrap";
import { captureImportFragment } from "./handoff/receive";
import { captureGiftFragment } from "./sync/gift-link";

// Take private import and gift fragments out of the address bar before the
// app or analytics starts. A reopened gift can be a same-document navigation.
captureImportFragment();
captureGiftFragment();
window.addEventListener("popstate", () => captureGiftFragment());
window.addEventListener("hashchange", () => captureGiftFragment());

startAnalytics();
startApp();
