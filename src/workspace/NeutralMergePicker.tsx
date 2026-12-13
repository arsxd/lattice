import { useCallback, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ReviewDiff, { type SourceContext } from "../editor/ReviewDiff";
import type { MergeVersion, NeutralMergePlan } from "./neutralMerge";
import type { SourceChoice } from "../editor/sourceChoices";

const sides = ["left", "right"] as const;

export function NeutralMergePicker({
  plan,
  left,
  right,
  dark,
  formattingIgnored,
  visible,
  applyTarget,
  busy,
  onApply,
}: {
  plan: NeutralMergePlan;
  left: { name: string; text: string };
  right: { name: string; text: string };
  dark: boolean;
  formattingIgnored: boolean;
  visible: boolean;
  applyTarget: HTMLElement | null;
  busy: boolean;
  onApply: (text: string) => void;
}) {
  const [choices, setChoices] = useState<Partial<Record<number, MergeVersion>>>(
    {},
  );
  const [current, setCurrent] = useState<{ index: number; scroll: boolean }>();
  const rows = plan.differences.map((row, index) => ({ row, index }));
  const required = rows.filter(({ row }) => row.kind === "both");
  const optional = rows.filter(({ row }) => row.kind === "one");
  const pending = required.filter(({ index }) => !choices[index]).length;
  const active = rows.find(({ index }) => index === current?.index) ?? rows[0];
  const index = active?.index;
  const reveal =
    current?.index === index && current?.scroll === false
      ? undefined
      : active?.row.kind === "one"
        ? active.row.side
        : "left";
  const sourceContext = useMemo<SourceContext>(
    () => ({ ...plan.locations[index ?? -1], reveal, visible }),
    [index, plan, reveal, visible],
  );
  const choose = useCallback(
    (id: number, side: MergeVersion, checked: boolean) => {
      setCurrent({ index: id, scroll: false });
      setChoices((previous) => ({
        ...previous,
        [id]: checked ? side : undefined,
      }));
    },
    [],
  );
  const toggleChoice = useMemo(
    () => ({
      left: (id: number, checked: boolean) => choose(id, "left", checked),
      right: (id: number, checked: boolean) => choose(id, "right", checked),
    }),
    [choose],
  );
  const sourceChoices = useMemo(() => {
    const panes: Record<MergeVersion, SourceChoice[]> = { left: [], right: [] };
    plan.differences.forEach((row, id) => {
      for (const side of sides) {
        const range = plan.locations[id]?.[side];
        if (!range) continue;
        panes[side].push({
          id,
          position: range.from,
          label: `${row.kind === "one" ? "Include" : "Keep"} ${row.path || "document"} from ${side} version`,
          checked: choices[id] === side,
          disabled: busy,
          onToggle: toggleChoice[side],
        });
      }
    });
    return panes;
  }, [busy, choices, plan, toggleChoice]);

  function includeOneSided(include: boolean) {
    setChoices((previous) => ({
      ...previous,
      ...Object.fromEntries(
        optional.map(({ row, index }) => [
          index,
          include && row.kind === "one" ? row.side : undefined,
        ]),
      ),
    }));
  }

  function move(direction: number) {
    const position = rows.findIndex(({ index }) => index === active?.index);
    const next = rows[(position + direction + rows.length) % rows.length];
    if (next) setCurrent({ index: next.index, scroll: true });
  }

  return (
    <div className="reload-picker neutral-merge-picker">
      <div className="reload-picker-toolbar">
        <p role="status">
          {pending > 0
            ? `${pending} ${pending === 1 ? "choice" : "choices"} left`
            : plan.differences.length
              ? "Ready to open the result"
              : "Both files agree on every value"}
        </p>
        {formattingIgnored && <p>Formatting ignored</p>}
        {optional.length > 0 && (
          <div>
            <button disabled={busy} onClick={() => includeOneSided(true)}>
              Include all optional fields
            </button>
            <button disabled={busy} onClick={() => includeOneSided(false)}>
              Clear optional fields
            </button>
          </div>
        )}
      </div>
      {active && (
        <>
          <div className="neutral-merge-navigation">
            <label>
              Difference
              <select
                value={active.index}
                onChange={(event) =>
                  setCurrent({
                    index: Number(event.target.value),
                    scroll: true,
                  })
                }
              >
                {rows.map(({ row, index }) => (
                  <option key={index} value={index}>
                    {row.path || "Whole document"}
                    {row.kind === "one" ? " (optional)" : ""}
                    {choices[index] ? " ✓" : ""}
                  </option>
                ))}
              </select>
            </label>
            <div
              className="diff-navigation"
              role="group"
              aria-label="Change navigation"
            >
              <button disabled={rows.length < 2} onClick={() => move(-1)}>
                Previous
              </button>
              <button disabled={rows.length < 2} onClick={() => move(1)}>
                Next
              </button>
            </div>
          </div>
        </>
      )}
      <ReviewDiff
        before={left.text}
        after={right.text}
        beforeLabel={`Left · ${left.name}`}
        afterLabel={`Right · ${right.name}`}
        sourceContext={sourceContext}
        sourceChoices={sourceChoices}
        dark={dark}
        readOnly
        compact
      />
      {applyTarget &&
        createPortal(
          <button
            className="primary"
            disabled={busy || !!pending}
            onClick={() => {
              const result = plan.assemble(choices);
              if (result !== undefined) onApply(result);
            }}
          >
            Open merged result
          </button>,
          applyTarget,
        )}
    </div>
  );
}
