const switcher = document.querySelector(".view-switcher");
const preview = document.querySelector("#preview-panel");
const image = document.querySelector("#preview-image");
const status = document.querySelector("#preview-status");
const descriptions = {
  table:
    "Lattice table with the Browse pane, a selected book title, price sorting, and a column filter.",
  source:
    "Lattice Source view with the selected book title marked in JSON and the scope and formatting controls visible.",
  review:
    "Lattice Review view with two edited prices highlighted side by side and individual restore arrows.",
};

switcher.hidden = false;
switcher.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-view]");
  if (!button || button.getAttribute("aria-pressed") === "true") return;

  const view = button.dataset.view;
  const label = button.textContent.trim();
  const path = `./images/${view}.png`;
  switcher
    .querySelector('[aria-pressed="true"]')
    .setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  image.src = path;
  image.alt = descriptions[view];
  preview.href = path;
  preview.setAttribute("aria-label", `View full ${label} screenshot`);
  status.textContent = `${label} preview shown`;
});
