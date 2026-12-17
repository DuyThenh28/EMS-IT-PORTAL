import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import http from "http";
import { URL } from "url";

const ENV_PATH = path.resolve(__dirname, "../.env");
dotenv.config({ path: ENV_PATH });

async function init() {
  const tenantId     = process.env.GRAPH_TENANT_ID;
  const clientId     = process.env.GRAPH_CLIENT_ID;
  const clientSecret = process.env.GRAPH_CLIENT_SECRET;

  if (!tenantId || !clientId || !clientSecret) {
    throw new Error(
      "Thiếu GRAPH_TENANT_ID, GRAPH_CLIENT_ID, hoặc GRAPH_CLIENT_SECRET trong .env\n" +
      `  .env đang đọc từ: ${ENV_PATH}`
    );
  }

  const redirectUri = "http://localhost:3005/callback";

  // Scope: Calendars.ReadWrite để tạo event + Teams meeting
  //        OnlineMeetings.ReadWrite để tạo link Teams
  //        offline_access để nhận refresh_token
  const scope = [
    "https://graph.microsoft.com/Calendars.ReadWrite",
    "https://graph.microsoft.com/OnlineMeetings.ReadWrite",
    "https://graph.microsoft.com/Mail.Send",
    "offline_access",
  ].join(" ");

  const authUrl =
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize` +
    `?client_id=${clientId}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_mode=query` +
    `&scope=${encodeURIComponent(scope)}`;

  console.log(`\n${"=".repeat(70)}`);
  console.log(`Hãy mở link sau trên trình duyệt để đăng nhập:\n`);
  console.log(authUrl);
  console.log(`${"=".repeat(70)}\n`);
  console.log("Đang chờ phản hồi từ trình duyệt...");

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "", "http://localhost:3005");
      if (url.pathname === "/callback") {
        const code = url.searchParams.get("code");
        if (code) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end("<h1>✅ Đăng nhập thành công! Hãy quay lại terminal.</h1>");

          const body = new URLSearchParams({
            client_id:     clientId,
            client_secret: clientSecret,
            grant_type:    "authorization_code",
            code,
            redirect_uri:  redirectUri,
          });

          const tokenRes = await fetch(
            `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
            { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }
          );

          const tokenData = await tokenRes.json() as any;

          if (tokenRes.ok && tokenData.refresh_token) {
            console.log("\n✅ Lấy Refresh Token thành công!");
            console.log(`\nGRAP_REFRESH_TOKEN (scope: Calendars.ReadWrite + OnlineMeetings.ReadWrite)\n`);

            // ── Tự động ghi vào .env ──────────────────────────────────────
            let envContent = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";

            if (envContent.includes("GRAPH_REFRESH_TOKEN=") || envContent.includes("GRAPH_REFRESH_TOKEN=\"")) {
              // Cập nhật dòng cũ
              envContent = envContent.replace(
                /^GRAPH_REFRESH_TOKEN=.*$/m,
                `GRAPH_REFRESH_TOKEN="${tokenData.refresh_token}"`
              );
              console.log(`📝 Đã cập nhật GRAPH_REFRESH_TOKEN trong ${ENV_PATH}`);
            } else {
              // Thêm vào cuối file
              envContent += `\nGRAPH_REFRESH_TOKEN="${tokenData.refresh_token}"\n`;
              console.log(`📝 Đã thêm GRAPH_REFRESH_TOKEN vào ${ENV_PATH}`);
            }

            fs.writeFileSync(ENV_PATH, envContent, "utf8");
            console.log("\n✅ File .env đã được cập nhật tự động!");
            console.log("\n▶ Bây giờ chạy để kiểm tra:");
            console.log("  npx ts-node scripts/test-send-invite.ts\n");
          } else {
            console.error("\n❌ Lỗi khi lấy token:");
            console.error(JSON.stringify(tokenData, null, 2));
          }

          server.close();
          process.exit(0);
        } else {
          res.writeHead(400);
          res.end("Missing code");
        }
      }
    } catch (e) {
      console.error(e);
      res.writeHead(500);
      res.end("Internal error");
    }
  });

  server.listen(3005, () => {
    console.log("Local server đang chạy trên http://localhost:3005 ...");
  });
}

init().catch(console.error);
