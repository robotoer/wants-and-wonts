/**
 * Intro & plan view (`view.kind === "intro"`) for "Talk it through".
 */

import { ReactNode, RefObject } from "react";
import { Link } from "react-router-dom";
import { track } from "../../analytics";
import {
  Conversation,
  GROUND_RULES,
  MenuUpdate,
  Part,
  Topic,
  isTopicCovered,
  minutesFor,
  moveTopic,
  saveCoachGuide,
  setTitle,
  settingsOf,
  topicLabel,
  updatePart,
  updateSettings,
} from "../../conversation";
import type { CoachClient } from "../../conversation/coach";
import { tipsIn } from "../../conversation/tips";
import { LivePanel } from "../../live/LivePanel";
import type { Live } from "../../live/useLive";
import { platform } from "../../platform";
import { AgendaSettings, hasMenuNotes } from "../AgendaSettings";
import { TipCard, TipsPanel, WhoAmI } from "../ConversationParts";
import { AiPrepTeaser, CoachPanel, SafetyNote } from "./CoachPanel";

export type PlannedPart = { part: Part | null; topics: Topic[] };

export const DiscussIntroView = ({
  headingRef,
  conversation,
  agenda,
  parts,
  names,
  me,
  onMe,
  unread,
  covered,
  nextOpen,
  triage,
  compareLink,
  menuUpdates,
  onUseMenu,
  notice,
  live,
  coach,
  linkCopied,
  onShare,
  onChange,
  withPlan,
  onStart,
  onOpenTriage,
  onOpenSummary,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  conversation: Conversation;
  agenda: Topic[];
  parts: PlannedPart[];
  names: string[];
  me: number | null;
  onMe: (person: number | null) => void;
  unread: number;
  covered: number;
  nextOpen: { part: number; index: number };
  triage: boolean;
  compareLink: string;
  menuUpdates: MenuUpdate[];
  onUseMenu?: (update: MenuUpdate) => void;
  notice?: ReactNode;
  live?: Live;
  coach?: CoachClient;
  linkCopied: boolean;
  onShare: (method: "share" | "copy") => Promise<void>;
  onChange: (next: Conversation) => void;
  withPlan: (edit: (c: Conversation) => Conversation) => void;
  onStart: (at: { part: number; index: number }) => void;
  onOpenTriage: () => void;
  onOpenSummary: () => void;
}) => {
  const settings = settingsOf(conversation);
  const byKind = [...new Set(agenda.map(topicLabel))].map((info) => ({
    ...info,
    count: agenda.filter((t) => topicLabel(t) === info).length,
  }));
  const totalMinutes = parts.reduce((sum, p) => sum + (p.topics.length > 0 ? minutesFor(p.topics.length) : 0), 0);
  const checkInCount = agenda.filter((t) => t.kind === "check-in").length;

  return (
    <div className="discuss-page">
      <h1 tabIndex={-1} ref={headingRef}>
        Talk it through
      </h1>
      {notice && (
        <p className="conv-notice" role="status">
          {notice}
        </p>
      )}
      <p className="discuss-lead">
        {names.join(" & ")}: {agenda.length} topic{agenda.length === 1 ? "" : "s"}
        {parts.length > 1 ? ` in ${parts.filter((p) => p.part).length} parts` : ""}, about{" "}
        {totalMinutes} minutes in all.{" "}
        {settings.order === "hardest"
          ? "Start with the hardest, while you're fresh, and end on what you share."
          : "Start with something you share, then work towards the harder ones."}{" "}
        You can stop any time; everything is saved in this browser.
      </p>
      <div className="conv-header-row">
        <label className="conv-title">
          <span>Conversation name</span>
          <input value={conversation.title} maxLength={120} onChange={(e) => onChange(setTitle(conversation, e.target.value))} />
        </label>
        <WhoAmI names={names} me={me} onMe={onMe} label="On this device, I'm" />
      </div>
      {unread > 0 && (
        <p className="conv-unread" role="status">
          💬 {unread} new comment{unread === 1 ? "" : "s"} since you last looked. They're marked "new" on their
          topics.
        </p>
      )}
      {menuUpdates.length > 0 && onUseMenu && (
        <div className="conv-menu-updates" role="status">
          {menuUpdates.map((u) => (
            <p key={u.index}>
              {u.name}'s menu has changed since this conversation started.{" "}
              <button type="button" onClick={() => onUseMenu(u)}>
                Use the latest version
              </button>
            </p>
          ))}
        </div>
      )}
      <ul className="discuss-kinds">
        {byKind.map((k) => (
          <li key={k.label}>
            <strong>{k.count}</strong> {k.label}: {k.intro}
          </li>
        ))}
      </ul>
      {settings.include.open && checkInCount > 0 && checkInCount < agenda.length && (
        <div className="conv-unanswered-callout">
          <span>
            {checkInCount} topic{checkInCount === 1 ? " isn't" : "s aren't"} answered by everyone yet.
          </span>
          <button
            type="button"
            onClick={() => {
              track("conversation_settings_changed", { setting: "include" });
              onChange(updateSettings(conversation, { include: { ...settings.include, open: false } }));
            }}
          >
            Leave unanswered items out for now
          </button>
        </div>
      )}
      <h2>Before you start</h2>
      <ol className="discuss-rules">
        {GROUND_RULES.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
      <TipCard tip={tipsIn("before")[0]} heading="First" />
      <TipsPanel />

      <div className="discuss-actions">
        {triage && (
          <button
            type="button"
            className="button-primary"
            onClick={onOpenTriage}
          >
            ▶ Plan it one topic at a time
          </button>
        )}
        <button
          type="button"
          className={triage ? undefined : "button-primary"}
          onClick={() => onStart(covered > 0 ? nextOpen : { part: 0, index: 0 })}
        >
          {covered > 0
            ? `${triage ? "" : "▶ "}Continue (${covered} of ${agenda.length} done)`
            : triage
              ? "Skip planning: start talking"
              : "▶ Start"}
        </button>
        {covered > 0 && (
          <button type="button" onClick={onOpenSummary}>
            See notes so far
          </button>
        )}
        <Link className="button" to={compareLink}>
          Back to the comparison
        </Link>
      </div>

      <AgendaSettings conversation={conversation} planSaved={conversation.parts.length > 0} onChange={onChange} />

      <h2>The plan</h2>
      <p className="conv-hint">
        Hard conversations go better in shorter sittings. Here's the agenda in parts of a few topics each, easiest
        first. Rename them, pick a day, or move topics between them.
      </p>
      <ol className="conv-parts">
        {parts.map(({ part, topics }, p) => (
          <li key={part?.id ?? "rest"} className={`conv-part${part?.done ? " done" : ""}`}>
            <div className="conv-part-head">
              {part ? (
                <input
                  className="conv-part-title"
                  aria-label={`Name of part ${p + 1}`}
                  value={part.title}
                  maxLength={120}
                  onChange={(e) => withPlan((c) => updatePart(c, part.id, { title: e.target.value }))}
                />
              ) : (
                <strong>Not planned yet</strong>
              )}
              <span className="conv-part-meta">
                {topics.length} topic{topics.length === 1 ? "" : "s"} · about {minutesFor(topics.length)} min ·{" "}
                {topics.filter((t) => isTopicCovered(conversation.topics[t.key])).length} done
              </span>
            </div>
            {part && (
              <div className="conv-part-controls">
                <label>
                  <span>When</span>{" "}
                  <input
                    type="date"
                    value={part.when ?? ""}
                    onChange={(e) => withPlan((c) => updatePart(c, part.id, { when: e.target.value || undefined }))}
                  />
                </label>
                <label className="conv-check">
                  <input
                    type="checkbox"
                    checked={!!part.done}
                    onChange={(e) => {
                      withPlan((c) => updatePart(c, part.id, { done: e.target.checked }));
                      if (e.target.checked) track("conversation_part_done", { part_count: parts.length });
                    }}
                  />
                  <span>Done</span>
                </label>
                {topics.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const i = topics.findIndex((t) => !isTopicCovered(conversation.topics[t.key]));
                      onStart({ part: p, index: i === -1 ? 0 : i });
                    }}
                  >
                    {topics.some((t) => isTopicCovered(conversation.topics[t.key])) ? "Continue" : "Start"} part {p + 1}
                  </button>
                )}
              </div>
            )}
            <details className="conv-part-topics">
              <summary>Topics and notes</summary>
              <ul>
                {topics.map((t) => (
                  <li key={t.key}>
                    <span className={`swatch-dot kind-${t.kind}`} aria-hidden="true" /> {t.item}{" "}
                    <span className="discuss-summary-group">· {t.group}</span>
                    {settings.menuNotes === "highlight" && hasMenuNotes(t) && (
                      <span className="conv-has-notes" title="Someone wrote a note on their menu">
                        {" "}
                        ✎<span className="sr-only"> has menu notes</span>
                      </span>
                    )}
                    {parts.filter((x) => x.part).length > 1 && (
                      <select
                        aria-label={`Move "${t.item}" to another part`}
                        value={part?.id ?? ""}
                        onChange={(e) => withPlan((c) => moveTopic(c, t.key, e.target.value))}
                      >
                        {!part && <option value="">Not planned</option>}
                        {parts
                          .filter((x) => x.part)
                          .map((x, i) => (
                            <option key={x.part!.id} value={x.part!.id}>
                              Part {i + 1}
                            </option>
                          ))}
                      </select>
                    )}
                  </li>
                ))}
              </ul>
              {part && (
                <label className="discuss-field">
                  <span>Notes for this part</span>
                  <textarea
                    rows={2}
                    value={part.note ?? ""}
                    placeholder="What to remember next time, what you agreed to try"
                    onChange={(e) => withPlan((c) => updatePart(c, part.id, { note: e.target.value }))}
                  />
                </label>
              )}
            </details>
          </li>
        ))}
      </ol>

      {live && <LivePanel live={live} />}

      <section className="conv-share" aria-labelledby="conv-share-title">
        <h2 id="conv-share-title">{live?.entry ? "Send a copy instead" : "Not in the same room?"}</h2>
        <p>
          Take turns from your own phones. Send this conversation; when they open the link, it's added to their
          copy (or saved, if they don't have one), with your notes and comments. They add theirs and send it back.
          Each link brings both copies up to date.
        </p>
        <p className="conv-hint">
          The link holds both menus, every note and every comment. Anyone with it can read them, so send it only
          to the people in this conversation. It never passes through our server.
        </p>
        <div className="discuss-actions">
          {platform().shareText && (
            <button type="button" className="button-primary" onClick={() => void onShare("share")}>
              Send my updates…
            </button>
          )}
          <button type="button" onClick={() => void onShare("copy")}>
            {linkCopied ? "Copied!" : "Copy link"}
          </button>
        </div>
      </section>

      {coach ? (
        <CoachPanel
          agenda={agenda}
          people={names.length}
          coach={coach}
          saved={conversation.coach}
          onSaved={(guide) => onChange(saveCoachGuide(conversation, guide))}
        />
      ) : platform().aiTeaser ? (
        <AiPrepTeaser />
      ) : null}
      <SafetyNote />
    </div>
  );
};
