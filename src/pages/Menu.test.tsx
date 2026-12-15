import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MenuPage } from "./Menu";
import { Person, RelationshipMenu } from "../model/menu";
import { applyMenuChange } from "../menu/menu-editing";
import { MENU_TEMPLATES, templateMenu } from "../menu/templates";

let ids = 0;

/** MenuPage wired to real state, the way App.tsx uses it (with undo/redo and person info). */
const Editor = ({
  initial = {},
  initialPerson = {},
}: {
  initial?: RelationshipMenu;
  initialPerson?: Person;
}) => {
  const [menu, setMenu] = useState<RelationshipMenu>(initial);
  const [person, setPerson] = useState<Person>(initialPerson);
  const [history, setHistory] = useState<RelationshipMenu[]>([]);
  const [redoStack, setRedoStack] = useState<RelationshipMenu[]>([]);
  return (
    <MemoryRouter>
      <MenuPage
        title="T"
        menu={menu}
        menuEncoded="x:y"
        templateEncoded="x:z"
        onChange={(change) => {
          setHistory((h) => [...h, menu]);
          setRedoStack([]);
          setMenu(applyMenuChange(menu, change, () => `item_${++ids}`));
        }}
        onUndo={() => {
          if (history.length) {
            setRedoStack((r) => [...r, menu]);
            setMenu(history[history.length - 1]);
            setHistory(history.slice(0, -1));
          }
        }}
        onRedo={() => {
          if (redoStack.length) {
            setHistory((h) => [...h, menu]);
            setMenu(redoStack[redoStack.length - 1]);
            setRedoStack(redoStack.slice(0, -1));
          }
        }}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        person={person}
        onChangePerson={setPerson}
        onChangeTitle={() => {}}
        onUseTemplate={(template) => {
          setHistory((h) => [...h, menu]);
          setRedoStack([]);
          setMenu(templateMenu(template));
        }}
      />
      <output data-testid="menu">{JSON.stringify(menu)}</output>
    </MemoryRouter>
  );
};

const groupInputs = () =>
  document.querySelectorAll<HTMLInputElement>("input.new-group-title");
const itemInputs = (groupEl: Element) =>
  groupEl.querySelectorAll<HTMLInputElement>(".menu-item-input");
const menuState = () => JSON.parse(screen.getByTestId("menu").textContent!);

