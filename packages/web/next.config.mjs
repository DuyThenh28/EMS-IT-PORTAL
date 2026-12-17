import path from "path";

/** @type {import('next').NextConfig} */
const standaloneOutput = process.platform === "win32" ? {} : { output: "standalone" };

const nextConfig = {
  ...standaloneOutput,

  // CI job `test` đã chạy riêng `next lint` và `tsc --noEmit` trước khi sang job `build`,
  // nên bỏ qua bước lint/type-check lặp lại trong `next build` để rút ngắn thời gian build.
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },

  webpack(config) {
    if (process.platform === "win32") {
      // process.cwd() on Windows can return lowercase drive letter (e.g. c:\Users\...)
      // while fs.realpathSync / Next.js internals return uppercase (C:\Users\...).
      // This causes webpack to see the same module as two different identifiers, which
      // duplicates React/Next.js router context and triggers the
      // "invariant expected layout router to be mounted" error.
      // Fix: normalise config.context to uppercase drive letter so all relative module
      // resolutions use a consistent casing from the start.
      const cwd = process.cwd();
      if (/^[a-z]:/.test(cwd)) {
        config.context = cwd.replace(/^[a-z]:/, (m) => m.toUpperCase());
      }
    }
    return config;
  },

  async redirects() {
    return [
      {
        source: "/it/queue",
        destination: "/it",
        permanent: true,
      },
    ];
  },

  // Proxy /uploads/* to the API server so PDF/file embeds work same-origin
  async rewrites() {
    const backendUrl = process.env.BACKEND_URL || "http://localhost:3001";
    return [
      {
        source: "/uploads/:path*",
        destination: `${backendUrl}/uploads/:path*`,
      },
    ];
  },

  async headers() {
    const csp = (frameAncestors) => [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "object-src 'self'",  // allow <embed>/<object> for PDF viewer
      "frame-src 'self' blob:", // <iframe> PDF: file đã lưu (self) + file vừa chọn chưa lưu (blob:)
      `frame-ancestors ${frameAncestors}`,
    ].join("; ");
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "Content-Security-Policy", value: csp("'none'") },
        ],
      },
      {
        // File mẫu áo / bảng size chiến dịch đồng phục: hộp xem PDF trong trang cần nhúng iframe cùng site
        // (Thy 04/11 — thư ký không xem được). Chỉ nới cho đúng đường dẫn này; khai báo sau nên ghi đè mục trên.
        source: "/api/uniform/campaigns/:id/files/:fileId",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: csp("'self'") },
        ],
      },
      {
        // Tệp đính kèm chuyến công tác (Phiếu công tác nước ngoài, Vé PDF) qua endpoint có auth + phân quyền
        source: "/api/business-trips/:id/files",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: csp("'self'") },
        ],
      },
    ];
  },
};

export default nextConfig;
