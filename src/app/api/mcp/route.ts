import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer, isProtectedTool } from "@/lib/mcp-logic";
import {
  CORS_HEADERS,
  corsPreflight,
  getBaseUrl,
  resolveAuth,
  type AuthContext,
} from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_TEXT = "Finance Reporting MCP Server (Stateless) is active.";

function metadataUrl(baseUrl: string) {
  return `${baseUrl}/.well-known/oauth-protected-resource`;
}

/** Tambahkan header anti-buffering + CORS ke response dari transport. */
function withStreamHeaders(res: Response, baseUrl: string, extra: Record<string, string> = {}) {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-cache, no-transform");
  headers.set("X-Accel-Buffering", "no");
  for (const [k, v] of Object.entries({ ...CORS_HEADERS, ...extra })) headers.set(k, v);
  void baseUrl;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Lazy Auth: 401 + WWW-Authenticate + JSON-RPC error dengan login_url & oauth_metadata. */
function unauthorized(baseUrl: string, rpcId: unknown, toolName: string): Response {
  const body = {
    jsonrpc: "2.0",
    id: rpcId ?? null,
    error: {
      code: -32001,
      message: `Authentication required to use tool "${toolName}". Please login to continue.`,
      data: {
        login_url: `${baseUrl}/oauth/authorize`,
        oauth_metadata: {
          issuer: `${baseUrl}/`,
          authorization_endpoint: `${baseUrl}/oauth/authorize`,
          token_endpoint: `${baseUrl}/api/oauth/token`,
        },
      },
    },
  };
  return new Response(JSON.stringify(body), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "WWW-Authenticate": `Bearer realm="Finance Reporting", resource_metadata="${metadataUrl(baseUrl)}"`,
      ...CORS_HEADERS,
    },
  });
}

async function handleWithSdk(
  request: Request,
  baseUrl: string,
  auth: AuthContext | null,
  parsedBody?: unknown,
  extra: Record<string, string> = {},
) {
  // Stateless: server + transport baru untuk setiap request.
  const server = createMcpServer(auth);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  const res = await transport.handleRequest(request, { parsedBody });
  return withStreamHeaders(res, baseUrl, extra);
}

export async function GET(request: Request) {
  const baseUrl = getBaseUrl(request);
  const accept = request.headers.get("accept") ?? "";

  if (!accept.includes("text/event-stream")) {
    return new Response(STATUS_TEXT, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS_HEADERS },
    });
  }

  const auth = await resolveAuth(request);
  return handleWithSdk(request, baseUrl, auth, undefined, {
    Link: `<${metadataUrl(baseUrl)}>; rel="oauth-protected-resource"`,
  });
}

export async function POST(request: Request) {
  const baseUrl = getBaseUrl(request);

  let parsedBody: unknown;
  try {
    parsedBody = await request.clone().json();
  } catch {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }),
      { status: 400, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
    );
  }

  const auth = await resolveAuth(request);

  // Lazy Auth: hanya tools/call ke protected tool yang butuh token valid.
  if (!auth) {
    const messages = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
    for (const msg of messages) {
      const m = msg as { id?: unknown; method?: string; params?: { name?: unknown } };
      if (m?.method === "tools/call" && isProtectedTool(m.params?.name)) {
        return unauthorized(baseUrl, m.id, String(m.params?.name));
      }
    }
  }

  return handleWithSdk(request, baseUrl, auth, parsedBody);
}

export async function DELETE() {
  // Stateless: tidak ada sesi yang bisa dihentikan.
  return new Response(null, { status: 405, headers: { Allow: "GET, POST, OPTIONS", ...CORS_HEADERS } });
}

export async function OPTIONS() {
  return corsPreflight();
}
