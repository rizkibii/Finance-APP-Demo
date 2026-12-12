import { DEFAULT_CLIENT_ID, corsPreflight, jsonResponse } from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dynamic Client Registration — selalu mengembalikan client publik default. */
export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    // body opsional
  }
  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];

  return jsonResponse(
    {
      client_id: DEFAULT_CLIENT_ID,
      client_name: typeof body.client_name === "string" ? body.client_name : "MCP Client",
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201,
  );
}

export async function OPTIONS() {
  return corsPreflight();
}
