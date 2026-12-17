import { Suspense } from "react";
import { UniformCompanyProvider } from "@/hooks/useUniformCompany";
import { GuideDockProvider } from "@/components/uniform/guide/GuideDock";
import { MobileTableLabels } from "@/components/uniform/MobileTableLabels";

/**
 * Ngữ cảnh dùng chung cho mọi trang đồng phục: công ty (CTD / UNC) — hooks/useUniformCompany.tsx;
 * khung hướng dẫn từng bước — giữ nguyên khi chuyển trang (29/10/2026).
 */
export default function UniformLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <UniformCompanyProvider>
        <GuideDockProvider>{children}<MobileTableLabels /></GuideDockProvider>
      </UniformCompanyProvider>
    </Suspense>
  );
}
