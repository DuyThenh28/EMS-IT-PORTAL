import { describe, it, expect, vi, beforeEach } from "vitest";
import { cn, formatDate, timeAgo, getInitials, getDurationParts, formatDurationVi, renderTextWithLinks } from "@/lib/utils";

describe("cn()", () => {
  it("joins classes", () => {
    expect(cn("a", "b")).toBe("a b");
  });

  it("filters falsy values", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
  });

  it("returns empty string when no valid classes", () => {
    expect(cn(false, null, undefined)).toBe("");
  });
});

describe("getInitials()", () => {
  it("returns last 2 word initials uppercase", () => {
    expect(getInitials("Nguyễn Văn Nam")).toBe("VN");
  });

  it("returns single initial for one-word name", () => {
    expect(getInitials("Admin")).toBe("A");
  });

  it("handles 2-word name", () => {
    expect(getInitials("Lê Nam")).toBe("LN");
  });
});

describe("formatDate()", () => {
  it("returns a non-empty string for a valid date", () => {
    const result = formatDate("2024-01-15T10:00:00Z");
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });

  it("accepts Date object", () => {
    const result = formatDate(new Date("2024-06-01T00:00:00Z"));
    expect(typeof result).toBe("string");
  });
});

describe("timeAgo()", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-01T12:00:00Z"));
  });

  it("returns 'Vừa xong' for less than 1 minute", () => {
    expect(timeAgo("2024-06-01T11:59:30Z")).toBe("Vừa xong");
  });

  it("returns minutes ago", () => {
    expect(timeAgo("2024-06-01T11:45:00Z")).toBe("15 phút trước");
  });

  it("returns hours ago", () => {
    expect(timeAgo("2024-06-01T09:00:00Z")).toBe("3 giờ trước");
  });

  it("returns days ago", () => {
    expect(timeAgo("2024-05-29T12:00:00Z")).toBe("3 ngày trước");
  });

  it("returns formatted date for older than 7 days", () => {
    const result = timeAgo("2024-05-01T12:00:00Z");
    expect(result).not.toContain("ngày trước");
    expect(result.length).toBeGreaterThan(0);
  });
});

describe("getDurationParts()", () => {
  it("breaks down milliseconds into days, hours, and minutes", () => {
    const ms = 2 * 86_400_000 + 3 * 3_600_000 + 45 * 60_000;
    expect(getDurationParts(ms)).toEqual({
      days: 2,
      hours: 51, // total hours
      minutes: 3105 // total minutes (51 * 60 + 45 = 3105)
    });
  });

  it("handles rounding modes correctly", () => {
    const ms = 44 * 60_000 + 30_000; // 44.5 minutes
    expect(getDurationParts(ms, "floor").minutes).toBe(44);
    expect(getDurationParts(ms, "ceil").minutes).toBe(45);
  });
});

describe("formatDurationVi()", () => {
  it("formats millisecond duration into Vietnamese strings", () => {
    expect(formatDurationVi(15 * 60_000)).toBe("15m");
    expect(formatDurationVi(3 * 3_600_000)).toBe("3h 0m");
    expect(formatDurationVi(2 * 86_400_000)).toBe("2d 0h");
  });
});

describe("renderTextWithLinks()", () => {
  it("returns null for empty text", () => {
    expect(renderTextWithLinks(null)).toBeNull();
    expect(renderTextWithLinks("")).toBeNull();
  });

  it("detects http and https URLs and returns React elements", () => {
    const res = renderTextWithLinks("Link here: https://example.com/test check it out");
    expect(Array.isArray(res)).toBe(true);
  });
});
