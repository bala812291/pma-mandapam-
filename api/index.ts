import express from "express";
import { createApp } from "../server/app.js";
import { createPgExecutor, type DbExecutor } from "../server/db.js";

let cachedExecutor: DbExecutor | null = null;

function getExecutor(): DbExecutor | null {
  if (cachedExecutor) return cachedExecutor;
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!dbUrl) return null;
  cachedExecutor = createPgExecutor(dbUrl);
  return cachedExecutor;
}

const executor = getExecutor();

let app: express.Express;
if (executor) {
  app = createApp(executor);
} else {
  app = express();
  app.use("/api", (_req, res) => {
    res.status(503).json({
      error:
        "Database is not configured yet. Connect Supabase or Postgres in Vercel Marketplace / Environment Variables (DATABASE_URL) and redeploy."
    });
  });
}

export default app;
