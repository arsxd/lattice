import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import {
  runScopeHandlers,
  type EditorView,
  type Panel,
} from "@codemirror/view";

function button(text: string, label: string, action: () => void) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.title = label;
  element.setAttribute("aria-label", label);
  element.onclick = action;
  return element;
}

function field(label: string, placeholder: string) {
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = placeholder;
  input.setAttribute("aria-label", label);
  return input;
}

export function sourceFindPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "source-find-panel";
  dom.setAttribute("role", "group");
  dom.setAttribute("aria-label", "Find in Source");

  const bar = document.createElement("div");
  bar.className = "find-bar";
  const wrapper = document.createElement("span");
  wrapper.className = "find-field";
  const search = field("Find in source", "Find in source…");
  search.setAttribute("role", "searchbox");
  search.setAttribute("main-field", "true");
  const replacement = field("Replace with", "Replace with…");

  const updateQuery = (changes: Partial<SearchQuery>) => {
    const query = new SearchQuery({
      ...getSearchQuery(view.state),
      ...changes,
    });
    view.dispatch({ effects: setSearchQuery.of(query) });
  };
  search.oninput = () => updateQuery({ search: search.value });
  replacement.oninput = () => updateQuery({ replace: replacement.value });
  const clear = button("×", "Clear search", () => {
    updateQuery({ search: "" });
    search.focus();
  });
  clear.className = "find-clear";
  wrapper.append(search, clear);

  const count = document.createElement("output");
  count.className = "find-count";
  count.setAttribute("aria-live", "polite");

  const toggles = (
    [
      ["Aa", "Match case", "caseSensitive"],
      ["Ab", "Match whole word", "wholeWord"],
      [".*", "Use regular expression", "regexp"],
    ] as const
  ).map(([glyph, label, key]) => ({
    key,
    element: button(glyph, label, () =>
      updateQuery({ [key]: !getSearchQuery(view.state)[key] }),
    ),
  }));
  toggles[1].element.className = "whole-word-glyph";

  const previous = button("", "Previous search result", () =>
    findPrevious(view),
  );
  const next = button("", "Next search result", () => findNext(view));
  previous.className = "source-find-arrow previous";
  next.className = "source-find-arrow";
  const replaceRow = document.createElement("div");
  replaceRow.className = "find-bar source-replace-row";
  replaceRow.hidden = true;
  const replace = button("Replace", "Replace current match", () =>
    replaceNext(view),
  );
  const replaceEvery = button("Replace all", "Replace all matches", () =>
    replaceAll(view),
  );
  const showReplace = button("Replace…", "Toggle replacement controls", () => {
    replaceRow.hidden = !replaceRow.hidden;
    showReplace.setAttribute("aria-expanded", String(!replaceRow.hidden));
    if (!replaceRow.hidden) replacement.focus();
  });
  showReplace.setAttribute("aria-expanded", "false");
  replaceRow.append(replacement, replace, replaceEvery);
  const close = button("×", "Close find", () => closeSearchPanel(view));
  close.className = "source-find-close";
  bar.append(
    wrapper,
    count,
    ...toggles.map(({ element }) => element),
    previous,
    next,
    ...(view.state.readOnly ? [] : [showReplace]),
    close,
  );
  dom.append(bar, replaceRow);

  const sync = () => {
    const query = getSearchQuery(view.state);
    if (search.value !== query.search) search.value = query.search;
    if (replacement.value !== query.replace) replacement.value = query.replace;
    clear.hidden = !query.search;
    for (const { key, element } of toggles)
      element.setAttribute("aria-pressed", String(query[key]));
    // Keep count updates lightweight even on large documents and regex searches.
    let matches: number | undefined;
    if (query.valid && !query.regexp && view.state.doc.length <= 65536) {
      matches = 0;
      const cursor = query.getCursor(view.state);
      while (matches < 1000 && !cursor.next().done) matches++;
    }
    count.textContent = !query.search
      ? ""
      : !query.valid
        ? "Invalid regex"
        : matches === undefined
          ? ""
          : matches === 1000
            ? "1,000+ matches"
            : `${matches} ${matches === 1 ? "match" : "matches"}`;
    previous.disabled =
      next.disabled =
      replace.disabled =
      replaceEvery.disabled =
        !query.valid || matches === 0;
  };

  dom.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      closeSearchPanel(view);
    } else if (runScopeHandlers(view, event, "search-panel")) {
      event.preventDefault();
    } else if (event.key === "Enter" && event.target === search) {
      event.preventDefault();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.key === "Enter" && event.target === replacement) {
      event.preventDefault();
      replaceNext(view);
    }
  };

  sync();
  return {
    dom,
    top: true,
    mount: () => {
      search.focus();
      search.select();
    },
    update(update) {
      if (
        update.docChanged ||
        getSearchQuery(update.startState) !== getSearchQuery(update.state)
      )
        sync();
    },
  };
}
