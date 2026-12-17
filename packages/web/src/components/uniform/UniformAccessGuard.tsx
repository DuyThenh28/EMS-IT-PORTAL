"use client";
/**
 * Gác quyền MỘT TRANG của module đồng phục theo vai trò trong module
 * (uniform_role_assignments — không phải User.role, nên sidebar lõi không lọc được).
 *
 *   need="HC"       Kho đồng phục — chỉ Hành chính
 *   need="REPORTS"  Báo cáo — Hành chính + Quản lý
 *
 * Nội dung trang chỉ được mount khi có quyền ⇒ không bắn request 403 vô ích.
 * API vẫn gác lần nữa; đây là để người dùng thấy câu giải thích thay vì trang lỗi.
 */
import { ShieldAlert } from "lucide-react";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { useUniformMe } from "@/hooks/useUniform";

const MESSAGES: Record<"HC" | "REPORTS" | "MANAGE" | "ADMIN", string> = {
  ADMIN: "Nhật ký thay đổi chỉ dành cho Quản trị viên (ADMIN/IT hoặc Admin module đồng phục).",
  HC: "Kho đồng phục chỉ dành cho Hành chính. Thư ký theo dõi yêu cầu của mình ở trang Yêu cầu đồng phục onboard.",
  REPORTS: "Báo cáo đồng phục dành cho Hành chính và Quản lý. Thư ký theo dõi yêu cầu của mình ở trang Yêu cầu đồng phục onboard.",
  MANAGE: "Trang phân quyền đồng phục chỉ dành cho Quản trị viên (ADMIN/IT) hoặc Hành chính (P.HC).",
};

export function UniformAccessGuard({
  need,
  title,
  children,
}: {
  need: "HC" | "REPORTS" | "MANAGE" | "ADMIN";
  title: string;
  children: React.ReactNode;
}) {
  const { data: session } = useSession();
  const { me, isLoading } = useUniformMe();
  if (isLoading) return <div className="p-16 flex justify-center"><Spinner /></div>;

  const role = String(session?.user?.role ?? "").trim().toUpperCase();
  const extraRoles: string[] = (session?.user as any)?.extraRoles ?? [];
  const isCoreAdminOrIt = role === "ADMIN" || role === "IT" || extraRoles.includes("ADMIN") || extraRoles.includes("IT");
  const isUniformAdminOrHc = Boolean(me?.canManageRoles || me?.isHc || me?.roles?.includes("ADMIN") || me?.roles?.includes("HC"));

  let allowed = false;
  if (need === "HC") {
    allowed = !!me?.isHc;
  } else if (need === "REPORTS") {
    allowed = !!me?.canViewReports;
  } else if (need === "MANAGE") {
    allowed = isCoreAdminOrIt || isUniformAdminOrHc;
  } else if (need === "ADMIN") {
    // Cùng quy tắc requireUniformAdmin ở API: ADMIN/IT hệ thống hoặc vai trò ADMIN của module.
    allowed = isCoreAdminOrIt || !!me?.roles?.includes("ADMIN");
  }

  if (allowed) return <>{children}</>;

  return (
    <>
      <TopBar title={title} />
      <div className="p-6">
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <ShieldAlert size={18} className="mt-0.5 shrink-0 text-amber-600" />
          <p>{MESSAGES[need]}</p>
        </div>
      </div>
    </>
  );
}
