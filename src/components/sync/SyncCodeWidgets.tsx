/**
 * Sync code display and 24-word entry widgets (SY-1, SY-3, SY-4, SY-5, SY-8).
 */

import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { SYNC_CODE_WARNING, errorText } from "../../pages/sync-copy";
import { useSync } from "../../sync/context";
import { SYNC_CODE_WORDS, completeWord } from "../../sync/sync-code";
import { useClearOnPageHide, useFocusWhen } from "./sync-hooks";

/** The 24 words, numbered. The numbers can't be selected, so copying gives just the words. */
export const SyncCodeWords = ({ words }: { words: string[] }) => (
  <ol className="sync-words" role="list" aria-label="Sync code" translate="no">
    {words.map((word, i) => (
      <li key={i}>
        <span className="sync-word-number">{i + 1}.</span> {word}
      </li>
    ))}
  </ol>
);

/** A new code, shown at once after turning sync on (SY-1) or replacing the code (SY-8), with SY-4's warning first. */
export const NewCode = ({ words, replaced, onDone }: { words: string[]; replaced: boolean; onDone: () => void }) => {
  const heading = useFocusWhen<HTMLHeadingElement>(true);
  return (
    <section className="sync-section sync-code-panel" aria-labelledby="sync-new-code">
      <h2 id="sync-new-code" tabIndex={-1} ref={heading}>
        {replaced ? "Your new sync code" : "Sync is on. Here's your sync code"}
      </h2>
      <p className="sync-warning">{SYNC_CODE_WARNING}</p>
      <SyncCodeWords words={words} />
      <p>
        {replaced
          ? "Your other devices have stopped syncing. On each one, open Sync and enter these words."
          : "To add another device, use Add a device in Sync, or type these words there."}{" "}
        You can see them again here with Show my sync code.
      </p>
      <button type="button" className="button-primary" onClick={onDone}>
        I've saved my sync code
      </button>
    </section>
  );
};

/** Typing or pasting the 24 words (SY-5). Case and extra spaces don't matter; words autocomplete. */
export const WordEntry = ({
  label,
  hint,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  label: string;
  hint?: ReactNode;
  submitLabel: string;
  onSubmit: (words: string) => Promise<void>;
  onCancel: () => void;
}) => {
  const id = useId();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useFocusWhen<HTMLTextAreaElement>(true);
  const nextCaret = useRef<number | null>(null);
  // Typed words go too when the browser leaves the page, like shown ones (SY-3).
  useClearOnPageHide(text !== "", () => setText(""));

  // Numbers like "1." (from copying the numbered list) aren't words: no word has a digit.
  const cleaned = text.replace(/\d+[.)]?/g, " ");
  const count = cleaned.trim() ? cleaned.trim().split(/\s+/).length : 0;
  // The word being typed: the letters just before the caret.
  const typing = /[^\s\d.)]*$/.exec(text.slice(0, caret))![0];

  useEffect(() => {
    let current = true;
    if (!typing) {
      setSuggestions([]);
      return;
    }
    completeWord(typing).then(
      (words) => current && setSuggestions(words.filter((word) => word !== typing.toLowerCase())),
      () => current && setSuggestions([])
    );
    return () => {
      current = false;
    };
  }, [typing]);

  useEffect(() => {
    if (nextCaret.current === null || !field.current) return;
    field.current.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  });

  /** Replaces the word at the caret with `word` and a space. */
  const complete = (word: string) => {
    const start = caret - typing.length;
    const rest = text.slice(caret).replace(/^\S*/, "");
    const insert = /^\s/.test(rest) ? word : `${word} `;
    const next = text.slice(0, start) + insert + rest;
    const at = start + word.length + 1;
    nextCaret.current = at;
    setText(next);
    setCaret(at);
    field.current?.focus();
  };

  return (
    <form
      className="sync-word-entry"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(cleaned);
          setText("");
        } catch (err) {
          setError(errorText(err));
          field.current?.focus();
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={`${id}-words`}>{label}</label>
      {hint && (
        <p className="sync-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <textarea
        id={`${id}-words`}
        ref={field}
        rows={4}
        value={text}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        translate="no"
        aria-describedby={[hint && `${id}-hint`, `${id}-count`, error && `${id}-error`].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
      />
      <p className="sync-hint" id={`${id}-count`}>
        {count} of {SYNC_CODE_WORDS} words
      </p>
      {suggestions.length > 0 && (
        <div className="sync-suggestions" role="group" aria-label={`Words starting with ${typing}`}>
          {suggestions.map((word) => (
            <button key={word} type="button" className="sync-suggestion" onClick={() => complete(word)}>
              {word}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="sync-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      <div className="sync-actions">
        <button type="submit" className="button-primary" disabled={busy}>
          {busy ? "Checking…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
};

/** "Show my sync code" (SY-3): hidden until asked for, and again on hiding it or leaving the page. */
export const ShowCode = () => {
  const sync = useSync();
  const [words, setWords] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useFocusWhen<HTMLParagraphElement>(words !== null);
  const toggle = useRef<HTMLButtonElement>(null);
  useClearOnPageHide(words !== null, () => setWords(null));

  if (words) {
    return (
      <div className="sync-code-panel">
        <p className="sync-warning" tabIndex={-1} ref={heading}>
          {SYNC_CODE_WARNING}
        </p>
        <SyncCodeWords words={words} />
        <button
          type="button"
          onClick={() => {
            setWords(null);
            // The button is back once the words are gone.
            setTimeout(() => toggle.current?.focus());
          }}
        >
          Hide my sync code
        </button>
      </div>
    );
  }
  return (
    <>
      <p>The 24 words that turn on sync on another device. Only you have them.</p>
      <button
        type="button"
        ref={toggle}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setWords(await sync.syncCode());
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        Show my sync code
      </button>
      {error && (
        <p className="sync-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};
