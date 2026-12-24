import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createPgExecutor, getSupabaseAdmin } from "../db.js";
import { hashPassword } from "../auth.js";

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
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }

  const email = (process.env.INITIAL_ADMIN_EMAIL || "admin@pmatemple.org").trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD || "Admin@1234";
  const fullName = process.env.INITIAL_ADMIN_NAME || "Sri Pattumuthu Super Admin";

  const db = createPgExecutor(dbUrl);
  const roleRes = await db.query<{ id: string }>(
    `SELECT id FROM roles WHERE code = 'super_admin' LIMIT 1`
  );
  if (!roleRes.rows[0]) {
    console.error("Roles not seeded yet. Run npm run db:migrate first.");
    process.exit(1);
  }

  let userId: string = crypto.randomUUID();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: existing } = await sb.auth.admin.listUsers();
    const match = existing?.users?.find((u) => u.email?.toLowerCase() === email);
    if (match) {
      userId = match.id;
    } else {
      const { data, error } = await sb.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: "super_admin" }
      });
      if (error || !data.user) {
        console.error("Supabase auth user creation failed:", error?.message);
        process.exit(1);
      }
      userId = data.user.id;
    }
  }

  const passwordHash = hashPassword(password);
  await db.query(
    `INSERT INTO profiles (id, email, full_name, role_id, password_hash, is_active)
     VALUES ($1, $2, $3, $4, $5, TRUE)
     ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, role_id = EXCLUDED.role_id, password_hash = EXCLUDED.password_hash, is_active = TRUE`,
    [userId, email, fullName, roleRes.rows[0].id, passwordHash]
  );

  await db.close();
  console.log(`Initial Super Admin ready: ${email}`);
}

run().catch((err) => {
  console.error("Seed admin failed:", err);
  process.exit(1);
});
