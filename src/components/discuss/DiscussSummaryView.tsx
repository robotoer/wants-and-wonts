/**
 * Summary & export view (`view.kind === "summary"`) for "Talk it through".
 */

import { RefObject, useState } from "react";
import { Link } from "react-router-dom";
import { track } from "../../analytics";
import {
  AREA_PROMPTS,
  Conversation,
  OUTCOMES,
  Part,
  SUMMARY_CREDIT,
  Topic,
  TopicEntry,
  conversationSummary,
  isTopicCovered,
} from "../../conversation";
import { tipsIn } from "../../conversation/tips";
import { COMPARE_VALUE_LABELS, compareValueClass } from "../../model/compare";
import { platform } from "../../platform";
import { TipCard } from "../ConversationParts";
import { SafetyNote } from "./CoachPanel";
import { hasMeaning } from "./TopicMeanings";

const WORKSHEET_URL = "https://wantsandwonts.com/polyamory-agreements-worksheet/";

const SummaryItem = ({ topic, record, names }: { topic: Topic; record: TopicEntry; names: string[] }) => (
  <li className="discuss-summary-item">
    <span className="discuss-summary-swatches" aria-hidden="true">
      {topic.values.map((v, i) => (
        <span key={i} className={`swatch ${compareValueClass(v)}`} />
      ))}
    </span>
    <div>
      <strong>{topic.item}</strong> <span className="discuss-summary-group">· {topic.group}</span>
      <span className="sr-only">
        {" "}
        ({topic.values.map((v, i) => `${names[i]}: ${COMPARE_VALUE_LABELS[compareValueClass(v)]}`).join(", ")})
      </span>
      {record.meanings && Object.values(record.meanings).some((said) => said.trim()) && (
        <p className="discuss-summary-meaning">
          {Object.entries(record.meanings)
            .filter(([, said]) => said.trim())
            .map(([i, said]) => `${names[Number(i)] ?? `Person ${Number(i) + 1}`}: ${said.trim()}`)
            .join(" · ")}
        </p>
      )}
      {record.note?.trim() && <p>{record.note}</p>}
      {record.followUp?.trim() && (
        <p className="discuss-next">
          <strong>Next step:</strong> {record.followUp}
        </p>
      )}
      {record.comments.filter((c) => !c.deleted).length > 0 && (
        <p className="discuss-summary-comments">
          💬 {record.comments.filter((c) => !c.deleted).length} comment
          {record.comments.filter((c) => !c.deleted).length === 1 ? "" : "s"}
        </p>
      )}
    </div>
  </li>
);

