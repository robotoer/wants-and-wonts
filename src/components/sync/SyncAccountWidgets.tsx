/**
 * Supporter account status, subscription portal trigger, and notice filtering
 * for Sync settings (SY-64…SY-67).
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { leavePage } from "../../pages/leave-page";
import { NOTICE_TEXT, PLAN_TEXT, errorReason, errorText, formatDate } from "../../pages/sync-copy";
import { SyncAccount, SyncNotice, SyncState, useSync } from "../../sync/context";

/** Supporter status (SY-64…SY-67), or what's missing for it. */
export const AccountStatus = ({ account }: { account: SyncAccount | null }) => {
  if (!account) return <p>Sync is on. Checking your supporter status…</p>;
  const purgeWarning = account.purgeSoon && account.purgeAt !== null && (
    <p className="sync-warning">
      Your synced menus will be deleted from the server on {formatDate(account.purgeAt)}. Support again before
      then to keep them. Menus on this device won't be affected.
    </p>
  );
  switch (account.status) {
    case "none":
      return (
        <>
          <p>{NOTICE_TEXT.not_supporter} Your menus are safe on this device meanwhile.</p>
          <p>
            <Link className="button button-primary" to="/support">
              Support the project
            </Link>
          </p>
        </>
      );
    case "lapsed":
      return (
        <>
          <p>
            Your supporter plan has ended, so sync is read-only. This device can still download your synced menus,
            but changes made here aren't uploaded. Menus on this device aren't affected.
          </p>
          {purgeWarning ||
            (account.purgeAt !== null && (
              <p>
                Your synced menus will be deleted from the server on {formatDate(account.purgeAt)}, unless you support
                again before then.
              </p>
            ))}
          <p>
            <Link className="button button-primary" to="/support">
              Support again
            </Link>
          </p>
        </>
      );
    case "past_due":
      return (
        <>
          <p>
            You're a supporter. Thank you! Your last payment didn't go through. Stripe will try again, and sync keeps
            working meanwhile. You can change your card with Manage subscription.
          </p>
          {purgeWarning}
        </>
      );
    case "lifetime":
      return <p>You're a lifetime supporter. Thank you!</p>;
    case "active":
      return (
        <>
          <p>
            You're a supporter. Thank you!
            {account.plan && ` Your plan: ${PLAN_TEXT[account.plan]}`}
            {account.plan &&
              account.renewsAt !== null &&
              `, ${account.cancelAtPeriodEnd ? "ends" : "renews"} on ${formatDate(account.renewsAt)}`}
            {account.plan && "."}
          </p>
          {purgeWarning}
        </>
      );
  }
};

/** "Manage subscription" (SY-64): Stripe's Customer Portal. */
export const ManageSubscription = () => {
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <p>Change your card, see invoices or cancel, on Stripe's page.</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            leavePage(await sync.manageSubscription());
          } catch (err) {
            setError(errorReason(err) === "not_supporter" ? "There's no subscription to manage yet." : errorText(err));
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening Stripe…" : "Manage subscription"}
      </button>
      {error && (
        <p className="sync-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};

/** Notices the status above doesn't already explain. */
export const noticesToShow = (state: Extract<SyncState, { kind: "on" }>): SyncNotice[] =>
  state.notices.filter(
    (notice) =>
      !(notice === "not_supporter" && state.account?.status === "none") &&
      !(notice === "read_only" && state.account?.status === "lapsed")
  );
