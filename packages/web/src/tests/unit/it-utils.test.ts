import { describe, it, expect } from "vitest";
import {
  getUniqueAssignees,
  calcRequestStepsAndAssignees,
  formatSlaShort,
  getCurrentAssignee
} from "@/app/(portal)/it/it-utils";
import type { Request } from "@/types";

describe("getUniqueAssignees", () => {
  it("should return main assignee when no steps are present", () => {
    const req: Partial<Request> = {
      assignee: { id: "user-1", name: "User One", email: "user1@example.com" },
      steps: []
    };
    const result = getUniqueAssignees(req as Request);
    expect(result).toEqual([{ id: "user-1", name: "User One", email: "user1@example.com" }]);
  });

  it("should collect unique assignees from steps and main assignee", () => {
    const req: Partial<Request> = {
      assignee: { id: "user-1", name: "User One", email: "user1@example.com" },
      steps: [
        {
          id: "step-1",
          order: 1,
          title: "Step 1",
          status: "DONE",
          assigneeId: "user-2",
          assignee: { id: "user-2", name: "User Two", email: "user2@example.com" }
        },
        {
          id: "step-2",
          order: 2,
          title: "Step 2",
          status: "ACTIVE",
          assigneeId: "user-1",
          assignee: { id: "user-1", name: "User One", email: "user1@example.com" }
        },
        {
          id: "step-3",
          order: 3,
          title: "Step 3",
          status: "PENDING",
          assigneeId: "user-2",
          assignee: { id: "user-2", name: "User Two", email: "user2@example.com" }
        }
      ]
    };
    const result = getUniqueAssignees(req as Request);
    expect(result).toEqual([
      { id: "user-2", name: "User Two", email: "user2@example.com" },
      { id: "user-1", name: "User One", email: "user1@example.com" }
    ]);
  });
});

describe("getCurrentAssignee", () => {
  it("should return the main request assignee when there are no steps", () => {
    const req: Partial<Request> = {
      assignee: { id: "user-1", name: "User One", email: "user1@example.com" },
      steps: []
    };
    const result = getCurrentAssignee(req as Request);
    expect(result).toEqual({ id: "user-1", name: "User One", email: "user1@example.com" });
  });

  it("should return the active step assignee when an active step has an assignee", () => {
    const req: Partial<Request> = {
      assignee: { id: "user-1", name: "User One", email: "user1@example.com" },
      steps: [
        {
          id: "step-1",
          order: 1,
          title: "Step 1",
          status: "DONE",
          assigneeId: "user-2",
          assignee: { id: "user-2", name: "User Two", email: "user2@example.com" }
        },
        {
          id: "step-2",
          order: 2,
          title: "Step 2",
          status: "ACTIVE",
          assigneeId: "user-3",
          assignee: { id: "user-3", name: "User Three", email: "user3@example.com" }
        }
      ]
    };
    const result = getCurrentAssignee(req as Request);
    expect(result).toEqual({ id: "user-3", name: "User Three", email: "user3@example.com" });
  });

  it("should fall back to the main request assignee if the active step has no assignee", () => {
    const req: Partial<Request> = {
      assignee: { id: "user-1", name: "User One", email: "user1@example.com" },
      steps: [
        {
          id: "step-1",
          order: 1,
          title: "Step 1",
          status: "ACTIVE",
          assigneeId: null,
          assignee: null
        }
      ]
    };
    const result = getCurrentAssignee(req as Request);
    expect(result).toEqual({ id: "user-1", name: "User One", email: "user1@example.com" });
  });
});

describe("calcRequestStepsAndAssignees", () => {
  it("should calculate correct counts", () => {
    const req: Partial<Request> = {
      assigneeId: "user-1",
      steps: [
        {
          id: "step-1",
          order: 1,
          title: "Step 1",
          status: "DONE",
          assigneeId: "user-2",
          assignee: { id: "user-2", name: "User Two", email: "user2@example.com" }
        },
        {
          id: "step-2",
          order: 2,
          title: "Step 2",
          status: "ACTIVE",
          assigneeId: "user-1",
          assignee: { id: "user-1", name: "User One", email: "user1@example.com" }
        }
      ]
    };
    const result = calcRequestStepsAndAssignees(req as Request);
    expect(result).toEqual({
      stepCount: 2,
      assigneeCount: 2
    });
  });
});

describe("formatSlaShort", () => {
  it("returns 'Còn' prefix for positive remaining ms", () => {
    expect(formatSlaShort(45 * 60_000)).toBe("Còn 45m");
    expect(formatSlaShort(4 * 3_600_000)).toBe("Còn 4h 0m");
    expect(formatSlaShort(3 * 86_400_000)).toBe("Còn 3d 0h");
  });

  it("returns 'Vượt' prefix for negative remaining ms", () => {
    expect(formatSlaShort(-45 * 60_000)).toBe("Vượt 45m");
    expect(formatSlaShort(-4 * 3_600_000)).toBe("Vượt 4h 0m");
    expect(formatSlaShort(-3 * 86_400_000)).toBe("Vượt 3d 0h");
  });
});
