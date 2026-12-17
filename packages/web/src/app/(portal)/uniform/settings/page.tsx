"use client";
/**
 * /uniform/settings — cửa vào "Thiết lập đồng phục" từ menu trái: chuyển tới tab
 * đầu tiên người xem có quyền (HC ⇒ Định mức; chỉ quản trị phân quyền ⇒ Phân quyền).
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/Spinner";
import { SETTINGS_TABS, useUniformSettingsAccess } from "@/components/uniform/SettingsTabs";

export default function UniformSettingsEntry() {
  const router = useRouter();
  const { hc, manage, admin, isLoading } = useUniformSettingsAccess();

  useEffect(() => {
    if (isLoading) return;
    const first = SETTINGS_TABS.find((t) => (t.need === "HC" ? hc : t.need === "ADMIN" ? admin : manage));
    router.replace(first?.href ?? "/uniform");
  }, [hc, manage, admin, isLoading, router]);

  return <div className="p-16 flex justify-center"><Spinner /></div>;
}
