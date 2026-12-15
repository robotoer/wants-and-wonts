import { useEffect, useId, useRef, useState } from "react";
import { track } from "../analytics";
import { CHAMELEON, SHAPESHIFTER, THEME_ANIMALS, THEME_CLASSES, type Theme } from "../insights/insights-content";
import { platform } from "../platform";
import { createShareCard, SHARE_CARD_URL } from "../insights/share-card";

type Preview = { file: File; url: string };

const CardPreview = ({ theme }: { theme: Theme | null }) => {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [exporting, setExporting] = useState(false);
  const animal = theme ? THEME_ANIMALS[theme] : CHAMELEON;
  const character = theme ? THEME_CLASSES[theme] : SHAPESHIFTER;

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    void createShareCard(theme).then((file) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(file);
      setPreview({ file, url: objectUrl });
    }).catch(() => {
      if (active) setError("Couldn’t make the image. Close the preview and try again.");
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [theme]);

  if (!preview) {
    return error ? <p role="alert">{error}</p> : <p role="status">Making your image…</p>;
  }

  const shareData = {
    files: [preview.file],
    title: "Just for fun",
    url: SHARE_CARD_URL,
  };
  const canShare = platform().kind === "web" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: shareData.files });

  const save = async () => {
    setExporting(true);
    setError("");
    setStatus("");
    try {
      const outcome = await platform().saveFile(preview.file);
      if (outcome !== "cancelled") {
        track("fun_card_exported");
        setStatus(outcome === "shared" ? "Image shared." : "Image saved.");
      }
    } catch {
      setError("Couldn’t save the image. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const share = async () => {
    setExporting(true);
    setError("");
    setStatus("");
    try {
      await navigator.share(shareData);
      track("fun_card_exported");
      setStatus("Image shared.");
    } catch (cause) {
      if ((cause as Error | null)?.name !== "AbortError") {
        setError("Couldn’t share the image. You can save it and share it from there.");
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <img className="share-card-image" src={preview.url} alt={`${animal.name} · ${character.name} · Just for fun`} />
      <div className="share-card-actions">
        {canShare && (
          <button type="button" className="button-primary" onClick={share} disabled={exporting}>
            Share image
          </button>
        )}
        <button type="button" onClick={save} disabled={exporting}>
          Save image
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">{status}</p>
    </>
  );
};

export const ShareMyCard = ({ theme }: { theme: Theme | null }) => {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useId();

  return (
    <div className="fun-card-share">
      <button ref={trigger} type="button" onClick={() => {
        dialog.current?.showModal();
        setOpen(true);
      }}>
        Share my card
      </button>
      <dialog ref={dialog} className="share-card-dialog" aria-labelledby={heading} onClose={() => {
        setOpen(false);
        trigger.current?.focus();
      }}>
        <header className="share-card-heading">
          <h3 id={heading}>Share my card</h3>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </header>
        {open && <CardPreview key={theme ?? "chameleon"} theme={theme} />}
      </dialog>
    </div>
  );
};
