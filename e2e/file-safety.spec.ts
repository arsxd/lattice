import { test, expect, type Page } from "@playwright/test";

const original =
  '\ufeff[\r\n  {"name":"Alpha","precise":9007199254740993,"huge":1e400,"escaped":"\\u0061"}\r\n]\r\n';

async function linkedFile(page: Page, initial = original) {
  // Models the browser handle contract; it does not test native permission dialogs.
  await page.addInitScript((text) => {
    localStorage.setItem("lattice-show-index", "true");
    const model = {
      disk: text,
      writes: 0,
      aborts: 0,
      failClose: false,
    };
    (window as any).fileModel = model;
    const handle = {
      name: "round-trip.json",
      getFile: async () => {
        // Models a file that was renamed or moved after it was opened.
        if ((model as any).missing)
          throw new DOMException(
            "A requested file or directory could not be found at the time an operation was processed.",
            "NotFoundError",
          );
        return new File([model.disk], "round-trip.json", {
          type: "application/json",
        });
      },
      createWritable: async () => {
        let staged = "";
        return {
          write: async (value: string) => {
            staged = value;
          },
          close: async () => {
            if (model.failClose) throw Error("Simulated storage failure");
            model.disk = staged;
            model.writes++;
          },
          abort: async () => {
            model.aborts++;
          },
        };
      },
    };
    Object.defineProperty(window, "showOpenFilePicker", {
      configurable: true,
      value: async () => [handle],
    });
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    });
  }, initial);
  await page.goto("/");
  await page.getByRole("button", { name: /^(Open…|Open JSON file…)$/ }).click();
  await page.getByRole("grid", { name: "JSON data table" }).waitFor();
}
const nameCell = (page: Page) =>
  page
    .getByRole("grid", { name: "JSON data table" })
    .locator(
      '[role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="3"]',
    );
async function editName(page: Page, value: string) {
  await nameCell(page).dblclick();
  const editor = page.getByRole("textbox", { name: "Edit name (string)" });
  await editor.fill(value);
  await editor.press("Enter");
  await expect(nameCell(page)).toHaveText(value);
}

test("linked Save preserves exact JSON spelling and cancelled Save as retains dirty edits", async ({
  page,
}) => {
  await linkedFile(page);
  await editName(page, "Changed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".status")).toContainText("Unmodified");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(
    original.replace("Alpha", "Changed"),
  );
  await editName(page, "Unsaved");
  await page.getByRole("button", { name: "Save as…", exact: true }).click();
  await expect(page.locator(".status")).toContainText("Unsaved changes");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(
    original.replace("Alpha", "Changed"),
  );
  await expect(nameCell(page)).toHaveText("Unsaved");
});

test("external changes prompt before linked Save and Reload replaces the tab only after confirmation", async ({
  page,
}) => {
  await linkedFile(page);
  await editName(page, "Mine");
  const external = '[{"name":"External","precise":9007199254740993}]';
  await page.evaluate((text) => {
    (window as any).fileModel.disk = text;
  }, external);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const save = page.getByRole("dialog", {
    name: "The file changed before you saved",
  });
  await expect(save).toBeVisible();
  expect(await page.evaluate(() => (window as any).fileModel.writes)).toBe(0);
  await save.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".status")).toContainText("Unsaved changes");
  await page
    .getByRole("button", { name: /^Reload file…?$/, exact: true })
    .click();
  await page
    .getByRole("button", { name: "Discard my edits", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Discard edits and reload", exact: true })
    .click();
  await expect(nameCell(page)).toHaveText("External");
  await expect(page.locator(".status")).toContainText("Unmodified");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(
    external,
  );
});

test("Reload merges both versions into the tab until Save", async ({
  page,
}) => {
  const initial =
    '[\n  {\n    "name": "Alpha",\n    "precise": 9007199254740993\n  }\n]';
  const disk = initial.replace("9007199254740993", "9007199254740994");
  await linkedFile(page, initial);
  await editName(page, "Mine");
  await page.evaluate((text) => {
    (window as any).fileModel.disk = text;
  }, disk);
  await page.getByRole("button", { name: "Reload file", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "This file changed in both places",
  });
  await dialog
    .getByRole("button", { name: "Merge changes", exact: true })
    .click();
  await expect(nameCell(page)).toHaveText("Mine");
  await expect(
    page.getByText("9007199254740994", { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(disk);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).fileModel.disk))
    .toBe(disk.replace("Alpha", "Mine"));
});

