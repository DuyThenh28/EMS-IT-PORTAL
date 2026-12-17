"use client";
import { useState } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import { RefreshCw, Users, Building2, MapPin, CheckCircle2, AlertCircle } from "lucide-react";

const fetcher = async (url: string) => {
  const r = await fetch(url, { credentials: "include" });
  const text = await r.text().catch(() => "");
  const json = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
  if (!r.ok) return Promise.reject(json ?? { error: text.slice(0, 200) || `HTTP ${r.status}` });
  return json ?? {};
};

interface SyncResult {
  upserted: number;
  skipped: number;
  failed: number;
  ignored: number;
  duplicates: number;
  totalReceived: number;
}

interface SyncCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  count: number | null;
  lastResult: SyncResult | null;
  syncing: boolean;
  onSync: () => void;
}

function SyncCard({ icon, title, description, count, lastResult, syncing, onSync }: SyncCardProps) {
  return (
    <div className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#10CFC9]/10 flex items-center justify-center text-[#10CFC9]">
            {icon}
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-main">{title}</h3>
            <p className="text-[12px] text-muted">{description}</p>
          </div>
        </div>
        {count !== null && (
          <span className="text-[13px] font-semibold text-muted bg-app px-3 py-1 rounded-full shrink-0">
            {count.toLocaleString("vi-VN")} bản ghi
          </span>
        )}
      </div>

      {lastResult && (
        <div className={cn(
          "flex items-start gap-2 px-3 py-2.5 rounded-lg text-[12px]",
          lastResult.failed > 0
            ? "bg-red-50 text-red-700"
            : lastResult.skipped > 0
            ? "bg-amber-50 text-amber-700"
            : "bg-emerald-50 text-emerald-700"
        )}>
          {lastResult.failed > 0
            ? <AlertCircle size={14} className="mt-0.5 flex-shrink-0" />
            : lastResult.skipped > 0
            ? <AlertCircle size={14} className="mt-0.5 flex-shrink-0" />
            : <CheckCircle2 size={14} className="mt-0.5 flex-shrink-0" />
          }
          <p>
            Nhận <strong>{lastResult.totalReceived}</strong> bản ghi —{" "}
            đồng bộ <strong>{lastResult.upserted}</strong>
            {lastResult.skipped > 0 && <>, bỏ qua <strong>{lastResult.skipped}</strong> (manual override)</>}
            {lastResult.failed > 0 && <>, lỗi <strong>{lastResult.failed}</strong></>}
            {lastResult.duplicates > 0 && <>, trùng <strong>{lastResult.duplicates}</strong></>}
            {lastResult.ignored > 0 && <>, thiếu ID <strong>{lastResult.ignored}</strong></>}
          </p>
        </div>
      )}

      <div className="flex justify-end">
        <Button variant="secondary" size="sm" onClick={onSync} loading={syncing}>
          <RefreshCw size={12} className={cn("mr-1.5", syncing && "animate-spin")} />
          Đồng bộ ngay
        </Button>
      </div>
    </div>
  );
}

