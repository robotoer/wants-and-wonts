import "./Discuss.css";
import "../components/CompareOverview.css";
import "../components/MenuItemCompare.css";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { track } from "../analytics";
import { AgendaSettings, MenuNotes } from "../components/AgendaSettings";
import { AreaPanel, Comments, DictationHint, TipCard } from "../components/ConversationParts";
import { TalkTriage } from "../components/TalkTriage";
import { SafetyNote } from "../components/discuss/CoachPanel";
import { DiscussIntroView } from "../components/discuss/DiscussIntroView";
import { DiscussSummaryView } from "../components/discuss/DiscussSummaryView";
import { TopicMeanings } from "../components/discuss/TopicMeanings";
import {
  AREA_PROMPTS,
  Conversation,
  MenuUpdate,
  OUTCOMES,
  Outcome,
  TopicEntry,
  agendaAreas,
  areaInsights,
  conversationAgenda,
  conversationLink,
  isTopicCovered,
  partsWithTopics,
  setMeaning,
  setParts,
  settingsOf,
  suggestParts,
  topicLabel,
  unreadComments,
  updatePart,
  updateTopic,
} from "../conversation";
import type { CoachClient } from "../conversation/coach";
import { tipFor } from "../conversation/tips";
import { flagOn } from "../flags";
import { useCopyFeedback } from "../lib/use-copy-feedback";
import type { Live } from "../live/useLive";
import { COMPARE_VALUE_LABELS, compareValueClass } from "../model/compare";
import { platform } from "../platform";
import { useNarrow } from "../use-narrow";

export type { MenuUpdate } from "../conversation";

type View =
  | { kind: "intro" }
  | { kind: "topic"; part: number; index: number }
  | { kind: "summary" }
  | { kind: "triage" };

/**
 * "Talk it through" (spec §7b, §7c): a conversation about a comparison, in parts. It
 * starts with the plan (parts, tips, sharing), then goes one topic at a time with
 * everyone's answers, the area's insights and each person's notes, prompts, notes,
 * an outcome and comments, then a summary to keep. The caller saves `onChange`.
 */
