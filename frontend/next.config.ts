import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gera output standalone para Docker (menor imagem, sem node_modules no runtime)
  output: "standalone",

  poweredByHeader: false,

  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    }, {
      // O navegador passa a usar só https neste endereço
      source: "/:path*",
      has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
      headers: [{ key: "Strict-Transport-Security", value: "max-age=15552000" }],
    }];
  },

  // Quem chega pela Cloudflare sem criptografia vai para o https. Na rede local segue em http.
  async redirects() {
    return [{
      source: "/:path*",
      has: [
        { type: "header", key: "cf-ray" },
        { type: "header", key: "x-forwarded-proto", value: "http" },
        { type: "host", value: "(?<host>.+)" },
      ],
      destination: "https://:host/:path*",
      permanent: false,
    }];
  },

  // Proxy das chamadas /api/solar/* para o backend Python
  async rewrites() {
    return [
      {
        source: "/api/solar/:path*",
        destination: `${process.env.PYTHON_API_URL ?? "http://localhost:8000"}/v1/:path*`,
      },
      // Só a rota dos dashboards: a do coletor não fica acessível de fora
      {
        source: "/ws/dashboard",
        destination: `${process.env.WS_SERVER_URL ?? "http://localhost:8765"}/ws/dashboard`,
      },
    ];
  },
};

export default nextConfig;
