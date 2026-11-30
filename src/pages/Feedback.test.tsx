import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FeedbackPage } from "./Feedback";
import { browserFamily, feedbackPayload, pageForFeedback, sendFeedback } from "../feedback";
import { resetErrorTracking, trackError } from "../analytics";

const renderAt = (send: typeof sendFeedback, from?: string) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/feedback", state: from ? { feedbackFrom: from } : null }]}>
      <FeedbackPage send={send} />
    </MemoryRouter>
  );

describe("Report a problem or suggest something", () => {
  afterEach(() => resetErrorTracking());

  it("sends what was typed with the fixed facts it lists, and says thanks", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    renderAt(send, "/compare");
    fireEvent.click(screen.getByRole("radio", { name: "An idea" }));
    fireEvent.change(screen.getByRole("textbox", { name: "What would make this better for you?" }), {
      target: { value: "  A dark mode please  " },
    });
    expect(screen.getByText(/The page you came from, without your menu: \/compare/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("status");
    expect(send).toHaveBeenCalledWith({
      kind: "idea",
      message: "A dark mode please",
      page: "/compare",
      version: __APP_VERSION__,
      browser: expect.any(String),
      errorType: null,
    });
    expect(screen.getByRole("link", { name: "Back to where you were" })).toHaveAttribute("href", "/compare");
  });

  it("can't send an empty report, and says so if sending fails", async () => {
    const send = vi.fn().mockRejectedValue(new Error("offline"));
    renderAt(send);
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "It froze" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't be sent");
    // What was typed is still there to try again.
    expect(screen.getByRole("textbox")).toHaveValue("It froze");
  });
});

describe("what a report carries", () => {
  afterEach(() => resetErrorTracking());

  it("sends the page as a plain path only, never a menu link", () => {
    expect(pageForFeedback("/compare")).toBe("/compare");
    expect(pageForFeedback("/menu?encoded=abc")).toBeNull();
    expect(pageForFeedback("/talk#c=abc")).toBeNull();
    expect(pageForFeedback(null)).toBeNull();
  });

  it("includes the last error's fixed name, never its message", () => {
    trackError(new TypeError("Cannot read 'Kissing'"), "error");
    const payload = feedbackPayload("problem", "x", null);
    expect(payload.errorType).toBe("TypeError");
    expect(JSON.stringify(payload)).not.toContain("Kissing");
  });

  it("names the browser's family only", () => {
    expect(browserFamily("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1")).toBe("safari");
    expect(browserFamily("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("chrome");
    expect(browserFamily("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("edge");
    expect(browserFamily("Mozilla/5.0 (Android 14) Firefox/133.0")).toBe("firefox");
    expect(browserFamily("Mozilla/5.0 (Linux; Android 14) SamsungBrowser/26.0 Chrome/122 Safari/537.36")).toBe("samsung");
    expect(browserFamily("curl/8")).toBe("other");
  });

  it("posts JSON to the app's own server and rejects if it wasn't stored", async () => {
    const ok = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    await sendFeedback(feedbackPayload("idea", "hi", "/"), ok);
    expect(ok).toHaveBeenCalledWith("/v1/feedback", expect.objectContaining({ method: "POST" }));
    const refused = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    await expect(sendFeedback(feedbackPayload("idea", "hi", "/"), refused)).rejects.toThrow();
    await waitFor(() => expect(refused).toHaveBeenCalled());
  });
});
