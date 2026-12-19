// src/app/layout.tsx
import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title:       "Deye Bridge",
  description: "Sistema de Monitoramento Solar — Deye SUN-10K-G02P1-EU-AM2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="flex min-h-screen bg-gray-950">
        <Sidebar />
        <main className="flex-1 min-w-0 peer-[.menu]:pt-14 md:peer-[.menu]:pt-0 md:peer-[.menu]:pl-64">
          {children}
        </main>
      </body>
    </html>
  );
}
