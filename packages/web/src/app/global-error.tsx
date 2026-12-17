"use client";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Global Error]", error);
  }, [error]);

  return (
    <html>
      <body style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", fontFamily: "sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <h2 style={{ color: "#16315E", marginBottom: 8 }}>Lỗi hệ thống</h2>
          <p style={{ color: "#64748B", marginBottom: 16 }}>Vui lòng tải lại trang.</p>
          <button
            onClick={reset}
            style={{ background: "#10CFC9", color: "#16315E", border: "none", padding: "8px 20px", borderRadius: 4, cursor: "pointer", fontWeight: 600 }}
          >
            Tải lại
          </button>
        </div>
      </body>
    </html>
  );
}
