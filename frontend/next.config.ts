import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gera output standalone para Docker (menor imagem, sem node_modules no runtime)
  output: "standalone",

  // Proxy das chamadas /api/solar/* para o backend Python
  async rewrites() {
    return [
      {
        source: "/api/solar/:path*",
        destination: `${process.env.PYTHON_API_URL ?? "http://localhost:8000"}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
