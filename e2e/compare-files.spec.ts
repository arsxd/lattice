import { expect, test } from "@playwright/test";

test("home comparison keeps same-name files on their own side", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Compare JSON", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Compare JSON" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const panel = page.getByRole("tabpanel", { name: "Compare JSON" });
  await panel
    .getByRole("region", { name: "Left file", exact: true })
    .locator("input[type=file]")
    .setInputFiles({
      name: "bookshop.json",
      mimeType: "application/json",
      buffer: Buffer.from('[{"title":"Original"}]'),
    });
  await expect(
    panel.getByRole("textbox", { name: "Left JSON source" }),
  ).toContainText("Original");
  await expect(
    panel.getByRole("button", { name: "Open right file" }),
  ).toBeVisible();
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(
      new File(['[{"title":"Updated"}]'], "bookshop.json", {
        type: "application/json",
      }),
    );
    return data;
  });
  await panel
    .getByRole("region", { name: "Right file", exact: true })
    .dispatchEvent("drop", { dataTransfer: transfer });
  await expect(
    panel.getByRole("button", { name: "Source changes" }),
  ).toHaveAttribute("aria-pressed", "true");
  const ignoreFormatting = panel.getByRole("switch", {
    name: "Ignore formatting",
  });
  await expect(ignoreFormatting).toHaveAttribute("aria-checked", "true");
  await expect(
    panel.getByRole("textbox", { name: "Right file", exact: true }),
  ).toHaveAttribute("aria-readonly", "true");
  await ignoreFormatting.click();
  await expect(
    panel.getByRole("textbox", { name: "Right JSON source" }),
  ).toHaveAttribute("contenteditable", "true");
  await expect(
    panel.locator(".cm-merge-a .cm-changedText").first(),
  ).toBeVisible();
  await expect(
    panel.locator(".cm-merge-b .cm-changedText").first(),
  ).toBeVisible();
  await panel
    .getByRole("textbox", { name: "Left file label" })
    .fill("Baseline");
  await expect(
    panel.getByRole("textbox", { name: "Right file label" }),
  ).toBeEmpty();
  await panel.getByRole("button", { name: "Tables", exact: true }).click();
  await expect(
    panel.getByRole("grid", { name: "Left JSON table" }),
  ).toContainText("Original");
  await expect(
    panel.getByRole("grid", { name: "Right JSON table" }),
  ).toContainText("Updated");
  await page
    .getByRole("button", { name: "Close comparison", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open JSON file…", exact: true }),
  ).toBeVisible();
});

test("Compare aligns nested keys, mirrors folds and reveals the next edit", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Compare JSON", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Compare JSON" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const panel = page.getByRole("tabpanel", { name: "Compare JSON" });
  for (const [side, source] of [
    ["Left", '{"a":{"n":123,"keep":true},"b":1}'],
    ["Right", '{"b":1,"a":{"keep":true,"n":124}}'],
  ]) {
    await panel
      .getByRole("region", { name: side + " file", exact: true })
      .locator("input[type=file]")
      .setInputFiles({
        name: side + ".json",
        mimeType: "application/json",
        buffer: Buffer.from(source),
      });
  }
  const panes = panel.locator(".cm-mergeViewEditor");
  await expect(panel.locator(".cm-changedText")).toHaveCount(2);
  const n = panel.locator(".cm-line").filter({ hasText: '"n":' });
  await expect(n).toHaveCount(2);
  expect((await n.nth(0).boundingBox())?.y).toBe(
    (await n.nth(1).boundingBox())?.y,
  );
  await panes.first().locator(".fold-box.open").nth(1).click();
  await expect(panel.locator(".fold-box.closed")).toHaveCount(2);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "untitled.json" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(panel).toBeHidden();
  await page.getByRole("tab", { name: "Compare JSON" }).click();
  await expect(panel.locator(".fold-box.closed")).toHaveCount(2);
  await panel.getByRole("button", { name: "Next change" }).click();
  await expect(n).toHaveCount(2);
  await expect(
    panel.getByRole("button", { name: "Copy block to left" }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Copy block to right" }).click();
  await expect(
    panel.getByRole("button", { name: "Save right file" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Save left file" }),
  ).toBeDisabled();
  await expect(panel.locator(".cm-changedText")).toHaveCount(0);
  await page.getByRole("button", { name: "Close comparison" }).click();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await panel.getByRole("switch", { name: "Ignore formatting" }).click();
  await expect(
    panel.getByRole("textbox", { name: "Right JSON source" }),
  ).toContainText('{"b":1,"a":{"keep":true,"n":123}}');
});
