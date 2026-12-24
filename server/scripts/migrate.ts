import fs from "node:fs";
import path from "node:path";
import { createPgExecutor } from "../db.js";

try {
  if (fs.existsSync(path.resolve(process.cwd(), ".env"))) {
    process.loadEnvFile(path.resolve(process.cwd(), ".env"));
  }
} catch {
  // Ignore
}

async function run() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("DATABASE_URL is required to run migrations.");
    process.exit(1);
  }

  const db = createPgExecutor(dbUrl);
  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    console.log(`Applying migration: ${file}`);
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    await db.query(sql);
  }

  await db.close();
  console.log("All migrations applied successfully.");
}

run().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
