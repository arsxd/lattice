import {
  createScanner,
  format,
  parseTree,
  SyntaxKind,
  type ParseError,
} from "jsonc-parser";

export type PreparedReview = {
  before: string;
  after: string;
};

function tokenize(text: string): string[] | null {
  const scanner = createScanner(text, true);
  const tokens: string[] = [];
  const brackets: SyntaxKind[] = [];
  for (
    let kind = scanner.scan();
    kind !== SyntaxKind.EOF;
    kind = scanner.scan()
  ) {
    if (
      kind === SyntaxKind.OpenBraceToken ||
      kind === SyntaxKind.OpenBracketToken
    ) {
      brackets.push(
        kind === SyntaxKind.OpenBraceToken
          ? SyntaxKind.CloseBraceToken
          : SyntaxKind.CloseBracketToken,
      );
      if (brackets.length > 256) return null;
    } else if (
      kind === SyntaxKind.CloseBraceToken ||
      kind === SyntaxKind.CloseBracketToken
    ) {
      if (kind !== brackets.pop()) return null;
    }
    if (tokens.length >= 500_000) return null;
    const start = scanner.getTokenOffset();
    const next = start + scanner.getTokenLength();
    tokens.push(text.slice(start, next));
  }
  if (brackets.length) return null;
  const errors: ParseError[] = [];
  if (
    !parseTree(text, errors, {
      disallowComments: true,
      allowTrailingComma: false,
    }) ||
    errors.length
  )
    return null;
  return tokens;
}

function canonical(tokens: string[]) {
  const compact = tokens.join("");
  const output: string[] = [];
  let offset = 0;
  for (const edit of format(compact, undefined, {
    tabSize: 2,
    insertSpaces: true,
    eol: "\n",
  })) {
    output.push(compact.slice(offset, edit.offset), edit.content);
    offset = edit.offset + edit.length;
  }
  output.push(compact.slice(offset));
  return output.join("");
}

export function prepareReview(
  before: string,
  after: string,
): PreparedReview | null {
  const oldText = before.replace(/^\uFEFF/, "");
  const newText = after.replace(/^\uFEFF/, "");
  if (oldText.length + newText.length > 8 * 1024 * 1024) return null;
  const oldSource = tokenize(oldText);
  const newSource = tokenize(newText);
  if (!oldSource || !newSource) return null;
  return {
    before: canonical(oldSource),
    after: canonical(newSource),
  };
}
