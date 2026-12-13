import { useLayoutEffect, useRef, useState } from "react";
import type { Projection, Query } from "../document/engine";
import ReviewDiff from "../editor/ReviewDiff";
import { prepareReview, type PreparedReview } from "../editor/reviewFormat";
import { browserOpen, droppedJsonFile, openFile } from "../platform/files";
import { describeFileError } from "../platform/fileErrors";
import { DocumentClient } from "../worker/client";
import { ReloadChangePicker } from "./ReloadChangePicker";
import { NeutralMergePicker } from "./NeutralMergePicker";
import {
  planNeutralMerge,
  type MergeVersion,
  type NeutralMergePlan,
} from "./neutralMerge";
import {
  planReloadMerge,
  suggestReloadMerge,
  type ReloadMergePlan,
} from "./reloadMerge";
import "./mergeFiles.css";

const inputs = [
  { slot: "left", label: "Left version" },
  { slot: "right", label: "Right version" },
  { slot: "base", label: "Shared original (optional)" },
] as const;
type Slot = (typeof inputs)[number]["slot"];
type MergeInput = { name: string; text: string };
type MergeReview = {
  left: MergeInput;
  right: MergeInput;
  plan?: ReloadMergePlan;
  neutral?: NeutralMergePlan;
  normalized?: PreparedReview;
  suggested?: string;
};

const labels = { local: "Left version", disk: "Right version" };
const rootQuery: Query = { path: [], page: 0, search: "", records: false };

