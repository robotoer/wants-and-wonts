/**
 * Toolbar for the menu editor: mode toggle (one-at-a-time vs full list), answer
 * progress, unanswered filter, undo/redo, reorder mode, keyboard help, compare, share.
 */

import { Link } from "react-router-dom";
import type { EntryMode } from "../../menu/entry-mode";

export const MenuToolbar = ({
  groupCount,
  hasTemplates,
  onBrowseTemplates,
  mode,
  onChooseMode,
  totalItems,
  answeredItems,
  reordering,
  onToggleReordering,
  unansweredOnly,
  onToggleUnansweredOnly,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onOpenHelp,
  menuEncoded,
  onOpenShare,
}: {
  groupCount: number;
  hasTemplates: boolean;
  onBrowseTemplates: () => void;
  mode: EntryMode;
  onChooseMode: (next: EntryMode) => void;
  totalItems: number;
  answeredItems: number;
  reordering: boolean;
  onToggleReordering: () => void;
  unansweredOnly: boolean;
  onToggleUnansweredOnly: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenHelp: () => void;
  menuEncoded: string;
  onOpenShare: () => void;
}) => (
  <div className="menu-toolbar">
    {groupCount === 0 && hasTemplates && (
      <button
        type="button"
        className="menu-back-templates"
        onClick={onBrowseTemplates}
      >
        ← Browse templates
      </button>
    )}
    {groupCount > 0 && (
      <div className="entry-mode" role="group" aria-label="How to answer">
        <button type="button" aria-pressed={mode === "quiz"} onClick={() => onChooseMode("quiz")}>
          One at a time
        </button>
        <button type="button" aria-pressed={mode === "list"} onClick={() => onChooseMode("list")}>
          Full list
        </button>
      </div>
    )}
    {mode === "list" && totalItems > 0 && (
      <div className="menu-progress" role="status">
        <span className="menu-progress-bar" aria-hidden="true">
          <span style={{ width: `${(answeredItems / totalItems) * 100}%` }} />
        </span>
        <span className="menu-progress-text">
          {answeredItems}/{totalItems} answered
        </span>
      </div>
    )}
    {mode === "list" && totalItems > 0 && !reordering && (
      <button
        type="button"
        className={unansweredOnly ? "menu-filter-unanswered active" : "menu-filter-unanswered"}
        aria-pressed={unansweredOnly}
        disabled={answeredItems === 0 && !unansweredOnly}
        onClick={onToggleUnansweredOnly}
      >
        Unanswered only
      </button>
    )}
    <div className="menu-toolbar-actions">
      {onUndo && (
        <button
          type="button"
          className="menu-undo"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (u / Ctrl+Z)"
        >
          Undo
        </button>
      )}
      {onRedo && (
        <button
          type="button"
          className="menu-redo"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Y)"
        >
          Redo
        </button>
      )}
      {mode === "list" && (
        <button
          type="button"
          className={reordering ? "menu-reorder active" : "menu-reorder"}
          aria-pressed={reordering}
          onClick={onToggleReordering}
          title="Move items and groups up or down (or Shift+J / Shift+K)"
        >
          {reordering ? "✓ Done reordering" : "↕ Reorder"}
        </button>
      )}
      {mode === "list" && (
        <button
          type="button"
          className="keyboard-help-button"
          onClick={onOpenHelp}
          aria-keyshortcuts="?"
        >
          Keys <kbd>?</kbd>
        </button>
      )}
      {/* In one-at-a-time mode, Compare waits on the last step. */}
      {mode === "list" && (
        <Link
          to={`/compare?encoded=${encodeURIComponent(menuEncoded)}`}
          className="button menu-compare"
        >
          Compare
        </Link>
      )}
      <button
        type="button"
        className="button-primary menu-share"
        onClick={onOpenShare}
        aria-haspopup="dialog"
      >
        Share
      </button>
    </div>
  </div>
);
