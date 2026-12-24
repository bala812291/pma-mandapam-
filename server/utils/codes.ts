import crypto from "node:crypto";
import type { Request } from "express";
import type { DbClient } from "../db.js";
import { getTodayIST } from "../../shared/calculations.js";

export function generateCode(prefix: string): string {
  const datePart = getTodayIST().replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export function generateShortCode(prefix: string): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${rand}`;
}

export async function writeAuditLog(
  db: DbClient,
  req: Request | null,
  entry: {
    userId?: string | null;
    userEmail?: string | null;
    userRole?: string | null;
    action: string;
    module: string;
    entityType?: string | null;
    entityId?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  const adminUser = req?.adminUser;
  const ip =
    (req?.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
    req?.socket?.remoteAddress ||
    null;

  await db.query(
    `INSERT INTO audit_logs (
      user_id, user_email, user_role, action, module, entity_type, entity_id, details_json, ip_address
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
    [
      entry.userId ?? adminUser?.id ?? null,
      entry.userEmail ?? adminUser?.email ?? null,
      entry.userRole ?? adminUser?.roleCode ?? null,
      entry.action,
      entry.module,
      entry.entityType ?? null,
      entry.entityId ?? null,
      JSON.stringify(entry.details ?? {}),
      ip
    ]
  );
}