export function MergeFiles({
  dark,
  onClose,
  onOpenResult,
}: {
  dark: boolean;
  onClose: () => void;
  onOpenResult: (text: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInputs = useRef<Partial<Record<Slot, HTMLInputElement | null>>>({});
  const [files, setFiles] = useState<Partial<Record<Slot, MergeInput>>>({});
  const [loading, setLoading] = useState<Slot>();
  const opening = useRef(false);
  const [finishing, setFinishing] = useState(false);
  const [drop, setDrop] = useState<Slot>();
  const [error, setError] = useState("");
  const [review, setReview] = useState<MergeReview>();
  const [reviewing, setReviewing] = useState(false);
  const [manualDraft, setManualDraft] = useState<string>();
  const [manualStart, setManualStart] = useState<MergeVersion>();
  const [applyTarget, setApplyTarget] = useState<HTMLDivElement | null>(null);
  const busy = !!loading || finishing;
  const manual = manualDraft !== undefined || manualStart !== undefined;
  const selectable = !!(review?.plan || review?.neutral);
  const comparisonSide = manualStart === "left" ? "right" : "left";
  const resultSide = manualStart ?? "right";
  const suggested = review?.suggested;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [reviewing]);

  function close() {
    if (!opening.current) onClose();
  }

  function setInput(slot: Slot, file?: MergeInput) {
    setFiles((previous) => ({ ...previous, [slot]: file }));
    setReview(undefined);
    setManualDraft(undefined);
    setManualStart(undefined);
  }

  async function read(slot: Slot, pick: () => Promise<MergeInput | null>) {
    if (opening.current) return;
    opening.current = true;
    setLoading(slot);
    setError("");
    try {
      const picked = await pick();
      if (!picked) return;
      const worker = new DocumentClient();
      try {
        await worker.call("open", { text: picked.text });
        const view = await worker.call<Projection>("project", rootQuery);
        const issue = view.diagnostics[0];
        if (issue)
          throw new Error(
            `${picked.name}, line ${issue.line}: ${issue.message}`,
          );
      } finally {
        worker.dispose();
      }
      setInput(slot, { name: picked.name, text: picked.text });
    } catch (error) {
      setError(describeFileError(error, "open"));
    } finally {
      opening.current = false;
      setLoading(undefined);
    }
  }

  function beginReview() {
    const { left, right, base } = files;
    if (busy || !left || !right) return;
    if (!review) {
      const plan = base
        ? planReloadMerge(base.text, left.text, right.text)
        : undefined;
      const selectable =
        plan && plan.regions.length > 0 && plan.regions.length <= 250;
      const normalized =
        !base && left.text.length + right.text.length <= 1024 * 1024
          ? prepareReview(left.text, right.text)
          : null;
      const neutral =
        normalized && planNeutralMerge(normalized.before, normalized.after);
      setReview({
        left,
        right,
        plan: selectable ? plan : undefined,
        neutral: base
          ? undefined
          : neutral || planNeutralMerge(left.text, right.text),
        normalized: neutral && normalized ? normalized : undefined,
        suggested:
          left.text === right.text
            ? left.text
            : selectable
              ? suggestReloadMerge(plan)
              : undefined,
      });
    }
    setError("");
    setReviewing(true);
  }

  async function finish(text: string) {
    if (opening.current) return;
    opening.current = true;
    setFinishing(true);
    setError("");
    try {
      await onOpenResult(text);
    } catch (error) {
      setError(describeFileError(error, "open"));
    } finally {
      opening.current = false;
      setFinishing(false);
    }
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the dialog contains native file drop handling and accessible picker buttons
    <dialog
      ref={dialog}
      className="reload-review-dialog merge-files-dialog"
      data-stage={reviewing ? "review" : "setup"}
      aria-labelledby="merge-files-title"
      aria-describedby="merge-files-help"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy && reviewing) setReviewing(false);
        else close();
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div className="reload-review-content">
        <header className="reload-review-header">
          <div>
            <h2 ref={heading} tabIndex={-1} id="merge-files-title">
              {reviewing ? "Review merge" : "Merge JSON"}
            </h2>
            <p id="merge-files-help">
              {!reviewing
                ? "Open the two versions you want to combine. Add the file they both started from to detect conflicts."
                : manual
                  ? "Edit the result or copy changes from the other file."
                  : review?.neutral
                    ? "Matching values are kept. Use the checkboxes beside changed values to choose what to keep."
                    : review?.plan
                      ? suggested === undefined
                        ? "Choose the highlighted edits to keep. Resolve each conflict before opening the result."
                        : "No conflicting edits were found. Keep all changes or choose which edits to include."
                      : suggested !== undefined
                        ? "Both versions are identical."
                        : "Change selection is unavailable for these files. Choose a version to start a manual merge."}
            </p>
          </div>
          {reviewing && (
            <button disabled={busy} onClick={() => setReviewing(false)}>
              Back to files
            </button>
          )}
        </header>
        {error && (
          <p className="merge-files-error" role="alert">
            {error}
          </p>
        )}
        <div className="merge-file-inputs" hidden={reviewing}>
          {inputs.map(({ slot, label }) => {
            const file = files[slot];
            return (
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the file picker button provides the same action as dropping a file
              <section
                key={slot}
                aria-label={label}
                className="merge-file-input"
                data-slot={slot}
                data-drop={drop === slot || undefined}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes("Files")) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = busy ? "none" : "copy";
                  if (!busy) setDrop(slot);
                }}
                onDragLeave={(event) => {
                  if (
                    !(event.relatedTarget instanceof Node) ||
                    !event.currentTarget.contains(event.relatedTarget)
                  )
                    setDrop((current) =>
                      current === slot ? undefined : current,
                    );
                }}
                onDrop={(event) => {
                  if (!event.dataTransfer.types.includes("Files")) return;
                  event.preventDefault();
                  setDrop(undefined);
                  if (busy) return;
                  const { files: dropped } = event.dataTransfer;
                  if (dropped.length === 1)
                    void read(slot, () => droppedJsonFile(dropped[0]));
                  else setError("Drop one JSON file in each box.");
                }}
              >
                <strong>{label}</strong>
                <span className="merge-file-name" title={file?.name}>
                  {loading === slot
                    ? "Opening…"
                    : drop === slot
                      ? file
                        ? "Drop to change file"
                        : "Drop to open file"
                      : (file?.name ?? "Drop a JSON file here")}
                </span>
                <div>
                  <button
                    disabled={busy}
                    aria-label={`${file ? "Change" : "Open"} ${label.toLowerCase()}`}
                    onClick={() => {
                      if (browserOpen) void read(slot, openFile);
                      else fileInputs.current[slot]?.click();
                    }}
                  >
                    {file ? "Change file…" : "Open file…"}
                  </button>
                  {slot === "base" && file && (
                    <button disabled={busy} onClick={() => setInput(slot)}>
                      Remove
                    </button>
                  )}
                </div>
                <input
                  ref={(element) => {
                    fileInputs.current[slot] = element;
                  }}
                  type="file"
                  hidden
                  accept=".json,application/json"
                  onChange={(event) => {
                    const picked = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (picked) void read(slot, () => droppedJsonFile(picked));
                  }}
                />
              </section>
            );
          })}
        </div>
        {review && (
          <div className="reload-review-view merge-results" hidden={!reviewing}>
            {!selectable && !manual && suggested === undefined && (
              <div className="merge-manual-start">
                <button disabled={busy} onClick={() => setManualStart("left")}>
                  Start with left version
                </button>
                <button disabled={busy} onClick={() => setManualStart("right")}>
                  Start with right version
                </button>
              </div>
            )}
            {review.neutral && (
              <NeutralMergePicker
                plan={review.neutral}
                left={
                  review.normalized
                    ? { ...review.left, text: review.normalized.before }
                    : review.left
                }
                right={
                  review.normalized
                    ? { ...review.right, text: review.normalized.after }
                    : review.right
                }
                formattingIgnored={!!review.normalized}
                dark={dark}
                visible={reviewing}
                applyTarget={reviewing ? applyTarget : null}
                busy={finishing}
                onApply={(text) => void finish(text)}
              />
            )}
            {review.plan && (
              <div className="reload-review-view" hidden={manual}>
                <ReloadChangePicker
                  plan={review.plan}
                  saving={false}
                  labels={labels}
                  applyLabel="Open merged result"
                  allowOriginal
                  applyTarget={
                    reviewing && !manual && !finishing ? applyTarget : null
                  }
                  onApply={(text) => void finish(text)}
                  onEditResult={setManualDraft}
                />
              </div>
            )}
            {manual && (
              <ReviewDiff
                before={review[comparisonSide].text}
                after={review[resultSide].text}
                initialDraft={manualDraft}
                beforeLabel={`${comparisonSide === "left" ? "Left" : "Right"} · ${review[comparisonSide].name}`}
                afterLabel="Result (editable)"
                dark={dark}
                compact
                busy={finishing}
                applyUnchangedDraft
                startInExactText
                applyTarget={reviewing ? applyTarget : null}
                applyLabel="Open merged result"
                onApply={finish}
              />
            )}
          </div>
        )}
        <footer>
          <p>
            {reviewing
              ? "The result opens in a new tab."
              : "Your input files stay as they are."}
          </p>
          <div className="dialog-actions">
            <button disabled={busy} onClick={close}>
              Cancel
            </button>
            {!reviewing ? (
              <button
                className="primary"
                disabled={busy || !files.left || !files.right}
                onClick={beginReview}
              >
                Review merge
              </button>
            ) : (
              <>
                {suggested !== undefined && !manual && !review?.neutral && (
                  <button
                    className={selectable ? undefined : "primary"}
                    disabled={busy}
                    onClick={() => void finish(suggested)}
                  >
                    {selectable ? "Merge all changes" : "Open merged result"}
                  </button>
                )}
                <div ref={setApplyTarget} />
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
