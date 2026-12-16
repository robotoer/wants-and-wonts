/**
 * Push notification state & actions for a live shared conversation (NT-20…NT-22, NT-28).
 *
 * Pre-prepares push support before a user tap so Safari's user-gesture requirement
 * for `Notification.requestPermission()` / subscription is preserved.
 */

import { MutableRefObject, useEffect, useRef, useState } from "react";
import { track } from "../analytics";
import type { AsyncQueue } from "../lib/async-queue";
import { platform } from "../platform";
import { LiveError } from "./box-api";
import type { LiveEntry } from "./live-store";
import { PushPrepared, disablePush, enablePush, preparePush, pushSupport } from "./push";
import type { LiveDeps } from "./useLive";

export type NotifyState =
  | "off"
  | "on"
  | "working"
  | "unsupported"
  | "home-screen"
  | "denied"
  | "unavailable"
  | "error";

export const useLiveNotify = ({
  deps,
  live,
  entry,
  entryRef,
  commit,
  enqueue,
}: {
  deps: LiveDeps | undefined;
  live: boolean;
  entry: LiveEntry | null;
  entryRef: MutableRefObject<LiveEntry | null>;
  commit: (next: LiveEntry | null) => void;
  enqueue: AsyncQueue;
}) => {
  const prepared = useRef<PushPrepared | null>(null);
  const [notifyWork, setNotifyWork] = useState<"idle" | "working" | "error" | "unavailable" | "denied">("idle");

  // Get push ready before any tap (Safari needs the subscribe call straight from it).
  const support = typeof window === "undefined" ? "unsupported" : pushSupport();
  useEffect(() => {
    if (!deps || !live || support !== "ok" || prepared.current) return;
    let cancelled = false;
    preparePush(deps.api).then(
      (p) => {
        if (!cancelled) prepared.current = p;
      },
      (e) => !cancelled && setNotifyWork(e instanceof LiveError && e.reason === "push_unavailable" ? "unavailable" : "idle")
    );
    return () => {
      cancelled = true;
    };
  }, [deps, live, support]);

  const state: NotifyState =
    notifyWork === "working" || notifyWork === "error" || notifyWork === "unavailable" || notifyWork === "denied"
      ? notifyWork
      : support !== "ok"
        ? support
        : entry?.push
          ? "on"
          : "off";

  const getPreparedRegistration = (): ServiceWorkerRegistration | null => {
    const ready = prepared.current;
    return ready && "registration" in ready ? ready.registration : null;
  };

  return {
    getPreparedRegistration,
    notify: {
      state,
      enable: () => {
        const current = entryRef.current;
        if (!deps || !current) return;
        // Ask first, straight from the tap; then subscribe and register with the box.
        // (In the store apps, the operating system asks inside enablePush.)
        const permission: Promise<NotificationPermission> = platform().nativePush
          ? Promise.resolve("granted")
          : window.Notification.permission === "granted"
            ? Promise.resolve("granted")
            : window.Notification.requestPermission();
        setNotifyWork("working");
        void enqueue(async () => {
          try {
            if ((await permission) !== "granted") return setNotifyWork("denied");
            const ready = prepared.current ?? (prepared.current = await preparePush(deps.api));
            const next = await enablePush(deps, entryRef.current ?? current, ready);
            commit(next);
            setNotifyWork("idle");
            track("notifications_enabled", { channel: "webpush" });
          } catch (e) {
            setNotifyWork(
              e instanceof LiveError && e.reason === "push_unavailable"
                ? "unavailable"
                : e instanceof LiveError && e.reason === "permission_denied"
                  ? "denied"
                  : "error"
            );
          }
        });
      },
      disable: async () => {
        const current = entryRef.current;
        if (!deps || !current) return;
        setNotifyWork("working");
        await enqueue(async () => {
          try {
            commit(await disablePush(deps, entryRef.current ?? current, getPreparedRegistration()));
            setNotifyWork("idle");
            track("notifications_disabled");
          } catch {
            setNotifyWork("error");
          }
        });
      },
    },
  };
};
