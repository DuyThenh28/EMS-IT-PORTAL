import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { Request, Role } from "@/types";
import { RequestDetail } from "@/components/requests/RequestDetail";

let mockedRole: string = "ADMIN";

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        id: "user-1",
        email: "admin@example.com",
        name: "Admin",
        role: mockedRole as Role,
        departmentId: "dept-1",
      },
    },
  }),
}));

vi.mock("@/components/requests/AuditTimeline", () => ({
  AuditTimeline: () => <div data-testid="audit-timeline" />,
}));

vi.mock("@/components/requests/RequestMilestone", () => ({
  RequestMilestone: () => <div data-testid="request-milestone" />,
}));

vi.mock("@/components/requests/CommentThread", () => ({
  CommentThread: () => <div data-testid="comment-thread" />,
}));

const baseRequest: Request = {
  id: "req-1",
  title: "Test request",
  description: "Need support",
  category: "Application",
  priority: "MEDIUM",
  status: "OPEN",
  source: "INTERNAL",
  slaDeadline: null,
  slaBreached: false,
  slaRespondDeadline: null,
  slaRespondBreached: false,
  attachments: [],
  createdAt: "2026-07-15T00:00:00.000Z",
  updatedAt: "2026-07-15T00:00:00.000Z",
  completedAt: null,
  requesterId: "requester-1",
  requester: { id: "requester-1", name: "Requester", email: "requester@example.com" },
  publicRequesterEmail: null,
  publicRequesterName: null,
  requesterPhone: null,
  assigneePhone: null,
  assigneeId: null,
  assignee: null,
  departmentId: "dept-1",
  department: { id: "dept-1", slug: "dept-1", displayName: "Phòng ban 1" },
};

describe("RequestDetail assignment actions", () => {
  beforeEach(() => {
    mockedRole = "ADMIN";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === "string" ? input : input?.toString?.() || "";
      if (urlStr.includes("/comments")) {
        return new Response(JSON.stringify([]), { headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        data: [
          {
            id: "agent-1",
            name: "Agent One",
            email: "agent@example.com",
            role: "AGENT",
            departmentId: "dept-1",
            department: { id: "dept-1", displayName: "Phòng ban 1", slug: "dept-1" },
          },
        ],
      }), { headers: { "content-type": "application/json" } });
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows assign action for support staff on open requests", async () => {
    await act(async () => {
      render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <RequestDetail request={baseRequest} />
        </SWRConfig>
      );
    });

    expect(screen.getByRole("button", { name: "Phân công" })).toBeInTheDocument();
    await waitFor(
      () => expect(screen.getByRole("button", { name: "Phân công" })).toBeEnabled(),
      { timeout: 10000 }
    );
  }, 15000);

  it("shows manual approval action only while request is open", async () => {
    let rerenderFn: (ui: React.ReactNode) => void;
    await act(async () => {
      const result = render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <RequestDetail request={baseRequest} />
        </SWRConfig>
      );
      rerenderFn = result.rerender;
    });

    expect(screen.getByRole("button", { name: "Yêu cầu duyệt" })).toBeInTheDocument();

    await act(async () => {
      rerenderFn(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <RequestDetail request={{ ...baseRequest, status: "IN_PROGRESS" }} />
        </SWRConfig>
      );
    });

    expect(screen.queryByRole("button", { name: "Yêu cầu duyệt" })).not.toBeInTheDocument();
  }, 15000);

  it("shows assign action for department admins with normalized session role", async () => {
    mockedRole = " dept_admin ";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), {
      headers: { "content-type": "application/json" },
    })));

    await act(async () => {
      render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <RequestDetail request={baseRequest} />
        </SWRConfig>
      );
    });

    expect(screen.getByRole("button", { name: "Phân công" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Phân công" })).toBeDisabled();
    await waitFor(
      () => expect(screen.getByText("Không có người xử lý")).toBeInTheDocument(),
      { timeout: 10000 }
    );
  }, 15000);
});