test("Reload allows only one version per conflict and applies an edited result", async ({
  page,
}) => {
  const initial = '[{"name":"Alpha"}]';
  const disk = '[{"name":"External"}]';
  await linkedFile(page, initial);
  await editName(page, "Mine");
  await page.evaluate((text) => {
    (window as any).fileModel.disk = text;
  }, disk);
  await page.getByRole("button", { name: "Reload file", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Choose changes to keep" });
  const apply = dialog.getByRole("button", {
    name: "Apply selected changes",
    exact: true,
  });
  await expect(apply).toBeDisabled();
  const mine = dialog.getByRole("checkbox", { name: /^Keep Lattice edit/ });
  const theirs = dialog.getByRole("checkbox", { name: /^Keep disk edit/ });
  await mine.click();
  await theirs.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Only one version can be kept here",
  );
  await expect(mine).toBeChecked();
  await expect(theirs).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Edit result", exact: true })
    .click();
  await dialog
    .getByRole("textbox", { name: "Result for conflict near line 1" })
    .fill('[{"name":"Resolved"}]');
  await apply.click();
  await expect(nameCell(page)).toHaveText("Resolved");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(disk);
});

test("Save lets you keep a subset of edits and updates the tab after the write", async ({
  page,
}) => {
  const initial =
    '[\n  {\n    "name": "Alpha",\n    "stock": 2,\n    "pages": 11\n  }\n]';
  const disk = initial
    .replace('stock": 2', 'stock": 8')
    .replace('pages": 11', 'pages": 12');
  await linkedFile(page, initial);
  await editName(page, "Mine");
  await page.evaluate((text) => {
    (window as any).fileModel.disk = text;
  }, disk);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Review changes", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Choose changes to keep" });
  await dialog
    .getByRole("checkbox", { name: /Keep disk edit at .*pages/ })
    .uncheck();
  await expect(dialog.getByText(/Disk edits you skip/)).toBeVisible();
  await dialog
    .getByRole("button", { name: "Save selected changes", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).fileModel.disk))
    .toBe(initial.replace("Alpha", "Mine").replace('stock": 2', 'stock": 8'));
  await expect(page.locator(".status")).toContainText("Unmodified");
  await expect(
    page.getByRole("gridcell", { name: "8", exact: true }),
  ).toBeVisible();
});

