"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { CampaignForm } from "@/components/uniform/campaign/CampaignForm";
import { useCampaign } from "@/components/uniform/campaign/shared";

export default function EditCampaignPage() {
  const { id } = useParams<{ id: string }>();
  const { campaign, isLoading, mutate } = useCampaign(id);
  return (
    <UniformAccessGuard need="HC" title="Sửa kế hoạch">
      <TopBar title={campaign ? campaign.name : "Sửa kế hoạch"}>
        {campaign && campaign.status !== "DRAFT" && <Link href={`/uniform/campaigns/${id}`} className="text-sm text-turquoise-dark hover:underline">Về theo dõi đăng ký</Link>}
      </TopBar>
      {isLoading || !campaign ? <div className="flex justify-center py-16"><Spinner /></div> : <CampaignForm campaign={campaign} onSaved={() => mutate()} />}
    </UniformAccessGuard>
  );
}
