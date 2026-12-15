import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ADVANCE_MS, MenuQuiz } from "./MenuQuiz";
import { applyMenuChange, MenuChange } from "../menu/menu-editing";
import { RelationshipMenu } from "../model/menu";

const START: RelationshipMenu = {
  Touch: [
    { id: "a", item: "Kissing" },
    { id: "b", item: "Cuddling" },
  ],
  Home: [{ id: "c", item: "Living together" }],
};

let latest: RelationshipMenu = START;
let ids = 0;
const Harness = ({ onShowList = () => {} }: { onShowList?: () => void }) => {
  const [menu, setMenu] = useState(START);
  const onChange = (change: MenuChange) =>
    setMenu((m) => (latest = applyMenuChange(m, change, () => `gen${++ids}`)));
  return <MenuQuiz menu={menu} onChange={onChange} onShowList={onShowList} done={<p>Share it</p>} />;
};

const question = () => screen.getByRole("heading", { level: 2 }).textContent;
const advance = () => act(() => vi.advanceTimersByTime(ADVANCE_MS + 10));

describe("MenuQuiz (ED-24)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    latest = START;
  });
  afterEach(() => vi.useRealTimers());

  it("asks one item at a time; an answer is saved and moves on", () => {
    render(<Harness />);
    expect(question()).toBe("Kissing");
    expect(screen.getByText("0 of 3 answered")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Must have/ }));
    expect(screen.getByRole("button", { name: /Must have/ })).toHaveAttribute("aria-pressed", "true");
    expect(latest.Touch[0]?.value).toBe("must-have");
    advance();
    expect(question()).toBe("Cuddling");
    expect(screen.getByText("1 of 3 answered")).toBeInTheDocument();
  });

  it("number keys 1–5 answer, Skip leaves it blank, Back goes back", () => {
    render(<Harness />);
    fireEvent.keyDown(screen.getByRole("heading", { level: 2 }), { key: "4" });
    expect(latest.Touch[0]?.value).toBe("soft-no");
    advance();
    fireEvent.click(screen.getByRole("button", { name: "Skip ▶" }));
    expect(latest.Touch[1]?.value).toBeUndefined();
    expect(question()).toBe("Anything else for “Touch”?");
    fireEvent.click(screen.getByRole("button", { name: "◀ Back" }));
    expect(question()).toBe("Cuddling");
  });

  it("at the end of a group, a new item can be added and is asked next", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Skip ▶" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip ▶" }));
    expect(question()).toBe("Anything else for “Touch”?");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "New item for Touch" }), { target: { value: "  Hugging " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(latest.Touch.map((i) => i.item)).toEqual(["Kissing", "Cuddling", "Hugging"]);
    expect(question()).toBe("Hugging");
    fireEvent.click(screen.getByRole("button", { name: /Like to have/ }));
    advance();
    expect(question()).toBe("Anything else for “Touch”?");
    fireEvent.click(screen.getByRole("button", { name: "Next group ▶" }));
    expect(question()).toBe("Living together");
  });

  it("a note can be added to an answer", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a note" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Note/ }), { target: { value: "Only at home" } });
    expect(latest.Touch[0]?.note).toBe("Only at home");
  });

  it("ends with what to do next, and can switch to the full list", () => {
    const onShowList = vi.fn();
    render(<Harness onShowList={onShowList} />);
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getAllByRole("button", { name: /Skip ▶|Next group ▶|Finish ▶/ })[0]!);
    expect(question()).toBe("That's every question");
    expect(screen.getByText(/3 left unanswered/)).toBeInTheDocument();
    expect(screen.getByText("Share it")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "First unanswered ▶" }));
    expect(question()).toBe("Kissing");
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getAllByRole("button", { name: /Skip ▶|Next group ▶|Finish ▶/ })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Show the full list" }));
    expect(onShowList).toHaveBeenCalled();
  });
});
