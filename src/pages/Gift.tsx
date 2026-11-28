import "./Gift.css";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { SyncErrorReason, useSync } from "../sync/context";
import { forgetGift, pendingGift, subscribeToGift } from "../sync/gift-link";
import type { SyncSettingsState } from "./SyncSettings";
import { ERROR_TEXT, UNSUPPORTED_TEXT, errorReason } from "./sync-copy";

const TERMINAL_ERRORS: readonly SyncErrorReason[] = ["gift_unavailable", "gift_account_ineligible", "already_supporter"];

export const GiftPage = ({ token, onClaimed }: { token: string | null; onClaimed: () => void }) => {
  const { state, redeemGift } = useSync();
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [reason, setReason] = useState<SyncErrorReason | null>(null);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const claim = async () => {
    if (!token || inFlight.current) return;
    inFlight.current = true;
    setClaiming(true);
    setReason(null);
    try {
      await redeemGift(token);
      setClaimed(true);
      onClaimed();
    } catch (error) {
      setReason(errorReason(error));
    } finally {
      inFlight.current = false;
      setClaiming(false);
    }
  };

  useEffect(() => {
    if (claimed) heading.current?.focus();
  }, [claimed]);

  return (
    <main className="gift-page">
      <h1 ref={heading} tabIndex={-1}>{claimed ? "You’re a lifetime supporter" : "Claim your supporter gift"}</h1>
      {claimed ? (
        <>
          <p>Lifetime supporter access is active. You can find and save your private sync code in Sync settings.</p>
          <div className="gift-actions">
            <Link to="/sync" className="button button-primary">Open Sync settings</Link>
            <Link to="/library" className="button">Go to my menus</Link>
          </div>
        </>
      ) : !token ? (
        <>
          <p>Open the original gift link from the sender.</p>
          <Link to="/" className="button">Go to homepage</Link>
        </>
      ) : state.kind === "unsupported" ? (
        <>
          <p>{UNSUPPORTED_TEXT[0]}</p>
          <p>Open the original gift link in a browser that supports Sync.</p>
        </>
      ) : (
        <>
          <p>This private link gives one person lifetime supporter access, free of charge.</p>
          <p>Claiming enables Sync with your browser’s own code. Your menus are encrypted on this device before upload.</p>
          {state.kind === "off" && (
            <p>
              Already use Sync on another device?{" "}
              <Link to="/sync" state={{ enterCode: true } satisfies SyncSettingsState}>Enter your existing sync code</Link>,
              then reopen your original gift link.
            </p>
          )}
          {reason && <p role="alert">{ERROR_TEXT[reason]}</p>}
          <div className="gift-actions">
            {(!reason || !TERMINAL_ERRORS.includes(reason)) && (
              <button className="button-primary" type="button" onClick={claim} disabled={claiming || state.kind === "loading"}>
                {claiming ? "Claiming…" : "Claim lifetime access"}
              </button>
            )}
            {reason === "already_supporter" && <Link to="/sync" className="button">Open Sync settings</Link>}
          </div>
        </>
      )}
    </main>
  );
};

export const GiftRoute = () => {
  const { version, token } = useSyncExternalStore(subscribeToGift, pendingGift, pendingGift);
  return <GiftPage key={version} token={token} onClaimed={() => forgetGift(version)} />;
};
