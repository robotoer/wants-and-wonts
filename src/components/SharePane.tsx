import "./SharePane.css";
import { useCopyFeedback } from "../lib/use-copy-feedback";

/**
 * Configuragle component representing the sharing of a single line of text.
 *
 * This is used to share urls for relationship menus as well as the raw encoded menu data slug itself.
 *
 * @param value - The value to be displayed in the share input.
 * @param description - The description to be displayed below the title.
 * @param title - The title to be displayed at the top of the share pane.
 * @returns The SharePane component.
 */
export const SharePane = ({
  value,
  description,
  title,
  onCopied,
}: {
  value: string;
  description?: string;
  title?: string;
  /** Called after the value was copied (used for analytics). */
  onCopied?: () => void;
}) => {
  const { isCopied, copyText } = useCopyFeedback();
  const copied = isCopied();
  return (
    <div className="share-pane">
      {title && <h4 className="title">{title}</h4>}
      {description && <p className="description">{description}</p>}
      <div className="share-input-container">
        <input
          type="text"
          value={value}
          readOnly
          className="share-input"
          aria-label={title || description || "Share value"}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="share-button"
          onClick={async () => {
            if (await copyText(value)) onCopied?.();
          }}
          aria-label={title ? `Copy ${title.toLowerCase()}` : "Copy"}
        >
          {copied ? "Copied!" : "Copy"}
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? "Copied to clipboard" : ""}
        </span>
      </div>
    </div>
  );
};
