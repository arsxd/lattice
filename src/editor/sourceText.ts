import { Text, EditorState } from "@codemirror/state";
export function sourceLineSeparator(text: string) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}
export function sourceTextMatches(state: EditorState, text: string) {
  return state.toText(text).eq(state.doc);
}

// Text inserts bypass the old state's line-separator parsing during reconfiguration.
export function sourceDocumentText(text: string) {
  return Text.of(text.split(sourceLineSeparator(text)));
}
export function sourceRestoreChange(
  source: Text,
  destination: Text,
  chunk: { fromA: number; toA: number; fromB: number; toB: number },
) {
  let insert = source.slice(chunk.fromA, Math.max(chunk.fromA, chunk.toA - 1));
  if (chunk.fromA !== chunk.toA && chunk.toB <= destination.length)
    insert = insert.append(Text.of(["", ""]));
  return {
    from: chunk.fromB,
    to: Math.min(destination.length, chunk.toB),
    insert,
  };
}

// A raw source offset includes both characters of a CRLF separator. CodeMirror counts one.
export function sourceOffsetMapper(text: string) {
  const separators = Array.from(
    text.matchAll(/\r\n/g),
    ({ index }) => index + 2,
  );
  return (position: number) => {
    let from = 0;
    let to = separators.length;
    while (from < to) {
      const middle = (from + to) >>> 1;
      if (separators[middle] <= position) from = middle + 1;
      else to = middle;
    }
    return position - from;
  };
}
