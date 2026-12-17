import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export default async function DeptAdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  const role = (session?.user as any)?.role;
  if (role !== "DEPT_ADMIN" && role !== "ADMIN" && role !== "IT") redirect("/dashboard");
  return <>{children}</>;
}
