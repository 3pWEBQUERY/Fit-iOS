import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/admin";
import { ENTRY_ID } from "./support/constants";

// 1×1-PNG in zwei Farben (für Hochladen und Ersetzen).
const PNG_RED = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
const PNG_BLUE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe.configure({ mode: "serial" });

/** Öffnet den Eintrag und wartet, bis die Seite interaktiv ist (Hydration). */
async function openEntry(page: Page) {
  await page.goto(`/admin/food-entries/${ENTRY_ID}`, { waitUntil: "networkidle" });
}

test.describe("Foodtracker-Einträge", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("listet, sucht und filtert serverseitig", async ({ page }) => {
    await page.goto("/admin/food-entries");
    const table = page.getByRole("table");
    await expect(table.getByText("Haferflocken zart")).toBeVisible();
    await expect(table.getByText("Magerquark")).toBeVisible();
    await expect(page.getByText("1–2 von 2")).toBeVisible();

    await page.getByRole("searchbox", { name: "Suche" }).fill("hafer");
    await page.getByRole("button", { name: "Anwenden" }).click();
    await expect(page).toHaveURL(/q=hafer/);
    await expect(table.getByText("Haferflocken zart")).toBeVisible();
    await expect(table.getByText("Magerquark")).toHaveCount(0);

    await page.getByRole("link", { name: "Zurücksetzen" }).click();
    await page.getByLabel("Mahlzeit").selectOption("DINNER");
    await page.getByRole("button", { name: "Anwenden" }).click();
    await expect(page).toHaveURL(/f_meal=DINNER/);
    await expect(table.getByText("Magerquark")).toBeVisible();
    await expect(table.getByText("Haferflocken zart")).toHaveCount(0);

    await page.getByRole("searchbox", { name: "Suche" }).fill("gibt-es-nicht");
    await page.getByRole("button", { name: "Anwenden" }).click();
    await expect(page.getByText("Keine Treffer")).toBeVisible();
  });

  test("sortiert über die Spaltenüberschrift", async ({ page }) => {
    await page.goto("/admin/food-entries");
    await page.getByRole("link", { name: "kcal" }).click();
    await expect(page).toHaveURL(/sort=kcal&dir=asc/);
    const rows = page.getByRole("table").locator("tbody tr");
    await expect(rows.first()).toContainText("Magerquark");
    await page.getByRole("link", { name: "kcal" }).click();
    await expect(page).toHaveURL(/sort=kcal&dir=desc/);
    await expect(rows.first()).toContainText("Haferflocken zart");
  });

  test("bearbeitet Menge, Mahlzeit und Notiz und rechnet die Makros um", async ({ page }) => {
    await openEntry(page);
    await expect(page.getByTestId("snapshot-kcal")).toHaveText("223");

    await page.getByLabel("Menge").fill("120");
    await page.getByLabel("Mahlzeit").selectOption("LUNCH");
    await page.getByLabel("Notiz").fill("Vom Admin korrigiert");
    await page.getByRole("button", { name: "Speichern" }).click();

    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
    // 60 g → 120 g: der Snapshot verdoppelt sich.
    await expect(page.getByTestId("snapshot-kcal")).toHaveText("446");
    await expect(page.getByTestId("snapshot-proteinG")).toHaveText("16.2");

    await page.reload();
    await expect(page.getByLabel("Menge")).toHaveValue("120");
    await expect(page.getByLabel("Mahlzeit")).toHaveValue("LUNCH");
    await expect(page.getByLabel("Notiz")).toHaveValue("Vom Admin korrigiert");
  });

  test("zeigt Validierungsfehler am Feld und behält die Eingaben", async ({ page }) => {
    await openEntry(page);
    await page.getByLabel("Menge").fill("-5");
    await page.getByLabel("Notiz").fill("Bleibt stehen");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Menge: mindestens 0.1.")).toBeVisible();
    await expect(page.getByLabel("Menge")).toHaveValue("-5");
    await expect(page.getByLabel("Notiz")).toHaveValue("Bleibt stehen");
    await expect(page.getByLabel("Menge")).toHaveAttribute("aria-invalid", "true");
  });

  test("wechselt das Lebensmittel und berechnet die Nährwerte neu", async ({ page }) => {
    await openEntry(page);
    await expect(page.getByTestId("food-current-foodId")).toContainText("Haferflocken zart");

    await page.getByRole("button", { name: "Ändern" }).click();
    await page.getByLabel("Lebensmittel suchen").fill("quark");
    await page.getByRole("button", { name: /Magerquark/ }).click();
    await expect(page.getByTestId("food-current-foodId")).toContainText("Magerquark");
    await page.getByLabel("Menge").fill("200");
    await page.getByRole("button", { name: "Speichern" }).click();

    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
    // 200 g Magerquark: 134 kcal, 24 g Protein.
    await expect(page.getByTestId("snapshot-kcal")).toHaveText("134");
    await expect(page.getByTestId("snapshot-proteinG")).toHaveText("24");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Magerquark");
  });

  test("lädt ein Bild hoch, ersetzt und entfernt es", async ({ page }) => {
    await openEntry(page);
    await expect(page.getByText("Kein Bild")).toBeVisible();

    await page.getByTestId("image-input-imageId").setInputFiles({
      name: "teller.png",
      mimeType: "image/png",
      buffer: PNG_RED,
    });
    await expect(page.getByText("Bild hochgeladen. Mit «Speichern» wird es übernommen.")).toBeVisible();
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();

    const preview = page.getByAltText("Aktuelles Bild: Foto");
    await expect(preview).toBeVisible();
    const firstSrc = await preview.getAttribute("src");
    expect(firstSrc).toMatch(/^\/api\/media\/[0-9a-f-]{36}$/);
    // Die Route leitet auf den Bucket um; das Bild lädt wirklich.
    await expect
      .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);

    // In der Liste erscheint die Vorschau, der Filter «Mit Bild» findet den Eintrag.
    await page.goto("/admin/food-entries?f_image=with");
    await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(1);
    await expect(page.getByAltText(/^Foto zu /)).toBeVisible();

    // Ersetzen
    await openEntry(page);
    await page.getByTestId("image-input-imageId").setInputFiles({
      name: "neu.png",
      mimeType: "image/png",
      buffer: PNG_BLUE,
    });
    await expect(page.getByText("Bild hochgeladen. Mit «Speichern» wird es übernommen.")).toBeVisible();
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
    await page.reload();
    const secondSrc = await page.getByAltText("Aktuelles Bild: Foto").getAttribute("src");
    expect(secondSrc).not.toBe(firstSrc);
    // Das ersetzte Bild ist nicht mehr abrufbar.
    const oldImage = await page.request.get(firstSrc as string, { maxRedirects: 0 });
    expect(oldImage.status()).toBe(404);

    // Entfernen
    await page.getByRole("button", { name: "Bild entfernen" }).click();
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Kein Bild")).toBeVisible();
    const removed = await page.request.get(secondSrc as string, { maxRedirects: 0 });
    expect(removed.status()).toBe(404);
  });

  test("lehnt Dateien ab, die kein erlaubtes Bild sind", async ({ page }) => {
    await openEntry(page);
    await page.getByTestId("image-input-imageId").setInputFiles({
      name: "dokument.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
    await expect(page.getByText("Erlaubt sind nur JPEG, PNG, WebP und HEIC.")).toBeVisible();

    // Als PNG getarntes HTML scheitert an der Prüfung der Dateisignatur.
    await page.getByTestId("image-input-imageId").setInputFiles({
      name: "getarnt.png",
      mimeType: "image/png",
      buffer: Buffer.from("<html><script>alert(1)</script></html>"),
    });
    await expect(
      page.getByText("Die Datei ist kein gültiges Bild im angegebenen Format."),
    ).toBeVisible();
  });

  test("löscht mit Rückfrage als Soft Delete und stellt wieder her", async ({ page }) => {
    await page.goto("/admin/food-entries?q=quark&f_meal=LUNCH");
    const row = page.getByRole("table").locator("tbody tr").first();
    await row.getByRole("button", { name: "Löschen" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Foodtracker-Eintrag löschen?");
    await dialog.getByRole("button", { name: "Abbrechen" }).click();
    await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(1);

    await row.getByRole("button", { name: "Löschen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
    await expect(page.getByText("Foodtracker-Eintrag gelöscht.")).toBeVisible();
    await expect(page.getByText("Keine Treffer")).toBeVisible();

    await page.goto("/admin/food-entries?f_deleted=deleted");
    await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(1);
    await page.getByRole("button", { name: "Wiederherstellen" }).click();
    await expect(page.getByText("Foodtracker-Eintrag wiederhergestellt.")).toBeVisible();
    await page.goto("/admin/food-entries");
    await expect(page.getByText("1–2 von 2")).toBeVisible();
  });

  test("hält jede Änderung im Audit-Log fest", async ({ page }) => {
    await page.goto("/admin/audit-log?q=foodEntry");
    const table = page.getByRole("table");
    await expect(table.getByRole("cell", { name: "foodEntry.update" }).first()).toBeVisible();
    await expect(table.getByRole("cell", { name: "foodEntry.delete" }).first()).toBeVisible();
    await expect(table.getByRole("cell", { name: "foodEntry.restore" }).first()).toBeVisible();
    await expect(table.getByRole("cell", { name: "foodEntry.view" }).first()).toBeVisible();
  });
});
