// Prova ao Android que o aplicativo é do dono deste domínio; sem isso ele abre com a barra de endereço
export const dynamic = "force-dynamic";

export function GET() {
  const app = process.env.ANDROID_APP_ID;
  const certificados = (process.env.ANDROID_CERT_SHA256 ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (!app || certificados.length === 0) return Response.json([]);
  return Response.json([{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: app, sha256_cert_fingerprints: certificados },
  }]);
}
