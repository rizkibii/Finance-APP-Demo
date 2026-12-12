import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { SESSION_COOKIE, verifySessionValue } from "@/lib/session";
import { ConsentForm } from "./consent-form";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;

  // Belum login → ke /login, lalu kembali ke halaman ini.
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const value = first(v);
    if (value !== undefined) query.set(k, value);
  }
  const selfPath = `/oauth/authorize?${query.toString()}`;

  const cookieStore = await cookies();
  const userId = verifySessionValue(cookieStore.get(SESSION_COOKIE)?.value);
  const user = userId
    ? await db.query.users.findFirst({ where: eq(users.id, userId) })
    : undefined;
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(selfPath)}`);

  const redirectUri = first(sp.redirect_uri);
  const codeChallenge = first(sp.code_challenge);
  const method = first(sp.code_challenge_method) ?? "S256";
  const responseType = first(sp.response_type) ?? "code";

  let error: string | null = null;
  let redirectHost = "";
  try {
    redirectHost = new URL(redirectUri ?? "").host || redirectUri || "";
  } catch {
    error = "redirect_uri tidak valid.";
  }
  if (!error && responseType !== "code") error = "response_type harus 'code'.";
  if (!error && !codeChallenge) error = "code_challenge (PKCE) wajib ada.";
  if (!error && method !== "S256") error = "Hanya code_challenge_method S256 yang didukung.";

  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 md:p-8 shadow-sm space-y-6">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold text-on-surface">Izinkan akses AI</h1>
          <p className="text-sm text-on-surface-variant">
            Aplikasi AI ingin mengakses <strong>Finance Reporting</strong> atas nama{" "}
            <strong>{user.name ?? user.email}</strong> ({user.role}).
          </p>
        </header>

        {error ? (
          <p id="authorize-error" className="text-sm text-red-600">{error}</p>
        ) : (
          <>
            <ul className="text-sm text-on-surface-variant list-disc pl-5 space-y-1">
              <li>Melihat daftar laporan keuangan</li>
              <li>Melihat ringkasan pendapatan, pengeluaran, laba/rugi</li>
              <li>Membuat laporan keuangan baru</li>
            </ul>
            <p className="text-xs text-on-surface-variant">
              Setelah disetujui Anda akan diarahkan kembali ke <strong>{redirectHost}</strong>.
            </p>
            <ConsentForm
              clientId={first(sp.client_id) ?? "mcp-default-client"}
              redirectUri={redirectUri!}
              state={first(sp.state)}
              codeChallenge={codeChallenge!}
              codeChallengeMethod="S256"
            />
          </>
        )}
      </div>
    </main>
  );
}
