import { flagOn, readFlagsFromUrl, resetFlags } from "./flags";

describe("prototype switches", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFlags();
  });

  it("are off unless turned on, and ?triage=on|off is remembered", () => {
    expect(flagOn("triage")).toBe(false);
    readFlagsFromUrl("?triage=on");
    expect(flagOn("triage")).toBe(true);
    resetFlags();
    expect(flagOn("triage")).toBe(true); // from storage
    readFlagsFromUrl("?triage=off");
    expect(flagOn("triage")).toBe(false);
    readFlagsFromUrl("?triage=yes");
    expect(flagOn("triage")).toBe(false);
  });
});
