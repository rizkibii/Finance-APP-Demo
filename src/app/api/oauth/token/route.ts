import { and, eq, gt } from "drizzle-orm";
import { db, mcpOAuthTokens } from "@/db";
import {
  DEFAULT_CLIENT_ID,
  REFRESH_GRACE_MS,
  TOKEN_TTL_MS,
  corsPreflight,
  generateToken,
  jsonResponse,
  verifyPkceS256,
} from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const oauthError = (error: string, description: string, status = 400) =>
  jsonResponse({ error, error_description: description }, status);

async function readParams(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(json).filter(([, v]) => typeof v === "string"),
    ) as Record<string, string>;
  }
  const text = await request.text();
  return Object.fromEntries(new URLSearchParams(text));
}

function tokenResponse(accessToken: string, refreshToken: string) {
  return jsonResponse({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: Math.floor(TOKEN_TTL_MS / 1000),
    refresh_token: refreshToken,
  });
}

export async function POST(request: Request) {
  const params = await readParams(request);
  const grantType = params.grant_type;

  // --------------------------------------------------- authorization_code
  if (grantType === "authorization_code") {
    const { code, code_verifier, redirect_uri } = params;
    const clientId = params.client_id ?? DEFAULT_CLIENT_ID;
    if (!code || !code_verifier || !redirect_uri) {
      return oauthError("invalid_request", "code, code_verifier, dan redirect_uri wajib diisi");
    }

    const [row] = await db
      .select()
      .from(mcpOAuthTokens)
      .where(and(eq(mcpOAuthTokens.code, code), gt(mcpOAuthTokens.expiresAt, new Date())))
      .limit(1);

    if (!row || !row.codeChallenge) {
      return oauthError("invalid_grant", "Authorization code tidak valid atau kedaluwarsa");
    }
    if (row.redirectUri !== redirect_uri) {
      return oauthError("invalid_grant", "redirect_uri tidak sama dengan saat authorize");
    }
    if (row.clientId && row.clientId !== clientId) {
      return oauthError("invalid_grant", "client_id tidak cocok");
    }
    if (row.codeChallengeMethod !== "S256" || !verifyPkceS256(code_verifier, row.codeChallenge)) {
      return oauthError("invalid_grant", "PKCE code_verifier tidak valid");
    }

    const accessToken = generateToken();
    const refreshToken = generateToken();

    // Atomic: code hanya bisa dipakai sekali.
    const updated = await db
      .update(mcpOAuthTokens)
      .set({
        code: null,
        codeChallenge: null,
        accessToken,
        refreshToken,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      })
      .where(and(eq(mcpOAuthTokens.id, row.id), eq(mcpOAuthTokens.code, code)))
      .returning({ id: mcpOAuthTokens.id });

    if (updated.length === 0) {
      return oauthError("invalid_grant", "Authorization code sudah dipakai");
    }
    return tokenResponse(accessToken, refreshToken);
  }

  // ----------------------------------------------------------- refresh_token
  if (grantType === "refresh_token") {
    const { refresh_token } = params;
    if (!refresh_token) return oauthError("invalid_request", "refresh_token wajib diisi");

    const [row] = await db
      .select()
      .from(mcpOAuthTokens)
      .where(eq(mcpOAuthTokens.refreshToken, refresh_token))
      .limit(1);

    if (
      !row ||
      !row.expiresAt ||
      row.expiresAt.getTime() + REFRESH_GRACE_MS < Date.now()
    ) {
      return oauthError("invalid_grant", "refresh_token tidak valid atau kedaluwarsa");
    }

    const accessToken = generateToken();
    const refreshToken = generateToken();
    const updated = await db
      .update(mcpOAuthTokens)
      .set({
        accessToken,
        refreshToken,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      })
      .where(
        and(eq(mcpOAuthTokens.id, row.id), eq(mcpOAuthTokens.refreshToken, refresh_token)),
      )
      .returning({ id: mcpOAuthTokens.id });

    if (updated.length === 0) {
      return oauthError("invalid_grant", "refresh_token sudah dipakai");
    }
    return tokenResponse(accessToken, refreshToken);
  }

  return oauthError("unsupported_grant_type", "grant_type harus authorization_code atau refresh_token");
}

export async function OPTIONS() {
  return corsPreflight();
}
