/**
 * Supporter checkout options, error copy, session-storage plan memory (SY-60,
 * SY-61), and Stripe Checkout return confirmation polling hook (SY-69).
 */

import { useEffect, useRef, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { SupportAmount, SupportFrom, SupportPlan, track } from "../analytics";
import {
  CheckoutPlan,
  SUPPORTER_STATUSES,
  SyncAccount,
  SyncError,
  SyncErrorReason,
  SyncState,
} from "../sync/context";

export type SupportOption = {
  amount: SupportAmount;
  plan: SupportPlan;
  /** The server's plan id (SY-60). */
  checkoutPlan: CheckoutPlan;
  label: string;
  note: string;
};

/** Pay-what-you-want options (SY-60). Amounts are in US dollars. */
export const SUPPORT_OPTIONS: SupportOption[] = [
  { amount: 6, plan: "yearly", checkoutPlan: "supporter_6_yearly", label: "$6 / year", note: "Covers a few people's sync" },
  { amount: 12, plan: "yearly", checkoutPlan: "supporter_12_yearly", label: "$12 / year", note: "Suggested" },
  { amount: 24, plan: "yearly", checkoutPlan: "supporter_24_yearly", label: "$24 / year", note: "Keeps it free for others" },
  { amount: 30, plan: "lifetime", checkoutPlan: "supporter_30_lifetime", label: "$30 once", note: "Lifetime supporter" },
];

export const SUPPORT_FROM: readonly SupportFrom[] = ["nav", "share", "compare", "landing", "live", "coach"];

export const optionFor = (plan: CheckoutPlan | null | undefined) =>
  SUPPORT_OPTIONS.find((o) => o.checkoutPlan === plan);

/**
 * The plan chosen before leaving for Checkout, kept for this tab only: the return
 * URL carries just `checkout=done` or `=cancelled`, and a cancel has no server
 * status to read the plan from (SY-61). Only the plan id is kept, never a URL.
 */
export const CHECKOUT_PLAN_KEY = "support:checkout-plan";

export const rememberPlan = (plan: CheckoutPlan) => {
  try {
    sessionStorage.setItem(CHECKOUT_PLAN_KEY, plan);
  } catch {
    // Storage blocked: only the cancel event is lost.
  }
};

/** Reads and forgets the remembered plan. */
export const takeRememberedPlan = (): SupportOption | undefined => {
  try {
    const plan = sessionStorage.getItem(CHECKOUT_PLAN_KEY);
    sessionStorage.removeItem(CHECKOUT_PLAN_KEY);
    return optionFor(plan as CheckoutPlan | null);
  } catch {
    return undefined;
  }
};

/**
 * How long to wait between asks for the status after returning from Checkout:
 * about a minute in all (SY-69). Stripe's webhook usually lands within seconds.
 */
export const CONFIRM_BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 15000, 15000];

export const reasonOf = (error: unknown): SyncErrorReason =>
  error instanceof SyncError ? error.reason : "failed";

/** Plain words for a Checkout that couldn't start (SY-61). Nothing was charged in any of these. */
export const checkoutErrorText = (reason: SyncErrorReason): string => {
  switch (reason) {
    case "offline":
      // The server may have answered and the reply been lost, so say only what's sure:
      // no payment happens without Stripe's page. A sync code made just now is kept.
      return "We didn't get an answer from our server, so checkout didn't open. Nothing was charged. Check your connection and try again.";
    case "rate_limited":
      return "That was several tries in a short time. Nothing was charged. Please wait a minute and try again.";
    case "unavailable":
      return "Checkout isn't available here right now. Nothing was charged.";
    default:
      return "Something went wrong opening checkout. Nothing was charged. Please try again.";
  }
};

/** Plain words for a Customer Portal that couldn't open (SY-64). */
export const portalErrorText = (reason: SyncErrorReason): string => {
  switch (reason) {
    case "offline":
      // A portal session on its own changes nothing about the subscription.
      return "We didn't get an answer from our server. Nothing changed. Check your connection and try again.";
    case "rate_limited":
      return "That was several tries in a short time. Nothing changed. Please wait a minute and try again.";
    case "not_supporter":
      return "We couldn't find a subscription for this sync code. Nothing changed.";
    default:
      return "Something went wrong opening your subscription. Nothing changed. Please try again.";
  }
};

