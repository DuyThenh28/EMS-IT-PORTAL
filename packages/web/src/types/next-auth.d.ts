import { DefaultSession } from "next-auth";
import type { Role } from "./index";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      extraRoles: string[];
      departmentId: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: Role;
    extraRoles?: string[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: Role;
    extraRoles?: string;
    dbId: string;
    departmentId?: string | null;
    syncedAt?: number;
  }
}
