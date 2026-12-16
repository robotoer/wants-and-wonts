import { useMemo } from "react";
import { Link } from "react-router-dom";
import { decodeCompareSlug, normalizeCompareEntry } from "../links/compare-slug";
import { adoptOldDiscussion, findConversation, newConversation, saveConversation, useConversations } from "../conversation";
import { platform } from "../platform";
import { track } from "../analytics";
import { useCopyFeedback } from "../lib/use-copy-feedback";

/**
 * On the Compare page: keep this comparison as a conversation in the Library, so you
 * can come back to it, plan it in parts and share it (spec CV-1, CV-2).
 */
export const SaveComparison = ({ entries }: { entries: string[] }) => {
  const slugs = useMemo(
    () => entries.map(normalizeCompareEntry).filter((e) => decodeCompareSlug(e) !== null),
    [entries]
  );
  const conversations = useConversations();
  const { isCopied, copyText } = useCopyFeedback();
  const copied = isCopied();
  const saved = useMemo(
    () => (slugs.length >= 2 ? findConversation(slugs.map((s) => decodeCompareSlug(s)!), conversations) : null),
    [slugs, conversations]
  );
  if (slugs.length < 2) return null;

  const params = new URLSearchParams();
  slugs.forEach((s) => params.append("encoded", s));
  const compareUrl = `${platform().publicOrigin}/compare?${params.toString()}`;

  return (
    <div className="overview-save">
      {saved ? (
        <p>
          <strong>Saved in your Library</strong> as "{saved.title}".{" "}
          <Link to={`/talk?id=${saved.id}`}>Open the conversation</Link>
        </p>
      ) : (
        <>
          <p>Keep this comparison to come back to: plan the talk in parts, take notes, share it.</p>
          <button
            type="button"
            onClick={() => {
              const c = adoptOldDiscussion(newConversation(slugs));
              if (saveConversation(c)) {
                track("conversation_saved", { source: "compare" });
              }
            }}
          >
            💾 Save this comparison
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() => void copyText(compareUrl)}
      >
        {copied ? "Copied!" : "Copy link to this comparison"}
      </button>
    </div>
  );
};
