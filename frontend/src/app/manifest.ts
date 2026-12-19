// src/app/manifest.ts — Torna o painel instalável no celular e no computador
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Deye Bridge",
    short_name: "Deye Bridge",
    description: "Geração solar e contas de luz",
    lang: "pt-BR",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#030712",
    theme_color: "#111827",
    icons: [
      { src: "/icons/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icone-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icone-recorte-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
