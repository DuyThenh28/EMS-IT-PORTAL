"use client";
/**
 * ẢNH CHỤP MÀN HÌNH THẬT trong hướng dẫn (Thy 18/11/2026) — P.HC cắt từ app, lưu ở public/uniform-guide.
 * Ảnh rộng (cả bảng) nên bấm vào là mở cỡ thật ở tab mới; trên điện thoại ảnh co theo bề ngang, không vuốt ngang.
 */
import { cn } from "@/lib/utils";
import type { GuideImg } from "@/components/uniform/guide-content";

export function GuideImage({ img, className }: { img: GuideImg; className?: string }) {
  return (
    <figure className={cn("overflow-hidden rounded-lg border border-border bg-white", className)}>
      <a href={img.src} target="_blank" rel="noreferrer" title="Bấm để xem ảnh cỡ thật" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.src} alt={img.alt} loading="lazy" className="block h-auto w-full" />
      </a>
      <figcaption className="border-t border-border bg-app px-3 py-1.5 text-xs text-muted">{img.alt}</figcaption>
    </figure>
  );
}
