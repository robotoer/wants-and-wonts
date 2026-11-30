import { useId, useState, type FormEvent } from "react";

const MAX_PROMPT_LENGTH = 300;
const SUBMISSION_URL = "/v1/template-suggestions";
const SEND_ERROR = "Your suggestion couldn’t be sent. Please try again.";

export const TemplateSuggestion = () => {
  const promptId = useId();
  const hintId = useId();
  const [prompt, setPrompt] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const text = prompt.trim();
    if (sending || !allowed || !text || text.length > MAX_PROMPT_LENGTH) return;

    setSending(true);
    setError("");
    setSent(false);
    try {
      const response = await fetch(SUBMISSION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
      });
      if (response.status === 204) {
        setPrompt("");
        setAllowed(false);
        setSent(true);
      } else if (response.status === 429) {
        setError("Too many suggestions were sent recently. Please try again later.");
      } else {
        setError(SEND_ERROR);
      }
    } catch {
      setError(SEND_ERROR);
    } finally {
      setSending(false);
    }
  };

  return (
    <details className="template-suggestion">
      <summary>Suggest a missing prompt</summary>
      <form action={SUBMISSION_URL} method="post" onSubmit={submit}>
        <label htmlFor={promptId}>What prompt was missing?</label>
        <p id={hintId}>
          Write one question or topic other people could use. Leave out names and personal details. We keep suggestions for private review for 30 days.
        </p>
        <textarea
          id={promptId}
          aria-describedby={hintId}
          rows={3}
          maxLength={MAX_PROMPT_LENGTH}
          required
          disabled={sending}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <label className="template-suggestion-permission">
          <input
            type="checkbox"
            required
            disabled={sending}
            checked={allowed}
            onChange={(event) => setAllowed(event.target.checked)}
          />
          <span>
            I agree to private review and give the project permission to edit and publish my suggestion in a public template.
          </span>
        </label>
        <button type="submit" disabled={sending || !allowed || !prompt.trim()}>
          {sending ? "Sending…" : "Send suggestion"}
        </button>
        {error && <p role="alert">{error}</p>}
        <p role="status">{sent ? "Thanks! Your suggestion was sent for review." : ""}</p>
      </form>
    </details>
  );
};
