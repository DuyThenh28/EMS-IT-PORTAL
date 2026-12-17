import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Button } from "@/components/ui/Button";

describe("Button", () => {
  it("renders children", () => {
    render(<Button>Gửi yêu cầu</Button>);
    expect(screen.getByText("Gửi yêu cầu")).toBeInTheDocument();
  });

  it("calls onClick when clicked", () => {
    const fn = vi.fn();
    render(<Button onClick={fn}>Click</Button>);
    fireEvent.click(screen.getByText("Click"));
    expect(fn).toHaveBeenCalledOnce();
  });

  it("is disabled when loading=true", () => {
    render(<Button loading>Đang tải</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("shows spinner when loading", () => {
    const { container } = render(<Button loading>Save</Button>);
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("is disabled when disabled=true", () => {
    render(<Button disabled>Bị khoá</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("does not call onClick when disabled", () => {
    const fn = vi.fn();
    render(<Button disabled onClick={fn}>Click</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(fn).not.toHaveBeenCalled();
  });

  it("applies danger variant class", () => {
    render(<Button variant="danger">Xoá</Button>);
    expect(screen.getByRole("button")).toHaveClass("bg-red-600");
  });
});
