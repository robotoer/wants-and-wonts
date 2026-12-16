/**
 * Empty-menu onboarding view (NV-3): leads with starter templates and a blank-menu option.
 */

import { MENU_TEMPLATES, MenuTemplate, templateItemCount } from "../../menu/templates";
import { platform } from "../../platform";
import { HomeScreenHint } from "../HomeScreenHint";
import { TemplateSuggestion } from "../TemplateSuggestion";

export const MenuTemplatePicker = ({
  notice,
  onDismissNotice,
  showHomeScreenHint,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onSelectTemplate,
  onStartBlank,
}: {
  notice?: string | null;
  onDismissNotice?: () => void;
  showHomeScreenHint: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onSelectTemplate: (template: MenuTemplate) => void;
  onStartBlank: () => void;
}) => {
  const hasHistory = Boolean((onUndo && canUndo) || (onRedo && canRedo));
  return (
    <div className="menu-editor menu-editor-onboarding">
      {notice && (
        <div className="menu-notice" role="status">
          <span>{notice}</span>
          {onDismissNotice && (
            <button type="button" onClick={onDismissNotice} aria-label="Dismiss notice">
              ✕
            </button>
          )}
        </div>
      )}
      {showHomeScreenHint && (
        <div className="menu-tip">
          <HomeScreenHint hasMenus />
        </div>
      )}
      {hasHistory && (
        <div className="template-picker-history">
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
        </div>
      )}
      <section className="template-picker" aria-labelledby="template-picker-title">
        <h1 id="template-picker-title">Pick a starting point</h1>
        <p className="template-picker-lead">
          Starting from a template is the easiest way to cover topics people often forget
          to ask about. You can rename, reorder, add or remove anything afterwards.
        </p>
        <div className="template-cards">
          {MENU_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className={
                template.id === "romantic-starter"
                  ? "template-card template-card-featured"
                  : "template-card"
              }
              onClick={() => onSelectTemplate(template)}
            >
              {template.id === "romantic-starter" && (
                <span className="template-card-badge">Popular starter</span>
              )}
              <span className="template-card-name">{template.name}</span>
              <span className="template-card-description">{template.description}</span>
              <span className="template-card-count">
                {Object.keys(template.groups).length} groups · {templateItemCount(template)}{" "}
                items
              </span>
            </button>
          ))}
        </div>
        <div className="template-blank-row">
          <button
            type="button"
            className="template-card template-card-blank"
            onClick={onStartBlank}
          >
            <span className="template-card-name">Blank menu</span>
            <span className="template-card-description">
              Start from nothing and type your own groups and items.
            </span>
          </button>
        </div>
        {platform().kind === "web" && <TemplateSuggestion />}
      </section>
    </div>
  );
};
