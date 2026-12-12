import { TABLE_ACTION_WIDTH } from "./columnSizing";
import { parseTree } from "jsonc-parser";
import { compactJson } from "../document/compactJson";
import { compactPrettyJson } from "../document/compactPrettyJson";
import type { Cell } from "../document/engine";
export function blankState(cell: Cell): string | null {
  if (cell.type === "missing") return "Property not set";
  if (cell.type === "null") return "No value (null)";
  if (!cell.empty) return null;
  if (cell.type === "string") return "Empty text";
  if (cell.type === "object") return "Empty object";
  if (cell.type === "array") return "Empty array";
  return null;
}
export const DEFAULT_LINE_LIMITS = { plain: 3, nested: 5 };
export function wrappedHeight(
  cells: { text: string; width: number; nested?: boolean }[],
  measure: (text: string) => number,
  limits = DEFAULT_LINE_LIMITS,
): number {
  let maxLines = 1;
  for (const cell of cells) {
    if (!cell.text) continue;
    // Nested previews share one slot for the ellipsis and Open as table.
    // Include both 8px paddings, the grid border and a pixel for rounding.
    const gutter = cell.nested ? TABLE_ACTION_WIDTH : 18;
    const width = Math.max(20, cell.width - 16 - 2 - gutter);
    const limit = cell.nested ? limits.nested : limits.plain;
    let lines = 0;
    for (const paragraph of cell.text
      .replace(/\t/g, "    ")
      .split(/\r\n|\r|\n/)) {
      lines++;
      if (measure(paragraph) > width) {
        let used = 0;
        for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
          const size = measure(token);
          if (/^\s+$/u.test(token)) {
            used = Math.min(width, used + size);
          } else if (size <= width) {
            if (used && used + size > width) {
              lines++;
              used = 0;
            }
            used += size;
          } else {
            if (used) {
              lines++;
              used = 0;
            }
            for (const char of token) {
              const charWidth = measure(char);
              if (used && used + charWidth > width) {
                lines++;
                used = 0;
              }
              used += charWidth;
              if (lines >= limit) break;
            }
          }
          if (lines >= limit) break;
        }
      }
      if (lines >= limit) break;
    }
    maxLines = Math.max(maxLines, Math.min(limit, lines));
  }
  return 28 + (maxLines - 1) * 20;
}

export const VALUE_BAR_PREVIEW_LIMIT = 4096;
export const JSON_PREVIEW_LIMIT = 8192;
export function valueBarPresentation(
  cell: Cell,
  raw: string,
): { text: string; previewOnly: boolean } {
  if (cell.type === "missing") return { text: "", previewOnly: false };
  if (cell.container && raw.length > VALUE_BAR_PREVIEW_LIMIT)
    return { text: cell.display, previewOnly: true };
  const text =
    (cell.type === "array" || cell.type === "object") &&
    raw.length <= VALUE_BAR_PREVIEW_LIMIT
      ? compactJson(raw)
      : raw;
  return text.length > VALUE_BAR_PREVIEW_LIMIT
    ? { text: text.slice(0, VALUE_BAR_PREVIEW_LIMIT) + "…", previewOnly: true }
    : { text, previewOnly: false };
}
export function jsonSelectionPreview(raw: string): {
  text: string;
  truncated: boolean;
} {
  const fits = raw.length <= JSON_PREVIEW_LIMIT;
  const tree = fits ? parseTree(raw) : undefined;
  const preview = tree
    ? compactPrettyJson(raw, tree, "\n", "", 42)
    : compactJson(raw.slice(0, JSON_PREVIEW_LIMIT));
  return {
    text: preview.slice(0, JSON_PREVIEW_LIMIT),
    truncated:
      raw.length > JSON_PREVIEW_LIMIT || preview.length > JSON_PREVIEW_LIMIT,
  };
}
