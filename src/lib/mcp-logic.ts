import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createId } from "@paralleldrive/cuid2";
import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, financialReports, reportCategoryEnum } from "@/db";
import type { AuthContext } from "@/lib/mcp-auth";

export const SERVER_NAME = "finance-reporting";
export const SERVER_VERSION = "1.0.0";

/** Tool yang wajib login (Bearer token). */
export const PROTECTED_TOOLS = [
  "list_reports",
  "get_financial_summary",
  "create_report",
] as const;

export const PUBLIC_TOOLS = ["get_app_info"] as const;

export function isProtectedTool(name: unknown): boolean {
  return typeof name === "string" && (PROTECTED_TOOLS as readonly string[]).includes(name);
}

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const ok = (data: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

/** Rentang [start, end) untuk tahun (+ bulan opsional), dalam UTC. */
function periodRange(year: number, month?: number): { start: Date; end: Date } {
  if (month) {
    return {
      start: new Date(Date.UTC(year, month - 1, 1)),
      end: new Date(Date.UTC(year, month, 1)),
    };
  }
  return { start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year + 1, 0, 1)) };
}

/** USER hanya melihat miliknya; ADMIN melihat semua. */
function ownerCondition(auth: AuthContext): SQL | undefined {
  return auth.role === "ADMIN"
    ? undefined
    : eq(financialReports.userId, auth.userId);
}

const yearSchema = z.number().int().min(1970).max(2100);
const monthSchema = z.number().int().min(1).max(12);

/**
 * Membuat instance McpServer baru. `auth` null berarti request tanpa login —
 * tool protected tetap terdaftar (agar muncul di tools/list) tetapi pemanggilan
 * sudah dicegat lebih awal oleh Lazy Auth di route.
 */
export function createMcpServer(auth: AuthContext | null): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  const requireAuth = (): AuthContext => {
    if (!auth) throw new Error("Authentication required");
    return auth;
  };

  // ------------------------------------------------------------------ public
  server.registerTool(
    "get_app_info",
    {
      title: "Info Aplikasi Finance Reporting",
      description:
        "Gunakan saat user bertanya 'aplikasi ini bisa apa' atau ingin tahu fitur platform Finance Reporting dan tool yang tersedia. Tidak memerlukan login.",
      annotations: { readOnlyHint: true },
    },
    async () =>
      ok({
        name: "Finance Reporting",
        description:
          "Platform pelaporan keuangan: mencatat pendapatan (INCOME) dan pengeluaran (EXPENSE) beserta status, kategori, dan ringkasan laba/rugi.",
        roles: ["ADMIN", "USER"],
        categories: reportCategoryEnum.enumValues,
        tools: [
          { name: "get_app_info", auth: false, purpose: "Info platform dan daftar tool" },
          { name: "list_reports", auth: true, purpose: "Daftar laporan keuangan (filter tahun/bulan)" },
          { name: "get_financial_summary", auth: true, purpose: "Total pendapatan, pengeluaran, laba/rugi per periode" },
          { name: "create_report", auth: true, purpose: "Membuat laporan keuangan baru" },
        ],
        note: "Tool dengan auth=true membutuhkan login; AI host akan membuka halaman login otomatis.",
      }),
  );

  // --------------------------------------------------------------- protected
  server.registerTool(
    "list_reports",
    {
      title: "Daftar Laporan Keuangan",
      description:
        "Gunakan saat user ingin melihat daftar laporan keuangan (pendapatan/pengeluaran), opsional difilter tahun dan bulan. User biasa hanya melihat laporan miliknya; ADMIN melihat semua. Hanya membaca data.",
      inputSchema: {
        year: yearSchema.optional().describe("Tahun, mis. 2026"),
        month: monthSchema.optional().describe("Bulan 1-12 (butuh year)"),
        limit: z.number().int().min(1).max(100).default(20).describe("Jumlah maksimum hasil"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ year, month, limit }) => {
      const a = requireAuth();
      if (month && !year) return fail("Parameter 'month' membutuhkan 'year'.");

      const conditions: (SQL | undefined)[] = [ownerCondition(a)];
      if (year) {
        const { start, end } = periodRange(year, month);
        conditions.push(gte(financialReports.date, start), lt(financialReports.date, end));
      }

      const rows = await db
        .select()
        .from(financialReports)
        .where(and(...conditions))
        .orderBy(desc(financialReports.date))
        .limit(limit ?? 20);

      return ok({ count: rows.length, reports: rows });
    },
  );

  server.registerTool(
    "get_financial_summary",
    {
      title: "Ringkasan Keuangan",
      description:
        "Gunakan saat user menanyakan total pendapatan, total pengeluaran, atau laba/rugi untuk satu periode (tahun, atau tahun+bulan). User biasa hanya menghitung data miliknya; ADMIN semua data. Hanya membaca data.",
      inputSchema: {
        year: yearSchema.describe("Tahun, mis. 2026"),
        month: monthSchema.optional().describe("Bulan 1-12; kosongkan untuk setahun penuh"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ year, month }) => {
      const a = requireAuth();
      const { start, end } = periodRange(year, month);

      const rows = await db
        .select({
          type: financialReports.type,
          total: sql<number>`coalesce(sum(${financialReports.amount}), 0)`.mapWith(Number),
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(financialReports)
        .where(
          and(
            ownerCondition(a),
            gte(financialReports.date, start),
            lt(financialReports.date, end),
          ),
        )
        .groupBy(financialReports.type);

      const income = rows.find((r) => r.type === "INCOME");
      const expense = rows.find((r) => r.type === "EXPENSE");
      const totalIncome = income?.total ?? 0;
      const totalExpense = expense?.total ?? 0;
      const net = totalIncome - totalExpense;

      return ok({
        period: month ? `${year}-${String(month).padStart(2, "0")}` : String(year),
        totalIncome,
        totalExpense,
        netProfitLoss: net,
        position: net >= 0 ? "LABA" : "RUGI",
        incomeCount: income?.count ?? 0,
        expenseCount: expense?.count ?? 0,
      });
    },
  );

  server.registerTool(
    "create_report",
    {
      title: "Buat Laporan Keuangan",
      description:
        "Gunakan saat user ingin mencatat/membuat laporan keuangan baru (pendapatan atau pengeluaran). Laporan dibuat atas nama user yang login. Mengubah data (menambah satu baris), tidak menghapus apa pun.",
      inputSchema: {
        title: z.string().trim().min(1).max(200).describe("Judul laporan"),
        type: z.enum(["INCOME", "EXPENSE"]).describe("INCOME = pendapatan, EXPENSE = pengeluaran"),
        amount: z.number().positive().describe("Nominal (angka positif)"),
        date: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Format tanggal tidak valid").describe("Tanggal ISO, mis. 2026-12-01"),
        description: z.string().max(2000).optional().describe("Deskripsi singkat"),
        category: z.enum(reportCategoryEnum.enumValues).optional().describe("Kategori laporan"),
        status: z.enum(["DRAFT", "SUBMITTED"]).default("DRAFT").describe("Status awal"),
        notes: z.string().max(2000).optional().describe("Catatan tambahan"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (input) => {
      const a = requireAuth();
      const [created] = await db
        .insert(financialReports)
        .values({
          id: createId(),
          title: input.title,
          type: input.type,
          amount: input.amount,
          date: new Date(input.date),
          description: input.description,
          category: input.category ?? null,
          status: input.status ?? "DRAFT",
          notes: input.notes,
          userId: a.userId,
        })
        .returning();
      return ok({ message: "Laporan berhasil dibuat", report: created });
    },
  );

  return server;
}
