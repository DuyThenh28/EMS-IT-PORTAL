import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env.dev") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { getAppOnlyToken } from "../src/services/graph.service";

async function main() {
  try {
    const token = await getAppOnlyToken();
    console.log("Token retrieved successfully. Length:", token.length);
    const parts = token.split(".");
    const payload = JSON.parse(Buffer.from(parts[1], "base64").toString("utf8"));
    console.log("Azure AD App Roles (Permissions):", payload.roles);
  } catch (err: any) {
    console.error("Lỗi:", err.message);
  }
}

main();

