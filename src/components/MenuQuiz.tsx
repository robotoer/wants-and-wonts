/**
 * One question at a time (spec ED-24): the menu as a short quiz instead of a long
 * list. Each item is asked on its own with five big answers (or the keys 1–5);
 * picking one saves it and moves on. After each group's items comes "anything
 * else for this group?", where new items can be added (and are then asked).
 *
 * Every change goes through the same `onChange` as the full list, so saving,
 * undo and the links work exactly as there.
 */

import "./MenuQuiz.css";
import { FormEvent, KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ANSWER_CHOICES } from "../menu/answer-choices";
import { MenuChange } from "../menu/menu-editing";
import { firstOpenStep, quizProgress, quizSteps } from "../menu/menu-quiz";
import { RelationshipMenu, RelationshipMenuItemValue } from "../model/menu";

/** How long a picked answer stays highlighted before the next question. */
export const ADVANCE_MS = 220;

let nextQuizItemId = 0;

export const MenuQuiz = ({
  menu,
  onChange,
  onShowList,
  done,
}: {
  menu: RelationshipMenu;
  onChange: (change: MenuChange) => void;
  /** Switches to the full list. */
  onShowList: () => void;
  /** What the last step offers (sharing, comparing, the person's name…). */
  done?: ReactNode;
}) => {
  const steps = useMemo(() => quizSteps(menu), [menu]);
  // Start at the first unanswered question; afterwards, follow the step by its key.
  const [current, setCurrent] = useState(() => firstOpenStep(menu, steps));
  const index = Math.max(0, steps.findIndex((s) => s.key === current));
  const step = steps[index] ?? steps[steps.length - 1]!;
  const { answered, total } = quizProgress(menu);

  const heading = useRef<HTMLHeadingElement>(null);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
  }, []);
  // Each new question is announced and starts at the top.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "nearest" });
  }, [step.key]);

  const goTo = (i: number) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    const target = steps[Math.min(Math.max(i, 0), steps.length - 1)];
    if (target) setCurrent(target.key);
  };

  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => setNoteOpen(false), [step.key]);

  if (steps.length === 1) {
    return (
      <section className="menu-quiz" aria-label="One question at a time">
        <p className="menu-quiz-empty">
          This menu has no items yet. Add groups and items in the full list, or pick a template.
        </p>
        <button type="button" onClick={onShowList}>
          Show the full list
        </button>
      </section>
    );
  }

  const groupItems = step.kind === "done" ? [] : menu[step.group] ?? [];
  const progress = (
    <div className="menu-quiz-progress">
      <span>
        {answered} of {total} answered
      </span>
      <span className="menu-quiz-bar" aria-hidden="true">
        <span style={{ width: `${total ? (answered / total) * 100 : 0}%` }} />
      </span>
    </div>
  );

  if (step.kind === "item") {
    const item = groupItems[step.itemIndex];
    if (!item) return null;
    const answer = (value: RelationshipMenuItemValue) => {
      onChange({ kind: "item", group: step.group, itemIndex: step.itemIndex, value: { value } });
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
      const next = steps[index + 1]?.key;
      advanceTimer.current = setTimeout(() => next && setCurrent(next), ADVANCE_MS);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      const choice = ANSWER_CHOICES.find((c) => c.key === e.key);
      if (choice) {
        e.preventDefault();
        answer(choice.value);
      }
    };
    return (
      <section className="menu-quiz" aria-label="One question at a time" onKeyDown={onKeyDown}>
        {progress}
        <p className="menu-quiz-kicker">
          {step.group} · {step.itemIndex + 1} of {groupItems.length}
        </p>
        <h2 className="menu-quiz-question" tabIndex={-1} ref={heading}>
          {item.item || "(untitled item)"}
        </h2>
        <div className="menu-quiz-answers" role="group" aria-label={`Your answer for ${item.item}`}>
          {ANSWER_CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className={`menu-quiz-answer answer-${choice.value}`}
              aria-pressed={item.value === choice.value}
              onClick={() => answer(choice.value)}
            >
              <span className="menu-quiz-answer-swatch" aria-hidden="true" />
              <span className="menu-quiz-answer-text">
                <strong>{choice.label}</strong>
                <small>{choice.meaning}</small>
              </span>
              <kbd aria-hidden="true">{choice.key}</kbd>
            </button>
          ))}
        </div>
        {noteOpen || item.note ? (
          <label className="menu-quiz-note">
            <span>Note (shared with your answer)</span>
            <input
              type="text"
              value={item.note ?? ""}
              placeholder="e.g. Only on weekends"
              onChange={(e) =>
                onChange({ kind: "item", group: step.group, itemIndex: step.itemIndex, value: { note: e.target.value || undefined } })
              }
            />
          </label>
        ) : (
          <button type="button" className="menu-quiz-link" onClick={() => setNoteOpen(true)}>
            + Add a note
          </button>
        )}
        <div className="menu-quiz-nav">
          <button type="button" onClick={() => goTo(index - 1)} disabled={index === 0}>
            ◀ Back
          </button>
          <button type="button" onClick={() => goTo(index + 1)}>
            {item.value ? "Next ▶" : "Skip ▶"}
          </button>
        </div>
      </section>
    );
  }

  if (step.kind === "add") {
    return (
      <AddStep
        key={step.key}
        group={step.group}
        count={groupItems.length}
        heading={heading}
        progress={progress}
        isLastGroup={steps[index + 1]?.kind === "done"}
        onAdd={(text) => {
          const id = `quiz_${Date.now().toString(36)}_${++nextQuizItemId}`;
          onChange({ kind: "item", group: step.group, itemIndex: groupItems.length, value: { item: text, id } });
          // Ask about the new item next.
          setCurrent(`item:${id}`);
        }}
        onBack={() => goTo(index - 1)}
        onNext={() => goTo(index + 1)}
      />
    );
  }

  return (
    <section className="menu-quiz" aria-label="One question at a time">
      {progress}
      <h2 className="menu-quiz-question" tabIndex={-1} ref={heading}>
        {answered === total ? "All answered" : "That's every question"}
      </h2>
      <p>
        {answered === total
          ? "Your menu is filled in. Send it to the other person, or compare it with theirs."
          : `${total - answered} left unanswered. Go back to them, or send the menu as it is: you can change answers any time.`}
      </p>
      {done}
      <div className="menu-quiz-nav">
        <button type="button" onClick={() => goTo(index - 1)}>
          ◀ Back
        </button>
        {answered < total && (
          <button type="button" onClick={() => setCurrent(firstOpenStep(menu, steps))}>
            First unanswered ▶
          </button>
        )}
        <button type="button" onClick={onShowList}>
          Show the full list
        </button>
      </div>
    </section>
  );
};

