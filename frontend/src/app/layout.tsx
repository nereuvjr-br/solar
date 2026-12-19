// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Acesso } from "@/components/Acesso";

export const metadata: Metadata = {
  title:       "Deye Bridge",
  description: "Sistema de Monitoramento Solar — Deye SUN-10K-G02P1-EU-AM2",
  appleWebApp: { capable: true, title: "Deye Bridge", statusBarStyle: "black" },
};

export const viewport: Viewport = { themeColor: "#111827" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="flex min-h-screen bg-gray-950">
        <Acesso>{children}</Acesso>
      </body>
    </html>
  );
}
