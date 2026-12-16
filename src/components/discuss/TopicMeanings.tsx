/**
 * Collapsible "What do you each mean by this?" fields (CV-19). Opens by default
 * for vague items or answered meanings, and stays open while editing even if cleared.
 */

import { useEffect, useRef, useState } from "react";
import type { TopicEntry } from "../../conversation";
import { isVagueItem } from "../../menu/menu-specificity";

/** Whether anyone has said what the item means to them (CV-19). */
export const hasMeaning = (r: TopicEntry | undefined) =>
  !!r?.meanings && Object.values(r.meanings).some((said) => said.trim());

export const TopicMeanings = ({
  item,
  entry,
  names,
  onSetMeaning,
}: {
  item: string;
  entry: TopicEntry | undefined;
  names: string[];
  onSetMeaning: (person: number, text: string) => void;
}) => {
  const answered = hasMeaning(entry);
  const [isOpen, setIsOpen] = useState(() => isVagueItem(item) || answered);
  const prevAnswered = useRef(answered);
  useEffect(() => {
    if (answered && !prevAnswered.current) setIsOpen(true);
    prevAnswered.current = answered;
  }, [answered]);
  return (
    <details
      className="discuss-meanings-disclosure"
      open={isOpen}
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary>
        What do you each mean by this?{answered ? " (answered)" : " (optional)"}
      </summary>
      <fieldset className="discuss-meanings">
        <legend className="sr-only">What do you each mean by this?</legend>
        <p className="conv-hint">
          The same words can mean different things. In your own words, what would this look like?
        </p>
        <div className="discuss-meanings-grid">
          {names.map((name, i) => (
            <label className="discuss-field" key={i}>
              <span>{name}</span>
              <textarea
                rows={2}
                value={entry?.meanings?.[i] ?? ""}
                placeholder="e.g. One evening a week, phones away"
                onChange={(e) => onSetMeaning(i, e.target.value)}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </details>
  );
};
