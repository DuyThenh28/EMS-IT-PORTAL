import { Page } from "@playwright/test";

const ROLE_EMAILS = {
  IT: "it1@coteccons.vn",
  AGENT: "hr1@coteccons.vn",
  ADMIN: "admin@coteccons.vn",
};

const ROLE_HOME: Record<string, string> = {
  IT: "/it",
  AGENT: "/dashboard",
  ADMIN: "/admin/users",
};

export async function loginAs(page: Page, role: "IT" | "AGENT" | "ADMIN" = "IT") {
  await page.context().clearCookies();
  let csrfToken = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const csrfRes = await page.request.get("/api/auth/csrf");
      if (csrfRes.ok()) {
        const data = await csrfRes.json();
        csrfToken = data.csrfToken;
        if (csrfToken) break;
      }
    } catch {
      await page.waitForTimeout(1000);
    }
  }

  if (!csrfToken) {
    throw new Error("Không lấy được CSRF token sau nhiều lần thử");
  }

  const res = await page.request.post("/api/auth/callback/credentials", {
    form: {
      email: ROLE_EMAILS[role],
      password: "admin123456",
      csrfToken,
      callbackUrl: ROLE_HOME[role],
      redirect: "false",
      json: "true",
    },
  });

  const body = (await res.json().catch(() => ({}))) as { url?: string };
  if (!res.ok() || (body.url && body.url.includes("error="))) {
    throw new Error(`Đăng nhập thất bại cho role ${role}: ${JSON.stringify(body)}`);
  }

  await page.goto(ROLE_HOME[role]);
  await page.waitForURL((url) => url.pathname === ROLE_HOME[role], { timeout: 10000 });
}
