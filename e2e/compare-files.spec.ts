import { expect, test } from "@playwright/test";

test("home comparison keeps same-name files on their own side", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Compare JSON", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Compare JSON" });
  await dialog
    .getByRole("region", { name: "Left file", exact: true })
    .locator("input[type=file]")
    .setInputFiles({
      name: "bookshop.json",
      mimeType: "application/json",
      buffer: Buffer.from('[{"title":"Original"}]'),
    });
  await expect(
    dialog.getByRole("textbox", { name: "Left JSON source" }),
  ).toContainText("Original");
  await expect(
    dialog.getByRole("button", { name: "Open right file" }),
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
  await dialog
    .getByRole("region", { name: "Right file", exact: true })
    .dispatchEvent("drop", { dataTransfer: transfer });
  await expect(
    dialog.getByRole("button", { name: "Source changes" }),
  ).toHaveAttribute("aria-pressed", "true");
  const ignoreFormatting = dialog.getByRole("switch", {
    name: "Ignore formatting",
  });
  await expect(ignoreFormatting).toHaveAttribute("aria-checked", "true");
  await expect(
    dialog.getByRole("textbox", { name: "Right file", exact: true }),
  ).toHaveAttribute("aria-readonly", "true");
  await ignoreFormatting.click();
  await expect(
    dialog.getByRole("textbox", { name: "Right JSON source" }),
  ).toHaveAttribute("contenteditable", "true");
  await expect(
    dialog.locator(".cm-merge-a .cm-changedText").first(),
  ).toBeVisible();
  await expect(
    dialog.locator(".cm-merge-b .cm-changedText").first(),
  ).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Left file label" })
    .fill("Baseline");
  await expect(
    dialog.getByRole("textbox", { name: "Right file label" }),
  ).toBeEmpty();
  await dialog.getByRole("button", { name: "Tables", exact: true }).click();
  await expect(
    dialog.getByRole("grid", { name: "Left JSON table" }),
  ).toContainText("Original");
  await expect(
    dialog.getByRole("grid", { name: "Right JSON table" }),
  ).toContainText("Updated");
  await dialog
    .getByRole("button", { name: "Close comparison", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open JSON file…", exact: true }),
  ).toBeVisible();
});
