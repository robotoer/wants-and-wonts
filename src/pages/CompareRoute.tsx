/**
 * The `/compare` route: decodes self-contained slugs directly (so compare links
 * work across browsers without shared storage), keeps local input state for
 * synchronous typing, and mirrors edits into the URL with `history.replaceState`.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { openedFrom, track } from "../analytics";
import { countByFilter } from "../compare/compare-filters";
import { compareMenus } from "../compare/data-comparer";
import { SaveComparison } from "../components/SaveComparison";
import {
  DecodedCompareSlug,
  decodeCompareSlug,
  expandCompareEntry,
  normalizeCompareEntry,
} from "../links/compare-slug";
import { MenuComparison } from "../model/compare";
import { useStorage } from "../providers/Storage";
import { ComparePage } from "./Compare";

/** Whether a list of compare entries contains at least two valid menus. */
const opensCompared = (entries: string[]) =>
  entries.filter((entry) => decodeCompareSlug(entry) !== null).length >= 2;

/** `encoded=…&encoded=…` for every entry that decodes (for compare/discuss links). */
const menuParams = (entries: string[]) => {
  const params = new URLSearchParams();
  for (const entry of entries) {
    if (decodeCompareSlug(entry)) params.append("encoded", normalizeCompareEntry(entry));
  }
  return params.toString();
};

export const CompareRoute = () => {
  const [params] = useSearchParams();
  // This browser's saved menus, to add to the comparison without pasting a link.
  const { documents: libraryDocuments } = useStorage();
  const library = useMemo(
    () =>
      Object.values(libraryDocuments).map((doc) => ({
        title: doc.title,
        encoded: doc.encoded,
        ...(doc.person ? { person: doc.person } : {}),
      })),
    [libraryDocuments]
  );
  // Changes on every router navigation (but not on our own replaceState calls).
  const { key: navigationKey, state: navigationState } = useLocation();
  const paramEntries = useMemo(
    () => params.getAll("encoded").filter((e) => e.trim().length > 0),
    [params]
  );

  // Every entry the user has typed, including ones that don't decode (yet), so that
  // inputs never disappear while being typed or edited.
  const [encodedList, setEncodedList] = useState(paramEntries);

  // The comparison is shown when the user clicks Compare. A compare link that already
  // contains 2+ valid menus (e.g. a shared link) opens straight to the comparison.
  const [compareClicked, setCompareClicked] = useState(() =>
    opensCompared(paramEntries)
  );
  /**
   * Analytics: whether the comparison about to appear was opened by a link, and
   * whether that was the Share dialog's Compare form or a compare link.
   */
  const linkSource = () =>
    opensCompared(paramEntries)
      ? openedFrom(navigationState) === "share_dialog"
        ? ("share_dialog" as const)
        : ("link" as const)
      : null;
  const openedFromLink = useRef(linkSource());

  useEffect(() => {
    setEncodedList(paramEntries);
    setCompareClicked(opensCompared(paramEntries));
    openedFromLink.current = linkSource();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramEntries, navigationKey]);

  const updateEntries = (entries: string[]) => {
    const normalized = entries.flatMap(expandCompareEntry).map((entry) =>
      // Store pasted share links as plain slugs once they decode.
      decodeCompareSlug(entry) ? normalizeCompareEntry(entry) : entry
    );
    setEncodedList(normalized);
    const newParams = new URLSearchParams();
    normalized.forEach((entry) => newParams.append("encoded", entry));
    const query = newParams.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`
    );
  };

  // Decode each entry; null for entries that aren't a valid slug or share link.
  const decoded = useMemo(
    () => encodedList.map((entry) => decodeCompareSlug(entry)),
    [encodedList]
  );

  const valid = useMemo(
    () => decoded.filter((d): d is DecodedCompareSlug => d !== null),
    [decoded]
  );

  // Label for each input: the decoded menu title, if any.
  const inputTitles = useMemo(
    () =>
      decoded.map((d) =>
        d ? [d.person?.name, d.title].filter(Boolean).join(" — ") : ""
      ),
    [decoded]
  );

  const errors = useMemo(
    () =>
      decoded.map((d) =>
        d ? undefined : "Not a valid menu slug or share link"
      ),
    [decoded]
  );

  // One column per successfully decoded menu, in input order.
  // Column headings: the person's name when the link has one, else the menu title.
  const legendTitles = useMemo(
    () => valid.map((d) => d.person?.name || d.title),
    [valid]
  );

  const comparison = useMemo(() => {
    if (valid.length === 0) return {} as MenuComparison;
    return compareMenus(valid.map((d) => d.menu));
  }, [valid]);

  const canCompare = valid.length >= 2;
  const showComparison = compareClicked && canCompare;

  // Analytics: each time a comparison appears (from a shared compare link or the
  // Compare button), with its size and how many conflicts it has.
  useEffect(() => {
    if (!showComparison) return;
    const items = Object.values(comparison).flat();
    track("comparison_shown", {
      menu_count: valid.length,
      source: openedFromLink.current ?? "button",
      item_count: items.length,
      conflict_count: countByFilter(comparison).conflict,
    });
    openedFromLink.current = null;
    // Only when it appears, not on every edit of the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComparison]);

  return (
    <ComparePage
      comparison={comparison}
      titles={inputTitles}
      encoded={encodedList}
      errors={errors}
      legendTitles={legendTitles}
      showComparison={showComparison}
      canCompare={canCompare}
      onChangeCompared={updateEntries}
      onCompare={() => setCompareClicked(true)}
      discussLink={canCompare ? `/discuss?${menuParams(encodedList)}` : undefined}
      saveControls={canCompare ? <SaveComparison entries={encodedList} /> : undefined}
      library={library}
    />
  );
};
