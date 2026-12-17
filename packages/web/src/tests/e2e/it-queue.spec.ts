import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { loginAs } from "./helpers/auth";

const requestTable = (page: Page) =>
  page.getByRole("table", { name: "Danh sách yêu cầu hỗ trợ IT" });

const seededRequestButton = (page: Page) =>
  requestTable(page).getByRole("button", { name: /chi tiết .*Cài đặt phần mềm AutoCAD 2024/i });

test.describe("IT — xử lý request", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "IT");
  });

  test("IT thấy trang /it", async ({ page }) => {
    await page.goto("/it");
    await expect(page.getByRole("heading", { name: "Yêu cầu hỗ trợ", exact: true })).toBeVisible({ timeout: 10000 });
  });

  test("hiển thị danh sách request", async ({ page }) => {
    await page.goto("/it");
    await expect(seededRequestButton(page)).toBeVisible({ timeout: 10000 });
  });

  test("filter theo trạng thái Tất cả", async ({ page }) => {
    await page.goto("/it");
    await page.getByRole("tab", { name: /Tất cả/ }).click();
    await expect(seededRequestButton(page)).toBeVisible({ timeout: 10000 });
  });

  test("click vào request thấy detail panel", async ({ page }) => {
    await page.goto("/it");
    await page.getByRole("tab", { name: /Tất cả/ }).click();
    await seededRequestButton(page).click();
    await expect(page.getByText(/nhận yêu cầu|hoàn thành|đang xử lý/i).first()).toBeVisible({ timeout: 10000 });
  });

  test("IT thấy tên người tạo trên mỗi card", async ({ page }) => {
    await page.goto("/it");
    await page.getByRole("tab", { name: /Tất cả/ }).click();
    await expect(seededRequestButton(page)).toBeVisible({ timeout: 10000 });
    const hasRequester =
      (await page.getByText("Lê Văn Nam").count()) > 0 ||
      (await page.getByText("Phạm Thị Mai").count()) > 0;
    expect(hasRequester).toBe(true);
  });

  test("IT không thấy menu Admin", async ({ page }) => {
    await page.goto("/it");
    // IT role không thấy link /admin/users trong cả 2 sidebar (mobile + desktop)
    await expect(page.locator('a[href="/admin/users"]')).toHaveCount(0);
  });
});

test.describe("AGENT — phân quyền", () => {
  test("AGENT bị redirect khi truy cập /admin/users", async ({ page }) => {
    await loginAs(page, "AGENT");
    await page.goto("/admin/users");
    // AGENT is staff without admin permissions → middleware redirects to /dashboard (staffHome)
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 10000 }).toBe("/dashboard");
    await expect(page.getByRole("heading", { name: /dashboard/i }).first()).toBeVisible({ timeout: 10000 });
  });
});