export type Returned = "done" | "cancelled" | null;
/** After `?checkout=done`: asking the server, confirmed, still unconfirmed after a minute, or sync isn't on here. */
export type Confirmation = "waiting" | "confirmed" | "slow" | "checking" | "no_sync";

/**
 * Handles returning from Stripe Checkout (`?checkout=done` or `=cancelled`):
 * cleans the URL, records analytics, and polls `refreshAccount()` with backoff
 * until the server confirms supporter status (SY-69).
 */
export const useCheckoutReturn = ({
  search,
  pathname,
  hash,
  locationState,
  navigate,
  state,
  refreshAccount,
}: {
  search: string;
  pathname: string;
  hash: string;
  locationState: unknown;
  navigate: NavigateFunction;
  state: SyncState;
  refreshAccount: () => Promise<SyncAccount | null>;
}) => {
  const refreshRef = useRef(refreshAccount);
  useEffect(() => {
    refreshRef.current = refreshAccount;
  });

  const [returned] = useState<Returned>(() => {
    const value = new URLSearchParams(search).get("checkout");
    return value === "done" || value === "cancelled" ? value : null;
  });
  const [confirmation, setConfirmation] = useState<Confirmation>("waiting");
  const [round, setRound] = useState(0);
  /** The account as the server last told this page, when it's fresher than `state` (after a return or a 409). */
  const [fetchedAccount, setFetchedAccount] = useState<SyncAccount | null>(null);
  const completedSent = useRef(false);
  const returnNotice = useRef<HTMLDivElement>(null);

  // Take `?checkout=…` out of the address, so a reload or a bookmark doesn't replay it.
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (!params.has("checkout")) return;
    params.delete("checkout");
    const nextSearch = params.toString();
    navigate(
      { pathname, search: nextSearch ? `?${nextSearch}` : "", hash },
      { replace: true, state: locationState }
    );
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (returned === "cancelled") {
      const option = takeRememberedPlan();
      if (option) track("checkout_cancelled", { amount_usd: option.amount, plan: option.plan });
    } else if (returned === "done") {
      // The server's plan is the one that counts now.
      takeRememberedPlan();
    }
    if (returned) returnNotice.current?.focus();
  }, [returned]);

  const confirm = (account: SyncAccount) => {
    setFetchedAccount(account);
    setConfirmation("confirmed");
    const option = optionFor(account.plan);
    if (option && !completedSent.current) {
      completedSent.current = true;
      track("checkout_completed", { amount_usd: option.amount, plan: option.plan });
    }
  };

  // Ask the server until it reports a supporter status, backing off, for about a minute.
  const ready = state.kind !== "loading";
  const syncOff = state.kind === "off" || state.kind === "unsupported";
  useEffect(() => {
    if (returned !== "done" || !ready || round > 0) return;
    if (syncOff) {
      setConfirmation("no_sync");
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const check = async () => {
      let account: SyncAccount | null = null;
      try {
        account = await refreshRef.current();
      } catch {
        // Offline or rate limited: try again on the next step.
      }
      if (stopped) return;
      if (account && SUPPORTER_STATUSES.includes(account.status)) return confirm(account);
      if (attempt >= CONFIRM_BACKOFF_MS.length) return setConfirmation("slow");
      timer = setTimeout(check, CONFIRM_BACKOFF_MS[attempt++]);
    };
    void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned, ready, syncOff, round]);

  const checkAgain = async () => {
    setRound((r) => r + 1);
    setConfirmation("checking");
    let account: SyncAccount | null = null;
    try {
      account = await refreshRef.current();
    } catch {
      // Same as not confirmed yet.
    }
    if (account && SUPPORTER_STATUSES.includes(account.status)) confirm(account);
    else setConfirmation("slow");
  };

  return {
    returned,
    confirmation,
    fetchedAccount,
    setFetchedAccount,
    returnNotice,
    checkAgain,
  };
};
