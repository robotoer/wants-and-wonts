import { useRef, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useModalDialog } from "./use-modal-dialog";

const Harness = ({
  extraCloseKeys,
  onClosed,
}: {
  extraCloseKeys?: readonly string[];
  onClosed?: () => void;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Modal
          extraCloseKeys={extraCloseKeys}
          onClose={() => {
            setOpen(false);
            onClosed?.();
          }}
        />
      )}
    </div>
  );
};

const Modal = ({
  onClose,
  extraCloseKeys,
}: {
  onClose: () => void;
  extraCloseKeys?: readonly string[];
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, { onClose, extraCloseKeys });
  return (
    <div ref={ref} role="dialog" aria-modal="true">
      <button type="button">First</button>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  );
};

describe("useModalDialog", () => {
  it("focuses initial control, closes on Escape, and restores focus to opener", () => {
    const onClosed = vi.fn();
    render(<Harness onClosed={onClosed} />);
    const openBtn = screen.getByRole("button", { name: "Open" });
    openBtn.focus();
    fireEvent.click(openBtn);

    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(openBtn).toHaveFocus();
  });

  it("closes on configured extraCloseKeys", () => {
    render(<Harness extraCloseKeys={["?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "?" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
