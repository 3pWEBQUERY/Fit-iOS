import { expect, test } from "@playwright/test";
import { signIn } from "./support/admin";
import { OPPONENT_ID, USER_ID } from "./support/constants";

test.describe.configure({ mode: "serial" });

test.describe("Community im Admin", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("zeigt Follower, Folgen und Push-Geräte in den Kontodetails", async ({ page }) => {
    await page.goto(`/admin/users/${USER_ID}`);
    await expect(page.getByRole("heading", { name: "Lena Testerin" })).toBeVisible();
    const profile = page.getByRole("region", { name: "Profil und Ziele" });
    const fact = (label: string) => profile.locator("div").filter({ has: page.getByText(label, { exact: true }) }).last();
    await expect(fact("Follower")).toContainText("1");
    await expect(fact("Folgt")).toContainText("0");
    await expect(fact("Geräte mit Push-Mitteilungen")).toContainText("1");
    await expect(fact("Push-Mitteilungen")).toContainText("Gefolgte Konten");

    const data = page.getByRole("region", { name: "Daten dieses Kontos" });
    await expect(data.getByRole("link", { name: /Erfolge/ })).toContainText("1");
    await data.getByRole("link", { name: /Wettkämpfe/ }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/duels\\?f_user=${USER_ID}`));
    await expect(page.getByRole("table").getByText("Marco Gegner")).toBeVisible();
  });

  test("listet Wettkämpfe mit beiden Seiten, Messgrösse und Status und filtert sie", async ({ page }) => {
    await page.goto("/admin/duels");
    await expect(page.getByRole("heading", { name: "Wettkämpfe" })).toBeVisible();
    const row = page.getByRole("table").locator("tbody tr").first();
    await expect(row).toContainText("Lena Testerin");
    await expect(row).toContainText("Marco Gegner");
    await expect(row).toContainText("Abgeschlossene Workouts");
    await expect(row).toContainText("Läuft");

    await page.goto(`/admin/duels?f_user=${OPPONENT_ID}&f_status=ACTIVE`);
    await expect(page.getByText("1–1 von 1")).toBeVisible();
    await page.goto("/admin/duels?f_status=DECLINED");
    await expect(page.getByText("Keine Treffer")).toBeVisible();
    // Die Nutzerliste funktioniert weiterhin.
    await page.goto("/admin/users");
    await expect(page.getByRole("table").getByText("Marco Gegner")).toBeVisible();
  });

  test("löscht einen Erfolg als Tombstone und stellt ihn wieder her", async ({ page }) => {
    await page.goto("/admin/achievements", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Erfolge" })).toBeVisible();
    const table = page.getByRole("table");
    await expect(table.getByText("first_workout")).toBeVisible();
    await expect(table.getByText("Lena Testerin")).toBeVisible();

    await table.getByRole("button", { name: "Löschen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
    await expect(page.getByText("Erfolg gelöscht.")).toBeVisible();
    await expect(page.getByText("Noch keine Erfolge")).toBeVisible();

    await page.goto("/admin/achievements?f_deleted=deleted", { waitUntil: "networkidle" });
    await page.getByRole("table").getByRole("button", { name: "Wiederherstellen" }).click();
    await expect(page.getByText("Erfolg wiederhergestellt.")).toBeVisible();
    await page.goto("/admin/achievements");
    await expect(page.getByRole("table").getByText("first_workout")).toBeVisible();
  });
});
