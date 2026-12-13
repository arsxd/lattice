import { diffChars } from "diff";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ValidationWorker from "../editor/diffValidation.worker?worker&inline";
import {
  assembleReloadMerge,
  type MergeSide,
  type ReloadMergePlan,
} from "./reloadMerge";

type Choice = MergeSide | "original" | "custom";

function ChangedText({ text, original }: { text: string; original: string }) {
  if (!text) return <em>Line removed</em>;
  if (text.length > 640 || original.length > 640) {
    return (
      <details>
        <summary>Show changed text</summary>
        <pre>{text}</pre>
      </details>
    );
  }
  const parts = diffChars(original, text);
  return (
    <code>
      {parts.map((part, index) =>
        part.added ? (
          <mark key={index}>{part.value}</mark>
        ) : part.removed ? (
          <del key={index} title="Removed from this version">
            {part.value}
          </del>
        ) : (
          part.value
        ),
      )}
    </code>
  );
}

export function ReloadChangePicker({
  plan,
  saving,
  labels,
  applyLabel,
  allowOriginal = false,
  applyTarget,
  onApply,
  onEditResult,
}: {
  plan: ReloadMergePlan;
  saving: boolean;
  labels?: Record<MergeSide, string>;
  applyLabel?: string;
  allowOriginal?: boolean;
  applyTarget: HTMLElement | null;
  onApply: (text: string) => void;
  onEditResult: (text: string) => void;
}) {
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [custom, setCustom] = useState<Record<number, string>>({});
  const [blocked, setBlocked] = useState<number | null>(null);
  const [validation, setValidation] = useState<{
    text: string;
    error: string;
  }>();
  const selected = (index: number) =>
    choices[index] ??
    (plan.regions[index].kind === "conflict"
      ? undefined
      : plan.regions[index].kind === "disk"
        ? "disk"
        : "local");
  const remaining = plan.regions.filter(
    (region, i) => region.kind === "conflict" && !choices[i],
  ).length;
  const count = plan.regions.filter((_, i) => {
    const choice = selected(i);
    return choice && choice !== "original";
  }).length;
  const skippedDisk = plan.regions.some((region, i) => {
    if (region.original === region.disk) return false;
    const choice = selected(i);
    if (choice === "disk") return false;
    if (choice === "custom") return (custom[i] ?? region.local) !== region.disk;
    return choice === "original" || region.local !== region.disk;
  });
  const result = useMemo(
    () =>
      assembleReloadMerge(plan, (region, index) => {
        const choice =
          choices[index] ?? (region.kind === "disk" ? "disk" : "local");
        return choice === "custom"
          ? (custom[index] ?? region.local)
          : region[choice];
      }),
    [plan, choices, custom],
  );

  useEffect(() => {
    if (remaining) return;
    let worker: Worker | undefined;
    const timer = window.setTimeout(() => {
      worker = new ValidationWorker();
      worker.onmessage = ({ data }) => {
        const issue = data.diagnostics?.[0];
        setValidation({
          text: result,
          error:
            data.error ??
            (issue ? `${issue.message} (line ${issue.line})` : ""),
        });
      };
      worker.onerror = () =>
        setValidation({
          text: result,
          error: "The result couldn’t be checked. Try changing a selection.",
        });
      worker.postMessage({ text: result });
    }, 150);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [remaining, result]);

  function choose(index: number, choice: Choice) {
    setBlocked(null);
    setChoices((previous) => ({ ...previous, [index]: choice }));
  }

  const checked = validation?.text === result;
  const error = checked ? validation.error : "";
  return (
    <div className="reload-picker">
      <div className="reload-picker-toolbar">
        <p role="status">
          {count} of {plan.regions.length} changes selected
          {remaining > 0 &&
            ` · ${remaining} ${remaining === 1 ? "conflict" : "conflicts"} to resolve`}
        </p>
        <div>
          <button
            onClick={() => {
              setBlocked(null);
              setChoices(
                Object.fromEntries(
                  Object.entries(choices).filter(
                    ([index]) =>
                      plan.regions[Number(index)].kind === "conflict",
                  ),
                ),
              );
            }}
          >
            {plan.regions.some(({ kind }) => kind === "conflict")
              ? "Select all separate edits"
              : "Select all"}
          </button>
          <button
            onClick={() => {
              setBlocked(null);
              setChoices(
                Object.fromEntries(
                  plan.regions.flatMap((region, i) =>
                    region.kind === "conflict"
                      ? []
                      : [[i, "original" as const]],
                  ),
                ),
              );
            }}
          >
            Clear selection
          </button>
        </div>
      </div>
      <div className="reload-picker-grid">
        <div className="reload-picker-headings">
          <strong>{labels?.local ?? "Unsaved in Lattice"}</strong>
          <strong>{labels?.disk ?? "File on disk"}</strong>
        </div>
        {plan.regions.map((region, index) => {
          const conflict = region.kind === "conflict";
          const choice = selected(index);
          return (
            <section className="reload-change-region" key={index}>
              <header className="reload-change-location">
                {region.path && region.path !== "/" ? (
                  <code>{region.path}</code>
                ) : (
                  <span>Change near line {region.line}</span>
                )}
                {conflict && (
                  <div className="reload-conflict-actions">
                    <span>Choose one version</span>
                    <button
                      aria-pressed={choice === "custom"}
                      onClick={() => {
                        if (choice === "custom") {
                          setChoices((previous) =>
                            Object.fromEntries(
                              Object.entries(previous).filter(
                                ([key]) => Number(key) !== index,
                              ),
                            ),
                          );
                        } else choose(index, "custom");
                      }}
                    >
                      Edit result
                    </button>
                  </div>
                )}
              </header>
              <div className="reload-change-pair">
                {(["local", "disk"] as const).map((side) => {
                  const line =
                    side === "local" ? region.localLine : region.diskLine;
                  const context =
                    side === "local" ? region.localContext : region.diskContext;
                  const changed = region[side] !== region.original;
                  const pickable =
                    changed && (region.kind !== "both" || side === "local");
                  const included =
                    choice === side ||
                    (region.kind === "both" && choice === "local");
                  return (
                    <div
                      className="reload-change-side"
                      data-side={side}
                      key={side}
                    >
                      {context !== undefined && (
                        <div className="reload-code-row reload-code-context">
                          <span />
                          <span>{line - 1}</span>
                          <code>{context}</code>
                        </div>
                      )}
                      <div
                        className="reload-code-row"
                        data-changed={changed || undefined}
                        data-included={included || undefined}
                      >
                        {pickable ? (
                          <input
                            type="checkbox"
                            checked={included}
                            aria-label={`Keep ${labels?.[side] ?? (side === "local" ? "Lattice" : "disk")} edit at ${region.path || `line ${line}`}`}
                            onChange={(event) => {
                              if (
                                conflict &&
                                event.currentTarget.checked &&
                                choice &&
                                choice !== side
                              ) {
                                setBlocked(index);
                                return;
                              }
                              if (conflict && !event.currentTarget.checked) {
                                setBlocked(null);
                                setChoices((previous) =>
                                  Object.fromEntries(
                                    Object.entries(previous).filter(
                                      ([key]) => Number(key) !== index,
                                    ),
                                  ),
                                );
                              } else
                                choose(
                                  index,
                                  event.currentTarget.checked
                                    ? side
                                    : "original",
                                );
                            }}
                          />
                        ) : (
                          <span />
                        )}
                        <span>{line}</span>
                        {changed ? (
                          <ChangedText
                            text={region[side]}
                            original={region.original}
                          />
                        ) : (
                          <code>{region[side]}</code>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {blocked === index && (
                <p className="reload-picker-warning" role="alert">
                  Only one version can be kept here. Clear the current choice to
                  choose the other.
                </p>
              )}
              {choice === "custom" && (
                <textarea
                  aria-label={`Result for conflict near line ${region.line}`}
                  value={custom[index] ?? region.local}
                  onChange={(event) => {
                    const text = event.currentTarget.value;
                    setCustom((previous) => ({ ...previous, [index]: text }));
                  }}
                  spellCheck={false}
                />
              )}
            </section>
          );
        })}
      </div>
      {(error || (saving && skippedDisk)) && (
        <div className="reload-picker-warning" role="status">
          {error ? (
            <>
              <span>The result is invalid JSON. {error}</span>
              <button onClick={() => onEditResult(result)}>
                Edit full result
              </button>
            </>
          ) : (
            "Saving replaces the file. Disk edits you skip won’t be kept."
          )}
        </div>
      )}
      {applyTarget &&
        createPortal(
          <button
            className="primary"
            disabled={
              (!allowOriginal && !count) || !!remaining || !checked || !!error
            }
            onClick={() => onApply(result)}
          >
            {applyLabel ??
              (saving ? "Save selected changes" : "Apply selected changes")}
          </button>,
          applyTarget,
        )}
    </div>
  );
}