const AddStep = ({
  group,
  count,
  heading,
  progress,
  isLastGroup,
  onAdd,
  onBack,
  onNext,
}: {
  group: string;
  count: number;
  heading: React.RefObject<HTMLHeadingElement | null>;
  progress: ReactNode;
  isLastGroup: boolean;
  onAdd: (text: string) => void;
  onBack: () => void;
  onNext: () => void;
}) => {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    onAdd(value);
    setText("");
  };
  return (
    <section className="menu-quiz" aria-label="One question at a time">
      {progress}
      <p className="menu-quiz-kicker">
        {group} · {count} item{count === 1 ? "" : "s"}
      </p>
      <h2 className="menu-quiz-question" tabIndex={-1} ref={heading}>
        Anything else for “{group}”?
      </h2>
      <p>Add something this group is missing, in your own words. You'll answer it next.</p>
      <form className="menu-quiz-add" onSubmit={submit}>
        <label>
          <span className="sr-only">New item for {group}</span>
          <input
            type="text"
            value={text}
            placeholder="e.g. Cooking together on Sundays"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button type="submit" disabled={!text.trim()}>
          Add
        </button>
      </form>
      <div className="menu-quiz-nav">
        <button type="button" onClick={onBack}>
          ◀ Back
        </button>
        <button type="button" className="button-primary" onClick={onNext}>
          {isLastGroup ? "Finish ▶" : "Next group ▶"}
        </button>
      </div>
    </section>
  );
};
