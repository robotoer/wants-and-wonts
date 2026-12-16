/**
 * AI conversation coach consent panel, non-supporter teaser, and safety note
 * (spec CO-9, CO-10, CO-11, DS-8).
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { track } from "../../analytics";
import type { Topic } from "../../conversation";
import {
  COACH_LIMITS,
  CoachClient,
  CoachError,
  SavedCoachGuide,
  buildCoachRequest,
  coachFailureText,
  coachPreview,
  saveGuide,
} from "../../conversation/coach";
import { platform } from "../../platform";

/** Shown on every view: what this is (and isn't), and where to get help (CO-11). */
export const SafetyNote = () => (
  <aside className="discuss-safety" aria-label="Not therapy">
    This is a conversation guide, not therapy or counselling. If you feel unsafe or are in crisis, in the
    US call or text <strong>988</strong>, or the National Domestic Violence Hotline at{" "}
    <strong>1-800-799-7233</strong> (text START to 88788). Outside the US, contact your local emergency
    number or helplines.
  </aside>
);

/**
 * "Prepare with AI" (spec CO-9, CO-10): shows exactly what would be sent, needs
 * everyone's agreement each time, then saves the suggestions with the notes.
 */
export const CoachPanel = ({
  agenda,
  people,
  coach,
  saved,
  onSaved,
}: {
  agenda: Topic[];
  people: number;
  coach: CoachClient;
  saved?: SavedCoachGuide;
  onSaved: (guide: SavedCoachGuide) => void;
}) => {
  const [step, setStep] = useState<"idle" | "consent" | "working">("idle");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<CoachError | null>(null);
  const { request, ids, groups, omitted } = useMemo(() => buildCoachRequest(agenda, people), [agenda, people]);

  const send = async () => {
    setStep("working");
    setError(null);
    track("coach_requested", { topic_count: request.topics.length, people });
    try {
      const guide = await coach(request);
      onSaved(saveGuide(guide, ids, Date.now(), groups));
      track("coach_result", { outcome: "ok" });
      setStep("idle");
      setAgreed(false);
    } catch (e) {
      const failure = e instanceof CoachError ? e : new CoachError("failed");
      track("coach_result", { outcome: failure.reason });
      setError(failure);
      setStep("consent");
    }
  };

  if (step === "idle") {
    return (
      <section className="discuss-ai" aria-label="AI coach">
        {saved ? (
          <>
            <h2>✦ Prepared with AI</h2>
            {saved.opening && <p className="discuss-coach-opening">{saved.opening}</p>}
            <p>Each topic has suggested questions for you two, alongside the built-in prompts.</p>
            <button type="button" className="discuss-ai-button" onClick={() => setStep("consent")}>
              Prepare again
            </button>
          </>
        ) : (
          <button type="button" className="discuss-ai-button" onClick={() => setStep("consent")}>
            ✦ Prepare this conversation with AI
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="discuss-ai discuss-consent" aria-label="AI coach">
      <h2>Prepare with AI</h2>
      <p>
        An AI (Anthropic's Claude, through OpenRouter) will suggest an opening and questions written for these topics. To do
        that, <strong>this is all that's sent</strong>:
      </p>
      <ul className="discuss-consent-list">
        {coachPreview(request).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {omitted > 0 && (
        <p>
          The last {omitted} topics aren't included ({COACH_LIMITS.maxTopics} at most, to keep each preparation small).
        </p>
      )}
      <p>
        <strong>Never sent:</strong> names, notes, menu titles, or anything you write in this discussion.
        It goes through our server, which doesn't log or keep it, then through OpenRouter to the AI
        provider. Neither uses it for training. The suggestions are saved only in this browser, with
        your notes.
      </p>
      <p>It's a conversation guide, not therapy, and it won't take sides or judge your answers.</p>
      <label className="discuss-consent-check">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>Everyone taking part agrees to send this.</span>
      </label>
      {error && (
        <p className="discuss-coach-error" role="alert">
          {coachFailureText(error)}
        </p>
      )}
      <div className="discuss-actions">
        <button type="button" className="button-primary" disabled={!agreed || step === "working"} onClick={send}>
          {step === "working" ? "Preparing…" : "Prepare questions"}
        </button>
        <button type="button" disabled={step === "working"} onClick={() => setStep("idle")}>
          Cancel
        </button>
      </div>
    </section>
  );
};

/**
 * "Prepare with AI" for people who aren't supporters (DS-8): the coach is a thank-you
 * for supporters, so this says so and points to the Support page. Opening it is
 * counted (no parameters); nothing about the menus is sent.
 */
export const AiPrepTeaser = () => {
  const [asked, setAsked] = useState(false);
  return (
    <div className="discuss-ai">
      {asked ? (
        <p role="status">
          The AI coach prepares this conversation with you: questions for your specific answers, and
          what to watch for. It's a thank-you for supporters, and only runs when everyone here agrees
          to what's sent. Nothing about your menus was sent.{" "}
          {platform().support && (
            <Link to="/support" state={{ supportFrom: "coach" }}>
              Support Wants &amp; Won'ts
            </Link>
          )}
          {platform().support && " to turn it on."}
        </p>
      ) : (
        <button
          type="button"
          className="discuss-ai-button"
          onClick={() => {
            track("ai_prep_interest");
            setAsked(true);
          }}
        >
          ✦ Prepare this conversation with AI (for supporters)
        </button>
      )}
    </div>
  );
};
