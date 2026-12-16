/**
 * Prototype (flag `triage`): plan Talk it through one topic at a time before
 * talking. Topics come most important first (conflicts, then differences by
 * size, then what isn't answered yet, then shared ground), each with everyone's
 * answers and three choices:
 * - Talk about it: it stays on the agenda;
 * - We're on the same page: marked Agreed, so the conversation skips it;
 * - Not now: marked Revisit later, also skipped.
 * A note for the talk is left as a comment on the topic, where it shows during
 * the conversation. Only existing conversation fields are used, so copies merge
 * as before (CV-8).
 */

import "./MenuQuiz.css";
import "./TalkTriage.css";
import { useState } from "react";
import { Conversation, TopicEntry, addComment, updateTopic } from "../conversation";
import { TOPIC_KINDS, Topic, TopicKind } from "../conversation";
import { COMPARE_VALUE_LABELS, compareValueClass } from "./MenuItemCompare";

const PRIORITY: Record<TopicKind, number> = { conflict: 0, explore: 1, "check-in": 2, celebrate: 3 };

/** Most important first; the agenda's own order (largest gap first) within each kind. */
export const triageOrder = (agenda: Topic[]): Topic[] =>
  agenda
    .map((topic, index) => ({ topic, index }))
    .sort((a, b) => PRIORITY[a.topic.kind] - PRIORITY[b.topic.kind] || a.index - b.index)
    .map(({ topic }) => topic);

export type TriageChoice = "talk" | "settled" | "later";

export const triageChoiceOf = (r: TopicEntry | undefined): TriageChoice | null =>
  r?.outcome === "revisit" ? "later" : r?.outcome ? "settled" : null;

const CHOICES: { id: TriageChoice; label: string; detail: string }[] = [
  { id: "talk", label: "Talk about it", detail: "Keep it on the agenda" },
  { id: "settled", label: "We're on the same page", detail: "Mark it agreed and skip it" },
  { id: "later", label: "Not now", detail: "Save it for another time" },
];

export const TalkTriage = ({
  agenda,
  conversation,
  names,
  me,
  onChange,
  onStart,
  onLeave,
  onDecided,
}: {
  agenda: Topic[];
  conversation: Conversation;
  names: string[];
  me: number | null;
  onChange: (c: Conversation) => void;
  /** Start talking (the first topic still to talk about). */
  onStart: () => void;
  /** Back to the plan. */
  onLeave: () => void;
  /** Counted when the last topic is decided (analytics). */
  onDecided?: (counts: Record<TriageChoice, number>) => void;
}) => {
  const order = triageOrder(agenda);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const done = index >= order.length;

  const counts = (c: Conversation) =>
    order.reduce(
      (n, t) => {
        n[triageChoiceOf(c.topics[t.key]) ?? "talk"]++;
        return n;
      },
      { talk: 0, settled: 0, later: 0 } as Record<TriageChoice, number>
    );

  if (done) {
    const n = counts(conversation);
    return (
      <section className="talk-triage" aria-label="Plan the talk">
        <h1 tabIndex={-1}>Your plan</h1>
        <ul className="talk-triage-totals">
          <li>
            <strong>{n.talk}</strong> to talk about
          </li>
          <li>
            <strong>{n.settled}</strong> already on the same page
          </li>
          <li>
            <strong>{n.later}</strong> for another time
          </li>
        </ul>
        <div className="discuss-actions">
          <button type="button" className="button-primary" onClick={onStart} disabled={n.talk === 0}>
            ▶ Start talking
          </button>
          <button type="button" onClick={() => setIndex(0)}>
            Go through them again
          </button>
          <button type="button" onClick={onLeave}>
            The plan
          </button>
        </div>
        {n.talk === 0 && <p>Nothing left to talk about. Go back through them to add some.</p>}
      </section>
    );
  }

  const topic = order[index]!;
  const r = conversation.topics[topic.key];
  const current = triageChoiceOf(r);
  const next = (c: Conversation) => {
    onChange(c);
    setNote("");
    setNoteOpen(false);
    if (index === order.length - 1) onDecided?.(counts(c));
    setIndex(index + 1);
  };
  const choose = (choice: TriageChoice) => {
    let c = conversation;
    if (note.trim()) c = addComment(c, { topic: topic.key }, me, `For the talk: ${note.trim()}`);
    if (choice === "talk") {
      if (r?.outcome) c = updateTopic(c, topic.key, { outcome: undefined });
    } else {
      const outcome = choice === "settled" ? "agreed" : "revisit";
      if (r?.outcome !== outcome) c = updateTopic(c, topic.key, { outcome });
    }
    next(c);
  };

  return (
    <section className="talk-triage" aria-label="Plan the talk">
      <div className="talk-triage-progress">
        <span>
          {index + 1} of {order.length}
        </span>
        <span className="menu-quiz-bar" aria-hidden="true">
          <span style={{ width: `${(index / order.length) * 100}%` }} />
        </span>
      </div>
      <article className={`discuss-card kind-${topic.kind}`}>
        <p className="discuss-kind">
          {TOPIC_KINDS[topic.kind].label} · {topic.group}
        </p>
        <h1 tabIndex={-1}>{topic.item}</h1>
        <p className="talk-triage-why">{TOPIC_KINDS[topic.kind].intro}</p>
        <ul className="discuss-answers">
          {topic.values.map((v, i) => (
            <li key={i}>
              <span className={`swatch ${compareValueClass(v)}`} aria-hidden="true" />
              <span>
                <strong>{names[i]}</strong>: {COMPARE_VALUE_LABELS[compareValueClass(v)]}
              </span>
            </li>
          ))}
        </ul>
        <div className="talk-triage-choices" role="group" aria-label={`What to do with ${topic.item}`}>
          {CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className={`talk-triage-choice choice-${choice.id}${choice.id === "talk" ? " button-primary" : ""}`}
              aria-pressed={current === choice.id || (choice.id === "talk" && current === null && !!r)}
              onClick={() => choose(choice.id)}
            >
              <strong>{choice.label}</strong>
              <small>{choice.detail}</small>
            </button>
          ))}
        </div>
        {noteOpen ? (
          <label className="talk-triage-note">
            <span>A note for the talk (shown on this topic)</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        ) : (
          <button type="button" className="menu-quiz-link" onClick={() => setNoteOpen(true)}>
            + Add a note for the talk
          </button>
        )}
      </article>
      <div className="discuss-actions">
        <button type="button" onClick={() => (index === 0 ? onLeave() : setIndex(index - 1))}>
          ◀ Back
        </button>
        <button type="button" onClick={() => setIndex(order.length)}>
          Skip to the plan
        </button>
      </div>
    </section>
  );
};
