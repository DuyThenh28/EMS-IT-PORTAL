import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusBadge, PriorityBadge, CategoryBadge } from "@/components/ui/Badge";

describe("StatusBadge", () => {
  it("renders OPEN correctly", () => {
    render(<StatusBadge status="OPEN" />);
    expect(screen.getByText("Chờ xử lý")).toBeInTheDocument();
  });

  it("renders IN_PROGRESS with pulse dot", () => {
    const { container } = render(<StatusBadge status="IN_PROGRESS" />);
    expect(screen.getByText("Đang xử lý")).toBeInTheDocument();
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders RESOLVED correctly", () => {
    render(<StatusBadge status="RESOLVED" />);
    expect(screen.getByText("Đã hoàn thành")).toBeInTheDocument();
  });

  it("renders CLOSED correctly", () => {
    render(<StatusBadge status="CLOSED" />);
    expect(screen.getByText("Đã đóng")).toBeInTheDocument();
  });
});

describe("PriorityBadge", () => {
  it("renders CRITICAL", () => {
    render(<PriorityBadge priority="CRITICAL" />);
    expect(screen.getByText("Tập đoàn")).toBeInTheDocument();
  });

  it("renders LOW", () => {
    render(<PriorityBadge priority="LOW" />);
    expect(screen.getByText("Cá nhân")).toBeInTheDocument();
  });

  it("renders HIGH", () => {
    render(<PriorityBadge priority="HIGH" />);
    expect(screen.getByText("Công ty")).toBeInTheDocument();
  });
});

describe("CategoryBadge", () => {
  it("renders Hardware", () => {
    render(<CategoryBadge category="Hardware" />);
    expect(screen.getByText("Phần cứng")).toBeInTheDocument();
  });

  it("renders Connection", () => {
    render(<CategoryBadge category="Connection" />);
    expect(screen.getByText("Mạng / Internet")).toBeInTheDocument();
  });

  it("renders User account & Group", () => {
    render(<CategoryBadge category="User account & Group" />);
    expect(screen.getByText("Tài khoản")).toBeInTheDocument();
  });
});
