/**
 * Memuat .env / .env.local untuk script CLI (seed). Di hosting, variabel
 * sudah ada di environment sehingga file ini tidak melakukan apa-apa.
 * Harus di-import PERTAMA sebelum "./index" (yang membutuhkan DATABASE_URL).
 */
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // file tidak ada — abaikan
  }
}
