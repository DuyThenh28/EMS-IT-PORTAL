"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/Button";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Portal Error]", error);
  }, [error]);

  return (
    <div className="flex items-center justify-center h-full">
      <div className="text-center max-w-sm">
        <p className="text-4xl mb-4">⚠️</p>
        <h2 className="font-display text-lg font-semibold text-navy mb-2">Đã xảy ra lỗi</h2>
        <p className="text-sm text-muted mb-6">
          {process.env.NODE_ENV === "development" ? error.message : "Vui lòng thử lại hoặc liên hệ IT."}
        </p>
        <Button onClick={reset}>Thử lại</Button>
      </div>
    </div>
  );
}
