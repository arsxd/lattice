import { expect, test } from "@playwright/test";

test("home merge opens selected changes as a new unsaved tab", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Merge JSON", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const files = [
    ["Left version", { price: 24, stock: 3 }],
    ["Right version", { price: 21, stock: 8 }],
    ["Shared original (optional)", { price: 22, stock: 3 }],
  ] as const;
  for (const [label, values] of files) {
    await dialog
      .getByRole("region", { name: label, exact: true })
      .locator("input[type=file]")
      .setInputFiles({
        name: "book.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(values, null, 2) + "\n"),
      });
    await expect(
      dialog
        .getByRole("region", { name: label, exact: true })
        .getByText("book.json", { exact: true }),
    ).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Review merge" }).click();
  const openResult = dialog.getByRole("button", { name: "Open merged result" });
  await expect(openResult).toBeDisabled();
  await dialog
    .getByRole("checkbox", { name: "Keep Left version edit at /price" })
    .check();
  await expect(openResult).toBeEnabled();
  await openResult.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".status")).toContainText("Unsaved changes");
  await expect(page.getByRole("grid")).toContainText("24");
  await expect(page.getByRole("grid")).toContainText("8");
});

test("two-file merge shows required choices and optional fields in the same source view", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Merge JSON", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const tail = Object.fromEntries(
    Array.from({ length: 16 }, (_, i) => [`field${i}`, i]),
  );
  for (const [label, text] of [
    [
      "Left version",
      JSON.stringify({ price: 24, stock: 3, note: "Include me", tail }),
    ],
    ["Right version", JSON.stringify({ price: 21, stock: 3, tail }, null, 4)],
  ]) {
    await dialog
      .getByRole("region", { name: label })
      .locator("input[type=file]")
      .setInputFiles({
        name: label === "Left version" ? "left.json" : "right.json",
        mimeType: "application/json",
        buffer: Buffer.from(text),
      });
    await expect(
      dialog.getByRole("button", { name: `Change ${label.toLowerCase()}` }),
    ).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Review merge" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Review merge", exact: true }),
  ).toBeVisible();
  const openResult = dialog.getByRole("button", { name: "Open merged result" });
  await expect(openResult).toBeDisabled();
  const leftPane = dialog.locator(".cm-merge-a");
  const rightPane = dialog.locator(".cm-merge-b");
  const leftChoices = leftPane.locator(".cm-merge-choice-gutter");
  const rightChoices = rightPane.locator(".cm-merge-choice-gutter");
  await expect(
    dialog.getByText("Formatting ignored", { exact: true }),
  ).toBeVisible();
  await expect(leftPane.locator(".cm-collapsedLines").first()).toBeVisible();
  await expect(
    dialog.getByRole("combobox", { name: "Difference" }).locator("option"),
  ).toHaveCount(2);
  const leftChoice = leftChoices.getByRole("checkbox", {
    name: "Keep /price from left version",
  });
  await leftChoice.check();
  const rightChoice = rightChoices.getByRole("checkbox", {
    name: "Keep /price from right version",
  });
  await rightChoice.focus();
  await rightChoice.press("Space");
  await expect(rightChoice).toBeChecked();
  await expect(rightChoice).toBeFocused();
  await expect(leftChoice).not.toBeChecked();
  const optional = leftChoices.getByRole("checkbox", {
    name: "Include /note from left version",
  });
  await expect(optional).not.toBeChecked();
  await optional.check();
  await openResult.click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Source", exact: true }).click();
  const merged = page.locator(".source-editor .cm-content");
  await expect(merged).toContainText(/"note":\s*"Include me"/);
  await expect(merged).toContainText(/"price":\s*21/);
  await expect(merged).toContainText(/"stock":\s*3/);
});
