import { diffLines } from "diff";
import { validateDiffDraft } from "../editor/diffDraft";

type Change = { from: number; to: number; text: string };

function changesFrom(base: string, text: string): Change[] | undefined {
  const parts = diffLines(base, text, { timeout: 50, maxEditLength: 2000 });
  if (!parts) return;
  const changes: Change[] = [];
  let offset = 0;
  let change: Change | undefined;
  for (const part of parts) {
    if (!part.added && !part.removed) {
      if (change) changes.push(change);
      change = undefined;
      offset += part.value.length;
      continue;
    }
    change ??= { from: offset, to: offset, text: "" };
    if (part.removed) {
      offset += part.value.length;
      change.to = offset;
    } else {
      change.text += part.value;
    }
  }
  if (change) changes.push(change);
  return changes;
}

/** Combine disjoint line edits while preserving the original JSON text. */
export function suggestReloadMerge(
  base: string,
  local: string,
  disk: string,
): string | undefined {
  if (base.length + local.length + disk.length > 1024 * 1024) return;
  const localChanges = changesFrom(base, local);
  const diskChanges = changesFrom(base, disk);
  if (!localChanges || !diskChanges) return;
  const changes = [...localChanges, ...diskChanges].sort(
    (a, b) => a.from - b.from || a.to - b.to,
  );
  let previous: Change | undefined;
  let offset = 0;
  const output: string[] = [];
  for (const change of changes) {
    if (previous) {
      if (
        change.from === previous.from &&
        change.to === previous.to &&
        change.text === previous.text
      )
        continue;
      if (
        change.from < previous.to ||
        (change.from === previous.to &&
          (change.from === change.to || previous.from === previous.to))
      )
        return;
    }
    output.push(base.slice(offset, change.from), change.text);
    offset = change.to;
    previous = change;
  }
  output.push(base.slice(offset));
  const merged = output.join("");
  if (!validateDiffDraft(merged).length) return merged;
}
