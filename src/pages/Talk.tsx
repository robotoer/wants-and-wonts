/**
 * The route for conversations (spec §7c):
 * - `/talk?id=<id>`: a conversation saved in this browser;
 * - `/talk#c=<conversation>`: someone's link, merged into this browser's copy (CV-6, CV-8);
 * - `/discuss?encoded=…&encoded=…`: "Talk it through" from the Compare page, which
 *   opens the saved conversation for those menus or starts a new one (CV-2).
 * A new conversation is saved the first time anything is written in it.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ConversationList } from "../components/ConversationList";
import { CoachClient, createCoachClient } from "../conversation/coach";
import { isSupporter, useSync } from "../sync/context";
import { useSyncRuntime } from "../providers/Sync";
import { createBoxApi } from "../live/box-api";
import { createLiveStore } from "../live/live-store";
import { decodeCompareSlug, normalizeCompareEntry } from "../links/compare-slug";
import {
  Conversation,
  conversationFromLink,
  decodedMenus,
  findConversation,
  findMenuUpdates,
  loadConversation,
  loadMe,
  loadSeen,
  menuNames,
  mergeConversations,
  mergeNews,
  newConversation,
  readOldDiscussionInto,
  replaceMenu,
  saveConversation,
  saveMe,
  saveSeen,
} from "../conversation";
import { useStorage } from "../providers/Storage";
import { track } from "../analytics";
import { DiscussPage } from "./Discuss";
import { BoxSecrets, parseInvite } from "../live/box-crypto";
import { LiveError } from "../live/box-api";
import { joinLive } from "../live/live-session";
import { LiveDeps, useLive } from "../live/useLive";
import { platform } from "../platform";

type Loaded =
  | { kind: "ok"; conversation: Conversation; saved: boolean; notice?: string; linkMenus?: string[] }
  | { kind: "joining"; invite: BoxSecrets }
  | { kind: "join-failed"; reason: "expired" | "full" | "gone" | "offline" | "unavailable" | "failed" }
  | { kind: "missing" }
  | { kind: "broken" }
  | { kind: "too-few" }
  /** Nothing in the address: what Talk it through is, and conversations saved here. */
  | { kind: "start" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type ResolveEffect = {
  save: Conversation;
  removeOldKey?: string;
  trackMerge?: { comments: number; notes: number; menus: number };
};

type ResolvedRoute = {
  loaded: Loaded;
  effect?: ResolveEffect;
};

/** Purely works out which conversation the address is about, deferring storage & analytics side effects to an effect. */
const resolve = (hash: string, id: string | null, entries: string[]): ResolvedRoute => {
  if (hash.includes("live=")) {
    const invite = parseInvite(hash);
    return { loaded: invite ? { kind: "joining", invite } : { kind: "broken" } };
  }
  if (hash.includes("c=")) {
    const shared = conversationFromLink(hash);
    if (!shared) return { loaded: { kind: "broken" } };
    const local = loadConversation(shared.id);
    const merged = local ? mergeConversations(local, shared) : shared;
    const news = local ? mergeNews(local, merged) : null;
    const notice = !local
      ? "This conversation is now saved in this browser. Add your notes and comments, then send it back."
      : news && news.comments + news.notes + news.menus > 0
        ? `Brought up to date: ${[
            news.comments && plural(news.comments, "new comment"),
            news.notes && plural(news.notes, "changed note"),
            news.menus && plural(news.menus, "newer menu"),
          ]
            .filter(Boolean)
            .join(", ")}.`
        : "You already had everything in this link.";
    return {
      loaded: { kind: "ok", conversation: merged, saved: true, notice },
      effect: { save: merged, trackMerge: news ?? { comments: 0, notes: 0, menus: 0 } },
    };
  }
  if (id) {
    const c = loadConversation(id);
    return { loaded: c ? { kind: "ok", conversation: c, saved: true } : { kind: "missing" } };
  }
  if (entries.length === 0) return { loaded: { kind: "start" } };
  const valid = entries
    .map((e) => normalizeCompareEntry(e))
    .filter((e) => decodeCompareSlug(e) !== null);
  if (valid.length < 2) return { loaded: { kind: "too-few" } };
  const decoded = valid.map((e) => decodeCompareSlug(e)!);
  const existing = findConversation(decoded);
  if (existing) return { loaded: { kind: "ok", conversation: existing, saved: true, linkMenus: valid } };
  // Notes from before conversations existed move in (saved in effect).
  const fresh = newConversation(valid);
  const adopted = readOldDiscussionInto(fresh);
  if (adopted) {
    return {
      loaded: { kind: "ok", conversation: adopted.conversation, saved: true },
      effect: { save: adopted.conversation, removeOldKey: adopted.oldKey },
    };
  }
  return { loaded: { kind: "ok", conversation: fresh, saved: false } };
};

const JOIN_FAILED: Record<Extract<Loaded, { kind: "join-failed" }>["reason"], string> = {
  expired: "This invite has expired or was replaced by a newer one. Ask for a new invite link.",
  full: "This conversation already has as many devices as it can (16).",
  gone: "This conversation isn't shared live any more. Ask for a copy, or a new invite.",
  offline: "You're offline. Connect to the internet, then open the invite link again.",
  unavailable: "Live sharing isn't available in this browser.",
  failed: "Couldn't join. Try opening the invite link again in a moment.",
};

export const TalkRoute = ({ coach, live }: { coach?: CoachClient; live?: LiveDeps }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { documents } = useStorage();
  const entries = useMemo(() => params.getAll("encoded"), [params]);
  const id = params.get("id");

  const initial = useRef<ResolvedRoute | null>(null);
  if (initial.current === null) initial.current = resolve(location.hash, id, entries);
  const [loaded, setLoaded] = useState<Loaded>(() => initial.current!.loaded);
  const [pendingEffect, setPendingEffect] = useState<ResolveEffect | undefined>(() => initial.current!.effect);
  const committedEffect = useRef<ResolveEffect | undefined>(undefined);
  useEffect(() => {
    if (!pendingEffect || committedEffect.current === pendingEffect) return;
    committedEffect.current = pendingEffect;
    const saved = saveConversation(pendingEffect.save);
    if (saved && pendingEffect.removeOldKey) {
      try {
        localStorage.removeItem(pendingEffect.removeOldKey);
      } catch {
        // Harmless: the new conversation is already saved.
      }
    }
    if (pendingEffect.trackMerge) {
      track("conversation_merged", pendingEffect.trackMerge);
    }
  }, [pendingEffect]);
  // NT-27: opened from a notification; recorded once, then the marker leaves the address.
  useEffect(() => {
    if (params.get("from") !== "notification") return;
    track("notification_opened");
    const next = new URLSearchParams(params);
    next.delete("from");
    selfNavigation.current = true;
    navigate(`/talk?${next.toString()}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NT-11: an invite's key leaves the address bar before anything else happens.
  useLayoutEffect(() => {
    if (location.hash.includes("live=")) window.history.replaceState(window.history.state, "", location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // Joining from an invite (NT-12).
  const joining = useRef<{ invite: BoxSecrets; promise: ReturnType<typeof joinLive> } | null>(null);
  useEffect(() => {
    if (loaded.kind !== "joining") return;
    if (!live) {
      setLoaded({ kind: "join-failed", reason: "unavailable" });
      return;
    }
    let cancelled = false;
    // One join per invite, even when React runs this effect twice (StrictMode).
    const pending = (joining.current ??= { invite: loaded.invite, promise: joinLive(live, loaded.invite, loadConversation) });
    if (pending.invite !== loaded.invite) {
      joining.current = { invite: loaded.invite, promise: joinLive(live, loaded.invite, loadConversation) };
    }
    joining.current.promise.then(
      ({ conversation }) => {
        if (cancelled) return;
        saveConversation(conversation);
        track("live_joined", { outcome: "ok" });
        setLoaded({
          kind: "ok",
          conversation,
          saved: true,
          notice: "You've joined this conversation. Everyone's notes and comments show up here as they're made.",
        });
      },
      (e) => {
        if (cancelled) return;
        const reason =
          e instanceof LiveError
            ? e.reason === "bad_join" || e.reason === "invite_expired"
              ? "expired"
              : e.reason === "box_full"
                ? "full"
                : e.reason === "not_found"
                  ? "gone"
                  : e.reason === "offline"
                    ? "offline"
                    : "failed"
            : "failed";
        track("live_joined", { outcome: reason });
        setLoaded({ kind: "join-failed", reason });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [loaded, live]);
  // Re-resolve when the address changes from outside (a link, back/forward).
  const lastKey = useRef(location.key);
  const selfNavigation = useRef(false);
  useEffect(() => {
    if (lastKey.current === location.key) return;
    lastKey.current = location.key;
    if (selfNavigation.current) {
      selfNavigation.current = false;
      return;
    }
    const next = resolve(location.hash, id, entries);
    setLoaded(next.loaded);
    setPendingEffect(next.effect);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const conversationId = loaded.kind === "ok" ? loaded.conversation.id : null;
  const [me, setMe] = useState<number | null>(() => (conversationId ? loadMe(conversationId) : null));
  // When this device last looked, read once per conversation (before it's updated below).
  const seenFor = useRef<{ id: string; at: number } | null>(null);
  if (conversationId && seenFor.current?.id !== conversationId) {
    seenFor.current = { id: conversationId, at: loadSeen(conversationId) };
  }
  const seen = seenFor.current?.at ?? 0;
  useEffect(() => {
    if (!conversationId) return;
    setMe(loadMe(conversationId));
    // What's here now counts as seen next time.
    saveSeen(conversationId, Date.now());
  }, [conversationId]);

  // A link's conversation is saved now: show it at its own address (and drop the
  // payload from the address bar and history).
  useEffect(() => {
    if (loaded.kind === "ok" && loaded.saved && !id) {
      selfNavigation.current = true;
      navigate(`/talk?id=${loaded.conversation.id}`, { replace: true, state: location.state });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  if (loaded.kind === "joining") {
    return (
      <div className="discuss-page">
        <h1>Talk it through</h1>
        <p role="status">Joining the conversation…</p>
      </div>
    );
  }

  if (loaded.kind === "start") {
    return (
      <div className="discuss-page talk-start">
        <h1>Talk it through</h1>
        <p className="discuss-lead">
          A guided conversation about your answers: one difference at a time, easiest first, with
          prompts for each, notes for both of you, and a summary you keep.
        </p>
        <ol className="talk-start-steps">
          <li>Each of you fills in a menu.</li>
          <li>Compare them: send yours, open theirs.</li>
          <li>Press “Talk it through” on the comparison.</li>
        </ol>
        <div className="discuss-actions">
          <Link className="button button-primary" to="/compare">
            ▶ Compare two menus
          </Link>
          <Link className="button" to="/menu">
            Start a menu
          </Link>
        </div>
        <ConversationList />
      </div>
    );
  }

  if (loaded.kind !== "ok") {
    const message = loaded.kind === "join-failed" ? JOIN_FAILED[loaded.reason] : {
      missing: "This conversation isn't saved in this browser. It may have been deleted, or saved in another browser.",
      broken: "This conversation link is damaged or incomplete. Ask for it to be sent again.",
      "too-few": "A conversation needs two or more menus. Add them on the Compare page first.",
    }[loaded.kind];
    return (
      <div className="discuss-page">
        <h1>Talk it through</h1>
        <p>{message}</p>
        <div className="discuss-actions">
          <Link className="button" to="/compare">
            Go to Compare
          </Link>
          <Link className="button" to="/library">
            Your Library
          </Link>
        </div>
      </div>
    );
  }

  const { conversation } = loaded;
  const names = menuNames(decodedMenus(conversation));
  const compareParams = new URLSearchParams();
  conversation.menus.forEach((m) => compareParams.append("encoded", m.slug));
  const compareLink = `/compare?${compareParams.toString()}`;

  const onChange = (next: Conversation) => {
    if (!saveConversation(next)) return;
    if (!loaded.saved) track("conversation_saved", { source: "talk" });
    setLoaded({ ...loaded, conversation: next, saved: true });
  };

  return (
    <LiveDiscussPage
      key={conversation.id}
      liveDeps={live}
      conversation={conversation}
      onChange={onChange}
      names={names}
      compareLink={compareLink}
      coach={coach}
      me={me}
      onMe={(person) => {
        setMe(person);
        saveMe(conversation.id, person);
      }}
      seen={seen}
      notice={loaded.notice}
      menuUpdates={findMenuUpdates(conversation, Object.values(documents), loaded.linkMenus)}
      onUseMenu={(u) => onChange(replaceMenu(conversation, u.index, u.slug))}
    />
  );
};

/** The page with live sharing kept in step (NT-30), when this browser has it. */
const LiveDiscussPage = ({ liveDeps, ...props }: Parameters<typeof DiscussPage>[0] & { liveDeps?: LiveDeps }) => {
  const live = useLive(liveDeps, props.conversation, props.onChange, platform().publicOrigin);
  return <DiscussPage {...props} live={liveDeps ? live : undefined} />;
};

/** The box API and this browser's live store, made once. */
let services: Omit<LiveDeps, "authorizeAccount"> | null = null;
const liveServices = () =>
  (services ??= {
    api: createBoxApi({ origin: platform().kind === "web" ? "" : platform().publicOrigin }),
    store: createLiveStore(),
  });

/**
 * Conversations and "Talk it through" (spec §7b, §7c), with the AI coach for
 * supporters (docs/spec/coach.md): it signs its requests with sync's keys.
 */
export const ConnectedTalkRoute = () => {
  const { state } = useSync();
  const runtime = useSyncRuntime();
  // Recomputed whenever sync's state changes, which includes the moment the runtime
  // has its keys (the status can be known from storage before then).
  const coach = useMemo(() => {
    const authorize = isSupporter(state) ? runtime?.authorizer() : null;
    return authorize ? createCoachClient({ origin: "", authorize }) : undefined;
  }, [state, runtime]);
  // Live sharing (docs/spec/notifications.md): anyone can join; only supporters can start one.
  const live = useMemo((): LiveDeps => {
    const authorize = isSupporter(state) ? runtime?.authorizer() : null;
    return { ...liveServices(), authorizeAccount: authorize ?? null };
  }, [state, runtime]);
  return <TalkRoute coach={coach} live={live} />;
};
