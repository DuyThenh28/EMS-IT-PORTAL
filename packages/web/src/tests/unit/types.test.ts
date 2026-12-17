import { describe, it, expect } from "vitest";
import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  IT_PRIORITY_LABELS,
  STATUS_LABELS,
  PRIORITY_ORDER,
} from "@/types";

describe("CATEGORY_LABELS", () => {
  it("covers all categories", () => {
    const keys = ["Hardware", "WorkDay", "Application", "Connection", "Office Software", "User account & Group", "License", "Others"];
    keys.forEach((k) => expect(CATEGORY_LABELS).toHaveProperty(k));
  });

  it("has Vietnamese labels", () => {
    expect(CATEGORY_LABELS.Hardware).toBe("Phần cứng");
    expect(CATEGORY_LABELS.Application).toBe("Ứng dụng");
    expect(CATEGORY_LABELS.Connection).toBe("Mạng / Internet");
    expect(CATEGORY_LABELS["User account & Group"]).toBe("Tài khoản");
  });
});

describe("PRIORITY_LABELS", () => {
  it("covers all priorities", () => {
    const keys = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
    keys.forEach((k) => expect(PRIORITY_LABELS).toHaveProperty(k));
  });
});

describe("IT_PRIORITY_LABELS", () => {
  it("covers all priorities", () => {
    const keys = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
    keys.forEach((k) => expect(IT_PRIORITY_LABELS).toHaveProperty(k));
  });

  it("has expected IT priority labels", () => {
    expect(IT_PRIORITY_LABELS.LOW).toBe("Thấp");
    expect(IT_PRIORITY_LABELS.MEDIUM).toBe("Trung bình");
    expect(IT_PRIORITY_LABELS.HIGH).toBe("Cao");
    expect(IT_PRIORITY_LABELS.CRITICAL).toBe("Khẩn cấp");
  });
});

describe("STATUS_LABELS", () => {
  it("covers all statuses", () => {
    const keys = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED", "REJECTED", "CANCELLED"];
    keys.forEach((k) => expect(STATUS_LABELS).toHaveProperty(k));
  });
});

describe("PRIORITY_ORDER", () => {
  it("CRITICAL > HIGH > MEDIUM > LOW", () => {
    expect(PRIORITY_ORDER.CRITICAL).toBeGreaterThan(PRIORITY_ORDER.HIGH);
    expect(PRIORITY_ORDER.HIGH).toBeGreaterThan(PRIORITY_ORDER.MEDIUM);
    expect(PRIORITY_ORDER.MEDIUM).toBeGreaterThan(PRIORITY_ORDER.LOW);
  });
});
