/**
 * A button that opens an in-place confirmation panel, moving focus into it on
 * open and back to the triggering button on Cancel or Escape.
 */

import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { errorText } from "../../pages/sync-copy";
import { useFocusWhen } from "./sync-hooks";

export const ConfirmAction = ({
  label,
  title,
  confirmLabel,
  danger,
  children,
  onConfirm,
}: {
  label: string;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  children: ReactNode;
  onConfirm: () => Promise<void>;
}) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useFocusWhen<HTMLHeadingElement>(open);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      opener.current?.focus();
    }
  }, [open]);
  const cancel = () => {
    returnFocus.current = true;
    setError(null);
    setOpen(false);
  };

  if (!open) {
    return (
      <button ref={opener} type="button" className={danger ? "button-danger" : undefined} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <div
      className={danger ? "sync-confirm sync-confirm-danger" : "sync-confirm"}
      role="group"
      aria-labelledby={`${id}-title`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) cancel();
      }}
    >
      <h3 id={`${id}-title`} tabIndex={-1} ref={heading}>
        {title}
      </h3>
      {children}
      {error && (
        <p className="sync-error" role="alert">
          {error}
        </p>
      )}
      <div className="sync-actions">
        <button
          type="button"
          className={danger ? "button-danger" : "button-primary"}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm();
              setOpen(false);
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </button>
        <button type="button" onClick={cancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
};
