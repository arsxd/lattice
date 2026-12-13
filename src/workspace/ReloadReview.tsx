import { useLayoutEffect, useRef, useState } from "react";
import ReviewDiff from "../editor/ReviewDiff";
import { ReloadChangePicker } from "./ReloadChangePicker";
import type { ReloadMergePlan } from "./reloadMerge";

export type ReloadComparison = {
  action?: "save";
  name: string;
  local: string;
  disk: string;
  hasLocalEdits: boolean;
  changedAgain?: boolean;
  merged?: string;
  plan?: ReloadMergePlan;
};

export function ReloadReview({
  comparison,
  dark,
  onResolve,
  onSaveAs,
}: {
  comparison: ReloadComparison;
  dark: boolean;
  onResolve: (text: string | null) => void;
  onSaveAs?: () => void;
}) {
  const { name, local, disk, hasLocalEdits, merged, plan, changedAgain } =
    comparison;
  const saving = comparison.action === "save";
  const needsDecision = saving || hasLocalEdits;
  const selectable =
    plan && plan.regions.length > 0 && plan.regions.length <= 250
      ? plan
      : undefined;
  const [stage, setStage] = useState<"decision" | "review" | "confirm">(
    needsDecision ? "decision" : "review",
  );
  const [reviewOpened, setReviewOpened] = useState(!needsDecision);
  const [manualDraft, setManualDraft] = useState<string>();
  const [applyTarget, setApplyTarget] = useState<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const safeAction = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    safeAction.current?.focus({ preventScroll: true });
    return () => element?.close();
  }, []);
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    if (stage === "confirm") safeAction.current?.focus();
    else heading.current?.focus();
  }, [stage, manualDraft]);

  function go(next: typeof stage) {
    if (next === "review") setReviewOpened(true);
    pendingFocus.current = true;
    setStage(next);
  }

  const choosing = needsDecision && !!selectable && manualDraft === undefined;
  const title =
    stage === "confirm"
      ? saving
        ? `Overwrite ${name}?`
        : "Discard your unsaved edits?"
      : stage === "decision"
        ? changedAgain
          ? "The file changed again"
          : saving
            ? "The file changed before you saved"
            : "This file changed in both places"
        : needsDecision
          ? "Choose changes to keep"
          : "Review changes from disk";
  const summary =
    stage === "confirm"
      ? saving
        ? "Your Lattice version will replace the file on disk. Changes made outside Lattice will be lost."
        : "The file on disk will replace this tab and your unsaved edits will be lost."
      : stage === "decision"
        ? changedAgain
          ? "The file changed while you were reviewing or saving. Review the latest version before writing it."
          : hasLocalEdits
            ? "Your tab has unsaved edits. The file on disk also changed since it was opened."
            : "The file on disk changed since you opened it."
        : choosing
          ? "Check the highlighted edits you want to keep."
          : needsDecision
            ? "Review both versions. Use Edit result to make changes or copy from the file."
            : "Review what will change in this tab.";

  return (
    <dialog
      ref={dialog}
      className="reload-review-dialog"
      data-stage={stage}
      aria-labelledby="reload-review-title"
      aria-describedby="reload-review-summary"
      onCancel={(event) => {
        event.preventDefault();
        if (stage === "confirm") go("decision");
        else onResolve(null);
      }}
    >
      <div className="reload-review-content">
        <header className="reload-review-header">
          <div>
            <p className="reload-review-filename">{name}</p>
            <h2 ref={heading} tabIndex={-1} id="reload-review-title">
              {title}
            </h2>
            <p id="reload-review-summary">{summary}</p>
            {stage === "decision" && plan && (
              <div className="reload-review-counts">
                <span>
                  {
                    plan.regions.filter(
                      (region) => region.local !== region.original,
                    ).length
                  }{" "}
                  in Lattice
                </span>
                <span>
                  {
                    plan.regions.filter(
                      (region) => region.disk !== region.original,
                    ).length
                  }{" "}
                  on disk
                </span>
              </div>
            )}
          </div>
          {stage === "review" && needsDecision && (
            <button onClick={() => go("decision")}>Back</button>
          )}
        </header>
        {stage === "decision" && (
          <div className="reload-decision-actions">
            {merged !== undefined && (
              <div className="reload-decision-option">
                <div>
                  <strong>No overlapping edits</strong>
                  <p>Lattice can merge both sets of changes.</p>
                </div>
                <button className="primary" onClick={() => onResolve(merged)}>
                  {saving ? "Merge and save" : "Merge changes"}
                </button>
              </div>
            )}
            <div className="reload-decision-option">
              <div>
                <strong>Choose individual changes</strong>
                <p>Compare both versions and pick the edits to keep.</p>
              </div>
              <button
                className={merged === undefined ? "primary" : undefined}
                onClick={() => go("review")}
              >
                Review changes
              </button>
            </div>
            {saving && onSaveAs && (
              <div className="reload-decision-option">
                <div>
                  <strong>Keep a separate copy</strong>
                  <p>
                    Save your Lattice version to another file and keep the file
                    on disk as it is.
                  </p>
                </div>
                <button onClick={onSaveAs}>Save as…</button>
              </div>
            )}
            <div className="reload-decision-option">
              <div>
                <strong>
                  {saving ? "Replace the file on disk" : "Use the file on disk"}
                </strong>
                <p>
                  {saving
                    ? "Save only the Lattice version and replace changes made outside Lattice."
                    : "Reload the file and discard your unsaved edits."}
                </p>
              </div>
              <button className="danger" onClick={() => go("confirm")}>
                {saving ? "Overwrite file…" : "Discard my edits"}
              </button>
            </div>
          </div>
        )}
        {reviewOpened && (
          <div className="reload-review-view" hidden={stage !== "review"}>
            {selectable && needsDecision && (
              <div className="reload-review-view" hidden={!choosing}>
                <ReloadChangePicker
                  plan={selectable}
                  saving={saving}
                  applyTarget={
                    stage === "review" && choosing ? applyTarget : null
                  }
                  onApply={onResolve}
                  onEditResult={(text) => {
                    pendingFocus.current = true;
                    setManualDraft(text);
                  }}
                />
              </div>
            )}
            {!choosing && (
              <ReviewDiff
                before={needsDecision ? disk : local}
                after={needsDecision ? local : disk}
                initialDraft={manualDraft}
                beforeLabel={needsDecision ? "File on disk" : "Your open tab"}
                afterLabel={
                  needsDecision ? "Result (editable)" : "File on disk"
                }
                dark={dark}
                compact
                readOnly={!needsDecision}
                applyUnchangedDraft={needsDecision}
                startInExactText={manualDraft !== undefined}
                applyTarget={
                  needsDecision
                    ? stage === "review"
                      ? applyTarget
                      : null
                    : undefined
                }
                applyLabel={saving ? "Save result" : "Apply result"}
                onApply={
                  needsDecision ? async (text) => onResolve(text) : undefined
                }
              />
            )}
          </div>
        )}
        <footer>
          {stage !== "confirm" && needsDecision && (
            <p>
              {saving
                ? stage === "review"
                  ? "Saving writes the result to the file on disk."
                  : "Cancel keeps your edits in this tab."
                : "Merging updates this tab. Save writes the result to disk."}
            </p>
          )}
          <div className="dialog-actions">
            {stage === "confirm" ? (
              <>
                <button ref={safeAction} onClick={() => go("decision")}>
                  Go back
                </button>
                <button
                  className="danger"
                  onClick={() => onResolve(saving ? local : disk)}
                >
                  {saving ? "Overwrite file" : "Discard edits and reload"}
                </button>
              </>
            ) : (
              <>
                <button ref={safeAction} onClick={() => onResolve(null)}>
                  Cancel
                </button>
                {!needsDecision && (
                  <button className="primary" onClick={() => onResolve(disk)}>
                    Reload from disk
                  </button>
                )}
                {stage === "review" && needsDecision && (
                  <div ref={setApplyTarget} />
                )}
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
