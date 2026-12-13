import { RangeSet, StateEffect, StateField } from "@codemirror/state";
import {
  GutterMarker,
  ViewPlugin,
  gutter,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";

export type SourceChoice = {
  id: number;
  position: number;
  label: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (id: number, checked: boolean) => void;
};

class ChoiceMarker extends GutterMarker {
  constructor(readonly choices: readonly SourceChoice[]) {
    super();
  }

  eq(other: ChoiceMarker) {
    return (
      this.choices.length === other.choices.length &&
      this.choices.every(
        (choice, i) =>
          choice.id === other.choices[i].id &&
          choice.label === other.choices[i].label &&
          choice.onToggle === other.choices[i].onToggle,
      )
    );
  }

  toDOM(view: EditorView) {
    const wrapper = view.dom.ownerDocument.createElement("span");
    wrapper.className = "cm-merge-source-choice";
    for (const choice of this.choices) {
      const input = view.dom.ownerDocument.createElement("input");
      input.type = "checkbox";
      input.checked = choice.checked;
      input.disabled = choice.disabled;
      input.dataset.mergeChoiceId = String(choice.id);
      input.title = choice.label;
      input.setAttribute("aria-label", choice.label);
      input.onchange = () => choice.onToggle(choice.id, input.checked);
      wrapper.append(input);
    }
    return wrapper;
  }
}

export const setSourceChoices = StateEffect.define<readonly SourceChoice[]>();
const sourceChoices = StateField.define({
  create: () => ({
    markers: RangeSet.empty as RangeSet<GutterMarker>,
    byId: new Map<number, SourceChoice>(),
  }),
  update(previous, transaction) {
    const effect = transaction.effects.find((entry) =>
      entry.is(setSourceChoices),
    );
    if (!effect?.is(setSourceChoices))
      return transaction.docChanged
        ? { ...previous, markers: previous.markers.map(transaction.changes) }
        : previous;
    const doc = transaction.state.doc;
    const lines = new Map<number, SourceChoice[]>();
    for (const choice of effect.value) {
      const start = doc.lineAt(Math.min(choice.position, doc.length)).from;
      const markers = lines.get(start);
      if (markers) markers.push(choice);
      else lines.set(start, [choice]);
    }
    return {
      markers: RangeSet.of(
        Array.from(lines, ([position, choices]) =>
          new ChoiceMarker(choices).range(position),
        ),
        true,
      ),
      byId: new Map(effect.value.map((choice) => [choice.id, choice])),
    };
  },
});

function exposeChoiceGutter(view: EditorView) {
  const gutters = view.scrollDOM.querySelector(".cm-gutters-before");
  const choices = gutters?.querySelector(".cm-merge-choice-gutter");
  if (!gutters || !choices) return;
  // CodeMirror gutters are hidden from assistive technology by default.
  gutters.removeAttribute("aria-hidden");
  for (const gutter of gutters.children) {
    if (gutter !== choices && !gutter.hasAttribute("aria-hidden"))
      gutter.setAttribute("aria-hidden", "true");
  }
}

const syncChecks = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      exposeChoiceGutter(view);
    }

    update(update: ViewUpdate) {
      exposeChoiceGutter(update.view);
      const state = update.state.field(sourceChoices);
      if (state === update.startState.field(sourceChoices)) return;
      for (const input of update.view.dom.querySelectorAll<HTMLInputElement>(
        "input[data-merge-choice-id]",
      )) {
        const choice = state.byId.get(Number(input.dataset.mergeChoiceId));
        if (choice) {
          input.checked = choice.checked;
          input.disabled = choice.disabled;
        }
      }
    }
  },
);

export const sourceChoiceGutter = [
  sourceChoices,
  gutter({
    class: "cm-merge-choice-gutter",
    markers: (view) => view.state.field(sourceChoices).markers,
    initialSpacer: () => new ChoiceMarker([]),
  }),
  syncChecks,
];
