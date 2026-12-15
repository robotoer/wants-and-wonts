import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { track } from "../analytics";
import type { RelationshipMenu } from "../model/menu";
import { resetPlatform, setPlatform } from "../platform";
import { createShareCard } from "../insights/share-card";
import { MenuInsights } from "./MenuInsights";
import { ShareMyCard } from "./ShareMyCard";

vi.mock("../analytics", () => ({ track: vi.fn() }));
vi.mock("../insights/share-card", () => ({
  SHARE_CARD_URL: "https://wantsandwonts.com/",
  createShareCard: vi.fn(),
}));

const PUBLIC_URL = "https://wantsandwonts.com/";
const PNG = new File(["mock PNG"], "wants-and-wonts-card.png", { type: "image/png" });
const PREVIEW_URL = "blob:public-card";
const createObjectURL = vi.fn(() => PREVIEW_URL);
const revokeObjectURL = vi.fn();

const personalMenu: RelationshipMenu = {
  "Private weekend conversation": [
    { item: "Time alone respected", value: "must-have", note: "Personal note" },
    { item: "Separate bedrooms", value: "must-have" },
    { item: "Dedicated personal space", value: "must-have" },
    { item: "Quiet hours", value: "must-have" },
    { item: "Private short-notice plans", value: "like-to-have" },
  ],
};

const setFileShare = (supported: boolean, share = vi.fn(async (_data: ShareData) => {})) => {
  const canShare = vi.fn(() => supported);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { canShare, share }));
  return { canShare, share };
};

const openPreview = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Share my card" }));
  const dialog = await screen.findByRole("dialog", { name: "Share my card" });
  const image = await within(dialog).findByRole("img");
  expect(image).toHaveAttribute("src", PREVIEW_URL);
  return within(dialog);
};

describe("Share my card", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createShareCard).mockResolvedValue(PNG);
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    });
    // jsdom exposes the open state but has no native modal methods.
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) { this.open = true; },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
          this.dispatchEvent(new Event("close"));
        },
      },
    });
  });

  afterEach(() => {
    resetPlatform();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });

  it("previews and shares only the public card derived from the animal theme", async () => {
    const { canShare, share } = setFileShare(true);
    render(<MenuInsights menu={personalMenu} />);
    expect(createShareCard).not.toHaveBeenCalled();
    expect(share).not.toHaveBeenCalled();

    const dialog = await openPreview();
    expect(createShareCard).toHaveBeenCalledExactlyOnceWith("space");
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(PNG);
    expect(dialog.getByRole("img", { name: /Cat.*Ranger/ })).toBeInTheDocument();
    expect(dialog.queryByText(/Private weekend conversation|Personal note|Separate bedrooms|Private short-notice plans/)).not.toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Share image" }));

    expect(canShare).toHaveBeenCalledWith({ files: [PNG] });
    expect(share).toHaveBeenCalledExactlyOnceWith({
      title: "Just for fun",
      url: PUBLIC_URL,
      files: [PNG],
    });
    await waitFor(() => expect(track).toHaveBeenCalledExactlyOnceWith("fun_card_exported"));
  });

  it("offers to save the previewed PNG when the browser cannot share files", async () => {
    const { share } = setFileShare(false);
    const saveFile = vi.fn(async (_file: File) => "downloaded" as const);
    setPlatform({ saveFile });
    render(<ShareMyCard theme={null} />);

    const dialog = await openPreview();
    expect(createShareCard).toHaveBeenCalledExactlyOnceWith(null);
    expect(dialog.queryByRole("button", { name: "Share image" })).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Save image" }));

    expect(saveFile).toHaveBeenCalledExactlyOnceWith(PNG);
    expect(share).not.toHaveBeenCalled();
    await waitFor(() => expect(track).toHaveBeenCalledExactlyOnceWith("fun_card_exported"));
  });

  it("leaves Save image available when the share sheet fails", async () => {
    setFileShare(true, vi.fn(async (_data: ShareData) => {
      throw new DOMException("Unavailable", "NotAllowedError");
    }));
    render(<ShareMyCard theme="care" />);

    const dialog = await openPreview();
    fireEvent.click(dialog.getByRole("button", { name: "Share image" }));

    expect(await dialog.findByRole("alert")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save image" })).toBeEnabled();
    expect(track).not.toHaveBeenCalled();
  });

  it("silently handles a cancelled share and drops the preview when closed", async () => {
    const { share } = setFileShare(true, vi.fn(async (_data: ShareData) => {
      throw new DOMException("Cancelled", "AbortError");
    }));
    render(<ShareMyCard theme="care" />);
    const trigger = screen.getByRole("button", { name: "Share my card" });

    const dialog = await openPreview();
    fireEvent.click(dialog.getByRole("button", { name: "Share image" }));

    expect(share).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save image" })).toBeEnabled());
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Share my card" })).not.toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith(PREVIEW_URL);
      expect(trigger).toHaveFocus();
    });
  });
});
