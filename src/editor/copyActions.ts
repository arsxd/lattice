export function copyActions(copy: (chunk: number, forward: boolean) => void) {
  const actions = document.createElement("div");
  actions.className = "compare-copy-actions";
  actions.addEventListener("mousedown", (event) => event.stopPropagation());
  for (const forward of [false, true]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = forward ? "→" : "←";
    button.title = forward ? "Copy block to right" : "Copy block to left";
    button.setAttribute("aria-label", button.title);
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      copy(Number(actions.dataset.chunk), forward);
    };
    actions.append(button);
  }
  return actions;
}