export const DiscussSummaryView = ({
  headingRef,
  conversation,
  plan,
  agenda,
  areas,
  names,
  covered,
  compareLink,
  summaryCopied,
  onCopySummary,
  onBackToTopics,
  onOpenIntro,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  conversation: Conversation;
  plan: Part[];
  agenda: Topic[];
  areas: { group: string }[];
  names: string[];
  covered: number;
  compareLink: string;
  summaryCopied: boolean;
  onCopySummary: (summary: string) => Promise<void>;
  onBackToTopics: () => void;
  onOpenIntro: () => void;
}) => {
  const [worksheetShareStatus, setWorksheetShareStatus] = useState<"copied" | "manual" | null>(null);
  const summary = conversationSummary({ ...conversation, parts: plan }, agenda, names);

  const shareWorksheet = async () => {
    const { shareText, copyText } = platform();
    setWorksheetShareStatus(null);
    if (shareText) {
      try {
        await shareText({ title: "Free polyamory agreements worksheet", text: WORKSHEET_URL });
        return;
      } catch {
        // The platform reports a cancellation without throwing. Try copying if sharing couldn't open.
      }
    }
    try {
      await copyText(WORKSHEET_URL);
      setWorksheetShareStatus("copied");
    } catch {
      setWorksheetShareStatus("manual");
    }
  };

  const download = () => {
    const file = new File([summary], "relationship-menu-discussion.md", { type: "text/markdown" });
    void platform()
      .saveFile(file)
      .then(
        (outcome) => {
          if (outcome !== "cancelled") track("discussion_summary_exported", { method: "download" });
        },
        (e) => console.error("Couldn't save the summary:", e)
      );
  };

  // A definition alone belongs here too: it's something said, with no outcome yet.
  const unsettled = agenda.filter(
    (t) => (isTopicCovered(conversation.topics[t.key]) || hasMeaning(conversation.topics[t.key])) && !conversation.topics[t.key]?.outcome
  );

  // What each person wrote about an area (CV-5) and the comments on it.
  const said = areas
    .map((a) => {
      const entry = conversation.areas[a.group];
      const people = Object.entries(entry?.people ?? {})
        .map(([i, notes]) => ({
          who: names[Number(i)] ?? `Person ${Number(i) + 1}`,
          lines: AREA_PROMPTS.filter((q) => notes[q.field]?.trim()).map((q) => ({ label: q.label, text: notes[q.field]!.trim() })),
        }))
        .filter((p) => p.lines.length > 0);
      const comments = (entry?.comments ?? []).filter((c) => !c.deleted);
      return { group: a.group, people, comments };
    })
    .filter((a) => a.people.length > 0 || a.comments.length > 0);

  const noted = agenda.some((t) => isTopicCovered(conversation.topics[t.key]) || hasMeaning(conversation.topics[t.key]));
  const areaNoted = Object.values(conversation.areas).some(
    (a) =>
      a.comments.some((c) => !c.deleted) ||
      Object.values(a.people).some((n) => AREA_PROMPTS.some((q) => n[q.field]?.trim()))
  );
  const open = agenda.filter((t) => !isTopicCovered(conversation.topics[t.key]) && !hasMeaning(conversation.topics[t.key]));

  return (
    <div className="discuss-page">
      <h1 tabIndex={-1} ref={headingRef}>
        Your discussion
      </h1>
      <p className="discuss-lead">
        {covered} of {agenda.length} topics discussed. These notes are saved only in this browser; send the
        conversation to the others, or copy or download it to keep it somewhere else.
      </p>
      {conversation.coach?.closing && <p className="discuss-coach-closing">{conversation.coach.closing}</p>}
      <TipCard tip={tipsIn("closing")[1]} heading="Before you finish" />

      {OUTCOMES.map((o) => {
        const topics = agenda.filter((t) => conversation.topics[t.key]?.outcome === o.id);
        if (topics.length === 0) return null;
        return (
          <section key={o.id} className={`discuss-outcome outcome-${o.id}`}>
            <h2>
              {o.label} <span className="discuss-count">{topics.length}</span>
            </h2>
            <ul>
              {topics.map((t) => (
                <SummaryItem key={t.key} topic={t} record={conversation.topics[t.key]!} names={names} />
              ))}
            </ul>
          </section>
        );
      })}

      {unsettled.length > 0 && (
        <section className="discuss-outcome">
          <h2>
            Notes, no outcome yet <span className="discuss-count">{unsettled.length}</span>
          </h2>
          <ul>
            {unsettled.map((t) => (
              <SummaryItem key={t.key} topic={t} record={conversation.topics[t.key]!} names={names} />
            ))}
          </ul>
        </section>
      )}

      {said.length > 0 && (
        <section className="discuss-outcome discuss-summary-areas">
          <h2>
            About each area <span className="discuss-count">{said.length}</span>
          </h2>
          <ul>
            {said.map((a) => (
              <li key={a.group} className="discuss-summary-item">
                <div>
                  <strong>{a.group}</strong>
                  {a.people.map((p) => (
                    <div key={p.who} className="discuss-summary-person">
                      <p className="discuss-summary-who">{p.who}</p>
                      {p.lines.map((l) => (
                        <p key={l.label}>
                          <span className="discuss-summary-prompt">{l.label}:</span> {l.text}
                        </p>
                      ))}
                    </div>
                  ))}
                  {a.comments.length > 0 && (
                    <p className="discuss-summary-comments">
                      💬 {a.comments.length} comment{a.comments.length === 1 ? "" : "s"}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!noted && !areaNoted && (
        <p className="discuss-summary-empty" role="status">
          Nothing noted yet. Choose where you landed on a topic, write what came up, or add your
          thoughts on an area, and it shows up here.
        </p>
      )}

      {open.length > 0 && (
        <details className="discuss-summary-open">
          <summary>
            Not talked about yet <span className="discuss-count">{open.length}</span>
          </summary>
          <ul>
            {open.map((t) => (
              <li key={t.key} className="discuss-summary-item">
                <span className="discuss-summary-swatches" aria-hidden="true">
                  {t.values.map((v, i) => (
                    <span key={i} className={`swatch ${compareValueClass(v)}`} />
                  ))}
                </span>
                <div>
                  <strong>{t.item}</strong> <span className="discuss-summary-group">· {t.group}</span>
                  <span className="sr-only">
                    {" "}
                    ({t.values.map((v, i) => `${names[i]}: ${COMPARE_VALUE_LABELS[compareValueClass(v)]}`).join(", ")})
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="discuss-print-credit">{SUMMARY_CREDIT}</p>
      <div className="discuss-actions">
        <button
          type="button"
          className="button-primary"
          onClick={() => void onCopySummary(summary)}
        >
          {summaryCopied ? "Copied!" : "Copy summary"}
        </button>
        <button type="button" onClick={download}>
          Download (.md)
        </button>
        <button
          type="button"
          onClick={() => {
            track("discussion_summary_exported", { method: "print" });
            window.print();
          }}
        >
          Print
        </button>
        <button type="button" onClick={onBackToTopics}>
          Back to topics
        </button>
        <button type="button" onClick={onOpenIntro}>
          The plan
        </button>
        <Link className="button" to={compareLink}>
          Back to the comparison
        </Link>
      </div>
      <div className="discuss-actions">
        <button type="button" onClick={shareWorksheet}>
          Share the free worksheet
        </button>
        <div role="status">
          {worksheetShareStatus === "copied" && "Worksheet link copied."}
          {worksheetShareStatus === "manual" && (
            <>
              <a href={WORKSHEET_URL} target="_blank" rel="noreferrer">
                Open the worksheet
              </a>{" "}
              to copy its link.
            </>
          )}
        </div>
      </div>
      <SafetyNote />
    </div>
  );
};
