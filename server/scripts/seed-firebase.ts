import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initializeApp, applicationDefault, type Credential } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import {
  INITIAL_ACCOUNTS,
  INITIAL_FUNCTION_TYPES,
  INITIAL_MANDABAM,
  INITIAL_SETTINGS,
  INITIAL_VESSELS,
  ROLE_DEFINITIONS
} from "../../src/lib/firebaseSeedData.js";
import { getTodayIST } from "../../shared/calculations.js";

function getCliAccessToken(): string | null {
  const cfgPath = path.join(os.homedir(), ".config", "configstore", "firebase-tools.json");
  if (!fs.existsSync(cfgPath)) return null;
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  return cfg?.tokens?.access_token ? String(cfg.tokens.access_token) : null;
}

function loadCliCredential(): Credential {
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return applicationDefault();
  }
  const token = getCliAccessToken();
  if (!token) return applicationDefault();
  return {
    getAccessToken: async () => ({
      access_token: token,
      expires_in: 300
    })
  };
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function upsertFirestoreDoc(
  projectId: string,
  accessToken: string,
  collection: string,
  docId: string,
  data: Record<string, unknown>
): Promise<void> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ fields })
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore upsert ${collection}/${docId} failed (${res.status}): ${errText}`);
  }
}

async function run() {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || "pma-mandabam";
  const email = (process.env.INITIAL_ADMIN_EMAIL || "admin@pmatemple.org").trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD || "Admin@1234";
  const fullName = process.env.INITIAL_ADMIN_NAME || "Sri Pattumuthu Super Admin";

  const cred = loadCliCredential();
  const { access_token: accessToken } = await cred.getAccessToken();

  const app = initializeApp({
    credential: cred,
    projectId
  });
  const auth = getAuth(app);

  // 1. Create or update initial Super Admin user in Firebase Auth
  let uid: string;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
    await auth.updateUser(uid, { password, displayName: fullName, emailVerified: true });
    console.log(`Updated existing Firebase Auth Super Admin: ${email}`);
  } catch {
    const created = await auth.createUser({
      email,
      password,
      displayName: fullName,
      emailVerified: true
    });
    uid = created.uid;
    console.log(`Created Firebase Auth Super Admin: ${email}`);
  }

  const ts = new Date().toISOString();
  const today = getTodayIST();
  const superRole = ROLE_DEFINITIONS.super_admin;

  // 2. Super Admin Profile
  await upsertFirestoreDoc(projectId, accessToken, "profiles", uid, {
    id: uid,
    email,
    full_name: fullName,
    phone: null,
    role_code: superRole.code,
    role_name_en: superRole.name_en,
    role_name_ta: superRole.name_ta,
    is_active: true,
    last_login_at: null,
    created_at: ts,
    updated_at: ts
  });

  // 3. Roles
  for (const role of Object.values(ROLE_DEFINITIONS)) {
    await upsertFirestoreDoc(projectId, accessToken, "roles", role.code, {
      ...role,
      created_at: ts,
      updated_at: ts
    });
  }

  // 4. Default Mandabam
  await upsertFirestoreDoc(projectId, accessToken, "mandabams", INITIAL_MANDABAM.id, {
    ...INITIAL_MANDABAM,
    created_at: ts,
    updated_at: ts
  });

  // 5. 6 Initial Function Rates
  for (const fn of INITIAL_FUNCTION_TYPES) {
    await upsertFirestoreDoc(projectId, accessToken, "function_types", fn.id, {
      ...fn,
      effective_date: today,
      created_at: ts,
      updated_at: ts
    });
  }

  // 6. 34 Initial Vessels + stock movement logs
  for (const v of INITIAL_VESSELS) {
    await upsertFirestoreDoc(projectId, accessToken, "vessels", v.id, {
      ...v,
      damaged_stock: 0,
      missing_stock: 0,
      description: v.rate_configured
        ? "Initial inventory seed - daily rental rate"
        : "Daily rental rate to be configured by Super Admin",
      is_active: true,
      created_at: ts,
      updated_at: ts
    });
    await upsertFirestoreDoc(projectId, accessToken, "vessel_stock_movements", `init-${v.id}`, {
      vessel_id: v.id,
      movement_type: "initial",
      quantity_delta: v.initial_stock,
      balance_after: v.available_stock,
      reference_type: "seed",
      reference_id: null,
      notes: "Initial spreadsheet inventory seed",
      created_by: null,
      created_by_name: "System",
      created_at: ts
    });
  }

  // 7. Financial Accounts
  for (const acc of INITIAL_ACCOUNTS) {
    await upsertFirestoreDoc(projectId, accessToken, "financial_accounts", acc.id, {
      ...acc,
      created_at: ts,
      updated_at: ts
    });
  }

  // 8. App Settings
  for (const s of INITIAL_SETTINGS) {
    await upsertFirestoreDoc(projectId, accessToken, "app_settings", s.key, {
      ...s,
      updated_by: null,
      updated_at: ts
    });
  }

  console.log("Firestore & Firebase Auth seed completed successfully.");
  process.exit(0);
}

run().catch((err) => {
  console.error("Firebase seed failed:", err);
  process.exit(1);
});
