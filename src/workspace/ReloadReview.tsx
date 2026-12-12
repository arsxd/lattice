import { useLayoutEffect, useRef, useState } from "react";
import ReviewDiff from "../editor/ReviewDiff";

export type ReloadComparison = {
  name: string;
  local: string;
  disk: string;
  hasLocalEdits: boolean;
  merged?: string;
};

export function ReloadReview({
  comparison,
  dark,
  onResolve,
}: {
  comparison: ReloadComparison;
  dark: boolean;
  onResolve: (text: string | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [previewMerge, setPreviewMerge] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const { name, local, disk, hasLocalEdits, merged } = comparison;
  const manual = hasLocalEdits && merged === undefined;
  const before = manual || previewMerge ? disk : local;
  const after = manual ? local : previewMerge ? (merged ?? local) : disk;
  return (
    <dialog
      ref={dialog}
      className="reload-review-dialog"
      aria-labelledby="reload-review-title"
      onCancel={(event) => {
        event.preventDefault();
        onResolve(null);
      }}
    >
      <div className="reload-review-content">
        <header>
          <h2 id="reload-review-title">Review changes from disk</h2>
          <p>{name}</p>
          <p>
            {manual
              ? "Lattice couldn’t safely combine the edits. Use exact text to edit the right pane or copy changes from disk, then apply your draft."
              : hasLocalEdits
                ? "Review the differences or preview the suggested merge. A merge updates this tab. Save when you’re ready to keep it."
                : "Review the version on disk before reloading this tab."}
          </p>
        </header>
        <ReviewDiff
          key={previewMerge ? "merged" : "changes"}
          before={before}
          after={after}
          beforeLabel={manual || previewMerge ? "On disk" : "Open in Lattice"}
          afterLabel={
            manual ? "Your draft" : previewMerge ? "Suggested merge" : "On disk"
          }
          dark={dark}
          readOnly={!manual}
          applyUnchangedDraft={manual}
          onApply={manual ? async (text) => onResolve(text) : undefined}
        />
        <footer className="dialog-actions">
          <button onClick={() => onResolve(null)}>Cancel</button>
          <button onClick={() => onResolve(disk)}>
            {hasLocalEdits ? "Discard my edits and reload" : "Reload from disk"}
          </button>
          {merged !== undefined &&
            (previewMerge ? (
              <>
                <button onClick={() => setPreviewMerge(false)}>
                  Back to comparison
                </button>
                <button className="primary" onClick={() => onResolve(merged)}>
                  Apply merge
                </button>
              </>
            ) : (
              <button className="primary" onClick={() => setPreviewMerge(true)}>
                Preview merge
              </button>
            ))}
        </footer>
      </div>
    </dialog>
  );
}