export default function SyncPage() {
  const { toast } = useToast();

  const { data: employeesData, isLoading: loadingEmp, error: empError } = useSWR<{ data: unknown[]; total: number }>(
    "/api/assets/employees?limit=1",
    fetcher
  );
  const { data: orgsData, isLoading: loadingOrg, error: orgError } = useSWR<{ data: unknown[]; total: number }>(
    "/api/assets/orgs",
    fetcher
  );

  const empCount = employeesData?.total ?? null;
  const orgCount = orgsData
    ? (() => {
        const d = (orgsData as any).departments;
        const deptCount = Array.isArray(d) ? d.length : 0;
        const sites = (orgsData as any).sitesByRegion;
        const siteCount = sites && typeof sites === "object"
          ? Object.values(sites as Record<string, unknown>).reduce(
              (s: number, v) => s + (Array.isArray(v) ? v.length : 0), 0)
          : 0;
        return deptCount + siteCount;
      })()
    : null;

  const [syncingEmp, setSyncingEmp] = useState(false);
  const [syncingOrg, setSyncingOrg] = useState(false);
  const [syncingLoc, setSyncingLoc] = useState(false);
  const [empResult, setEmpResult] = useState<SyncResult | null>(null);
  const [orgResult, setOrgResult] = useState<SyncResult | null>(null);
  const [locResult, setLocResult] = useState<SyncResult | null>(null);

  async function syncEndpoint(
    endpoint: string,
    setSyncing: (v: boolean) => void,
    setResult: (r: SyncResult) => void,
    label: string
  ) {
    setSyncing(true);
    try {
      const res = await fetch(endpoint, { method: "POST", credentials: "include" });
      const text = await res.text().catch(() => "");
      const raw = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
      const body: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
      const errMsg = (typeof body.error === "string" && body.error.trim())
        || (typeof body.message === "string" && body.message.trim())
        || text.slice(0, 200)
        || `HTTP ${res.status}`;
      if (!res.ok) throw new Error(errMsg);
      const n = (v: unknown) => { const num = Number(v); return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : 0; };
      const upserted  = n(body.synced ?? body.upserted);
      const skipped   = n(body.skipped);
      const failed    = n(body.failed);
      const ignored   = n(body.ignored);
      const duplicates = n(body.duplicates);
      const trRaw = Number(body.totalReceived);
      const totalReceived = Number.isFinite(trRaw) && trRaw >= 0
        ? Math.trunc(trRaw)
        : upserted + skipped + failed + ignored + duplicates;
      setResult({ upserted, skipped, failed, ignored, duplicates, totalReceived });
      toast(`${label}: đồng bộ ${upserted} bản ghi.`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi đồng bộ", "error");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Đồng bộ dữ liệu PA" />

      <div className="flex-1 overflow-auto p-5">
        <p className="text-[13px] text-muted mb-5">
          Đồng bộ dữ liệu nhân viên và cơ cấu tổ chức từ <strong>Power Automate</strong>.
          Dữ liệu đã được đánh dấu <em>manual override</em> sẽ không bị ghi đè.
        </p>

        {(empError || orgError) && (
          <div className="flex items-center gap-2 mb-4 px-3 py-2.5 rounded-lg bg-red-50 text-red-700 text-[12px]">
            <AlertCircle size={14} className="flex-shrink-0" />
            <span>
              Không tải được dữ liệu hiện tại
              {empError && " (nhân viên)"}
              {orgError && " (tổ chức)"}
              . Số bản ghi có thể không chính xác.
            </span>
          </div>
        )}
        {(loadingEmp || loadingOrg) ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
            <SyncCard
              icon={<Users size={20} />}
              title="Nhân viên"
              description="Đồng bộ danh sách nhân viên từ PA"
              count={empCount}
              lastResult={empResult}
              syncing={syncingEmp}
              onSync={() => syncEndpoint("/api/assets/sync/employees", setSyncingEmp, setEmpResult, "Nhân viên")}
            />
            <SyncCard
              icon={<Building2 size={20} />}
              title="Cơ cấu tổ chức"
              description="Đồng bộ phòng ban & công trường từ PA"
              count={orgCount}
              lastResult={orgResult}
              syncing={syncingOrg}
              onSync={() => syncEndpoint("/api/assets/sync/orgs", setSyncingOrg, setOrgResult, "Cơ cấu tổ chức")}
            />
            <SyncCard
              icon={<MapPin size={20} />}
              title="Đơn vị từ tổ chức"
              description="Tạo / cập nhật Đơn vị từ dữ liệu đã đồng bộ"
              count={null}
              lastResult={locResult}
              syncing={syncingLoc}
              onSync={() => syncEndpoint("/api/assets/sync/locations", setSyncingLoc, setLocResult, "Đơn vị")}
            />
          </div>
        )}
      </div>
    </div>
  );
}
