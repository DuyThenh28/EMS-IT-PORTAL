"use client";
import { useMemo } from "react";
import { useSession } from "next-auth/react";
import { partOf, ROLE_GUIDES, type GuideImg, type GuidePart, type RoleGuide } from "@/components/uniform/guide-content";
import type { ShotId } from "@/components/uniform/guide/GuideShots";
import { useUniformMe } from "@/hooks/useUniform";

/**
 * Thư ký thấy phần Thư ký; HC, TP HC, quản trị thấy cả hai (mở sẵn phần HC).
 * Tuyển dụng KHÔNG có hướng dẫn (Thy 19/11/2026) ⇒ mảng rỗng.
 */
export function useVisibleGuides(): RoleGuide[] {
  const { data: session } = useSession();
  const { me } = useUniformMe();
  return useMemo(() => {
    const role = String(session?.user?.role ?? "").toUpperCase();
    const extraRoles: string[] = (session?.user as { extraRoles?: string[] } | undefined)?.extraRoles ?? [];
    const coreAdmin = ["ADMIN", "IT"].some((r) => r === role || extraRoles.includes(r));
    const byKey = (k: RoleGuide["key"]) => ROLE_GUIDES.find((g) => g.key === k)!;
    if (coreAdmin || me?.isHc || me?.isHcHead || me?.roles?.includes("ADMIN")) {
      return [byKey("hc"), byKey("secretary")];
    }
    if (me?.isRecruiter && !me?.isSecretary) return [];
    return [byKey("secretary")];
  }, [session, me]);
}

/** Mọi bước của một mục, gộp các khối "steps" theo thứ tự. */
export function stepsOf(guide: RoleGuide, sectionId: string): { text: string; shot?: ShotId; img?: GuideImg }[] {
  const section = guide.sections.find((s) => s.id === sectionId);
  if (!section) return [];
  return section.blocks.flatMap((b) => (b.kind === "steps" ? b.items.map((it) => (typeof it === "string" ? { text: it } : it)) : []));
}

/** Các mục của một phần (onboard / kế hoạch đồng phục khác — tách 19/11/2026). */
export function sectionsOf(guide: RoleGuide, part: GuidePart) {
  return guide.sections.filter((s) => partOf(s) === part);
}

/** Số thứ tự của mục trong phần của nó (1, 2, 3…) — bước nhỏ đánh "số mục.số bước" (1.1, 1.2 — Thy 19/11/2026). */
export function sectionNo(guide: RoleGuide, sectionId: string): number {
  const sec = guide.sections.find((s) => s.id === sectionId);
  if (!sec) return 1;
  return sectionsOf(guide, partOf(sec)).findIndex((s) => s.id === sectionId) + 1;
}

/**
 * Các mục đi liền nhau khi bấm "Xem chi tiết thực tế" (18/11/2026): mục `main` của phần đó nếu có đánh dấu,
 * không thì mọi mục có bước. Khung hướng dẫn bấm "Bước tiếp" ở bước cuối một mục ⇒ sang bước 1 của mục kế.
 */
export function flowTopics(guide: RoleGuide, part: GuidePart = "onboard") {
  const withSteps = sectionsOf(guide, part).filter((s) => stepsOf(guide, s.id).length > 0);
  const main = withSteps.filter((s) => s.main);
  return main.length > 0 ? main : withSteps;
}
