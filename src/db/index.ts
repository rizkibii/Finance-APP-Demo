import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const globalForDb = globalThis as unknown as {
  queryClient: ReturnType<typeof postgres> | undefined;
};

const queryClient =
  globalForDb.queryClient ?? postgres(connectionString, { prepare: false });

// Cache di globalThis di semua environment: route/SSR bundle berbeda di production
// jika tidak, masing-masing membuka koneksi sendiri (berbahaya di hosting dengan limit koneksi).
globalForDb.queryClient = queryClient;

export const db = drizzle(queryClient, { schema });
export * from "./schema";