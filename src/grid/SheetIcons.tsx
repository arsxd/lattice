/** Shared header glyphs for the regular and merged-cell sheet renderers. */
export function ColumnMenuChevron({
  filtered = false,
}: {
  filtered?: boolean;
}) {
  if (filtered)
    return (
      <svg
        className="active-filter-icon"
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 3h12L9 8v5l-2-1V8Z" />
      </svg>
    );
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

export function TableIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M2 2h12v12H2z M3 3h4.5v4.5H3z M8.5 3H13v4.5H8.5z M3 8.5h4.5V13H3z M8.5 8.5H13V13H8.5z"
      />
    </svg>
  );
}
