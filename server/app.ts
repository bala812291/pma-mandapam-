import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import type { DbExecutor } from "./db.js";
import { createAuthMiddleware } from "./auth.js";
import { createAuthRoutes } from "./routes/authRoutes.js";
import { createDashboardRoutes } from "./routes/dashboardRoutes.js";
import { createFunctionRateRoutes } from "./routes/functionRateRoutes.js";
import { createBookingRoutes } from "./routes/bookingRoutes.js";
import { createVesselRoutes } from "./routes/vesselRoutes.js";
import { createVesselOpsRoutes } from "./routes/vesselOpsRoutes.js";
import { createCustomerRoutes } from "./routes/customerRoutes.js";
import { createFinanceRoutes } from "./routes/financeRoutes.js";
import { createReportRoutes } from "./routes/reportRoutes.js";
import { createAdminRoutes } from "./routes/adminRoutes.js";

export function createApp(db: DbExecutor) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : true,
      credentials: true
    })
  );
  app.use(express.json({ limit: "10mb" }));

  // Health endpoint
  app.get("/api/health", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({
        status: "ok",
        service: "PMA Temple & Mandabam Management System",
        timezone: process.env.APP_TIMEZONE || "Asia/Kolkata"
      });
    } catch (err) {
      res.status(500).json({ status: "error", error: (err as Error).message });
    }
  });

  const requireAuth = createAuthMiddleware(db);

  // Auth routes (admin login only - NO public registration)
  app.use("/api/auth", createAuthRoutes(db, requireAuth));

  // Protected admin-only routes
  app.use("/api/dashboard", requireAuth, createDashboardRoutes(db));
  app.use("/api/function-rates", requireAuth, createFunctionRateRoutes(db));
  app.use("/api/bookings", requireAuth, createBookingRoutes(db));
  app.use("/api/vessels", requireAuth, createVesselRoutes(db));
  app.use("/api/vessel-issues", requireAuth, createVesselOpsRoutes(db));
  app.use("/api/customers", requireAuth, createCustomerRoutes(db));
  app.use("/api/finance", requireAuth, createFinanceRoutes(db));
  app.use("/api/reports", requireAuth, createReportRoutes(db));
  app.use("/api/admin", requireAuth, createAdminRoutes(db));

  // 404 for unknown API paths
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found" });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: number; message?: string };
    const status = e.status || 500;
    if (status >= 500) {
      console.error("[API Error]", err);
    }
    res.status(status).json({
      error: e.message || "Internal server error"
    });
  });

  return app;
}
