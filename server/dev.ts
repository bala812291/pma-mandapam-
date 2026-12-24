import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app.js";
import { createPgExecutor, type DbExecutor } from "./db.js";

// Load .env if present (Node 20.12+)
try {
  if (fs.existsSync(path.resolve(process.cwd(), ".env"))) {
    process.loadEnvFile(path.resolve(process.cwd(), ".env"));
  }
} catch {
  // Ignore if .env does not exist
}

async function createDevExecutor(): Promise<DbExecutor> {
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("your-password")) {
    console.log("[API] Connecting to PostgreSQL via DATABASE_URL...");
    return createPgExecutor(process.env.DATABASE_URL);
  }

  // Optional embedded PostgreSQL dev fallback when DATABASE_URL is not yet configured
  console.warn(
    "[API] DATABASE_URL not configured — starting embedded PGlite PostgreSQL for local preview."
  );
  const { PGlite } = await import("@electric-sql/pglite");
  const { hashPassword } = await import("./auth.js");
  const dataDir = path.resolve(process.cwd(), ".pglite-dev-data");
  const pg = new PGlite(dataDir);
  await pg.waitReady;

  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/001_schema.sql"),
    "utf8"
  );
  const seedSql = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/003_seed.sql"),
    "utf8"
  );

  // Check if tables exist
  const tblCheck = await pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'roles'`
  );
  if (Number(tblCheck.rows[0]?.count ?? 0) === 0) {
    await pg.exec(schemaSql);
    await pg.exec(seedSql);
    const roleRes = await pg.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'super_admin' LIMIT 1`
    );
    const hash = hashPassword("Admin@1234");
    await pg.query(
      `INSERT INTO profiles (id, email, full_name, phone, role_id, password_hash, is_active)
       VALUES (gen_random_uuid(), 'admin@pmatemple.org', 'Sri Pattumuthu Super Admin', '9876543210', $1, $2, TRUE)
       ON CONFLICT (email) DO NOTHING`,
      [roleRes.rows[0].id, hash]
    );
    console.log("[API] Seeded local dev Super Admin: admin@pmatemple.org / Admin@1234");
  }

  const executor: DbExecutor = {
    async query(sql, params = []) {
      const res = await pg.query(sql, params);
      return {
        rows: res.rows as any[],
        rowCount: res.affectedRows ?? res.rows.length
      };
    },
    async transaction(fn) {
      return pg.transaction(async (tx) => {
        return fn({
          async query(sql, params = []) {
            const res = await tx.query(sql, params);
            return {
              rows: res.rows as any[],
              rowCount: res.affectedRows ?? res.rows.length
            };
          }
        });
      });
    },
    async close() {
      await pg.close();
    }
  };
  return executor;
}

const port = Number(process.env.PORT || 3001);
createDevExecutor()
  .then((db) => {
    const app = createApp(db);
    app.listen(port, () => {
      console.log(`[API] PMA Temple Admin API listening on http://localhost:${port}`);
    });
  })
  .catch((err) => {
    console.error("[API] Failed to start server:", err);
    process.exit(1);
  });
