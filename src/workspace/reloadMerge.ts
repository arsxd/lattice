import { diffLines } from "diff";
import { findNodeAtOffset, getNodePath, parseTree } from "jsonc-parser";
import { pointer } from "../document/engine";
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
  return changes.flatMap((edit) => {
    const before =
      base.slice(edit.from, edit.to).match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const after = edit.text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (before.length < 2 || before.length !== after.length) return [edit];

    // Separate adjacent value edits when the property names still line up.
    const property = /^\s*("(?:\\.|[^"\\])*")\s*:/;
    if (
      !before.every((line, i) => {
        const key = property.exec(line)?.[1];
        return key !== undefined && key === property.exec(after[i])?.[1];
      })
    )
      return [edit];
    let from = edit.from;
    return before.map((line, i) => {
      const part = { from, to: from + line.length, text: after[i] };
      from = part.to;
      return part;
    });
  });
}

export type MergeSide = "local" | "disk";
export type ReloadMergeRegion = {
  from: number;
  to: number;
  line: number;
  localLine: number;
  diskLine: number;
  path?: string;
  localContext?: string;
  diskContext?: string;
  original: string;
  local: string;
  disk: string;
  kind: MergeSide | "both" | "conflict";
};
export type ReloadMergePlan = {
  base: string;
  regions: ReloadMergeRegion[];
};

function replaceRegion(
  base: string,
  from: number,
  to: number,
  edits: Change[],
) {
  let cursor = from;
  const parts: string[] = [];
  for (const edit of edits) {
    parts.push(base.slice(cursor, edit.from), edit.text);
    cursor = edit.to;
  }
  parts.push(base.slice(cursor, to));
  return parts.join("");
}

export function planReloadMerge(
  base: string,
  local: string,
  disk: string,
): ReloadMergePlan | undefined {
  if (base.length + local.length + disk.length > 1024 * 1024) return;
  const localChanges = changesFrom(base, local);
  const diskChanges = changesFrom(base, disk);
  if (!localChanges || !diskChanges) return;
  const changes = [
    ...localChanges.map((change) => ({ ...change, side: "local" as const })),
    ...diskChanges.map((change) => ({ ...change, side: "disk" as const })),
  ].sort((a, b) => a.from - b.from || a.to - b.to);

  const tree = parseTree(base.replace(/^\uFEFF/, " "));
  const earlierLine = (text: string, offset: number) => {
    if (offset < 1) return;
    const end = text.lastIndexOf("\n", offset - 1);
    if (end < 0) return;
    const start = end === 0 ? 0 : text.lastIndexOf("\n", end - 1) + 1;
    return text.slice(start, Math.min(end, start + 240)).trimEnd();
  };
  const localText = local,
    diskText = disk;
  let localShift = 0,
    diskShift = 0;
  let localLineShift = 0,
    diskLineShift = 0;
  const newlines = (text: string) => text.match(/\n/g)?.length ?? 0;
  const regions: ReloadMergeRegion[] = [];
  let line = 1;
  let lineCursor = 0;
  for (let i = 0; i < changes.length;) {
    const first = changes[i++];
    const from = first.from;
    let to = first.to;
    let hasInsertionAtEnd = first.from === first.to;
    const edits = { local: [] as Change[], disk: [] as Change[] };
    edits[first.side].push(first);
    while (i < changes.length) {
      const next = changes[i];
      const insertion = next.from === next.to;
      // An insertion at the edge of a replacement may rely on that replacement.
      if (
        next.from >= to &&
        !(next.from === to && (insertion || hasInsertionAtEnd))
      )
        break;
      edits[next.side].push(next);
      if (next.to > to) {
        to = next.to;
        hasInsertionAtEnd = false;
      } else if (insertion && next.from === to) hasInsertionAtEnd = true;
      i++;
    }
    for (; lineCursor < from; lineCursor++)
      if (base.charCodeAt(lineCursor) === 10) line++;
    const original = base.slice(from, to);
    const local = replaceRegion(base, from, to, edits.local);
    const disk = replaceRegion(base, from, to, edits.disk);
    if (local === original && disk === original) continue;
    const kind =
      local === disk
        ? "both"
        : local === original
          ? "disk"
          : disk === original
            ? "local"
            : "conflict";
    const firstToken = original.search(/\S/);
    const node =
      tree && firstToken >= 0
        ? findNodeAtOffset(tree, from + firstToken)
        : undefined;
    const path = node ? pointer(getNodePath(node)) : undefined;
    regions.push({
      from,
      to,
      line,
      original,
      local,
      disk,
      kind,
      path,
      localLine: line + localLineShift,
      diskLine: line + diskLineShift,
      localContext: earlierLine(localText, from + localShift),
      diskContext: earlierLine(diskText, from + diskShift),
    });
    localShift += local.length - original.length;
    diskShift += disk.length - original.length;
    const baselineLines = newlines(original);
    localLineShift += newlines(local) - baselineLines;
    diskLineShift += newlines(disk) - baselineLines;
  }
  return { base, regions };
}

export function assembleReloadMerge(
  plan: ReloadMergePlan,
  resultFor: (region: ReloadMergeRegion, index: number) => string,
): string {
  let cursor = 0;
  const parts: string[] = [];
  plan.regions.forEach((region, index) => {
    parts.push(plan.base.slice(cursor, region.from), resultFor(region, index));
    cursor = region.to;
  });
  parts.push(plan.base.slice(cursor));
  return parts.join("");
}

export function suggestReloadMerge(plan?: ReloadMergePlan): string | undefined {
  if (!plan || plan.regions.some(({ kind }) => kind === "conflict")) return;
  const merged = assembleReloadMerge(plan, (region) =>
    region.kind === "disk" ? region.disk : region.local,
  );
  if (!validateDiffDraft(merged).length) return merged;
}
