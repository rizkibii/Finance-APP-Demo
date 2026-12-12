import { corsPreflight, getBaseUrl, jsonResponse } from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const base = getBaseUrl(request);
  return jsonResponse({
    resource: base,
    authorization_servers: [base],
    resource_name: "Finance Reporting MCP",
  });
}

export async function OPTIONS() {
  return corsPreflight();
}