export const DiscussPage = ({
  conversation,
  onChange,
  names,
  compareLink,
  coach,
  me,
  onMe,
  seen,
  menuUpdates = [],
  onUseMenu,
  notice,
  live,
}: {
  conversation: Conversation;
  onChange: (next: Conversation) => void;
  names: string[];
  compareLink: string;
  /** The AI coach, when this browser can use it (a supporter); otherwise a teaser. */
  coach?: CoachClient;
  /** Which person is using this device, if they said. */
  me: number | null;
  onMe: (person: number | null) => void;
  /** When this device last looked at the conversation (for "new" marks). */
  seen: number;
  menuUpdates?: MenuUpdate[];
  onUseMenu?: (update: MenuUpdate) => void;
  /** A message about what just happened (e.g. someone's link was merged). */
  notice?: ReactNode;
  /** Live sharing (docs/spec/notifications.md), when this page has it. */
  live?: Live;
}) => {
  const [view, setView] = useState<View>({ kind: "intro" });
  // On a phone the topic comes first: area notes start closed, and Back/Next stay on screen.
  const narrow = useNarrow();
  // Prototype: plan the talk one topic at a time first (src/flags.ts, `?triage=on`).
  const triage = flagOn("triage");
  const { copiedKey: copied, markCopied, copyText } = useCopyFeedback<"summary" | "link">();
  const heading = useRef<HTMLHeadingElement>(null);
  const record = conversation;

  const agenda = useMemo(() => conversationAgenda(conversation), [conversation.menus, conversation.settings]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until someone changes the plan, it's the suggested one (saved with the first change).
  const settings = settingsOf(conversation);
  const suggested = useMemo(
    () => suggestParts(agenda, 6, conversation.createdAt, undefined, settings.order),
    [agenda, conversation.createdAt, settings.order]
  );
  const plan = conversation.parts.length > 0 ? conversation.parts : suggested;
  const parts = useMemo(() => partsWithTopics(plan, agenda), [plan, agenda]);
  const areas = useMemo(() => agendaAreas(conversation, agenda), [conversation.menus, agenda]); // eslint-disable-line react-hooks/exhaustive-deps

  const covered = agenda.filter((t) => isTopicCovered(record.topics[t.key])).length;
  const unread = unreadComments(conversation, me, seen);

  /** Saves the plan the first time it's touched, then applies `edit`. */
  const withPlan = (edit: (c: Conversation) => Conversation) =>
    onChange(edit(conversation.parts.length > 0 ? conversation : setParts(conversation, suggested)));

  // Move focus to the new heading when the view changes (keyboard and screen readers),
  // without scrolling mobile users past the progress bar into the middle of the page.
  useEffect(() => {
    try {
      window.scrollTo?.(0, 0);
    } catch {
      // jsdom does not implement scrollTo.
    }
    heading.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    if (view.kind !== "summary") return;
    const count = (o: Outcome) => agenda.filter((t) => record.topics[t.key]?.outcome === o).length;
    track("discussion_summary_viewed", {
      topic_count: agenda.length,
      covered_count: covered,
      agreed: count("agreed"),
      compromise: count("compromise"),
      revisit: count("revisit"),
      agree_to_disagree: count("agree-to-disagree"),
      boundary: count("boundary"),
    });
    // Once per visit to the summary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.kind]);

  const update = (key: string, change: Partial<Pick<TopicEntry, "note" | "outcome" | "followUp">>) =>
    onChange(updateTopic(conversation, key, change));

  /** The first part (and topic in it) not finished yet. */
  const firstOpen = (): { part: number; index: number } => {
    for (let p = 0; p < parts.length; p++) {
      if (parts[p].part?.done) continue;
      const i = parts[p].topics.findIndex((t) => !isTopicCovered(record.topics[t.key]));
      if (i !== -1) return { part: p, index: i };
    }
    return { part: 0, index: 0 };
  };

  const start = (at: { part: number; index: number }) => {
    track("discussion_started", { topic_count: agenda.length, menu_count: names.length, resumed: covered > 0 });
    setView({ kind: "topic", ...at });
  };

  const share = async (method: "share" | "copy") => {
    const link = conversationLink(platform().publicOrigin, conversation);
    const message = `I've added to our Wants & Won'ts conversation "${conversation.title}". Open this to see it and add yours: ${link}`;
    try {
      if (method === "share" && platform().shareText) {
        if (!(await platform().shareText!({ title: conversation.title, text: message }))) return;
      } else {
        await platform().copyText(link);
        markCopied("link");
      }
      track("conversation_shared", { method });
    } catch (e) {
      console.error("Couldn't share the conversation:", e);
    }
  };

  if (agenda.length === 0) {
    return (
      <div className="discuss-page">
        <h1>Talk it through</h1>
        <p>
          Nothing is on the agenda.{" "}
          {settings.updatedAt === 0
            ? "You agree on everything you've both answered. Enjoy that, or add what you share below."
            : "Choose what to talk about below."}
        </p>
        <AgendaSettings conversation={conversation} planSaved={conversation.parts.length > 0} onChange={onChange} defaultOpen />
        <Link className="button" to={compareLink}>
          Back to the comparison
        </Link>
      </div>
    );
  }

  if (view.kind === "intro") {
    return (
      <DiscussIntroView
        headingRef={heading}
        conversation={conversation}
        agenda={agenda}
        parts={parts}
        names={names}
        me={me}
        onMe={onMe}
        unread={unread}
        covered={covered}
        nextOpen={firstOpen()}
        triage={triage}
        compareLink={compareLink}
        menuUpdates={menuUpdates}
        onUseMenu={onUseMenu}
        notice={notice}
        live={live}
        coach={coach}
        linkCopied={copied === "link"}
        onShare={share}
        onChange={onChange}
        withPlan={withPlan}
        onStart={start}
        onOpenTriage={() => {
          track("talk_triage_started", { topic_count: agenda.length });
          setView({ kind: "triage" });
        }}
        onOpenSummary={() => setView({ kind: "summary" })}
      />
    );
  }

  if (view.kind === "triage") {
    return (
      <div className="discuss-page">
        <TalkTriage
          agenda={agenda}
          conversation={conversation}
          names={names}
          me={me}
          onChange={(c) => onChange(c.parts.length > 0 ? c : setParts(c, suggested))}
          onStart={() => start(firstOpen())}
          onLeave={() => setView({ kind: "intro" })}
          onDecided={(n) =>
            track("talk_triage_finished", { talk_count: n.talk, settled_count: n.settled, later_count: n.later })
          }
        />
        <SafetyNote />
      </div>
    );
  }

  if (view.kind === "summary") {
    return (
      <DiscussSummaryView
        headingRef={heading}
        conversation={conversation}
        plan={plan}
        agenda={agenda}
        areas={areas}
        names={names}
        covered={covered}
        compareLink={compareLink}
        summaryCopied={copied === "summary"}
        onCopySummary={async (summary) => {
          if (await copyText(summary, "summary")) {
            track("discussion_summary_exported", { method: "copy" });
          }
        }}
        onBackToTopics={() => setView({ kind: "topic", ...firstOpen() })}
        onOpenIntro={() => setView({ kind: "intro" })}
      />
    );
  }

  const { part, topics } = parts[view.part] ?? parts[0];
  const topic = topics[view.index] ?? topics[0];
  const r = record.topics[topic.key];
  const lastInPart = view.index === topics.length - 1;
  const nextPart = parts.findIndex((p, i) => i > view.part && p.topics.length > 0 && !p.part?.done);
  const area = areas.find((a) => a.group === topic.group);
  const areaEntry = conversation.areas[topic.group];
  const areaHasNotesOrUnread = Boolean(
    areaEntry &&
      (Object.values(areaEntry.people).some((notes) => AREA_PROMPTS.some((p) => notes?.[p.field]?.trim())) ||
        areaEntry.comments.some((c) => !c.deleted && c.at > seen && (me === null || c.by !== me)))
  );
  const go = (requested: number) => {
    let index = requested;
    // With the triage prototype, Next skips topics already settled or set aside.
    if (triage && requested > view.index) {
      while (index < topics.length && isTopicCovered(record.topics[topics[index]!.key])) index++;
    }
    if (index < 0) return setView({ kind: "intro" });
    if (index < topics.length) return setView({ kind: "topic", part: view.part, index });
    // End of this part: mark it done, then the next part or the summary.
    if (part && !part.done) {
      withPlan((c) => updatePart(c, part.id, { done: true }));
      track("conversation_part_done", { part_count: parts.length });
    }
    setView(nextPart === -1 ? { kind: "summary" } : { kind: "intro" });
  };
  return (
    <div className="discuss-page discuss-topic-view">
      {parts.length > 1 && (
        <p className="conv-part-label">
          Part {view.part + 1} of {parts.length}: {part?.title ?? "Not planned yet"}
        </p>
      )}
      <nav className="discuss-progress" aria-label="Topics">
        <ol>
          {topics.map((t, i) => (
            <li key={t.key}>
              <button
                type="button"
                className={`discuss-dot kind-${t.kind}${isTopicCovered(record.topics[t.key]) ? " done" : ""}`}
                aria-current={i === view.index ? "step" : undefined}
                aria-label={`Topic ${i + 1}: ${t.item}${isTopicCovered(record.topics[t.key]) ? " (done)" : ""}`}
                title={t.item}
                onClick={() => go(i)}
              />
            </li>
          ))}
        </ol>
        <span>
          {view.index + 1} / {topics.length}
        </span>
      </nav>

      {area && (
        <AreaPanel
          key={`${topic.group}-${view.part}`}
          area={area.group}
          insights={areaInsights(area.summary, area.topics, names)}
          aiInsight={record.coach?.areas?.[area.group]}
          conversation={conversation}
          names={names}
          me={me}
          onMe={onMe}
          seen={seen}
          onChange={onChange}
          open={areaHasNotesOrUnread && !narrow}
        />
      )}

      <article className={`discuss-card kind-${topic.kind}`}>
        <p className="discuss-kind">
          {topicLabel(topic).label} · {topic.group}
        </p>
        <h1 tabIndex={-1} ref={heading}>
          {topic.item}
        </h1>
        <ul className="discuss-answers">
          {topic.values.map((v, i) => (
            <li key={i}>
              <span className={`swatch ${compareValueClass(v)}`} aria-hidden="true" />
              <span>
                <strong>{names[i]}</strong>: {COMPARE_VALUE_LABELS[compareValueClass(v)]}
              </span>
              {settings.menuNotes === "show" && topic.notes?.[i] && (
                <span className="discuss-their-note">"{topic.notes[i]}"</span>
              )}
            </li>
          ))}
        </ul>
        {settings.menuNotes !== "show" && (
          <MenuNotes key={topic.key} topic={topic} names={names} view={settings.menuNotes} />
        )}

        <TopicMeanings
          key={`meaning-${topic.key}`}
          item={topic.item}
          entry={r}
          names={names}
          onSetMeaning={(i, text) => onChange(setMeaning(conversation, topic.key, i, text))}
        />

        {record.coach?.topics[topic.key] && (
          <section className="discuss-coach" aria-label="Suggested by the AI coach">
            <h2>✦ Suggested for you</h2>
            {record.coach.topics[topic.key].about && <p>{record.coach.topics[topic.key].about}</p>}
            <ul className="discuss-prompts">
              {record.coach.topics[topic.key].questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </section>
        )}
        {settings.prompts && (
          <>
            <h2>{record.coach?.topics[topic.key] ? "More to talk about" : "Talk about"}</h2>
            <ul className="discuss-prompts">
              {topic.prompts.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </>
        )}
        <TipCard tip={tipFor(topic.kind, topic.key)} />

        <label className="discuss-field">
          <span>What came up?</span>
          <textarea
            value={r?.note ?? ""}
            rows={4}
            placeholder="Notes for both of you: what you each said, what you learned"
            onChange={(e) => update(topic.key, { note: e.target.value })}
          />
        </label>
        <p className="conv-hint">
          <DictationHint />
        </p>

        <fieldset className="discuss-outcomes">
          <legend>Where did you land?</legend>
          {OUTCOMES.map((o) => (
            <label key={o.id} className={`discuss-outcome-option outcome-${o.id}`}>
              <input
                type="radio"
                name={`outcome-${topic.key}`}
                checked={r?.outcome === o.id}
                onChange={() => update(topic.key, { outcome: o.id })}
              />
              <span>
                <strong>{o.label}</strong>
                <small>{o.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>

        <label className="discuss-field">
          <span>Next step (optional)</span>
          <input
            value={r?.followUp ?? ""}
            placeholder="e.g. Try it for a month, then check in"
            onChange={(e) => update(topic.key, { followUp: e.target.value })}
          />
        </label>

        <Comments
          conversation={conversation}
          target={{ topic: topic.key }}
          names={names}
          me={me}
          onMe={onMe}
          seen={seen}
          onChange={onChange}
          label={`Comments on ${topic.item}`}
        />
      </article>

      <div className="discuss-actions discuss-nav">
        <button type="button" onClick={() => go(view.index - 1)}>
          ◀ Back
        </button>
        <button type="button" className="button-primary" onClick={() => go(view.index + 1)}>
          {lastInPart ? (nextPart === -1 ? "Finish ▶" : `Finish part ${view.part + 1} ▶`) : isTopicCovered(r) ? "Next ▶" : "Skip for now ▶"}
        </button>
      </div>
      <div className="discuss-actions discuss-nav-more">
        <button type="button" onClick={() => setView({ kind: "summary" })}>
          Summary
        </button>
        <button type="button" onClick={() => setView({ kind: "intro" })}>
          The plan
        </button>
      </div>
      <SafetyNote />
    </div>
  );
};
