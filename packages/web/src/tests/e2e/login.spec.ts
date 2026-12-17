import { test, expect } from "@playwright/test";

test.describe("Login page", () => {
  test("hiển thị đúng branding Coteccons", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("text=BUILDING FUTURES")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Đăng nhập/i })).toBeVisible();
  });

  test("có nút Đăng nhập hệ thống", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /Sign in with Microsoft|Đăng nhập Microsoft/i })).toBeVisible();
  });

  test("chặn truy cập /it khi chưa login", async ({ page }) => {
    await page.goto("/it");
    await expect(page).toHaveURL(/login|signin/);
  });

  test("chặn truy cập /admin/users khi chưa login", async ({ page }) => {
    await page.goto("/admin/users");
    await expect(page).toHaveURL(/login|signin/);
  });

  test("trang chủ / hiển thị public form (không cần login)", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL("/");
    // Tabs are <button> elements, not role="tab"
    await expect(page.getByRole("button", { name: "Tạo yêu cầu" })).toBeVisible();
  });
});
