import { track } from "./analytics";
import { campaignQuery, currentCampaign, currentVia, noteOpenedLink, startVisit, viaOf } from "./visit";

const at = (path: string, referrer = "") => {
  const url = new URL(path, "https://wantsandwonts.com");
  return viaOf({ pathname: url.pathname, search: url.search, hash: url.hash, origin: url.origin }, referrer);
};

describe("how a visit began (via)", () => {
  it("names the kind of shared link the visit began on", () => {
    expect(at("/menu?encoded=a:b")).toBe("menu_link");
    expect(at("/compare?encoded=a&encoded=b")).toBe("compare_link");
    expect(at("/talk#c=abc")).toBe("conversation_link");
    expect(at("/talk#live=box.k.j")).toBe("live_invite");
    expect(at("/gift#abc")).toBe("gift");
    expect(at("/pair#x")).toBe("pairing");
  });

  it("then a campaign tag, then where the referrer was", () => {
    expect(at("/?utm_source=reddit")).toBe("campaign");
    expect(at("/?utm_source=Has Spaces")).toBe("direct");
    expect(at("/", "https://www.google.com/")).toBe("search");
    expect(at("/", "https://duckduckgo.com/")).toBe("search");
    expect(at("/", "https://chatgpt.com/")).toBe("ai_assistant");
    expect(at("/", "https://gemini.google.com/app")).toBe("ai_assistant");
    expect(at("/", "https://www.reddit.com/r/polyamory/")).toBe("referral");
    expect(at("/", "https://wantsandwonts.com/library")).toBe("direct");
    expect(at("/menu?template=early-dating", "https://wantsandwonts.com/relationship-menu/")).toBe("resource_page");
    expect(at("/menu", "https://wantsandwonts.com/for-therapists/")).toBe("resource_page");
    // Every guide page counts, the newer ones too (src/guides.ts).
    expect(at("/menu", "https://wantsandwonts.com/relationship-anarchy-smorgasbord/")).toBe("resource_page");
    expect(at("/menu", "https://wantsandwonts.com/define-the-relationship/")).toBe("resource_page");
    expect(at("/", "")).toBe("direct");
    expect(at("/", "not a url")).toBe("direct");
    // A shared link wins over where it was posted.
    expect(at("/menu?encoded=a:b&utm_source=reddit", "https://www.reddit.com/")).toBe("menu_link");
  });

  it("an assistant's own tag is an AI visit, even without a referrer", () => {
    expect(at("/define-the-relationship/?utm_source=chatgpt.com")).toBe("ai_assistant");
    expect(at("/?utm_source=perplexity.ai")).toBe("ai_assistant");
    expect(at("/?utm_source=chatgpt.com", "https://chatgpt.com/")).toBe("ai_assistant");
    // Other sites' names are ordinary campaign tags.
    expect(at("/?utm_source=reddit.com")).toBe("campaign");
    expect(at("/?utm_source=notchatgpt.com")).toBe("campaign");
    // A shared link still wins.
    expect(at("/menu?encoded=a:b&utm_source=chatgpt.com")).toBe("menu_link");
  });

  it("a menu link without answers is a template someone was sent (first link only)", () => {
    startVisit({ pathname: "/menu", search: "?encoded=a:b", hash: "", origin: "https://wantsandwonts.com" }, "");
    noteOpenedLink(false);
    expect(currentVia()).toBe("template_link");
    noteOpenedLink(true);
    expect(currentVia()).toBe("template_link");
    startVisit({ pathname: "/menu", search: "?encoded=a:b", hash: "", origin: "https://wantsandwonts.com" }, "");
    noteOpenedLink(true);
    expect(currentVia()).toBe("menu_link");
    startVisit({ pathname: "/", search: "", hash: "", origin: "https://wantsandwonts.com" }, "");
    noteOpenedLink(false);
    expect(currentVia()).toBe("direct");
  });
});

describe("campaign tags", () => {
  it("keeps only the four utm tags, and only short plain values", () => {
    expect(campaignQuery("?utm_source=reddit&utm_medium=post&utm_campaign=poly-launch&utm_content=v2")).toBe(
      "?utm_source=reddit&utm_medium=post&utm_campaign=poly-launch&utm_content=v2"
    );
    expect(campaignQuery("?encoded=Zqx:secret&utm_source=reddit&utm_term=kissing&fbclid=abc")).toBe("?utm_source=reddit");
    expect(campaignQuery("?utm_source=Zqx%20Ana%20loves%20kissing")).toBe("");
    expect(campaignQuery("?utm_source=" + "a".repeat(41))).toBe("");
    expect(campaignQuery("?utm_source=UPPER")).toBe("");
    expect(campaignQuery("")).toBe("");
  });

  it("keeps site names with a dot, like ChatGPT's utm_source=chatgpt.com", () => {
    expect(campaignQuery("?utm_source=chatgpt.com")).toBe("?utm_source=chatgpt.com");
    expect(campaignQuery("?utm_source=chatgpt.com&utm_term=Zqx")).toBe("?utm_source=chatgpt.com");
    expect(campaignQuery("?utm_source=Zqx.Ana loves.kissing")).toBe("");
  });

  it("remembers the first page's tags for the visit", () => {
    startVisit({ pathname: "/", search: "?utm_source=tiktok&x=1", hash: "", origin: "https://wantsandwonts.com" }, "");
    expect(currentCampaign()).toBe("?utm_source=tiktok");
  });
});

describe("track adds via to the share loop's steps only", () => {
  let gtag: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    startVisit({ pathname: "/compare", search: "?encoded=a", hash: "", origin: "https://wantsandwonts.com" }, "");
  });
  afterEach(() => {
    delete (window as unknown as { gtag?: unknown }).gtag;
  });

  it("link_copied and comparison_shown get it; other events don't", () => {
    track("link_copied", { link_type: "menu" });
    track("note_added");
    expect(gtag).toHaveBeenNthCalledWith(1, "event", "link_copied", { link_type: "menu", via: "compare_link" });
    expect(gtag).toHaveBeenNthCalledWith(2, "event", "note_added", {});
  });
});