describe("MenuPage editing", () => {
  it("typing a new group name creates one group and keeps focus", async () => {
    render(<Editor />);
    await userEvent.click(screen.getByRole("button", { name: /Blank menu/ }));
    const input = groupInputs()[0];
    await userEvent.type(input, "Appetizers");

    expect(Object.keys(menuState())).toEqual(["Appetizers"]);
    expect(groupInputs()[0]).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("Appetizers");
    expect(groupInputs()[1]).toHaveValue("");
  });

  it("typing a new item creates one item and keeps focus", async () => {
    render(<Editor initial={{ Appetizers: [] }} />);
    const group = document.querySelector(".menu-group")!;
    const input = itemInputs(group)[0];
    await userEvent.type(input, "Spring Rolls");

    expect(menuState().Appetizers.map((i: { item: string }) => i.item)).toEqual([
      "Spring Rolls",
    ]);
    expect(itemInputs(group)[0]).toBe(input);
    expect(input).toHaveFocus();
    expect(itemInputs(group)[1]).toHaveValue("");
  });

  it("supports group names btoa can't encode", async () => {
    render(<Editor />);
    await userEvent.click(screen.getByRole("button", { name: /Blank menu/ }));
    await userEvent.type(groupInputs()[0], "愛 💕");
    expect(Object.keys(menuState())).toEqual(["愛 💕"]);
  });

  it("warns instead of overwriting when a new group name is already used", async () => {
    render(
      <Editor initial={{ A: [{ id: "1", item: "Kissing", value: "maybe" }] }} />
    );
    const newGroup = groupInputs()[1];
    await userEvent.type(newGroup, "A");
    expect(screen.getByText("A group with this name already exists")).toBeInTheDocument();
    expect(menuState()).toEqual({ A: [{ id: "1", item: "Kissing", value: "maybe" }] });

    // Continuing to type a unique name creates the group.
    await userEvent.type(newGroup, "b");
    expect(Object.keys(menuState())).toEqual(["A", "Ab"]);
    expect(menuState().A).toHaveLength(1);
  });

  it("clearing a group's name keeps the group and its items", async () => {
    render(<Editor initial={{ A: [{ id: "1", item: "Kissing" }], B: [] }} />);
    await userEvent.clear(groupInputs()[0]);
    expect(menuState()).toEqual({ "": [{ id: "1", item: "Kissing" }], B: [] });
  });

  it("renaming a group keeps it in place", async () => {
    render(<Editor initial={{ A: [], B: [] }} />);
    await userEvent.type(groupInputs()[0], "x");
    expect(Object.keys(menuState())).toEqual(["Ax", "B"]);
    expect(groupInputs()[0]).toHaveFocus();
  });

  describe("keyboard controls", () => {
    const menu: RelationshipMenu = {
      Physical: [
        { id: "a", item: "Kissing" },
        { id: "b", item: "Hugging", value: "maybe" },
      ],
      Emotional: [{ id: "c", item: "Trust" }],
    };
    const row = (key: string) =>
      document.querySelector<HTMLElement>(`[data-row-key="${key}"]`)!;
    const items = () =>
      menuState().Physical.map((i: { item: string; value?: string }) => [i.item, i.value ?? null]);

    it("moves between rows with j/k and arrows, and answers with number keys", async () => {
      render(<Editor initial={menu} />);
      row("group-0").focus();
      await userEvent.keyboard("j");
      expect(row("a")).toHaveFocus();
      await userEvent.keyboard("1");
      await userEvent.keyboard("{ArrowDown}");
      expect(row("b")).toHaveFocus();
      await userEvent.keyboard("5");
      expect(items()).toEqual([
        ["Kissing", "must-have"],
        ["Hugging", "off-limits"],
      ]);
      await userEvent.keyboard("0");
      expect(items()[1]).toEqual(["Hugging", null]);
    });

    it("cycles preferences with h/l, through Soft no (SV-18)", async () => {
      render(<Editor initial={menu} />);
      row("b").focus();
      // From "maybe": forward is soft no, then off limits, then unanswered.
      await userEvent.keyboard("l");
      expect(items()[1][1]).toBe("soft-no");
      await userEvent.keyboard("l");
      expect(items()[1][1]).toBe("off-limits");
      await userEvent.keyboard("l");
      expect(items()[1][1]).toBeNull();
      await userEvent.keyboard("h");
      expect(items()[1][1]).toBe("off-limits");
      await userEvent.keyboard("h");
      expect(items()[1][1]).toBe("soft-no");
    });

    it("Enter edits a row, Esc returns to the row, Enter while typing goes to the next row", async () => {
      render(<Editor initial={menu} />);
      row("a").focus();
      await userEvent.keyboard("{Enter}");
      const input = row("a").querySelector(".menu-item-input")!;
      expect(input).toHaveFocus();
      await userEvent.keyboard("!");
      expect(items()[0][0]).toBe("Kissing!");
      // Letters type while editing instead of acting as commands.
      await userEvent.keyboard("j");
      expect(items()[0][0]).toBe("Kissing!j");
      await userEvent.keyboard("{Escape}");
      expect(row("a")).toHaveFocus();
      await userEvent.keyboard("i{Enter}");
      expect(row("b").querySelector(".menu-item-input")).toHaveFocus();
    });

    it("o adds an item to the current group", async () => {
      render(<Editor initial={menu} />);
      row("a").focus();
      await userEvent.keyboard("o");
      await userEvent.keyboard("Dancing");
      expect(items().map((i: string[]) => i[0])).toEqual(["Kissing", "Hugging", "Dancing"]);
    });

    it("J/K move items, dd deletes, u undoes", async () => {
      render(<Editor initial={menu} />);
      row("a").focus();
      await userEvent.keyboard("J");
      expect(items().map((i: string[]) => i[0])).toEqual(["Hugging", "Kissing"]);
      expect(row("a")).toHaveFocus();
      await userEvent.keyboard("dd");
      expect(items().map((i: string[]) => i[0])).toEqual(["Hugging"]);
      await userEvent.keyboard("u");
      expect(items().map((i: string[]) => i[0])).toEqual(["Hugging", "Kissing"]);
    });

    it("? opens the help and Esc closes it", async () => {
      render(<Editor initial={menu} />);
      row("a").focus();
      await userEvent.keyboard("?");
      expect(screen.getByRole("dialog", { name: "Keyboard controls" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(row("a")).toHaveFocus();
    });

    it("selecting --- clears the preference instead of storing '---'", async () => {
      render(<Editor initial={menu} />);
      const select = row("b").querySelector("select")!;
      await userEvent.selectOptions(select, "---");
      expect(menuState().Physical[1].value).toBeUndefined();
    });
  });

  describe("templates", () => {
    it("offers templates in an empty menu and loads the chosen one", async () => {
      render(<Editor />);
      expect(screen.getByRole("heading", { name: "Pick a starting point" })).toBeInTheDocument();
      const friendship = MENU_TEMPLATES.find((t) => t.id === "close-friendship")!;
      await userEvent.click(screen.getByRole("button", { name: new RegExp(friendship.name) }));
      expect(Object.keys(menuState())).toEqual(Object.keys(friendship.groups));
      // The picker goes away once the menu has groups.
      expect(screen.queryByRole("heading", { name: "Pick a starting point" })).not.toBeInTheDocument();
    });

    it("sends only the typed suggestion after explicit permission", async () => {
      const send = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", send);
      try {
        render(<Editor />);
        await userEvent.click(screen.getByText("Suggest a missing prompt"));
        const prompt = screen.getByRole("textbox", { name: "What prompt was missing?" });
        const permission = screen.getByRole("checkbox", { name: /I agree to private review/ });
        const submit = screen.getByRole("button", { name: "Send suggestion" });

        expect(prompt).toHaveValue("");
        expect(permission).not.toBeChecked();
        await userEvent.type(prompt, "  How should we handle changes to shared plans?  ");
        expect(submit).toBeDisabled();
        expect(send).not.toHaveBeenCalled();

        await userEvent.click(permission);
        await userEvent.click(submit);
        expect(await screen.findByText("Thanks! Your suggestion was sent for review.")).toBeInTheDocument();
        expect(send).toHaveBeenCalledExactlyOnceWith("/v1/template-suggestions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "How should we handle changes to shared plans?" }),
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
        });
        expect(prompt).toHaveValue("");
        expect(permission).not.toBeChecked();
        expect(menuState()).toEqual({});
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("keeps the draft when the submission endpoint does not accept it", async () => {
      // A static copy of the app might serve the editor instead of an API response.
      vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>", { status: 200 })));
      try {
        render(<Editor />);
        await userEvent.click(screen.getByText("Suggest a missing prompt"));
        const prompt = screen.getByRole("textbox", { name: "What prompt was missing?" });
        await userEvent.type(prompt, "Check-ins after weekends apart");
        await userEvent.click(screen.getByRole("checkbox", { name: /I agree to private review/ }));
        await userEvent.click(screen.getByRole("button", { name: "Send suggestion" }));

        expect(await screen.findByRole("alert")).toHaveTextContent("Your suggestion couldn’t be sent.");
        expect(prompt).toHaveValue("Check-ins after weekends apart");
        expect(screen.getByRole("button", { name: "Send suggestion" })).toBeEnabled();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("adds a ready-made group from the picker below the menu", async () => {
      render(<Editor initial={{ Mine: [] }} />);
      await userEvent.selectOptions(screen.getByLabelText("Add a ready-made group"), "Finances");
      expect(Object.keys(menuState())).toEqual(["Mine", "Finances"]);
      expect(menuState().Finances.length).toBeGreaterThan(2);
    });
  });
});

describe("Reorder mode (ED-7, ED-23)", () => {
  const initial: RelationshipMenu = {
    Touch: [
      { id: "a", item: "Kissing", value: "must-have" },
      { id: "b", item: "Cuddling" },
      { id: "c", item: "Holding hands" },
    ],
    Future: [{ id: "d", item: "Kids" }],
    Home: [{ id: "e", item: "Pets" }],
  };
  const order = () => {
    const m = menuState() as RelationshipMenu;
    return Object.fromEntries(Object.entries(m).map(([g, items]) => [g, items.map((i) => i.item)]));
  };

  it("shows ▲▼ on every item and group, instead of their other actions and the new rows", async () => {
    render(<Editor initial={initial} />);
    expect(screen.queryByRole("button", { name: 'Move "Kissing" up' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "↕ Reorder" }));
    expect(screen.getByRole("button", { name: "✓ Done reordering" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("button", { name: /^Move ".*" (up|down)$/ })).toHaveLength(10);
    expect(screen.getAllByRole("button", { name: /^Move group ".*" (up|down)$/ })).toHaveLength(6);
    // At the ends the button is there but disabled, so rows don't shift.
    expect(screen.getByRole("button", { name: 'Move "Kissing" up' })).toBeDisabled();
    expect(screen.getByRole("button", { name: 'Move group "Home" down' })).toBeDisabled();
    // Delete, notes, make-into-group and the empty "new" rows are out of the way.
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /note/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "New item" })).not.toBeInTheDocument();
    expect([...groupInputs()].map((i) => i.value)).toEqual(["Touch", "Future", "Home"]);
  });

  it("moves items within their group and groups among themselves, keeping focus on the button", async () => {
    render(<Editor initial={initial} />);
    await userEvent.click(screen.getByRole("button", { name: "↕ Reorder" }));
    await userEvent.click(screen.getByRole("button", { name: 'Move "Kissing" down' }));
    expect(order().Touch).toEqual(["Cuddling", "Kissing", "Holding hands"]);
    expect(screen.getByRole("button", { name: 'Move "Kissing" down' })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: 'Move "Kissing" down' }));
    expect(order().Touch).toEqual(["Cuddling", "Holding hands", "Kissing"]);
    // At the bottom: focus moves to ▲, the one that still works.
    expect(screen.getByRole("button", { name: 'Move "Kissing" up' })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: 'Move group "Home" up' }));
    expect(Object.keys(order())).toEqual(["Touch", "Home", "Future"]);
    expect(screen.getByRole("button", { name: 'Move group "Home" up' })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: 'Move group "Home" up' }));
    expect(Object.keys(order())).toEqual(["Home", "Touch", "Future"]);
    expect(screen.getByRole("button", { name: 'Move group "Home" down' })).toHaveFocus();

    // Nothing was lost (ED-11), answers kept.
    expect(order()).toEqual({ Home: ["Pets"], Touch: ["Cuddling", "Holding hands", "Kissing"], Future: ["Kids"] });
    expect((menuState() as RelationshipMenu).Touch[2]).toMatchObject({ id: "a", value: "must-have" });

    // Each move is one undo step; done puts the usual row actions back.
    await userEvent.click(screen.getByRole("button", { name: "✓ Done reordering" }));
    expect(screen.getAllByRole("button", { name: /^Delete item/ }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(Object.keys(order())).toEqual(["Touch", "Home", "Future"]);
  });
});

describe("One question at a time or the full list (ED-24)", () => {
  const menu: RelationshipMenu = { Touch: [{ id: "a", item: "Kissing" }, { id: "b", item: "Cuddling" }] };
  const setWidth = (narrow: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: narrow && query.includes("max-width"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };
  const original = window.matchMedia;
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    window.matchMedia = original;
    localStorage.clear();
  });

  it("phones start with one question at a time; switching to the list is remembered", async () => {
    setWidth(true);
    const user = userEvent.setup();
    const { unmount } = render(<Editor initial={menu} />);
    expect(screen.getByRole("region", { name: "One question at a time" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Kissing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One at a time" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Full list" }));
    expect(screen.queryByRole("region", { name: "One question at a time" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("combobox", { name: /Preference for/ })).toHaveLength(2);
    expect(localStorage.getItem("menu-entry-mode")).toBe("list");
    unmount();
    render(<Editor initial={menu} />);
    expect(screen.getByRole("button", { name: "Full list" })).toHaveAttribute("aria-pressed", "true");
  });

  it("wider screens start with the full list, and can switch to one at a time", async () => {
    setWidth(false);
    const user = userEvent.setup();
    render(<Editor initial={menu} />);
    expect(screen.getByRole("button", { name: "Full list" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Reorder/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "One at a time" }));
    expect(screen.getByRole("heading", { level: 2, name: "Kissing" })).toBeInTheDocument();
    // List-only tools are hidden while answering one at a time.
    expect(screen.queryByRole("button", { name: /Reorder/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Must have/ }));
    expect(menuState().Touch[0].value).toBe("must-have");
  });

  it("an empty menu shows the template picker, with no switch", () => {
    setWidth(true);
    render(<Editor />);
    expect(screen.queryByRole("group", { name: "How to answer" })).not.toBeInTheDocument();
  });
});

describe("Template-first onboarding and toolbar ergonomics (NV-3, ED-3, ED-13)", () => {
  it("leads with Pick a starting point, features Popular starter, and lets users toggle Blank menu / Browse templates", async () => {
    render(<Editor />);
    expect(screen.getByRole("heading", { level: 1, name: "Pick a starting point" })).toBeInTheDocument();
    expect(screen.getByText("Popular starter")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Menu title")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Blank menu/ }));
    expect(screen.getByPlaceholderText("Menu title")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Undo/ })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: /Browse templates/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Pick a starting point" })).toBeInTheDocument();
  });

  it("shows live answered progress, filters Unanswered only, and offers a group-delete Undo toast", async () => {
    render(
      <Editor
        initial={{
          Touch: [
            { id: "a", item: "Kissing", value: "must-have" },
            { id: "b", item: "Cuddling" },
          ],
          Future: [{ id: "c", item: "Kids", value: "maybe" }],
        }}
      />
    );
    expect(screen.getByText("2/3 answered")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unanswered only" }));
    expect(screen.queryByDisplayValue("Kissing")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Cuddling")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Unanswered only" }));
    expect(screen.getByDisplayValue("Kissing")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete group: Future" }));
    expect(screen.getByText(/Deleted group "Future"/)).toBeInTheDocument();
    const toast = document.querySelector(".menu-undo-toast") as HTMLElement;
    await userEvent.click(toast.querySelector("button")!);
    expect(Object.keys(menuState())).toEqual(["Touch", "Future"]);
  });

  it("keeps person disclosure open when clearing the last filled field", async () => {
    render(<Editor initial={{ Touch: [{ id: "a", item: "Kissing" }] }} initialPerson={{ name: "Sam" }} />);
    const disclosure = document.querySelector(".person-disclosure")!;
    expect(disclosure).toHaveAttribute("open");
    const nameInput = screen.getByLabelText("Your name");
    await userEvent.clear(nameInput);
    expect(nameInput).toHaveValue("");
    expect(disclosure).toHaveAttribute("open");
  });

  it("keeps history and undo toast accessible when deleting the last group or undoing a template", async () => {
    const { unmount } = render(
      <Editor initial={{ "": [{ id: "a", item: "Kissing" }] }} />
    );
    await userEvent.click(screen.getByRole("button", { name: /^Delete group:/ }));
    expect(screen.getByText("Deleted unnamed group.")).toBeInTheDocument();
    expect(document.querySelector(".menu-toolbar .menu-undo")).toBeEnabled();
    unmount();

    render(<Editor />);
    const friendship = MENU_TEMPLATES.find((t) => t.id === "close-friendship")!;
    await userEvent.click(screen.getByRole("button", { name: new RegExp(friendship.name) }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: "Redo" })).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: /Browse templates/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Pick a starting point" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Redo" })).toBeEnabled();
  });

  it("clears the deletion notice on keyboard edits and retains keyboard-answered rows when filtered", async () => {
    render(
      <Editor
        initial={{
          Touch: [
            { id: "a", item: "Kissing", value: "must-have" },
            { id: "b", item: "Cuddling" },
          ],
          Future: [{ id: "c", item: "Kids" }],
        }}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete group: Future" }));
    expect(screen.getByText(/Deleted group "Future"/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Unanswered only" }));
    const rowB = document.querySelector<HTMLElement>('[data-row-key="b"]')!;
    rowB.focus();
    await userEvent.keyboard("1");

    expect(screen.queryByText(/Deleted group "Future"/)).not.toBeInTheDocument();
    expect(document.querySelector('[data-row-key="b"]')).toBeInTheDocument();
    expect(menuState().Touch[1].value).toBe("must-have");
  });
});
