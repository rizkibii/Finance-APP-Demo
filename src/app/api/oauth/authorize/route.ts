import { cookies } from "next/headers";
import { and, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { db, mcpOAuthTokens, users } from "@/db";
import {
  CODE_TTL_MS,
  DEFAULT_CLIENT_ID,
  corsPreflight,
  generateCode,
  jsonResponse,
} from "@/lib/mcp-auth";
import { SESSION_COOKIE, verifySessionValue } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  client_id: z.string().default(DEFAULT_CLIENT_ID),
  redirect_uri: z.string().url(),
  state: z.string().optional(),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256"),
});

/** Membuat authorization code untuk user yang sedang login (session cookie). */
export async function POST(request: Request) {
  const cookieStore = await cookies();
  const userId = verifySessionValue(cookieStore.get(SESSION_COOKIE)?.value);
  if (!userId) {
    return jsonResponse({ error: "login_required", error_description: "Silakan login terlebih dahulu" }, 401);
  }

  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) {
    return jsonResponse({ error: "login_required", error_description: "User tidak ditemukan" }, 401);
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return jsonResponse({ error: "invalid_request", error_description: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  }
  const p = parsed.data;

  // Bersihkan code kedaluwarsa yang tidak pernah ditukar.
  await db
    .delete(mcpOAuthTokens)
    .where(and(lt(mcpOAuthTokens.expiresAt, new Date()), isNull(mcpOAuthTokens.accessToken)));

  const code = generateCode();
  await db.insert(mcpOAuthTokens).values({
    userId: user.id,
    code,
    codeChallenge: p.code_challenge,
    codeChallengeMethod: p.code_challenge_method,
    clientId: p.client_id,
    redirectUri: p.redirect_uri,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });

  const redirect = new URL(p.redirect_uri);
  redirect.searchParams.set("code", code);
  if (p.state) redirect.searchParams.set("state", p.state);

  return jsonResponse({ redirect_url: redirect.toString() });
}

export async function OPTIONS() {
  return corsPreflight();
}
