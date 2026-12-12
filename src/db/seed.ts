import "./load-env";
import bcrypt from "bcryptjs";
import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import { db, users, financialReports } from "./index";

async function main() {
  console.log("🌱 Seeding finance-app...");

  const email = "admin@kodingkeliling.com";
  const hashedPassword = await bcrypt.hash("Password123%", 10);

  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (existing) {
    await db
      .update(users)
      .set({
        password: hashedPassword,
        name: "Admin Koding Keliling",
        role: "ADMIN",
      })
      .where(eq(users.id, existing.id));
    console.log(`  ✓ Admin diperbarui: ${email}`);
  } else {
    await db.insert(users).values({
      id: createId(),
      email,
      name: "Admin Koding Keliling",
      password: hashedPassword,
      role: "ADMIN",
    });
    console.log(`  ✓ Admin dibuat: ${email}`);
  }

  console.log(
    "  ✓ Kategori: GAJI_TUNJANGAN, OPERASIONAL, MARKETING, INFRASTRUKTUR, PAJAK, INVESTASI, LAIN_LAIN",
  );
  const admin = await db.query.users.findFirst({
    where: eq(users.email, email),
  });
  if (admin) {
    const existingReport = await db.query.financialReports.findFirst({
      where: eq(financialReports.userId, admin.id),
    });
    if (!existingReport) {
      const now = new Date();
      const d = (monthsAgo: number, day: number) =>
        new Date(now.getFullYear(), now.getMonth() - monthsAgo, day);
      const row = (
        title: string,
        type: "INCOME" | "EXPENSE",
        amount: number,
        date: Date,
        status: "DRAFT" | "SUBMITTED" | "APPROVED",
        category: "GAJI_TUNJANGAN" | "MARKETING" | "INFRASTRUKTUR" | "PAJAK" | "LAIN_LAIN",
      ) => ({ id: createId(), title, type, amount, date, status, category, userId: admin.id });
      await db.insert(financialReports).values([
        row("Pendapatan Proyek Website", "INCOME", 25000000, d(0, 5), "APPROVED", "LAIN_LAIN"),
        row("Gaji Tim Developer", "EXPENSE", 12000000, d(0, 25), "APPROVED", "GAJI_TUNJANGAN"),
        row("Biaya Hosting & Domain", "EXPENSE", 1500000, d(0, 10), "SUBMITTED", "INFRASTRUKTUR"),
        row("Iklan Media Sosial", "EXPENSE", 3000000, d(1, 15), "APPROVED", "MARKETING"),
        row("Pendapatan Maintenance", "INCOME", 8000000, d(1, 20), "APPROVED", "LAIN_LAIN"),
        row("Pajak Bulanan", "EXPENSE", 2000000, d(2, 28), "DRAFT", "PAJAK"),
      ]);
      console.log("  ✓ Contoh laporan keuangan ditambahkan");
    } else {
      console.log("  ✓ Laporan contoh dilewati (sudah ada data)");
    }
  }

  console.log("✅ Seeding selesai!");

  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});