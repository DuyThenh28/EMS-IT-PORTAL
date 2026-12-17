import { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import CredentialsProvider from "next-auth/providers/credentials";
import type { Role } from "@/types";

const BE = process.env.BACKEND_URL || "http://localhost:3001";
const INT_SECRET = process.env.INTERNAL_API_SECRET || "";
if (!INT_SECRET && process.env.NODE_ENV === "production") {
  throw new Error("INTERNAL_API_SECRET must be set in production");
}

async function internalFetch(path: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(`${BE}/api/internal${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        "x-internal-secret": INT_SECRET,
        ...(init?.headers as Record<string, string>),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

const testProvider =
  process.env.ENABLE_TEST_AUTH === "true"
    ? [
        CredentialsProvider({
          id: "test-credentials",
          name: "Test Login",
          credentials: { email: { label: "Email", type: "text" } },
          async authorize(credentials) {
            if (!credentials?.email) return null;
            const email = credentials.email.normalize("NFKC").trim().toLowerCase();
            if (!email) return null;
            const res = await internalFetch("/users/by-email", {
              method: "POST",
              body: JSON.stringify({ email }),
            });
            if (!res.ok) return null;
            const user = await res.json();
            return { id: user.id, email: user.email, name: user.name, role: user.role as Role };
          },
        }),
      ]
    : [];

// Production credentials provider — email + password for non-SSO users
const credentialsProvider = CredentialsProvider({
  id: "credentials",
  name: "Mật khẩu",
  credentials: {
    email:    { label: "Email",    type: "email"    },
    password: { label: "Mật khẩu", type: "password" },
  },
  async authorize(credentials) {
    if (!credentials?.email || !credentials?.password) return null;
    const email    = credentials.email.normalize("NFKC").trim().toLowerCase();
    const password = credentials.password;
    if (!email || !password) return null;
    try {
      console.log(`[NextAuth debug] authorize attempt for email=${email}, BE=${BE}, hasIntSecret=${Boolean(INT_SECRET)}, intSecretLen=${INT_SECRET.length}`);
      const res = await internalFetch("/auth/credentials", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      console.log(`[NextAuth debug] internalFetch response status=${res.status} ${res.statusText}`);
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        console.error(`[NextAuth debug] backend returned error status=${res.status}: ${errText}`);
        return null;
      }
      const user = await res.json();
      console.log(`[NextAuth debug] login SUCCESS for user=${user.email}, role=${user.role}`);
      return { id: user.id, email: user.email, name: user.name, role: user.role as Role };
    } catch (err) {
      console.error(`[NextAuth debug] internalFetch threw error:`, err);
      return null;
    }
  },
});

const isHttps = Boolean(process.env.NEXTAUTH_URL?.startsWith("https://"));

export const authOptions: NextAuthOptions = {
  // Disable secure-cookie enforcement when running behind an HTTP→HTTPS proxy in dev.
  // Next.js receives HTTP from Nginx but browser connects over HTTPS — NextAuth's
  // automatic useSecureCookies=true (triggered by NEXTAUTH_URL starting with https://)
  // would otherwise reject all requests with 403.
  useSecureCookies: isHttps,
  // State + PKCE cookies need Secure+SameSite=None for cross-site OAuth redirect on HTTPS.
  cookies: {
    state: {
      name: "next-auth.state",
      options: { httpOnly: true, sameSite: isHttps ? ("none" as const) : ("lax" as const), path: "/", secure: isHttps },
    },
    pkceCodeVerifier: {
      name: "next-auth.pkce.code_verifier",
      options: { httpOnly: true, sameSite: isHttps ? ("none" as const) : ("lax" as const), path: "/", secure: isHttps },
    },
    nonce: {
      name: "next-auth.nonce",
      options: { httpOnly: true, sameSite: isHttps ? ("none" as const) : ("lax" as const), path: "/", secure: isHttps },
    },
  },
  providers: [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
    }),
    credentialsProvider,
    ...testProvider,
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!user.email) return false;
      if (account?.provider === "test-credentials") return true;
      if (account?.provider === "credentials") return true;
      try {
        const azureId = (profile as any)?.sub || account?.providerAccountId || user.id;
        if (!azureId || typeof azureId !== "string" || !azureId.trim()) return false;
        const res = await internalFetch("/users/upsert", {
          method: "POST",
          body: JSON.stringify({ azureId, email: user.email, name: user.name }),
        });
        if (!res.ok) return false;
        return true;
      } catch {
        return false;
      }
    },
    async jwt({ token, account, profile, user }) {
      if ((account?.provider === "test-credentials" || account?.provider === "credentials") && user) {
        token.role = (user as any).role as Role;
        token.dbId = user.id;
        return token;
      }
      if (account?.access_token) {
        token.accessToken = account.access_token;
      }
      if (account && profile) {
        const azureId = ((profile as any)?.sub || account.providerAccountId)?.normalize("NFKC").trim();
        if (!azureId) return token;
        try {
          const res = await internalFetch(`/users/by-azure/${encodeURIComponent(azureId)}`);
          if (res.ok) {
            const dbUser = await res.json();
            token.role = dbUser.role as Role;
            token.dbId = dbUser.id;
            token.departmentId = dbUser.departmentId ?? null;
          }
        } catch {}
      }
      // Re-sync role + departmentId from DB on every token refresh (monotonic guard prevents out-of-order overwrite)
      if (!account && token.dbId) {
        const fetchedAt = Date.now();
        try {
          const res = await internalFetch(`/users/by-id/${encodeURIComponent(String(token.dbId))}/role`);
          if (res.ok && fetchedAt > (token.syncedAt ?? 0)) {
            const data = await res.json();
            token.role = data.role as Role;
            token.departmentId = data.departmentId ?? null;
            token.extraRoles = data.extraRoles ?? "";
            token.syncedAt = fetchedAt;
          } else if (res.status === 404) {
            // User was deleted/reseeded -> clear dbId to force authentication failure
            delete (token as any).dbId;
          }
        } catch {}
      }
      return token;
    },
    async session({ session, token }) {
      if (token) {
        if (token.dbId) session.user.id = token.dbId as string;
        session.user.role = token.role as Role;
        session.user.extraRoles = (token.extraRoles as string | undefined ?? "").split(",").filter(Boolean);
        session.user.departmentId = (token.departmentId as string | null | undefined) ?? null;
        if (token.accessToken) {
          (session as any).accessToken = token.accessToken;
        }
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (!url || typeof url !== "string") return baseUrl;
      if (url.startsWith("/")) {
        return `${baseUrl.replace(/\/+$/, "")}${url}`;
      }
      try {
        const u = new URL(url, baseUrl);
        if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.origin === baseUrl) {
          return u.toString();
        }
      } catch {}
      return baseUrl;
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
};
