import { describe, expect, it } from "vitest";
import { safeAttachmentUrl } from "@/lib/attachment-url";

describe("attachment url policy", () => {
  it("allows internal upload URLs", () => {
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(safeAttachmentUrl("/uploads/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA?download=1")).toBe("/uploads/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA?download=1");
  });

  it("normalizes same-origin absolute upload URLs", () => {
    expect(safeAttachmentUrl("https://ems.example/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb#preview", "https://ems.example"))
      .toBe("/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb#preview");
    expect(safeAttachmentUrl("https://ems.example/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "https://ems.example:443"))
      .toBe("/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    expect(safeAttachmentUrl("https://ems.example/uploads/%61aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "https://ems.example"))
      .toBe("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(safeAttachmentUrl("/uploads/%61aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"))
      .toBe("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });

  it("allows configured trusted attachment origins", () => {
    const previous = process.env.NEXT_PUBLIC_ATTACHMENT_ORIGINS;
    process.env.NEXT_PUBLIC_ATTACHMENT_ORIGINS = "https://media.example:443";
    try {
      expect(safeAttachmentUrl("https://media.example/uploads/cccccccccccccccccccccccccccccccc", "https://app.example"))
        .toBe("https://media.example/uploads/cccccccccccccccccccccccccccccccc");
      expect(safeAttachmentUrl("https://evil.example/uploads/cccccccccccccccccccccccccccccccc", "https://app.example"))
        .toBeNull();
    } finally {
      process.env.NEXT_PUBLIC_ATTACHMENT_ORIGINS = previous;
    }
  });

  it("rejects unsafe or unexpected URLs", () => {
    expect(safeAttachmentUrl("javascript:alert(1)")).toBeNull();
    expect(safeAttachmentUrl("data:image/svg+xml,<svg onload=alert(1)>")).toBeNull();
    expect(safeAttachmentUrl("file:///etc/passwd")).toBeNull();
    expect(safeAttachmentUrl("https://evil.example/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "https://ems.example")).toBeNull();
    expect(safeAttachmentUrl("/uploads/not-hex")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-extra")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa%0a")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa%0d")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa%09")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa%2fextra")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?x=%0a")).toBeNull();
    expect(safeAttachmentUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#%09")).toBeNull();
  });
});