test("Overwrite approval applies only to the disk version reviewed", async ({
  page,
}) => {
  await linkedFile(page, '[{"name":"Alpha"}]');
  await editName(page, "Mine");
  await page.evaluate(() => {
    (window as any).fileModel.disk = '[{"name":"External"}]';
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("button", { name: "Overwrite file…", exact: true })
    .click();
  await page.evaluate(() => {
    (window as any).fileModel.disk = '[{"name":"Newer"}]';
  });
  await page
    .getByRole("button", { name: "Overwrite file", exact: true })
    .click();
  const latest = page.getByRole("dialog", { name: "The file changed again" });
  await expect(latest).toBeVisible();
  expect(await page.evaluate(() => (window as any).fileModel.writes)).toBe(0);
  await latest
    .getByRole("button", { name: "Overwrite file…", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Overwrite file", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).fileModel.disk))
    .toBe('[{"name":"Mine"}]');
});

test("a failed linked Save aborts the writer and keeps the draft retryable", async ({
  page,
}) => {
  await linkedFile(page);
  await editName(page, "Changed");
  await page.evaluate(() => {
    (window as any).fileModel.failClose = true;
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Simulated storage failure",
  );
  await expect(page.locator(".status")).toContainText("Unsaved changes");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(
    original,
  );
  expect(await page.evaluate(() => (window as any).fileModel.aborts)).toBe(1);
  await page.evaluate(() => {
    (window as any).fileModel.failClose = false;
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".status")).toContainText("Unmodified");
  expect(await page.evaluate(() => (window as any).fileModel.disk)).toBe(
    original.replace("Alpha", "Changed"),
  );
});

test("Reload file refreshes open Browse branches without collapsing them", async ({
  page,
}) => {
  await linkedFile(page, '{"section":{"old":{}}}');
  const browse = page.getByRole("button", { name: "Browse", exact: true });
  await browse.click();
  const outline = page.getByRole("navigation", { name: "Document structure" });
  const branch = outline.getByRole("button", {
    name: "Expand section",
    exact: true,
  });
  await branch.click();
  await expect(
    outline.getByRole("button", { name: "{ } old", exact: true }),
  ).toBeVisible();

  await page.evaluate(() => {
    (window as any).fileModel.disk = '{"section":{"updated":{}},"added":[]}';
  });
  await page.getByRole("button", { name: "Reload file", exact: true }).click();

  await page
    .getByRole("button", { name: "Reload from disk", exact: true })
    .click();
  await expect(browse).toHaveAttribute("aria-pressed", "true");
  await expect(
    outline.getByRole("button", { name: "Collapse section", exact: true }),
  ).toBeVisible();
  await expect(
    outline.getByRole("button", { name: "{ } old", exact: true }),
  ).toHaveCount(0);
  await expect(
    outline.getByRole("button", { name: "{ } updated", exact: true }),
  ).toBeVisible();
  await expect(
    outline.getByRole("button", { name: "[ ] added", exact: true }),
  ).toBeVisible();
});

test("Reload file keeps the Source view and shows the reloaded text", async ({
  page,
}) => {
  await linkedFile(page);
  await page.getByRole("button", { name: "Source", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("Alpha");
  await page.evaluate((text) => {
    (window as any).fileModel.disk = text;
  }, '[{"name":"External","precise":1}]');
  const reload = page.getByRole("button", { name: "Reload file", exact: true });
  await expect(reload).toHaveAttribute("aria-keyshortcuts", "Alt+R");
  await reload.focus();
  const letter = reload.locator(".mnemonic-letter");
  await expect(letter).toHaveCSS("text-decoration-line", "none");
  await page.keyboard.down("Alt");
  await expect(letter).toHaveCSS("text-decoration-line", "underline");
  await page.keyboard.up("Alt");
  await expect(letter).toHaveCSS("text-decoration-line", "none");
  await page.keyboard.press("Alt+KeyR");
  await page
    .getByRole("button", { name: "Reload from disk", exact: true })
    .click();
  await expect(page.locator(".cm-content")).toContainText("External");
  await expect(page.locator(".status")).toContainText("File reloaded.");
  await expect(page.locator(".notice-toast")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Source", exact: true }),
  ).toBeDisabled();
});

test("Source reload adopts changed line endings and saves subsequent edits exactly", async ({
  page,
}) => {
  await linkedFile(page, '[\r\n  {"name":"Alpha"}\r\n]\r\n');
  await page.getByRole("button", { name: "Source", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "JSON source draft" });
  for (const separator of ["\n", "\r\n"]) {
    const disk = ["[", '  {"name":"External"}', "]", ""].join(separator);
    await page.evaluate((text) => {
      (window as any).fileModel.disk = text;
    }, disk);
    await page
      .getByRole("button", { name: "Reload file", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reload from disk", exact: true })
      .click();
    await expect(editor).toContainText("External");
    const valueLine = editor
      .locator(".cm-line")
      .filter({ hasText: "External" });
    await expect(valueLine).toHaveText('  {"name":"External"}');
    await valueLine.click();
    await editor.press("End");
    await editor.press("Enter");
    await page
      .getByRole("button", { name: "Apply source", exact: true })
      .click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => (window as any).fileModel.disk))
      .toBe(["[", '  {"name":"External"}', "  ", "]", ""].join(separator));
  }
});

test("Save explains a file that was renamed or moved, and keeps your edits", async ({
  page,
}) => {
  await linkedFile(page);
  await editName(page, "Mine");
  await page.evaluate(() => {
    (window as any).fileModel.missing = true;
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("renamed, moved or deleted");
  await expect(alert).toContainText("Save as");
  await expect(alert).not.toContainText("at the time an operation");
  await expect(page.locator(".status")).toContainText("Unsaved changes");
  await expect(nameCell(page)).toHaveText("Mine");
  expect(await page.evaluate(() => (window as any).fileModel.writes)).toBe(0);
});

test("Reload explains a file that was renamed or moved, and leaves the document alone", async ({
  page,
}) => {
  await linkedFile(page);
  await page.evaluate(() => {
    (window as any).fileModel.missing = true;
  });
  await page
    .getByRole("button", { name: /^Reload file…?$/, exact: true })
    .click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("renamed, moved or deleted");
  await expect(alert).toContainText("Open");
  await expect(alert).not.toContainText("at the time an operation");
  await expect(nameCell(page)).toHaveText("Alpha");
});
