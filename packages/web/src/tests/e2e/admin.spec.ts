import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/auth";

test.describe("Admin — quản lý và dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "ADMIN");
  });

  test("Admin truy cập được /admin/users", async ({ page }) => {
    await expect(page.getByText("Quản lý người dùng")).toBeVisible();
  });

  test("hiển thị admin và role IT rõ ràng", async ({ page }) => {
    const usersTable = page.getByRole("table").first();
    await page.getByRole("button", { name: /Đăng nhập thủ công/i }).click();
    await expect(usersTable.getByText("admin@coteccons.vn")).toBeVisible({ timeout: 8000 });
    const itRow = usersTable.getByRole("row").filter({ hasText: "it1@coteccons.vn" });
    await expect(itRow).toBeVisible({ timeout: 8000 });
    await expect(itRow.getByText(/^(IT Admin|IT)$/)).toBeVisible();
  });

  test("Admin truy cập được /admin/performance", async ({ page }) => {
    await page.goto("/admin/performance");
    await expect(page.getByRole("heading", { name: "Hiệu suất IT" })).toBeVisible();
  });

  test("Performance page có date range filter", async ({ page }) => {
    await page.goto("/admin/performance");
    await expect(page.getByLabel("Từ ngày")).toBeVisible();
    await expect(page.getByLabel("Đến ngày")).toBeVisible();
    await expect(page.getByRole("button", { name: "Áp dụng" })).toBeVisible();
  });

  test("thay đổi date range và apply", async ({ page }) => {
    await page.goto("/admin/performance");
    await page.locator('input[type="date"]').first().fill("2024-01-01");
    await page.getByRole("button", { name: "Áp dụng" }).click();
    // Không bị lỗi, trang vẫn hiển thị
    await expect(page.getByRole("heading", { name: "Hiệu suất IT" })).toBeVisible();
  });

  test("Admin thấy tất cả menu items trong sidebar", async ({ page }) => {
    // Có cả mobile và desktop sidebar nên dùng .first() — chỉ cần link tồn tại
    await expect(page.locator('a[href="/it"]').first()).toBeAttached();
    await expect(page.locator('a[href="/admin/users"]').first()).toBeAttached();
    await expect(page.locator('a[href="/admin/licenses"]').first()).toBeAttached();
  });

  test("Admin thấy tất cả request qua IT queue", async ({ page }) => {
    await page.goto("/it");
    await expect(page.getByRole("heading", { name: "Yêu cầu hỗ trợ", exact: true })).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByRole("table", { name: "Danh sách yêu cầu hỗ trợ IT" }).getByRole("button", { name: /chi tiết/i }).first()
    ).toBeVisible({ timeout: 10000 });
  });
});
