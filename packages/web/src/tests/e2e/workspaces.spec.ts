import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/auth";

test.describe("Workspaces — nhân viên theo phòng ban", () => {
  test("mở danh sách và chi tiết nhân viên từ node tổ chức", async ({ page }) => {
    await loginAs(page, "ADMIN");

    await page.route("**/api/departments/orgtree**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: "org-bu6",
            name: "BU6",
            dept: true,
            parentId: null,
            childCount: 0,
            employeeCount: 2,
          },
          {
            id: "org-bu7",
            name: "BU7",
            dept: true,
            parentId: null,
            childCount: 0,
            employeeCount: 1,
          },
        ]),
      });
    });

    await page.route("**/api/assets/employees**", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("status")).toBe("active");
      expect(url.searchParams.get("limit")).toBe("200");
      const orgStructureId = url.searchParams.get("orgStructureId");
      if (orgStructureId === "org-bu7") {
        await route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({ error: "Forbidden" }),
        });
        return;
      }
      expect(orgStructureId).toBe("org-bu6");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          total: 2,
          page: 1,
          limit: 200,
          data: [
            {
              id: "emp-1",
              code: "E001",
              name: "Nguyen Van A",
              department: "BU6",
              orgStructureId: "org-bu6",
              jobTitle: "Site Engineer",
              employeeLevel: "L2",
              gender: null,
              dob: null,
              businessEmail: "a@coteccons.vn",
              mobilePhone: "0900000001",
              idNumber: null,
              directSupervisorId: null,
              dateEmployment: "2025-01-02T00:00:00.000Z",
              officialDate: null,
              dateQuit: null,
              businessUnit: "CTD",
              manualOverride: false,
            },
            {
              id: "emp-2",
              code: "E002",
              name: "Tran Thi B",
              department: "BU6",
              orgStructureId: "org-bu6",
              jobTitle: "QS",
              employeeLevel: "L1",
              gender: null,
              dob: null,
              businessEmail: "b@coteccons.vn",
              mobilePhone: null,
              idNumber: null,
              directSupervisorId: null,
              dateEmployment: null,
              officialDate: null,
              dateQuit: null,
              businessUnit: "CTD",
              manualOverride: false,
            },
          ],
        }),
      });
    });

    await page.goto("/workspaces");
    await expect(page.getByText("BU6")).toBeVisible();
    await expect(page.getByText("Phòng ban").first()).toBeVisible();

    await page.getByRole("button", { name: "Xem 2 nhân viên của BU6" }).click();
    await expect(page.getByRole("heading", { name: "BU6" })).toBeVisible();
    await expect(page.getByText("Nguyen Van A")).toBeVisible();
    await page.getByRole("button", { name: /Nguyen Van A/ }).click();
    await expect(page.getByText("a@coteccons.vn")).toBeVisible();

    await page.getByRole("button", { name: /Tran Thi B/ }).click();
    await expect(page.getByText("QS")).toBeVisible();

    await page.getByRole("button", { name: "Xem 1 nhân viên của BU7" }).click();
    await expect(page.getByRole("heading", { name: "BU7" })).toBeVisible();
    await expect(page.getByText("Không tải được nhân viên")).toBeVisible();
    await expect(page.getByText("a@coteccons.vn")).toHaveCount(0);
  });

  test("chặn AGENT truy cập /workspaces", async ({ page }) => {
    await loginAs(page, "AGENT");
    await page.goto("/workspaces");
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 10000 }).toBe("/dashboard");
  });

  test("không lộ dữ liệu nhân viên cho ADMIN khi employees API bị từ chối", async ({ page }) => {
    await loginAs(page, "ADMIN");

    await page.route("**/api/departments/orgtree**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: "org-bu6",
            name: "BU6",
            dept: true,
            parentId: null,
            childCount: 0,
            employeeCount: 1,
          },
        ]),
      });
    });

    await page.route("**/api/assets/employees**", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("orgStructureId")).toBe("org-bu6");
      await route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "Forbidden" }),
      });
    });

    await page.goto("/workspaces");
    await page.getByRole("button", { name: "Xem 1 nhân viên của BU6" }).click();
    await expect(page.getByText("Không tải được nhân viên")).toBeVisible();
    await expect(page.getByText("a@coteccons.vn")).toHaveCount(0);
  });

  test("không gọi employees API khi mã phòng ban không hợp lệ", async ({ page }) => {
    await loginAs(page, "ADMIN");
    let employeesCalled = false;

    await page.route("**/api/departments/orgtree**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: "   ",
            name: "Phòng ban lỗi dữ liệu",
            dept: true,
            parentId: null,
            childCount: 0,
            employeeCount: 1,
          },
        ]),
      });
    });
    await page.route("**/api/assets/employees**", async (route) => {
      employeesCalled = true;
      await route.fulfill({ status: 500, body: "{}" });
    });

    await page.goto("/workspaces");
    await page.getByRole("button", { name: "Xem 1 nhân viên của Phòng ban lỗi dữ liệu" }).click();
    await expect(page.getByText("Mã phòng ban không hợp lệ.")).toBeVisible();
    expect(employeesCalled).toBe(false);
  });
});
