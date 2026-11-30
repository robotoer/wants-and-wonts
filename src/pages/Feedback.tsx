/**
 * /feedback: "Report a problem or suggest something". Testers' reports reach the
 * maker instead of getting lost. Only what's typed here is sent, with the fixed
 * facts listed on the page (src/feedback.ts); it's kept for 90 days.
 */

import "./Feedback.css";
import { FormEvent, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { track } from "../analytics";
import { FEEDBACK_MAX_CHARS, FeedbackKind, feedbackPayload, sendFeedback } from "../feedback";

const KINDS: { id: FeedbackKind; label: string; prompt: string }[] = [
  { id: "problem", label: "Something's broken", prompt: "What happened, and what did you expect?" },
  { id: "idea", label: "An idea", prompt: "What would make this better for you?" },
  { id: "other", label: "Something else", prompt: "What would you like to tell us?" },
];

export const FeedbackPage = ({ send = sendFeedback }: { send?: typeof sendFeedback }) => {
  const location = useLocation();
  const from = (location.state as { feedbackFrom?: string } | null)?.feedbackFrom ?? null;
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"editing" | "sending" | "sent" | "failed">("editing");
  const payload = feedbackPayload(kind, message, from);
  const current = KINDS.find((k) => k.id === kind)!;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!payload.message) return;
    setState("sending");
    try {
      await send(payload);
      track("feedback_sent", { kind });
      setState("sent");
    } catch {
      setState("failed");
    }
  };

  if (state === "sent") {
    return (
      <div className="feedback-page">
        <h1>Thank you</h1>
        <p role="status">It's sent. Reports like this are how the app gets fixed and better.</p>
        <p>
          <Link className="button" to={from ?? "/"}>
            Back to where you were
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="feedback-page">
      <h1>Report a problem or suggest something</h1>
      <form onSubmit={submit}>
        <fieldset className="feedback-kinds">
          <legend>What is it?</legend>
          {KINDS.map((k) => (
            <label key={k.id}>
              <input type="radio" name="kind" value={k.id} checked={kind === k.id} onChange={() => setKind(k.id)} />
              {k.label}
            </label>
          ))}
        </fieldset>
        <label className="feedback-message">
          {current.prompt}
          <textarea
            value={message}
            maxLength={FEEDBACK_MAX_CHARS}
            rows={7}
            required
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <p className="feedback-private">
          Please don't include anything private: names, your answers, or links to your menus.
        </p>
        <details className="feedback-details">
          <summary>What's sent</summary>
          <ul>
            <li>What you typed above.</li>
            <li>The page you came from, without your menu: {payload.page ?? "none"}.</li>
            <li>
              The app's version ({payload.version}) and your browser's family ({payload.browser}).
            </li>
            <li>The kind of the last error the app hit, if any: {payload.errorType ?? "none"}.</li>
          </ul>
          <p>
            Nothing else: no menu, no link, no account and no address that identifies you. It's kept
            for 90 days.
          </p>
        </details>
        {state === "failed" && (
          <p className="feedback-error" role="alert">
            It couldn't be sent. Check your connection and try again in a minute.
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={!payload.message || state === "sending"}>
          {state === "sending" ? "Sending…" : "Send"}
        </button>
      </form>
    </div>
  );
};
