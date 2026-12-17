import type { Metadata } from "next";
import { Lexend_Deca, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { AutoRefresh } from "@/components/providers/AutoRefresh";
import { FloatingThemeToggle } from "@/components/ui/FloatingThemeToggle";
import "./globals.css";

const lexendDeca = Lexend_Deca({
  subsets: ["latin", "vietnamese"],
  variable: "--font-lexend-deca",
  weight: "variable",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  variable: "--font-jetbrains-mono",
  weight: "variable",
  display: "swap",
});

export const metadata: Metadata = {
  title: "EMS Portal — Coteccons",
  description: "Hệ thống quản lý dịch vụ doanh nghiệp nội bộ Coteccons",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "EMS Portal — Coteccons",
    description: "Enterprise Management System — Coteccons Group",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <Script src="/theme-init.js" strategy="beforeInteractive" />
      </head>
      <body className={`${lexendDeca.variable} ${jetbrainsMono.variable} ${lexendDeca.className} font-sans overflow-hidden h-screen`}>
        <ThemeProvider>
          <AutoRefresh />
          {children}
          <FloatingThemeToggle />
        </ThemeProvider>
      </body>
    </html>
  );
}
