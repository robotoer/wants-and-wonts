import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { TalkTriage, triageOrder } from "./TalkTriage";
import { encodeMenuSlug } from "../links/compare-slug";
import { Conversation, conversationAgenda, newConversation } from "../conversation";
import { Topic } from "../conversation";

const MENUS = [
  encodeMenuSlug("Ana's", { G: [{ item: "Kissing", value: "must-have" }, { item: "Kids", value: "must-have" }, { item: "Pets", value: "like-to-have" }, { item: "Travel", value: "must-have" }] }, { name: "Ana" }),
  encodeMenuSlug("Ben's", { G: [{ item: "Kissing", value: "must-have" }, { item: "Kids", value: "off-limits" }, { item: "Pets", value: "maybe" }, { item: "Travel" }] }, { name: "Ben" }),
];

let latest: Conversation;
const Harness = ({ onStart = () => {}, onDecided = () => {} }: { onStart?: () => void; onDecided?: (n: unknown) => void }) => {
  const [c, setC] = useState(() => newConversation(MENUS, 1000, "TriageTestConversation"));
  latest = c;
  return (
    <TalkTriage
      agenda={conversationAgenda(c)}
      conversation={c}
      names={["Ana", "Ben"]}
      me={0}
      onChange={setC}
      onStart={onStart}
      onLeave={() => {}}
      onDecided={onDecided}
    />
  );
};
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("Talk it through triage (prototype)", () => {
  it("orders topics most important first: conflicts, differences, unanswered, shared ground", () => {
    const agenda = conversationAgenda(newConversation(MENUS, 1000, "x"));
    expect(triageOrder(agenda).map((t: Topic) => t.kind)).toEqual(["conflict", "explore", "check-in", "celebrate"]);
  });

  it("each choice is saved on the conversation, then the next topic shows", () => {
    render(<Harness />);
    expect(heading()).toBe("Kids");
    fireEvent.click(screen.getByRole("button", { name: /Talk about it/ }));
    expect(Object.values(latest.topics).every((t) => !t.outcome)).toBe(true);
    expect(heading()).toBe("Pets");
    fireEvent.click(screen.getByRole("button", { name: /same page/ }));
    expect(Object.values(latest.topics).map((t) => t.outcome)).toContain("agreed");
    expect(heading()).toBe("Travel");
    fireEvent.click(screen.getByRole("button", { name: "+ Add a note for the talk" }));
    fireEvent.change(screen.getByRole("textbox", { name: /note for the talk/ }), { target: { value: "after the holidays" } });
    fireEvent.click(screen.getByRole("button", { name: /Not now/ }));
    const travel = Object.values(latest.topics).find((t) => t.outcome === "revisit")!;
    expect(travel.comments.map((c) => [c.by, c.text])).toEqual([[0, "For the talk: after the holidays"]]);
  });

  it("ends with the plan's totals, and starts talking", () => {
    const onStart = vi.fn();
    const onDecided = vi.fn();
    render(<Harness onStart={onStart} onDecided={onDecided} />);
    fireEvent.click(screen.getByRole("button", { name: /Talk about it/ }));
    fireEvent.click(screen.getByRole("button", { name: /same page/ }));
    fireEvent.click(screen.getByRole("button", { name: /Not now/ }));
    fireEvent.click(screen.getByRole("button", { name: /same page/ }));
    expect(heading()).toBe("Your plan");
    expect(screen.getByText("to talk about").parentElement).toHaveTextContent("1 to talk about");
    expect(screen.getByText("already on the same page").parentElement).toHaveTextContent("2");
    expect(onDecided).toHaveBeenCalledWith({ talk: 1, settled: 2, later: 1 });
    fireEvent.click(screen.getByRole("button", { name: "▶ Start talking" }));
    expect(onStart).toHaveBeenCalled();
  });
});
