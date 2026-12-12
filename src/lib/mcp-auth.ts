import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db, mcpOAuthTokens, users, type Role } from "@/db";

export const DEFAULT_CLIENT_ID = "mcp-default-client";
export const CODE_TTL_MS = 10 * 60 * 1000; // 10 menit
export const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
/** Refresh token masih boleh dipakai sampai 30 hari setelah access token kedaluwarsa. */
export const REFRESH_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Base URL & CORS
// ---------------------------------------------------------------------------
export function getBaseUrl(request?: Request): string {
  const fromEnv = process.env.NEXT_PUBLIC_APP_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  if (request) {
    const proto = request.headers.get("x-forwarded-proto") ?? "http";
    const host =
      request.headers.get("x-forwarded-host") ??
      request.headers.get("host") ??
      new URL(request.url).host;
    return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
  }
  return "http://localhost:3000";
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Link",
};

export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

// ---------------------------------------------------------------------------
// Token generation & PKCE
// ---------------------------------------------------------------------------
export const generateCode = () => randomBytes(24).toString("hex");
export const generateToken = () => randomBytes(32).toString("hex");

/** Verifikasi PKCE S256: BASE64URL(SHA256(verifier)) === challenge */
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  const computed = createHash("sha256").update(verifier).digest("base64url");
  return computed === challenge;
}

// ---------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------
export interface AuthContext {
  userId: string;
  role: Role;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Cari access token yang valid (belum expired). Return konteks user atau null. */
export async function resolveAuth(request: Request): Promise<AuthContext | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const [row] = await db
    .select({ userId: mcpOAuthTokens.userId, role: users.role })
    .from(mcpOAuthTokens)
    .innerJoin(users, eq(users.id, mcpOAuthTokens.userId))
    .where(
      and(
        eq(mcpOAuthTokens.accessToken, token),
        gt(mcpOAuthTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return row ?? null;
}

export async function resolveUserId(request: Request): Promise<string | null> {
  return (await resolveAuth(request))?.userId ?? null;
}
