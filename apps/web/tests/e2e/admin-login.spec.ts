import { expect, test } from "@playwright/test";
import { signIn } from "./support/admin";
import { ADMIN_EMAIL } from "./support/constants";

test.describe("Admin-Login", () => {
  test("leitet ohne Sitzung zum Login um", async ({ page }) => {
    await page.goto("/admin/food-entries");
    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(page.getByRole("heading", { name: "Admin-Anmeldung" })).toBeVisible();
  });

  test("lehnt falsche Zugangsdaten ab, ohne Details zu verraten", async ({ page }) => {
    await page.goto("/admin/login");
    await page.getByLabel("E-Mail-Adresse").fill(ADMIN_EMAIL);
    await page.getByLabel("Passwort").fill("ganz-falsches-passwort");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "E-Mail-Adresse oder Passwort ist falsch.",
    );
    await expect(page).toHaveURL(/\/admin\/login$/);
    // Die E-Mail-Adresse bleibt für den nächsten Versuch stehen.
    await expect(page.getByLabel("E-Mail-Adresse")).toHaveValue(ADMIN_EMAIL);
  });

  test("meldet an, zeigt das Dashboard und meldet wieder ab", async ({ page, context }) => {
    await signIn(page);
    await expect(page.getByText("Einträge heute")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Admin-Navigation" }).first()).toBeVisible();

    const cookie = (await context.cookies()).find((item) => item.name === "fit_admin");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");

    await page.getByRole("button", { name: "Abmelden" }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("protokolliert die Anmeldung im Audit-Log", async ({ page }) => {
    await signIn(page);
    await page.goto("/admin/audit-log?f_kind=auth");
    await expect(page.getByRole("cell", { name: "auth.login" }).first()).toBeVisible();
  });
});
