/**
 * Page that displays and edits a single relationship menu.
 */

import "./Menu.css";
import { Fragment, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { track } from "../analytics";
import { HomeScreenHint } from "../components/HomeScreenHint";
import { KeyboardHelp } from "../components/KeyboardHelp";
import { MenuGroup } from "../components/MenuGroup";
import { MenuItem } from "../components/MenuItem";
import { MenuQuiz } from "../components/MenuQuiz";
import { ShareDialog } from "../components/ShareDialog";
import {
  GroupTitle,
  MenuTitle,
  PersonFields,
  SaveIndicator,
  SaveStatus,
} from "../components/menu-editor/MenuHeaderControls";
import { MenuTemplatePicker } from "../components/menu-editor/MenuTemplatePicker";
import { MenuToolbar } from "../components/menu-editor/MenuToolbar";
import { useMenuKeyboardNav } from "../components/menu-editor/useMenuKeyboardNav";
import { createDict } from "../lib/dict";
import { validateItemToGroup } from "../menu/editor-model";
import { EntryMode, defaultEntryMode, saveEntryMode, savedEntryMode } from "../menu/entry-mode";
import { MenuChange } from "../menu/menu-editing";
import { GROUP_TEMPLATES, MenuTemplate } from "../menu/templates";
import { Person, RelationshipMenu, RelationshipMenuItemValue } from "../model/menu";
import { platform } from "../platform";
import { useAfterSave } from "../storage/persistence";
import { useNarrow } from "../use-narrow";

export type { SaveStatus } from "../components/menu-editor/MenuHeaderControls";

/** "Just for fun" (docs/spec/insights.md), downloaded on its own so the main bundle stays small. */
const MenuInsights = lazy(() =>
  import("../components/MenuInsights").then((m) => ({ default: m.MenuInsights }))
);

/** Counter for keys of the trailing "new item" row, which become the new item's id. */
let nextPendingItemId = 0;

export const MenuPage = ({
  title,
  menu,
  menuEncoded,
  templateEncoded,
  onChange,
  onChangeTitle,
  saveStatus,
  onUndo,
  onRedo,
  canUndo = true,
  canRedo = true,
  notice,
  onDismissNotice,
  person,
  onChangePerson,
  onUseTemplate,
}: {
  title: string;
  menu: RelationshipMenu;
  menuEncoded: string;
  templateEncoded: string;
  onChange: (change: MenuChange) => void;
  onChangeTitle: (title: string) => void;
  saveStatus?: SaveStatus;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  notice?: string | null;
  onDismissNotice?: () => void;
  person?: Person;
  onChangePerson?: (person: Person) => void;
  onUseTemplate?: (template: MenuTemplate) => void;
}) => {
  const groupNames = Object.keys(menu);
  // NV-3: empty menus lead with templates so users aren't overwhelmed by a blank editor.
  // Once a menu has groups (or the user picks "Blank menu"), stay in the editor even if
  // the last group is deleted or an initial template is undone, so Undo/Redo stay handy.
  const [editorStarted, setEditorStarted] = useState(() => groupNames.length > 0);
  if (groupNames.length > 0 && !editorStarted) {
    setEditorStarted(true);
  }
  const pickingTemplate = groupNames.length === 0 && !!onUseTemplate && !editorStarted;

  // Progress & "Unanswered only" filter state.
  const allItems = Object.values(menu).flat().filter((i) => i.item.trim().length > 0);
  const totalItems = allItems.length;
  const answeredItems = allItems.filter((i) => !!i.value).length;
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  const [keptVisibleIds, setKeptVisibleIds] = useState<Set<string>>(() => new Set());
  const toggleUnansweredOnly = () => {
    setUnansweredOnly((on) => !on);
    setKeptVisibleIds(new Set());
  };
  const retainIfFiltered = (
    rowKey: string | undefined,
    nextValue: RelationshipMenuItemValue | undefined
  ) => {
    if (unansweredOnly && nextValue && rowKey) {
      setKeptVisibleIds((prev) => {
        if (prev.has(rowKey)) return prev;
        const next = new Set(prev);
        next.add(rowKey);
        return next;
      });
    }
  };

  // Transient undo toast when a group is deleted (ED-3, ED-13).
  const [deletedGroupNotice, setDeletedGroupNotice] = useState<string | null>(null);
  useEffect(() => {
    if (deletedGroupNotice === null) return;
    const timer = setTimeout(() => setDeletedGroupNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [deletedGroupNotice]);
  const deleteGroup = (group: string) => {
    onChange({ kind: "group", oldGroup: group });
    setDeletedGroupNotice(onUndo ? group : null);
  };
  const handleEdit = (change: MenuChange) => {
    setDeletedGroupNotice(null);
    onChange(change);
  };
  const handleUndo = () => {
    setDeletedGroupNotice(null);
    onUndo?.();
  };
  const handleRedo = () => {
    setDeletedGroupNotice(null);
    onRedo?.();
  };

  // Once a save succeeded: ask the browser to keep storage, and maybe suggest the
  // Home Screen on iPhone/iPad Safari (SV-11, SV-12).
  const { showHomeScreenHint } = useAfterSave(saveStatus);
  /** Why an item can't become a group right now, or undefined if it can (ED-14). */
  const makeGroupBlockedReason = (text: string) => validateItemToGroup(menu, text);
  // Key (and future id) of each group's "new item" row, by group name.
  const pendingItemIds = useRef<Record<string, string>>(createDict());
  const pendingItemIdFor = (group: string) =>
    (pendingItemIds.current[group] ??= `new_${++nextPendingItemId}`);

  const pageRef = useRef<HTMLDivElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = () => {
    track("keyboard_help_opened");
    setHelpOpen(true);
  };
  const [shareOpen, setShareOpen] = useState(false);
  // ED-23: reorder mode shows ▲▼ on every item and group instead of their other actions.
  const [reordering, setReordering] = useState(false);
  // One question at a time or the full list (ED-24): by screen size until someone picks.
  const narrow = useNarrow();
  const [chosenMode, setChosenMode] = useState<EntryMode | null>(savedEntryMode);
  const mode: EntryMode = groupNames.length === 0 ? "list" : chosenMode ?? defaultEntryMode(narrow);
  const chooseMode = (next: EntryMode, remember = true) => {
    if (next !== mode) track("entry_mode_changed", { mode: next });
    setChosenMode(next);
    if (remember) saveEntryMode(next);
    if (next === "quiz") setReordering(false);
  };

  const { focusAfterRender, onKeyDown } = useMenuKeyboardNav({
    pageRef,
    menu,
    groupNames,
    disabled: helpOpen || shareOpen,
    pendingItemIdFor,
    makeGroupBlockedReason,
    retainIfFiltered,
    handleEdit,
    deleteGroup,
    handleUndo,
    handleRedo,
    openHelp,
  });

  /** ED-7 from the ▲▼ buttons: the same moves as Shift+J / Shift+K. */
  const moveItem = (group: string, itemIndex: number, rowKey: string, offset: 1 | -1) => {
    focusAfterRender.current = { rowKey, mode: offset < 0 ? "move-up" : "move-down" };
    handleEdit({ kind: "move-item", group, itemIndex, offset });
  };
  const moveGroup = (group: string, groupIndex: number, offset: 1 | -1) => {
    focusAfterRender.current = { rowKey: `group-${groupIndex + offset}`, mode: offset < 0 ? "move-up" : "move-down" };
    handleEdit({ kind: "move-group", group, offset });
  };

  if (pickingTemplate) {
    return (
      <MenuTemplatePicker
        notice={notice}
        onDismissNotice={onDismissNotice}
        showHomeScreenHint={showHomeScreenHint}
        onUndo={onUndo ? handleUndo : undefined}
        onRedo={onRedo ? handleRedo : undefined}
        canUndo={canUndo}
        canRedo={canRedo}
        onSelectTemplate={(template) => {
          setDeletedGroupNotice(null);
          onUseTemplate(template);
        }}
        onStartBlank={() => {
          track("blank_menu_started");
          // Typing your own groups and items happens in the full list.
          if (chosenMode === "quiz") chooseMode("list", false);
          focusAfterRender.current = { rowKey: "new-group", mode: "input" };
          setEditorStarted(true);
        }}
      />
    );
  }

  const hasVisibleUnansweredGroups =
    !unansweredOnly ||
    reordering ||
    groupNames.some((group) =>
      menu[group].some((it, idx) => !it.value || keptVisibleIds.has(it.id || `index-${idx}`))
    );

  return (
    <div className="menu-editor">
      <h1 className="sr-only">Edit menu</h1>
      <div className="menu-header-top">
        <MenuTitle
          value={title}
          placeholder="Menu title"
          onChange={(e) => onChangeTitle(e.target.value)}
        />
        <SaveIndicator status={saveStatus} />
      </div>
      <MenuToolbar
        groupCount={groupNames.length}
        hasTemplates={!!onUseTemplate}
        onBrowseTemplates={() => {
          setDeletedGroupNotice(null);
          setEditorStarted(false);
        }}
        mode={mode}
        onChooseMode={(next) => chooseMode(next)}
        totalItems={totalItems}
        answeredItems={answeredItems}
        reordering={reordering}
        onToggleReordering={() => {
          setReordering((on) => !on);
          if (!reordering) track("reorder_mode_opened");
        }}
        unansweredOnly={unansweredOnly}
        onToggleUnansweredOnly={toggleUnansweredOnly}
        onUndo={onUndo ? handleUndo : undefined}
        onRedo={onRedo ? handleRedo : undefined}
        canUndo={canUndo}
        canRedo={canRedo}
        onOpenHelp={openHelp}
        menuEncoded={menuEncoded}
        onOpenShare={() => {
          track("share_dialog_opened");
          setShareOpen(true);
        }}
      />
      {shareOpen && (
        <ShareDialog
          title={title}
          personName={person?.name?.trim() || undefined}
          menuUrl={`${platform().publicOrigin}/menu?encoded=${encodeURIComponent(menuEncoded)}`}
          menuEncoded={menuEncoded}
          templateUrl={`${platform().publicOrigin}/menu?encoded=${encodeURIComponent(templateEncoded)}`}
          templateEncoded={templateEncoded}
          onClose={() => setShareOpen(false)}
        />
      )}
      {onChangePerson && mode === "list" && (
        <PersonFields person={person ?? {}} onChange={onChangePerson} />
      )}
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

      {helpOpen && <KeyboardHelp onClose={() => setHelpOpen(false)} />}
      {mode === "quiz" && (
        <MenuQuiz
          menu={menu}
          onChange={handleEdit}
          onShowList={() => chooseMode("list")}
          done={
            <>
              {onChangePerson && <PersonFields defaultOpen person={person ?? {}} onChange={onChangePerson} />}
              <div className="menu-quiz-done-actions">
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => {
                    track("share_dialog_opened");
                    setShareOpen(true);
                  }}
                  aria-haspopup="dialog"
                >
                  Share
                </button>
                <Link to={`/compare?encoded=${encodeURIComponent(menuEncoded)}`} className="button">
                  Compare
                </Link>
              </div>
              <Suspense fallback={null}>
                <MenuInsights menu={menu} />
              </Suspense>
            </>
          }
        />
      )}
      {mode === "list" && (
        <>
          {unansweredOnly && !reordering && !hasVisibleUnansweredGroups && (
            <div className="menu-notice" role="status">
              <span>Every item is answered!</span>
              <button type="button" onClick={toggleUnansweredOnly}>
                Show all items
              </button>
            </div>
          )}
          <div className="menu-page" ref={pageRef} onKeyDown={onKeyDown}>
            {/*
              The trailing "new group" and "new item" rows are rendered in the same keyed
              lists as the existing rows. When one of them receives text it becomes a real
              group/item with the same key, so React keeps the same input element and the
              user keeps typing into it, with no focus hand-off that fast typing can outrun.
            */}
            {[...groupNames, null].map((group, groupIndex) => {
              const inputId = `menu-group-input-${groupIndex}`;
              if (group === null) {
                if (reordering || unansweredOnly) return null;
                return (
                  <MenuGroup
                    key={groupIndex}
                    headerProps={{
                      tabIndex: -1,
                      "data-row-key": "new-group",
                      "data-row-kind": "new-group",
                    }}
                    title={
                      <GroupTitle
                        id={inputId}
                        value=""
                        isNew
                        takenNames={groupNames}
                        onCommit={(newGroup) => handleEdit({ kind: "group", newGroup })}
                      />
                    }
                  >
                    Enter a new group title to add a new group.
                  </MenuGroup>
                );
              }
              const items = menu[group];
              const pendingId = pendingItemIdFor(group);
              const rows = [
                ...items.map((item, itemIndex) => ({
                  key: item.id || `index-${itemIndex}`,
                  item,
                  itemIndex,
                })),
                { key: pendingId, item: null, itemIndex: items.length },
              ];
              const visibleRows = rows.filter(({ item, key }) => {
                if (reordering) return item !== null;
                if (unansweredOnly) return item === null || !item.value || keptVisibleIds.has(key);
                return true;
              });
              if (unansweredOnly && !reordering && groupNames.length > 1 && visibleRows.every((r) => r.item === null)) {
                return null;
              }
              return (
                <MenuGroup
                  key={groupIndex}
                  headerProps={{
                    tabIndex: -1,
                    "data-row-key": `group-${groupIndex}`,
                    "data-row-kind": "group",
                    "data-group-index": groupIndex,
                  }}
                  title={
                    <GroupTitle
                      id={inputId}
                      value={group}
                      takenNames={groupNames.filter((name) => name !== group)}
                      onCommit={(newGroup) =>
                        handleEdit({ kind: "group", oldGroup: group, newGroup })
                      }
                    />
                  }
                  onDelete={() => deleteGroup(group)}
                  deleteAriaLabel={`Delete group: ${group}`}
                  move={
                    reordering
                      ? {
                          up: groupIndex > 0 ? () => moveGroup(group, groupIndex, -1) : undefined,
                          down: groupIndex < groupNames.length - 1 ? () => moveGroup(group, groupIndex, 1) : undefined,
                        }
                      : undefined
                  }
                  moveName={`group "${group}"`}
                >
                  {visibleRows.map(({ key, item, itemIndex }) => (
                    <Fragment key={key}>
                      {item === null && <div className="menu-divider" />}
                      <MenuItem
                        rowProps={{
                          tabIndex: -1,
                          "data-row-key": key,
                          "data-row-kind": item ? "item" : "new-item",
                          "data-group-index": groupIndex,
                          "data-item-index": itemIndex,
                        }}
                        id={item ? `menu-item-input-${groupIndex}-${key}` : undefined}
                        item={item ? item.item : ""}
                        value={item ? item.value : undefined}
                        note={item ? item.note : undefined}
                        onMakeGroup={
                          item
                            ? () => {
                                focusAfterRender.current = {
                                  rowKey: `group-${groupIndex + 1}`,
                                  mode: "row",
                                };
                                handleEdit({ kind: "item-to-group", group, itemIndex });
                              }
                            : undefined
                        }
                        makeGroupBlockedReason={item ? makeGroupBlockedReason(item.item) : undefined}
                        move={
                          reordering && item
                            ? {
                                up: itemIndex > 0 ? () => moveItem(group, itemIndex, key, -1) : undefined,
                                down: itemIndex < items.length - 1 ? () => moveItem(group, itemIndex, key, 1) : undefined,
                              }
                            : undefined
                        }
                        onChange={(value) => {
                          if (item) {
                            retainIfFiltered(key, value.value);
                            handleEdit({ kind: "item", group, itemIndex, value });
                            return;
                          }
                          // Adding: the new item takes this row's key as its id.
                          delete pendingItemIds.current[group];
                          handleEdit({
                            kind: "item",
                            group,
                            itemIndex,
                            value: { ...value, id: pendingId },
                          });
                        }}
                        onDelete={
                          item
                            ? () => handleEdit({ kind: "item", group, itemIndex })
                            : undefined
                        }
                      />
                    </Fragment>
                  ))}
                </MenuGroup>
              );
            })}
          </div>
          <div className="group-adder">
            <label>
              <span>Add a ready-made group</span>
              <select
                value=""
                onChange={(e) => {
                  const group = GROUP_TEMPLATES.find((g) => g.name === e.target.value);
                  if (group) {
                    handleEdit({ kind: "insert-group", group: group.name, items: group.items });
                  }
                }}
              >
                <option value="">Choose a group…</option>
                {GROUP_TEMPLATES.map((group) => (
                  <option key={group.name} value={group.name}>
                    {group.name}
                    {groupNames.includes(group.name) ? " (add missing items)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {groupNames.length > 0 && (
            <Suspense fallback={null}>
              <MenuInsights menu={menu} />
            </Suspense>
          )}
        </>
      )}
      {deletedGroupNotice !== null && onUndo && (
        <div className="menu-undo-toast" role="status" aria-live="polite">
          <span>
            {deletedGroupNotice.trim()
              ? `Deleted group "${deletedGroupNotice}".`
              : "Deleted unnamed group."}
          </span>
          <button
            type="button"
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss undo notice"
            onClick={() => setDeletedGroupNotice(null)}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
};
