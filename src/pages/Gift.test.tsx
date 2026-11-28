import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SyncError } from "../sync/context";
import { FakeSync, FakeSyncProvider, fakeSync } from "../sync/fake-sync";
import { GiftPage } from "./Gift";

const token = "A".repeat(43);
const renderGift = (sync: FakeSync, giftToken: string | null = token) => {
  const onClaimed = vi.fn();
  render(
    <MemoryRouter>
      <FakeSyncProvider value={sync}>
        <GiftPage token={giftToken} onClaimed={onClaimed} />
      </FakeSyncProvider>
    </MemoryRouter>
  );
  return { onClaimed, user: userEvent.setup() };
};

describe("supporter gift page", () => {
  it("claims explicitly and directs the recipient to their Sync settings", async () => {
    const sync = fakeSync();
    const { onClaimed, user } = renderGift(sync);
    expect(sync.redeemGift).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Claim lifetime access" }));
    expect(sync.redeemGift).toHaveBeenCalledWith(token);
    expect(sync.checkout).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "You’re a lifetime supporter" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Open Sync settings" })).toHaveAttribute("href", "/sync");
    expect(onClaimed).toHaveBeenCalledOnce();
  });

  it("lets the recipient retry the same link after a network failure", async () => {
    const sync = fakeSync();
    sync.redeemGift.mockRejectedValueOnce(new SyncError("offline", `Do not show ${token}`));
    const { user } = renderGift(sync);
    await user.click(screen.getByRole("button", { name: "Claim lifetime access" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Check your connection and try again");
    expect(alert).not.toHaveTextContent(token);
    await user.click(screen.getByRole("button", { name: "Claim lifetime access" }));
    expect(await screen.findByRole("heading", { name: "You’re a lifetime supporter" })).toBeVisible();
    expect(sync.redeemGift.mock.calls).toEqual([[token], [token]]);
  });

  it("shows a terminal error when the gift can no longer be claimed", async () => {
    const sync = fakeSync({ redeemGift: async () => { throw new SyncError("gift_unavailable"); } });
    const { user } = renderGift(sync);
    await user.click(screen.getByRole("button", { name: "Claim lifetime access" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This gift link is unavailable");
    expect(screen.queryByRole("button", { name: "Claim lifetime access" })).toBeNull();
  });

  it("asks the recipient to reopen their original link when there is no token", () => {
    renderGift(fakeSync(), null);
    expect(screen.getByText("Open the original gift link from the sender.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Claim lifetime access" })).toBeNull();
  });
});
