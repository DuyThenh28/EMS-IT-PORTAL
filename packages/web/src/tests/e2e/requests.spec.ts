import { test, expect, type Page } from "@playwright/test";

test.describe("Public form — submit và tra cứu request (không cần login)", () => {
  async function fillForm(page: Page, email: string, description: string) {
    await page.fill("#public-request-email", email);
    await page.fill("#public-request-description", description);
    await page.selectOption("#request-department", "phong-cntt");
    const captchaLocator = page.locator("canvas[data-captcha]");
    await expect(captchaLocator).toHaveAttribute("data-captcha", /.+/, { timeout: 10000 });
    const captcha = await captchaLocator.getAttribute("data-captcha");
    if (captcha) await page.fill("#public-request-captcha", captcha);
  }

  async function mockPublicSubmit(page: Page, title: string) {
    let submittedBody: { email?: unknown; title?: unknown; description?: unknown; category?: unknown } | null = null;
    await page.route("**/api/public/requests", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const rawBody = route.request().postData() ?? "";
      try {
        submittedBody = JSON.parse(rawBody);
      } catch {
        submittedBody = null;
      }
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "req_e2e_mock", title, lookupPhrase: "E2ETEST123" }),
      });
    });
    return () => submittedBody;
  }

  test("trang chủ hiển thị public form", async ({ page }) => {
    await page.goto("/");
    // Tabs are <button> elements with full label text
    await expect(page.getByRole("button", { name: "Tạo yêu cầu mới" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tra cứu yêu cầu" })).toBeVisible();
  });

  test("submit request thành công với email @coteccons.vn", async ({ page }) => {
    const title = "E2E test — Laptop không kết nối mạng";
    const getSubmittedBody = await mockPublicSubmit(page, title);
    await page.goto("/");
    await fillForm(page, "test.e2e@coteccons.vn", "Chi tiết: laptop Dell mất kết nối WiFi sau khi update Windows.");
    await page.getByRole("button", { name: "Gửi yêu cầu" }).click();
    await expect(page.getByText("Yêu cầu đã được gửi thành công!")).toBeVisible({ timeout: 10000 });
    expect(getSubmittedBody()).toMatchObject({
      email: "test.e2e@coteccons.vn",
    });
    expect(typeof getSubmittedBody()?.description).toBe("string");
  });

  test("submit request thành công với email @unicons.vn", async ({ page }) => {
    const title = "E2E test — Unicons request";
    const getSubmittedBody = await mockPublicSubmit(page, title);
    await page.goto("/");
    await fillForm(page, "test.e2e@unicons.vn", "Test từ nhân viên Unicons.");
    await page.getByRole("button", { name: "Gửi yêu cầu" }).click();
    await expect(page.getByText("Yêu cầu đã được gửi thành công!")).toBeVisible({ timeout: 10000 });
    expect(getSubmittedBody()).toMatchObject({
      email: "test.e2e@unicons.vn",
    });
    expect(typeof getSubmittedBody()?.description).toBe("string");
  });

  test("từ chối email ngoài @coteccons.vn và @unicons.vn", async ({ page }) => {
    await page.goto("/");
    await fillForm(page, "test@gmail.com", "Test description.");
    await page.getByRole("button", { name: "Gửi yêu cầu" }).click();
    await expect(page.locator("#public-form-error")).toContainText("Chỉ chấp nhận email", { timeout: 10000 });
  });

  test("gửi link tra cứu request qua email nội bộ", async ({ page }) => {
    let requestedEmail = "";
    await page.route("**/api/public/requests/track-link", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      expect(route.request().headers()["content-type"]).toContain("application/json");
      const rawBody = route.request().postData() ?? "";
      let body: { email?: unknown };
      try {
        body = JSON.parse(rawBody);
      } catch {
        throw new Error(`track-link body must be JSON, got: ${rawBody}`);
      }
      expect(body).toEqual({ email: "user1@coteccons.vn" });
      requestedEmail = String(body.email);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.goto("/");
    await page.getByRole("button", { name: "Tra cứu yêu cầu" }).click();
    await page.fill('#public-track-email', "user1@coteccons.vn");
    await page.getByRole("button", { name: "Gửi link tra cứu" }).click();

    expect(requestedEmail).toBe("user1@coteccons.vn");
    await expect(page.getByText(/Đã gửi link tra cứu/i)).toBeVisible({ timeout: 10000 });
  });

  test("tra cứu request bằng token trong link email", async ({ page }) => {
    const expectedToken = "test.header.signature";
    let requestedToken = "";
    await page.route("**/api/public/requests*", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET" || !url.searchParams.has("token")) {
        await route.continue();
        return;
      }
      requestedToken = url.searchParams.get("token") ?? "";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          email: "user1@coteccons.vn",
          requests: [{
            id: "req_public_1",
            title: "Laptop không kết nối mạng",
            description: "Mất WiFi sau khi update Windows.",
            category: "Hardware",
            priority: "MEDIUM",
            status: "OPEN",
            createdAt: new Date("2026-07-08T01:00:00Z").toISOString(),
            updatedAt: new Date("2026-07-08T01:00:00Z").toISOString(),
            completedAt: null,
            department: { id: "dept_it", slug: "IT", displayName: "IT" },
            assignee: null,
          }],
          total: 1,
          page: 1,
          totalPages: 1,
        }),
      });
    });

    await page.goto(`/?token=${expectedToken}`);
    await expect(page.getByRole("button", { name: "Tra cứu yêu cầu" })).toHaveClass(/text-navy/);
    await expect(page.getByText("Laptop không kết nối mạng")).toBeVisible({ timeout: 10000 });
    expect(requestedToken).toBe(expectedToken);
  });

  test("token tra cứu không hợp lệ hiển thị lỗi", async ({ page }) => {
    let requestedToken = "";
    await page.route("**/api/public/requests*", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET" || !url.searchParams.has("token")) {
        await route.continue();
        return;
      }
      requestedToken = url.searchParams.get("token") ?? "";
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "Link tra cứu không hợp lệ" }),
      });
    });

    await page.goto("/?token=bad-token");
    await expect(page.locator("#public-track-error")).toContainText("Link tra cứu không hợp lệ", { timeout: 10000 });
    expect(requestedToken).toBe("bad-token");
  });
});
