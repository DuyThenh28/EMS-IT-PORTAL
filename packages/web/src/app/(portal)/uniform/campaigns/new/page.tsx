"use client";
import { TopBar } from "@/components/layout/TopBar";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { CampaignForm } from "@/components/uniform/campaign/CampaignForm";

export default function NewCampaignPage() {
  return (
    <UniformAccessGuard need="HC" title="Tạo kế hoạch">
      <TopBar title="Tạo kế hoạch" />
      <CampaignForm />
    </UniformAccessGuard>
  );
}
