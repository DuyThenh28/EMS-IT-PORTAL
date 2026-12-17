import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EmptyState } from "@/components/ui/EmptyState";

describe("EmptyState", () => {
  it("renders title", () => {
    render(<EmptyState title="Chưa có dữ liệu" />);
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();
  });

  it("renders description when provided", () => {
    render(<EmptyState title="Rỗng" description="Hãy tạo mục đầu tiên" />);
    expect(screen.getByText("Hãy tạo mục đầu tiên")).toBeInTheDocument();
  });

  it("does not render description when omitted", () => {
    render(<EmptyState title="Rỗng" />);
    expect(screen.queryByText("Hãy tạo mục đầu tiên")).not.toBeInTheDocument();
  });

  it("renders SVG icon", () => {
    const { container } = render(<EmptyState title="Rỗng" />);
    expect(container.querySelector("svg")).toBeInTheDocument();
  });
});
