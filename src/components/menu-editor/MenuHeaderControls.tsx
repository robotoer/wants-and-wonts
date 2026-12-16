/**
 * Header controls for the menu editor: title input, group title input with
 * duplicate-name validation, save status indicator, and optional person fields.
 */

import { useEffect, useRef, useState } from "react";
import type { Person } from "../../model/menu";
import type { SaveState } from "../../storage/autosave";

/** Renders an input element for the menu title. */
export const MenuTitle = ({
  className,
  placeholder,
  ...params
}: React.DetailedHTMLProps<
  React.InputHTMLAttributes<HTMLInputElement>,
  HTMLInputElement
>) => (
  <input
    className={className ? `menu-title ${className}` : "menu-title"}
    placeholder={placeholder || "Menu title"}
    {...params}
  />
);

/**
 * Input for a group's name.
 *
 * Keeps a local draft so a name that is already used by another group can be shown
 * (with a warning) without being applied: groups are keyed by name, so applying it
 * would overwrite the other group.
 */
export const GroupTitle = ({
  id,
  value,
  takenNames,
  isNew = false,
  onCommit,
}: {
  id?: string;
  value: string;
  takenNames: string[];
  isNew?: boolean;
  onCommit: (name: string) => void;
}) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const taken = draft !== value && takenNames.includes(draft);
  return (
    <>
      <input
        id={id}
        className="new-group-title"
        placeholder="New group"
        value={draft}
        aria-invalid={taken || undefined}
        aria-describedby={taken && id ? `${id}-error` : undefined}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (next === value || takenNames.includes(next)) return;
          if (isNew && next === "") return;
          onCommit(next);
        }}
      />
      {taken && (
        <span id={id ? `${id}-error` : undefined} className="group-title-error">
          A group with this name already exists
        </span>
      )}
    </>
  );
};

export type SaveStatus = SaveState | "title-taken";

const SAVE_LABELS: { [status: string]: string } = {
  pending: "Saving…",
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn't save",
  "title-taken": "Another menu already has this title. Rename to save.",
};

/** Shows whether the menu's latest changes are saved. */
export const SaveIndicator = ({ status }: { status?: SaveStatus }) =>
  status && SAVE_LABELS[status] ? (
    <span
      className={`save-status save-status-${status}`}
      role="status"
      aria-live="polite"
    >
      {SAVE_LABELS[status]}
    </span>
  ) : null;

/**
 * Optional "who is this menu for" fields. Shared in the menu link (so a comparison
 * can show who's who) but never in the template link.
 */
export const PersonFields = ({
  person,
  onChange,
  defaultOpen = false,
}: {
  person: Person;
  onChange: (person: Person) => void;
  defaultOpen?: boolean;
}) => {
  const hasAny = Boolean(person.name?.trim() || person.pronouns?.trim() || person.note?.trim());
  const [isOpen, setIsOpen] = useState(() => defaultOpen || hasAny);
  const prevHasAny = useRef(hasAny);
  useEffect(() => {
    if (defaultOpen || (hasAny && !prevHasAny.current)) {
      setIsOpen(true);
    }
    prevHasAny.current = hasAny;
  }, [defaultOpen, hasAny]);
  const summaryParts = [person.name?.trim(), person.pronouns?.trim()].filter(Boolean);
  return (
    <details
      className="person-disclosure"
      open={isOpen}
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary>
        <span>Whose menu is this?</span>
        <span className="person-summary-value">
          {summaryParts.length > 0 ? summaryParts.join(" · ") : "optional"}
        </span>
      </summary>
      <fieldset className="person-fields">
        <legend className="sr-only">Whose menu is this? (optional)</legend>
        <label>
          <span>Your name</span>
          <input
            value={person.name ?? ""}
            maxLength={60}
            placeholder="e.g. Sam"
            onChange={(e) => onChange({ ...person, name: e.target.value })}
          />
        </label>
        <label>
          <span>Pronouns</span>
          <input
            value={person.pronouns ?? ""}
            maxLength={30}
            placeholder="e.g. they/them"
            onChange={(e) => onChange({ ...person, pronouns: e.target.value })}
          />
        </label>
        <label className="person-note">
          <span>Note</span>
          <input
            value={person.note ?? ""}
            maxLength={280}
            placeholder="Anything to add, like what you're looking for"
            onChange={(e) => onChange({ ...person, note: e.target.value })}
          />
        </label>
        <p className="person-hint">Included in your menu link, never in the template link.</p>
      </fieldset>
    </details>
  );
};
