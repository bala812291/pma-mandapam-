import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  limit as qLimit,
  type DocumentData,
  type Transaction
} from "firebase/firestore";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut
} from "firebase/auth";
import { ref, uploadString } from "firebase/storage";
import {
  getFirebaseAuth,
  getFirebaseStorage,
  getFirestoreDb,
  getSecondaryAuth
} from "./firebase";
import {
  INITIAL_ACCOUNTS,
  INITIAL_FUNCTION_TYPES,
  INITIAL_MANDABAM,
  INITIAL_SETTINGS,
  INITIAL_VESSELS,
  ROLE_DEFINITIONS
} from "./firebaseSeedData";
import {
  calculateBookingFinancials,
  calculateRentalDays,
  calculateVesselItemRental,
  computePaymentStatus,
  getTodayIST
} from "../../shared/calculations";
import type { AuthUser, ReceiptType, RentalDayMode, RoleCode } from "../../shared/types";

function newId(): string {
  return crypto.randomUUID();
}

function genCode(prefix: string): string {
  const datePart = getTodayIST().replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

function genShortCode(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${rand}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

async function getAllDocs<T = Record<string, any>>(
  colName: string
): Promise<Array<T & { id: string }>> {
  const db = getFirestoreDb();
  const snap = await getDocs(collection(db, colName));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
}

async function getDocById<T = Record<string, any>>(
  colName: string,
  id: string
): Promise<(T & { id: string }) | null> {
  const db = getFirestoreDb();
  const snap = await getDoc(doc(db, colName, id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as T) };
}

async function getCurrentAdmin(): Promise<AuthUser> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) throw Object.assign(new Error("Authentication required"), { status: 401 });
  const profile = await getDocById<Record<string, any>>("profiles", user.uid);
  if (!profile || !profile.is_active) {
    throw Object.assign(new Error("Unauthorized or inactive administrator account"), { status: 403 });
  }
  const roleDef = ROLE_DEFINITIONS[profile.role_code as RoleCode] || ROLE_DEFINITIONS.staff;
  return {
    id: user.uid,
    email: profile.email,
    fullName: profile.full_name,
    phone: profile.phone ?? null,
    roleCode: roleDef.code,
    roleNameEn: roleDef.name_en,
    roleNameTa: roleDef.name_ta,
    permissions: roleDef.permissions,
    isActive: Boolean(profile.is_active)
  };
}

function assertPerm(user: AuthUser, ...codes: string[]) {
  if (user.roleCode === "super_admin") return;
  if (!codes.some((c) => user.permissions.includes(c))) {
    throw Object.assign(new Error("Forbidden: insufficient role permissions"), { status: 403 });
  }
}

async function writeAudit(
  admin: AuthUser | null,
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
) {
  const db = getFirestoreDb();
  const id = newId();
  await setDoc(doc(db, "audit_logs", id), {
    user_id: entry.userId ?? admin?.id ?? null,
    user_email: entry.userEmail ?? admin?.email ?? null,
    user_role: entry.userRole ?? admin?.roleCode ?? null,
    action: entry.action,
    module: entry.module,
    entity_type: entry.entityType ?? null,
    entity_id: entry.entityId ?? null,
    details_json: entry.details ?? {},
    created_at: nowIso()
  });
}

function writeAuditTx(
  tx: Transaction,
  admin: AuthUser,
  entry: {
    action: string;
    module: string;
    entityType?: string | null;
    entityId?: string | null;
    details?: Record<string, unknown>;
  }
) {
  const db = getFirestoreDb();
  const id = newId();
  tx.set(doc(db, "audit_logs", id), {
    user_id: admin.id,
    user_email: admin.email,
    user_role: admin.roleCode,
    action: entry.action,
    module: entry.module,
    entity_type: entry.entityType ?? null,
    entity_id: entry.entityId ?? null,
    details_json: entry.details ?? {},
    created_at: nowIso()
  });
}

export async function ensureFirestoreSeeded(): Promise<void> {
  const db = getFirestoreDb();
  const check = await getDoc(doc(db, "app_settings", "temple_info"));
  if (check.exists()) return;

  const ts = nowIso();
  const today = getTodayIST();

  for (const role of Object.values(ROLE_DEFINITIONS)) {
    await setDoc(doc(db, "roles", role.code), { ...role, created_at: ts, updated_at: ts });
  }
  await setDoc(doc(db, "mandabams", INITIAL_MANDABAM.id), {
    ...INITIAL_MANDABAM,
    created_at: ts,
    updated_at: ts
  });
  for (const fn of INITIAL_FUNCTION_TYPES) {
    await setDoc(doc(db, "function_types", fn.id), {
      ...fn,
      effective_date: today,
      created_at: ts,
      updated_at: ts
    });
  }
  for (const v of INITIAL_VESSELS) {
    await setDoc(doc(db, "vessels", v.id), {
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
    await setDoc(doc(db, "vessel_stock_movements", `init-${v.id}`), {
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
  for (const acc of INITIAL_ACCOUNTS) {
    await setDoc(doc(db, "financial_accounts", acc.id), { ...acc, created_at: ts, updated_at: ts });
  }
  for (const s of INITIAL_SETTINGS) {
    await setDoc(doc(db, "app_settings", s.key), { ...s, updated_by: null, updated_at: ts });
  }
}

async function resolveAccount(paymentMode: string, explicitAccountId?: string | null) {
  const accounts = await getAllDocs<Record<string, any>>("financial_accounts");
  if (explicitAccountId) {
    const found = accounts.find((a) => a.id === explicitAccountId && a.is_active);
    if (!found) throw Object.assign(new Error("Invalid financial account"), { status: 400 });
    return found;
  }
  const targetType = paymentMode === "cash" ? "cash" : "bank";
  const match =
    accounts.find((a) => a.account_type === targetType && a.is_active) ||
    accounts.find((a) => a.is_active);
  if (!match) throw Object.assign(new Error("No active financial account configured"), { status: 400 });
  return match;
}

async function findOrCreateCustomer(input: {
  customerId?: string | null;
  name: string;
  mobile: string;
  location?: string | null;
  address?: string | null;
}) {
  const db = getFirestoreDb();
  if (input.customerId) {
    const found = await getDocById<Record<string, any>>("customers", input.customerId);
    if (found) return found;
  }
  const customers = await getAllDocs<Record<string, any>>("customers");
  const match = customers.find(
    (c) =>
      String(c.mobile).trim() === input.mobile.trim() &&
      String(c.name).trim().toLowerCase() === input.name.trim().toLowerCase()
  );
  if (match) return match;

  const id = newId();
  const ts = nowIso();
  const record = {
    id,
    customer_code: genShortCode("CUS"),
    name: input.name.trim(),
    mobile: input.mobile.trim(),
    address: input.address?.trim() || null,
    location: input.location?.trim() || null,
    notes: null,
    is_active: true,
    created_at: ts,
    updated_at: ts
  };
  await setDoc(doc(db, "customers", id), record);
  return record;
}

function addReceiptTx(
  tx: Transaction,
  admin: AuthUser,
  input: {
    receiptType: ReceiptType;
    referenceType: string;
    referenceId: string;
    customerId?: string | null;
    customerName: string;
    receiptDate: string;
    totalAmountPaise: number;
    paidAmountPaise: number;
    balanceAmountPaise: number;
    paymentMode?: string | null;
    payload: Record<string, unknown>;
    language?: "en" | "ta";
  }
) {
  const db = getFirestoreDb();
  const id = newId();
  const rec = {
    id,
    receipt_number: genCode("RCPT"),
    receipt_type: input.receiptType,
    reference_type: input.referenceType,
    reference_id: input.referenceId,
    customer_id: input.customerId || null,
    customer_name: input.customerName,
    receipt_date: input.receiptDate,
    total_amount_paise: input.totalAmountPaise,
    paid_amount_paise: input.paidAmountPaise,
    balance_amount_paise: input.balanceAmountPaise,
    payment_mode: input.paymentMode || null,
    payload_json: input.payload,
    language: input.language ?? "en",
    issued_by: admin.id,
    issued_by_name: admin.fullName,
    reprint_count: 0,
    created_at: nowIso()
  };
  tx.set(doc(db, "receipts", id), rec);
  return rec;
}

function addLedgerTx(
  tx: Transaction,
  admin: AuthUser,
  input: {
    txnDate: string;
    accountId: string;
    accountName: string;
    direction: "credit" | "debit";
    amountPaise: number;
    category: string;
    description: string;
    referenceType: string;
    referenceId: string;
    paymentMode: string;
    transactionRef?: string | null;
    isReversal?: boolean;
  }
) {
  const db = getFirestoreDb();
  const id = newId();
  tx.set(doc(db, "financial_transactions", id), {
    txn_code: genCode("TXN"),
    txn_date: input.txnDate,
    account_id: input.accountId,
    account_name: input.accountName,
    direction: input.direction,
    amount_paise: input.amountPaise,
    category: input.category,
    description: input.description,
    reference_type: input.referenceType,
    reference_id: input.referenceId,
    payment_mode: input.paymentMode,
    transaction_ref: input.transactionRef || null,
    is_reversal: Boolean(input.isReversal),
    created_by: admin.id,
    created_by_name: admin.fullName,
    created_at: nowIso()
  });
  return id;
}

function addIncomeTx(
  tx: Transaction,
  admin: AuthUser,
  input: {
    incomeDate: string;
    category: string;
    description: string;
    amountPaise: number;
    paymentMode: string;
    transactionRef?: string | null;
    accountId: string;
    accountName: string;
    sourceType: "booking_payment" | "vessel_payment" | "donation" | "manual";
    sourceId?: string | null;
    status?: "draft" | "posted";
    notes?: string | null;
  }
) {
  const db = getFirestoreDb();
  const id = newId();
  const ts = nowIso();
  const rec = {
    id,
    income_code: genCode("INC"),
    income_date: input.incomeDate,
    category: input.category,
    description: input.description,
    amount_paise: input.amountPaise,
    payment_mode: input.paymentMode,
    transaction_ref: input.transactionRef || null,
    account_id: input.accountId,
    account_name: input.accountName,
    source_type: input.sourceType,
    source_id: input.sourceId || null,
    status: input.status ?? "posted",
    notes: input.notes || null,
    created_by: admin.id,
    created_by_name: admin.fullName,
    created_at: ts,
    updated_at: ts
  };
  tx.set(doc(db, "income", id), rec);
  return rec;
}

export async function firebaseApiRequest<T = unknown>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const url = new URL(rawPath, "http://localhost");
  const pathname = url.pathname;
  const method = (options.method || "GET").toUpperCase();
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const db = getFirestoreDb();
  const auth = getFirebaseAuth();

  // ---------------- AUTH ROUTES ----------------
  if (pathname === "/api/auth/login" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      await ensureFirestoreSeeded().catch(() => {});
      const profile = await getDocById<Record<string, any>>("profiles", cred.user.uid);
      if (!profile || !profile.is_active) {
        await signOut(auth);
        throw Object.assign(new Error("Administrator account is inactive or unauthorized"), {
          status: 403
        });
      }
      const roleDef = ROLE_DEFINITIONS[profile.role_code as RoleCode] || ROLE_DEFINITIONS.staff;
      const adminUser: AuthUser = {
        id: cred.user.uid,
        email: profile.email,
        fullName: profile.full_name,
        phone: profile.phone ?? null,
        roleCode: roleDef.code,
        roleNameEn: roleDef.name_en,
        roleNameTa: roleDef.name_ta,
        permissions: roleDef.permissions,
        isActive: Boolean(profile.is_active)
      };

      await updateDoc(doc(db, "profiles", cred.user.uid), { last_login_at: nowIso() });
      await setDoc(doc(db, "login_history", newId()), {
        user_id: adminUser.id,
        email: adminUser.email,
        status: "success",
        failure_reason: null,
        created_at: nowIso()
      });
      await writeAudit(adminUser, {
        action: "login",
        module: "auth",
        entityType: "profile",
        entityId: adminUser.id
      });
      const accessToken = await cred.user.getIdToken();
      return { accessToken, expiresIn: 28800, user: adminUser } as T;
    } catch (err: any) {
      if (err?.status === 403) throw err;
      throw Object.assign(new Error("Invalid administrator email or password"), { status: 401 });
    }
  }

  if (pathname === "/api/auth/logout" && method === "POST") {
    const admin = await getCurrentAdmin().catch(() => null);
    if (admin) {
      await setDoc(doc(db, "login_history", newId()), {
        user_id: admin.id,
        email: admin.email,
        status: "logout",
        failure_reason: null,
        created_at: nowIso()
      }).catch(() => {});
      await writeAudit(admin, {
        action: "logout",
        module: "auth",
        entityType: "profile",
        entityId: admin.id
      }).catch(() => {});
    }
    await signOut(auth);
    return { ok: true } as T;
  }

  const admin = await getCurrentAdmin();

  if (pathname === "/api/auth/me" && method === "GET") {
    return { user: admin } as T;
  }

  if (pathname === "/api/auth/login-history" && method === "GET") {
    assertPerm(admin, "users.manage", "audit_logs.view");
    const rows = (await getAllDocs("login_history")).sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at))
    );
    return { data: rows.slice(0, 100) } as T;
  }

  // ---------------- DASHBOARD ----------------
  if (pathname === "/api/dashboard/summary" && method === "GET") {
    assertPerm(admin, "dashboard.view");
    const today = getTodayIST();
    const monthStart = `${today.slice(0, 7)}-01`;

    const [bookings, txns, vesselIssues, vessels, accounts, incomeRows, expenseRows, mandabams] =
      await Promise.all([
        getAllDocs<Record<string, any>>("bookings"),
        getAllDocs<Record<string, any>>("financial_transactions"),
        getAllDocs<Record<string, any>>("vessel_issues"),
        getAllDocs<Record<string, any>>("vessels"),
        getAllDocs<Record<string, any>>("financial_accounts"),
        getAllDocs<Record<string, any>>("income"),
        getAllDocs<Record<string, any>>("expenses"),
        getAllDocs<Record<string, any>>("mandabams")
      ]);

    const mandabamMap = new Map(mandabams.map((m) => [m.id, m]));
    const activeAccounts = accounts.filter((a) => a.is_active);
    let cashInHandPaise = 0;
    let bankBalancePaise = 0;
    for (const acc of activeAccounts) {
      const credits = txns
        .filter((t) => t.account_id === acc.id && t.direction === "credit")
        .reduce((s, t) => s + Number(t.amount_paise || 0), 0);
      const debits = txns
        .filter((t) => t.account_id === acc.id && t.direction === "debit")
        .reduce((s, t) => s + Number(t.amount_paise || 0), 0);
      const closing = Number(acc.opening_balance_paise || 0) + credits - debits;
      if (acc.account_type === "cash") cashInHandPaise += closing;
      else if (acc.account_type === "bank") bankBalancePaise += closing;
    }

    const activeBookings = bookings.filter((b) => b.booking_status !== "cancelled");
    const postedIncome = incomeRows.filter((i) => i.status === "posted");
    const postedExpenses = expenseRows.filter((e) => e.status === "posted");

    const statusCounts: Record<string, number> = {};
    for (const b of bookings) {
      statusCounts[b.booking_status] = (statusCounts[b.booking_status] || 0) + 1;
    }

    const incCat: Record<string, number> = {};
    for (const i of postedIncome) {
      incCat[i.category] = (incCat[i.category] || 0) + Number(i.amount_paise || 0);
    }
    const expCat: Record<string, number> = {};
    for (const e of postedExpenses) {
      expCat[e.category] = (expCat[e.category] || 0) + Number(e.amount_paise || 0);
    }

    const trendMap: Record<string, { incomePaise: number; expensePaise: number }> = {};
    for (const t of txns) {
      if (t.category === "Account Transfer") continue;
      const ym = String(t.txn_date).slice(0, 7);
      if (!trendMap[ym]) trendMap[ym] = { incomePaise: 0, expensePaise: 0 };
      if (t.direction === "credit") trendMap[ym].incomePaise += Number(t.amount_paise || 0);
      else trendMap[ym].expensePaise += Number(t.amount_paise || 0);
    }

    const activeVessels = vessels.filter((v) => v.is_active);
    const issuedQty = vesselIssues.reduce((sum, vi) => {
      const items = (vi.items as Array<Record<string, any>>) || [];
      return (
        sum +
        items.reduce(
          (s, it) =>
            s +
            Math.max(
              0,
              Number(it.issued_qty) -
                Number(it.returned_usable_qty || 0) -
                Number(it.damaged_qty || 0) -
                Number(it.missing_qty || 0)
            ),
          0
        )
      );
    }, 0);

    const outstandingPayments = [
      ...activeBookings
        .filter((b) => Number(b.remaining_balance_paise) > 0)
        .map((b) => ({
          source_type: "booking",
          id: b.id,
          ref_code: b.booking_code,
          customer_name: b.customer_name,
          contact_number: b.contact_number,
          ref_date: b.function_date,
          total_paise: b.final_amount_paise,
          balance_paise: b.remaining_balance_paise
        })),
      ...vesselIssues
        .filter((vi) => Number(vi.balance_paise) > 0)
        .map((vi) => ({
          source_type: "vessel_issue",
          id: vi.id,
          ref_code: vi.issue_code,
          customer_name: vi.customer_name,
          contact_number: vi.contact_number,
          ref_date: vi.issue_date,
          total_paise: vi.total_rental_paise,
          balance_paise: vi.balance_paise
        }))
    ]
      .sort((a, b) => String(a.ref_date).localeCompare(String(b.ref_date)))
      .slice(0, 12);

    return {
      kpis: {
        totalBookings: bookings.length,
        todaysBookings: bookings.filter((b) => b.booking_date === today || b.function_date === today).length,
        upcomingBookings: bookings.filter(
          (b) => b.function_date >= today && (b.booking_status === "pending" || b.booking_status === "confirmed")
        ).length,
        confirmedBookings: bookings.filter((b) => b.booking_status === "confirmed").length,
        pendingBookings: bookings.filter((b) => b.booking_status === "pending").length,
        completedBookings: bookings.filter((b) => b.booking_status === "completed").length,
        todaysCollectionPaise: txns
          .filter((t) => t.txn_date === today && t.direction === "credit" && !t.is_reversal && t.category !== "Account Transfer")
          .reduce((s, t) => s + Number(t.amount_paise || 0), 0),
        monthlyCollectionPaise: txns
          .filter((t) => t.txn_date >= monthStart && t.txn_date <= today && t.direction === "credit" && !t.is_reversal && t.category !== "Account Transfer")
          .reduce((s, t) => s + Number(t.amount_paise || 0), 0),
        outstandingBookingPaise: activeBookings.reduce((s, b) => s + Number(b.remaining_balance_paise || 0), 0),
        totalVesselRentalCollectionPaise: vesselIssues.reduce((s, vi) => s + Number(vi.total_paid_paise || 0), 0),
        outstandingVesselPaise: vesselIssues.reduce((s, vi) => s + Number(vi.balance_paise || 0), 0),
        totalTempleIncomePaise: postedIncome.reduce((s, i) => s + Number(i.amount_paise || 0), 0),
        totalExpensesPaise: postedExpenses.reduce((s, e) => s + Number(e.amount_paise || 0), 0),
        cashInHandPaise,
        bankBalancePaise
      },
      bookingStatusBreakdown: Object.entries(statusCounts).map(([status, count]) => ({ status, count })),
      incomeByCategory: Object.entries(incCat).map(([category, amountPaise]) => ({ category, amountPaise })),
      expenseByCategory: Object.entries(expCat).map(([category, amountPaise]) => ({ category, amountPaise })),
      monthlyTrend: Object.entries(trendMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-6)
        .map(([month, v]) => ({ month, ...v })),
      recentPayments: txns
        .filter((t) => t.direction === "credit" && t.category !== "Account Transfer")
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, 8),
      recentBookings: [...bookings]
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, 8),
      upcomingFunctions: bookings
        .filter((b) => b.function_date >= today && (b.booking_status === "confirmed" || b.booking_status === "pending"))
        .sort((a, b) => String(a.function_date).localeCompare(String(b.function_date)))
        .slice(0, 8)
        .map((b) => ({ ...b, mandabam_name: mandabamMap.get(b.mandabam_id)?.name_en || "" })),
      vesselSummary: {
        totalTypes: activeVessels.length,
        totalInitialStock: activeVessels.reduce((s, v) => s + Number(v.initial_stock || 0), 0),
        totalAvailableStock: activeVessels.reduce((s, v) => s + Number(v.available_stock || 0), 0),
        totalDamagedStock: activeVessels.reduce((s, v) => s + Number(v.damaged_stock || 0), 0),
        totalMissingStock: activeVessels.reduce((s, v) => s + Number(v.missing_stock || 0), 0),
        currentlyIssuedQty: issuedQty,
        unconfiguredRateCount: activeVessels.filter((v) => !v.rate_configured || v.daily_rate_paise === null).length
      },
      outstandingPayments
    } as T;
  }

  // ---------------- FUNCTION RATE SETTINGS ----------------
  if (pathname === "/api/function-rates" && method === "GET") {
    assertPerm(admin, "function_rates.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const activeOnly = url.searchParams.get("activeOnly") === "true";
    let rows = await getAllDocs<Record<string, any>>("function_types");
    if (activeOnly) rows = rows.filter((r) => r.is_active);
    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.name_en).toLowerCase().includes(search) ||
          String(r.name_ta).includes(search) ||
          String(r.code).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => Number(b.base_rate_paise) - Number(a.base_rate_paise));
    return { data: rows } as T;
  }

  if (pathname === "/api/function-rates" && method === "POST") {
    assertPerm(admin, "function_rates.manage");
    const id = newId();
    const ts = nowIso();
    const effDate = body.effectiveDate || getTodayIST();
    const record = {
      id,
      code: genShortCode("FN"),
      name_en: String(body.nameEn).trim(),
      name_ta: String(body.nameTa).trim(),
      base_rate_paise: Number(body.baseRatePaise),
      special_rate_paise: body.specialRatePaise ?? null,
      effective_date: effDate,
      is_verified: body.isVerified ?? true,
      is_active: body.isActive ?? true,
      description: body.description || null,
      created_at: ts,
      updated_at: ts
    };
    await setDoc(doc(db, "function_types", id), record);
    await setDoc(doc(db, "function_rate_history", newId()), {
      function_type_id: id,
      old_rate_paise: null,
      new_rate_paise: record.base_rate_paise,
      old_special_rate_paise: null,
      new_special_rate_paise: record.special_rate_paise,
      effective_date: effDate,
      reason: "Initial creation",
      changed_by: admin.id,
      changed_by_name: admin.fullName,
      created_at: ts
    });
    await writeAudit(admin, {
      action: "function_rate_created",
      module: "function_rates",
      entityType: "function_type",
      entityId: id,
      details: { nameEn: record.name_en, baseRatePaise: record.base_rate_paise }
    });
    return { data: record } as T;
  }

  const fnMatch = pathname.match(/^\/api\/function-rates\/([^/]+)$/);
  if (fnMatch && method === "PATCH") {
    assertPerm(admin, "function_rates.manage");
    const id = fnMatch[1];
    const cur = await getDocById<Record<string, any>>("function_types", id);
    if (!cur) throw Object.assign(new Error("Function type not found"), { status: 404 });
    const newRate = body.baseRatePaise !== undefined ? Number(body.baseRatePaise) : Number(cur.base_rate_paise);
    const newSpecial = body.specialRatePaise !== undefined ? body.specialRatePaise : cur.special_rate_paise;
    const effDate = body.effectiveDate || getTodayIST();
    const updated = {
      ...cur,
      name_en: body.nameEn?.trim() ?? cur.name_en,
      name_ta: body.nameTa?.trim() ?? cur.name_ta,
      base_rate_paise: newRate,
      special_rate_paise: newSpecial,
      effective_date: effDate,
      is_verified: body.isVerified ?? cur.is_verified,
      is_active: body.isActive ?? cur.is_active,
      description: body.description !== undefined ? body.description : cur.description,
      updated_at: nowIso()
    };
    await setDoc(doc(db, "function_types", id), updated);
    if (newRate !== Number(cur.base_rate_paise) || newSpecial !== cur.special_rate_paise) {
      await setDoc(doc(db, "function_rate_history", newId()), {
        function_type_id: id,
        old_rate_paise: Number(cur.base_rate_paise),
        new_rate_paise: newRate,
        old_special_rate_paise: cur.special_rate_paise,
        new_special_rate_paise: newSpecial,
        effective_date: effDate,
        reason: body.reason || "Rate updated by admin",
        changed_by: admin.id,
        changed_by_name: admin.fullName,
        created_at: nowIso()
      });
    }
    await writeAudit(admin, {
      action: "function_rate_updated",
      module: "function_rates",
      entityType: "function_type",
      entityId: id,
      details: { oldRatePaise: cur.base_rate_paise, newRatePaise: newRate }
    });
    return { data: updated } as T;
  }

  const fnHistMatch = pathname.match(/^\/api\/function-rates\/([^/]+)\/history$/);
  if (fnHistMatch && method === "GET") {
    assertPerm(admin, "function_rates.view");
    const rows = (await getAllDocs<Record<string, any>>("function_rate_history"))
      .filter((h) => h.function_type_id === fnHistMatch[1])
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: rows } as T;
  }

  // ---------------- BOOKINGS ----------------
  if (pathname === "/api/bookings" && method === "GET") {
    assertPerm(admin, "bookings.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const status = url.searchParams.get("status") || "";
    const paymentStatus = url.searchParams.get("paymentStatus") || "";
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20)));

    let rows = await getAllDocs<Record<string, any>>("bookings");
    if (search) {
      rows = rows.filter(
        (b) =>
          String(b.customer_name).toLowerCase().includes(search) ||
          String(b.contact_number).includes(search) ||
          String(b.booking_code).toLowerCase().includes(search) ||
          String(b.function_type_name_snapshot).toLowerCase().includes(search)
      );
    }
    if (status) rows = rows.filter((b) => b.booking_status === status);
    if (paymentStatus) rows = rows.filter((b) => b.payment_status === paymentStatus);
    rows.sort((a, b) => String(b.function_date).localeCompare(String(a.function_date)));
    const total = rows.length;
    const paged = rows.slice((page - 1) * limit, page * limit);
    return { data: paged, pagination: { page, limit, total } } as T;
  }

  if (pathname === "/api/bookings/calendar" && method === "GET") {
    assertPerm(admin, "bookings.view");
    const startDate = (url.searchParams.get("startDate") || `${getTodayIST().slice(0, 7)}-01`).slice(0, 10);
    const endDate = (url.searchParams.get("endDate") || "2099-12-31").slice(0, 10);
    const [bookings, events, mandabams] = await Promise.all([
      getAllDocs<Record<string, any>>("bookings"),
      getAllDocs<Record<string, any>>("festivals_events"),
      getAllDocs<Record<string, any>>("mandabams")
    ]);
    return {
      bookings: bookings.filter(
        (b) => b.booking_status !== "cancelled" && b.function_date >= startDate && b.function_date <= endDate
      ),
      blockedEvents: events.filter(
        (e) =>
          e.is_active &&
          e.blocks_mandabam &&
          e.event_date <= endDate &&
          (e.end_date || e.event_date) >= startDate
      ),
      mandabams: mandabams.filter((m) => m.is_active)
    } as T;
  }

  if (pathname === "/api/bookings" && method === "POST") {
    assertPerm(admin, "bookings.manage");
    const functionDate = String(body.functionDate).slice(0, 10);
    const bookingDate = String(body.bookingDate || getTodayIST()).slice(0, 10);
    const status = body.bookingStatus || "pending";
    const mandabams = (await getAllDocs<Record<string, any>>("mandabams")).filter((m) => m.is_active);
    const mandabam = body.mandabamId
      ? mandabams.find((m) => m.id === body.mandabamId)
      : mandabams[0];
    if (!mandabam) throw Object.assign(new Error("No active mandabam configured"), { status: 400 });

    const events = await getAllDocs<Record<string, any>>("festivals_events");
    const blocked = events.find(
      (e) =>
        e.is_active &&
        e.blocks_mandabam &&
        (!e.mandabam_id || e.mandabam_id === mandabam.id) &&
        functionDate >= e.event_date &&
        functionDate <= (e.end_date || e.event_date)
    );
    if (blocked) {
      throw Object.assign(new Error(`Mandabam is blocked on ${functionDate} for: ${blocked.title_en}`), {
        status: 409
      });
    }

    const fn = await getDocById<Record<string, any>>("function_types", body.functionTypeId);
    if (!fn || !fn.is_active) {
      throw Object.assign(new Error("Selected function type is unavailable or inactive"), { status: 400 });
    }

    const rateSnapshotPaise = Number(fn.base_rate_paise);
    const discountPaise = Number(body.discountPaise || 0);
    const manualAdjustmentPaise = Number(body.manualAdjustmentPaise || 0);
    const advancePaise = Number(body.advanceAmountPaise || 0);
    const calc = calculateBookingFinancials({
      ratePaise: rateSnapshotPaise,
      discountPaise,
      manualAdjustmentPaise,
      totalPaidPaise: advancePaise,
      advancePaidPaise: advancePaise
    });
    if (advancePaise > calc.finalAmountPaise) {
      throw Object.assign(new Error("Advance payment cannot exceed final booking amount"), { status: 400 });
    }

    const customer = await findOrCreateCustomer({
      customerId: body.customerId,
      name: body.customerName,
      mobile: body.contactNumber,
      location: body.location
    });
    const account = advancePaise > 0 ? await resolveAccount(body.paymentOption || "cash", body.accountId) : null;

    const result = await runTransaction(db, async (tx) => {
      const lockId = `${mandabam.id}_${functionDate}`;
      const lockRef = doc(db, "mandabam_date_locks", lockId);
      if (status === "confirmed") {
        const existingLock = await tx.get(lockRef);
        if (existingLock.exists()) {
          throw Object.assign(
            new Error(`Mandabam already has confirmed booking ${existingLock.data().booking_code} on ${functionDate}`),
            { status: 409 }
          );
        }
      }

      const bookingId = newId();
      const bookingCode = genCode("BK");
      const ts = nowIso();
      const booking = {
        id: bookingId,
        booking_code: bookingCode,
        mandabam_id: mandabam.id,
        mandabam_name_en: mandabam.name_en,
        mandabam_name_ta: mandabam.name_ta,
        customer_id: customer.id,
        customer_name: customer.name,
        contact_number: customer.mobile,
        location: body.location?.trim() || customer.location || null,
        booking_date: bookingDate,
        function_date: functionDate,
        function_slot: body.functionSlot || "full_day",
        function_type_id: fn.id,
        function_type_name_snapshot: `${fn.name_en} / ${fn.name_ta}`,
        function_rate_snapshot_paise: rateSnapshotPaise,
        discount_paise: discountPaise,
        manual_adjustment_paise: manualAdjustmentPaise,
        final_amount_paise: calc.finalAmountPaise,
        advance_paid_paise: advancePaise,
        total_paid_paise: advancePaise,
        remaining_balance_paise: calc.remainingBalancePaise,
        payment_option: body.paymentOption || "cash",
        booking_status: status,
        payment_status: calc.paymentStatus,
        notes: body.notes?.trim() || null,
        created_by: admin.id,
        created_at: ts,
        updated_at: ts
      };

      tx.set(doc(db, "bookings", bookingId), booking);
      if (status === "confirmed") {
        tx.set(lockRef, {
          booking_id: bookingId,
          booking_code: bookingCode,
          mandabam_id: mandabam.id,
          function_date: functionDate,
          created_at: ts
        });
      }

      if (advancePaise > 0 && account) {
        const payId = newId();
        const payCode = genCode("BPAY");
        tx.set(doc(db, "booking_payments", payId), {
          id: payId,
          payment_code: payCode,
          booking_id: bookingId,
          booking_code: bookingCode,
          customer_id: customer.id,
          customer_name: customer.name,
          payment_date: bookingDate,
          amount_paise: advancePaise,
          payment_mode: body.paymentOption || "cash",
          transaction_ref: body.transactionRef || null,
          idempotency_key: body.idempotencyKey || null,
          account_id: account.id,
          account_name: account.name_en,
          is_advance: true,
          is_reversal: false,
          notes: "Booking advance payment",
          received_by: admin.id,
          received_by_name: admin.fullName,
          created_at: ts
        });

        addIncomeTx(tx, admin, {
          incomeDate: bookingDate,
          category: "Function Booking Income",
          description: `Advance for ${bookingCode} (${customer.name})`,
          amountPaise: advancePaise,
          paymentMode: body.paymentOption || "cash",
          transactionRef: body.transactionRef,
          accountId: account.id,
          accountName: account.name_en,
          sourceType: "booking_payment",
          sourceId: payId
        });

        addLedgerTx(tx, admin, {
          txnDate: bookingDate,
          accountId: account.id,
          accountName: account.name_en,
          direction: "credit",
          amountPaise: advancePaise,
          category: "Function Booking Income",
          description: `Booking advance ${bookingCode} - ${customer.name}`,
          referenceType: "booking_payment",
          referenceId: payId,
          paymentMode: body.paymentOption || "cash",
          transactionRef: body.transactionRef
        });
      }

      const receipt = addReceiptTx(tx, admin, {
        receiptType: advancePaise > 0 && advancePaise < calc.finalAmountPaise ? "advance_payment" : "booking",
        referenceType: "booking",
        referenceId: bookingId,
        customerId: customer.id,
        customerName: customer.name,
        receiptDate: bookingDate,
        totalAmountPaise: calc.finalAmountPaise,
        paidAmountPaise: advancePaise,
        balanceAmountPaise: calc.remainingBalancePaise,
        paymentMode: body.paymentOption || "cash",
        language: body.language || "en",
        payload: {
          bookingCode,
          functionType: `${fn.name_en} / ${fn.name_ta}`,
          functionDate,
          rateSnapshotPaise,
          discountPaise,
          manualAdjustmentPaise,
          finalAmountPaise: calc.finalAmountPaise,
          advancePaise,
          balancePaise: calc.remainingBalancePaise
        }
      });

      writeAuditTx(tx, admin, {
        action: "booking_created",
        module: "bookings",
        entityType: "booking",
        entityId: bookingId,
        details: { bookingCode, functionDate, finalAmountPaise: calc.finalAmountPaise, bookingStatus: status }
      });

      return { booking, receipt };
    });

    return { data: result.booking, receipt: result.receipt } as T;
  }

  const bkMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
  if (bkMatch && method === "GET") {
    assertPerm(admin, "bookings.view");
    const id = bkMatch[1];
    const booking = await getDocById<Record<string, any>>("bookings", id);
    if (!booking) throw Object.assign(new Error("Booking not found"), { status: 404 });
    const [payments, receipts] = await Promise.all([
      getAllDocs<Record<string, any>>("booking_payments"),
      getAllDocs<Record<string, any>>("receipts")
    ]);
    const bkPays = payments.filter((p) => p.booking_id === id);
    const payIds = new Set(bkPays.map((p) => p.id));
    return {
      data: booking,
      payments: bkPays,
      receipts: receipts
        .filter(
          (r) =>
            (r.reference_type === "booking" && r.reference_id === id) ||
            (r.reference_type === "booking_payment" && payIds.has(r.reference_id))
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    } as T;
  }

  if (bkMatch && method === "PATCH") {
    assertPerm(admin, "bookings.manage");
    const id = bkMatch[1];
    const updated = await runTransaction(db, async (tx) => {
      const bkRef = doc(db, "bookings", id);
      const bkSnap = await tx.get(bkRef);
      if (!bkSnap.exists()) throw Object.assign(new Error("Booking not found"), { status: 404 });
      const cur = bkSnap.data();
      const nextStatus = body.bookingStatus ?? cur.booking_status;
      const nextDate = (body.functionDate ?? cur.function_date).slice(0, 10);
      const oldLockRef = doc(db, "mandabam_date_locks", `${cur.mandabam_id}_${cur.function_date}`);
      const newLockRef = doc(db, "mandabam_date_locks", `${cur.mandabam_id}_${nextDate}`);

      if (nextStatus === "confirmed") {
        const lockSnap = await tx.get(newLockRef);
        if (lockSnap.exists() && lockSnap.data().booking_id !== id) {
          throw Object.assign(
            new Error(`Mandabam already has confirmed booking ${lockSnap.data().booking_code} on ${nextDate}`),
            { status: 409 }
          );
        }
        tx.set(newLockRef, {
          booking_id: id,
          booking_code: cur.booking_code,
          mandabam_id: cur.mandabam_id,
          function_date: nextDate,
          created_at: nowIso()
        });
      }
      if (cur.booking_status === "confirmed" && (nextStatus !== "confirmed" || nextDate !== cur.function_date)) {
        tx.delete(oldLockRef);
      }

      const calc = calculateBookingFinancials({
        ratePaise: Number(cur.function_rate_snapshot_paise),
        discountPaise: body.discountPaise ?? Number(cur.discount_paise),
        manualAdjustmentPaise: body.manualAdjustmentPaise ?? Number(cur.manual_adjustment_paise),
        totalPaidPaise: Number(cur.total_paid_paise),
        advancePaidPaise: Number(cur.advance_paid_paise)
      });

      const nextDoc = {
        ...cur,
        location: body.location !== undefined ? body.location : cur.location,
        function_date: nextDate,
        function_slot: body.functionSlot ?? cur.function_slot,
        discount_paise: body.discountPaise ?? cur.discount_paise,
        manual_adjustment_paise: body.manualAdjustmentPaise ?? cur.manual_adjustment_paise,
        final_amount_paise: calc.finalAmountPaise,
        remaining_balance_paise: calc.remainingBalancePaise,
        payment_status: calc.paymentStatus,
        booking_status: nextStatus,
        notes: body.notes !== undefined ? body.notes : cur.notes,
        updated_at: nowIso()
      };
      tx.set(bkRef, nextDoc);
      writeAuditTx(tx, admin, {
        action: "booking_updated",
        module: "bookings",
        entityType: "booking",
        entityId: id,
        details: { previousStatus: cur.booking_status, nextStatus }
      });
      return { id, ...nextDoc };
    });
    return { data: updated } as T;
  }

  const bkPayMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/payments$/);
  if (bkPayMatch && method === "POST") {
    assertPerm(admin, "payments.manage");
    const id = bkPayMatch[1];
    const paymentDate = String(body.paymentDate || getTodayIST()).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    const account = await resolveAccount(body.paymentMode, body.accountId);

    const out = await runTransaction(db, async (tx) => {
      if (body.idempotencyKey) {
        const idemRef = doc(db, "idempotency_locks", body.idempotencyKey);
        if ((await tx.get(idemRef)).exists()) {
          throw Object.assign(new Error("Duplicate payment request detected"), { status: 409 });
        }
        tx.set(idemRef, { reference_type: "booking_payment", created_at: nowIso() });
      }

      const bkRef = doc(db, "bookings", id);
      const bkSnap = await tx.get(bkRef);
      if (!bkSnap.exists()) throw Object.assign(new Error("Booking not found"), { status: 404 });
      const bk = bkSnap.data();
      if (bk.booking_status === "cancelled") {
        throw Object.assign(new Error("Cannot accept payment for a cancelled booking"), { status: 400 });
      }
      if (amountPaise > Number(bk.remaining_balance_paise)) {
        throw Object.assign(new Error("Payment exceeds remaining balance"), { status: 400 });
      }

      const payId = newId();
      const payCode = genCode("BPAY");
      const paymentDoc = {
        id: payId,
        payment_code: payCode,
        booking_id: id,
        booking_code: bk.booking_code,
        customer_id: bk.customer_id,
        customer_name: bk.customer_name,
        payment_date: paymentDate,
        amount_paise: amountPaise,
        payment_mode: body.paymentMode,
        transaction_ref: body.transactionRef || null,
        idempotency_key: body.idempotencyKey || null,
        account_id: account.id,
        account_name: account.name_en,
        is_advance: Boolean(body.isAdvance),
        is_reversal: false,
        notes: body.notes || null,
        received_by: admin.id,
        received_by_name: admin.fullName,
        created_at: nowIso()
      };
      tx.set(doc(db, "booking_payments", payId), paymentDoc);

      const nextTotalPaid = Number(bk.total_paid_paise) + amountPaise;
      const nextAdvance = body.isAdvance
        ? Number(bk.advance_paid_paise) + amountPaise
        : Number(bk.advance_paid_paise);
      const calc = calculateBookingFinancials({
        ratePaise: Number(bk.final_amount_paise),
        totalPaidPaise: nextTotalPaid,
        advancePaidPaise: nextAdvance
      });

      const updatedBk = {
        ...bk,
        advance_paid_paise: nextAdvance,
        total_paid_paise: nextTotalPaid,
        remaining_balance_paise: calc.remainingBalancePaise,
        payment_status: calc.paymentStatus,
        updated_at: nowIso()
      };
      tx.set(bkRef, updatedBk);

      addIncomeTx(tx, admin, {
        incomeDate: paymentDate,
        category: "Function Booking Income",
        description: `Payment ${payCode} for booking ${bk.booking_code} (${bk.customer_name})`,
        amountPaise,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef,
        accountId: account.id,
        accountName: account.name_en,
        sourceType: "booking_payment",
        sourceId: payId
      });

      addLedgerTx(tx, admin, {
        txnDate: paymentDate,
        accountId: account.id,
        accountName: account.name_en,
        direction: "credit",
        amountPaise,
        category: "Function Booking Income",
        description: `Booking payment ${bk.booking_code} - ${bk.customer_name}`,
        referenceType: "booking_payment",
        referenceId: payId,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef
      });

      const receipt = addReceiptTx(tx, admin, {
        receiptType:
          calc.remainingBalancePaise === 0
            ? "final_payment"
            : body.isAdvance
              ? "advance_payment"
              : "booking",
        referenceType: "booking_payment",
        referenceId: payId,
        customerId: bk.customer_id,
        customerName: bk.customer_name,
        receiptDate: paymentDate,
        totalAmountPaise: Number(bk.final_amount_paise),
        paidAmountPaise: amountPaise,
        balanceAmountPaise: calc.remainingBalancePaise,
        paymentMode: body.paymentMode,
        language: body.language || "en",
        payload: {
          bookingCode: bk.booking_code,
          paymentCode: payCode,
          totalPaidPaise: nextTotalPaid,
          remainingBalancePaise: calc.remainingBalancePaise
        }
      });

      writeAuditTx(tx, admin, {
        action: "booking_payment_collected",
        module: "payments",
        entityType: "booking_payment",
        entityId: payId,
        details: { bookingCode: bk.booking_code, amountPaise }
      });

      return { payment: paymentDoc, booking: { id, ...updatedBk }, receipt };
    });

    return { data: out } as T;
  }

  // ---------------- VESSEL MASTER ----------------
  if (pathname === "/api/vessels" && method === "GET") {
    assertPerm(admin, "vessels.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const activeOnly = url.searchParams.get("activeOnly") === "true";
    const [vessels, issues] = await Promise.all([
      getAllDocs<Record<string, any>>("vessels"),
      getAllDocs<Record<string, any>>("vessel_issues")
    ]);

    const issuedByVessel: Record<string, number> = {};
    for (const vi of issues) {
      for (const it of (vi.items as Array<Record<string, any>>) || []) {
        const rem =
          Number(it.issued_qty) -
          Number(it.returned_usable_qty || 0) -
          Number(it.damaged_qty || 0) -
          Number(it.missing_qty || 0);
        if (rem > 0) issuedByVessel[it.vessel_id] = (issuedByVessel[it.vessel_id] || 0) + rem;
      }
    }

    let rows: Array<Record<string, any>> = vessels.map((v) => ({
      ...v,
      currently_issued_qty: issuedByVessel[v.id] || 0
    }));
    if (activeOnly) rows = rows.filter((v) => v.is_active);
    if (search) {
      rows = rows.filter(
        (v) =>
          String(v.name_ta).includes(search) ||
          String(v.name_en || "").toLowerCase().includes(search) ||
          String(v.vessel_code).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(a.vessel_code).localeCompare(String(b.vessel_code)));
    return { data: rows } as T;
  }

  if (pathname === "/api/vessels" && method === "POST") {
    assertPerm(admin, "vessels.manage");
    const id = newId();
    const ts = nowIso();
    const initialStock = Number(body.initialStock);
    const rate = body.dailyRatePaise ?? null;
    const record = {
      id,
      vessel_code: genShortCode("VSL"),
      name_ta: String(body.nameTa).trim(),
      name_en: body.nameEn?.trim() || null,
      category: String(body.category || "General").trim(),
      initial_stock: initialStock,
      available_stock: initialStock,
      damaged_stock: 0,
      missing_stock: 0,
      daily_rate_paise: rate,
      rate_configured: rate !== null,
      description: body.description?.trim() || null,
      is_active: body.isActive ?? true,
      created_at: ts,
      updated_at: ts
    };
    await setDoc(doc(db, "vessels", id), record);
    if (initialStock > 0) {
      await setDoc(doc(db, "vessel_stock_movements", newId()), {
        vessel_id: id,
        movement_type: "initial",
        quantity_delta: initialStock,
        balance_after: initialStock,
        reference_type: "vessel_master",
        notes: "New vessel added",
        created_by: admin.id,
        created_by_name: admin.fullName,
        created_at: ts
      });
    }
    await writeAudit(admin, {
      action: "vessel_created",
      module: "vessels",
      entityType: "vessel",
      entityId: id,
      details: { vesselCode: record.vessel_code, nameTa: record.name_ta }
    });
    return { data: record } as T;
  }

  const vslMatch = pathname.match(/^\/api\/vessels\/([^/]+)$/);
  if (vslMatch && method === "PATCH") {
    assertPerm(admin, "vessels.manage");
    const id = vslMatch[1];
    const cur = await getDocById<Record<string, any>>("vessels", id);
    if (!cur) throw Object.assign(new Error("Vessel not found"), { status: 404 });
    const nextRate = body.dailyRatePaise !== undefined ? body.dailyRatePaise : cur.daily_rate_paise;
    const updated = {
      ...cur,
      name_ta: body.nameTa?.trim() ?? cur.name_ta,
      name_en: body.nameEn !== undefined ? body.nameEn?.trim() || null : cur.name_en,
      category: body.category?.trim() ?? cur.category,
      daily_rate_paise: nextRate,
      rate_configured: nextRate !== null,
      description: body.description !== undefined ? body.description?.trim() || null : cur.description,
      is_active: body.isActive ?? cur.is_active,
      updated_at: nowIso()
    };
    await setDoc(doc(db, "vessels", id), updated);
    await writeAudit(admin, {
      action: "vessel_updated",
      module: "vessels",
      entityType: "vessel",
      entityId: id,
      details: { newRatePaise: nextRate }
    });
    return { data: updated } as T;
  }

  const vslStockMatch = pathname.match(/^\/api\/vessels\/([^/]+)\/stock$/);
  if (vslStockMatch && method === "POST") {
    assertPerm(admin, "vessels.manage");
    const id = vslStockMatch[1];
    const delta = Number(body.delta);
    const updated = await runTransaction(db, async (tx) => {
      const refDoc = doc(db, "vessels", id);
      const snap = await tx.get(refDoc);
      if (!snap.exists()) throw Object.assign(new Error("Vessel not found"), { status: 404 });
      const cur = snap.data();
      let newAvail = Number(cur.available_stock);
      let newInit = Number(cur.initial_stock);
      let newDamaged = Number(cur.damaged_stock || 0);
      let movementType = delta > 0 ? "adjustment_add" : "adjustment_remove";

      if (body.target === "repair_from_damaged") {
        const restoreQty = Math.abs(delta);
        if (restoreQty > newDamaged) {
          throw Object.assign(new Error(`Cannot restore ${restoreQty}; only ${newDamaged} damaged`), { status: 400 });
        }
        newDamaged -= restoreQty;
        newAvail += restoreQty;
        movementType = "repair_restore";
      } else {
        newAvail += delta;
        newInit += delta;
        if (newAvail < 0 || newInit < 0) {
          throw Object.assign(new Error("Stock quantities cannot become negative"), { status: 400 });
        }
      }
      const next = { ...cur, initial_stock: newInit, available_stock: newAvail, damaged_stock: newDamaged, updated_at: nowIso() };
      tx.set(refDoc, next);
      tx.set(doc(db, "vessel_stock_movements", newId()), {
        vessel_id: id,
        movement_type: movementType,
        quantity_delta: delta,
        balance_after: newAvail,
        reference_type: "stock_adjustment",
        notes: String(body.reason || ""),
        created_by: admin.id,
        created_by_name: admin.fullName,
        created_at: nowIso()
      });
      writeAuditTx(tx, admin, {
        action: "vessel_stock_adjusted",
        module: "vessels",
        entityType: "vessel",
        entityId: id,
        details: { delta, newAvailable: newAvail, reason: body.reason }
      });
      return { id, ...next };
    });
    return { data: updated } as T;
  }

  const vslHistMatch = pathname.match(/^\/api\/vessels\/([^/]+)\/history$/);
  if (vslHistMatch && method === "GET") {
    assertPerm(admin, "vessels.view");
    const id = vslHistMatch[1];
    const [movements, issues] = await Promise.all([
      getAllDocs<Record<string, any>>("vessel_stock_movements"),
      getAllDocs<Record<string, any>>("vessel_issues")
    ]);
    return {
      movements: movements
        .filter((m) => m.vessel_id === id)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
      issues: issues.filter((vi) => ((vi.items as any[]) || []).some((it) => it.vessel_id === id))
    } as T;
  }

  // ---------------- VESSEL ISSUE & RECEIVE ----------------
  if (pathname === "/api/vessel-issues" && method === "GET") {
    assertPerm(admin, "vessels.view", "vessel_issue.manage", "vessel_receive.manage");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    let rows = await getAllDocs<Record<string, any>>("vessel_issues");
    if (search) {
      rows = rows.filter(
        (vi) =>
          String(vi.customer_name).toLowerCase().includes(search) ||
          String(vi.contact_number).includes(search) ||
          String(vi.issue_code).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)));
    return { data: rows } as T;
  }

  if (pathname === "/api/vessel-issues" && method === "POST") {
    assertPerm(admin, "vessel_issue.manage");
    const issueDate = String(body.issueDate).slice(0, 10);
    const expectedReturnDate = String(body.expectedReturnDate).slice(0, 10);
    const rentalSetting = await getDocById<Record<string, any>>("app_settings", "rental_day_rule");
    const mode: RentalDayMode = rentalSetting?.value_json?.mode || "inclusive";
    const rentalDays = calculateRentalDays(issueDate, expectedReturnDate, mode);

    const qtyMap = new Map<string, number>();
    for (const it of body.items as Array<{ vesselId: string; issuedQty: number }>) {
      qtyMap.set(it.vesselId, (qtyMap.get(it.vesselId) || 0) + Number(it.issuedQty));
    }

    const customer = await findOrCreateCustomer({
      customerId: body.customerId,
      name: body.customerName,
      mobile: body.contactNumber,
      location: body.location
    });
    const advancePaise = Number(body.advancePaymentPaise || 0);
    const account = advancePaise > 0 ? await resolveAccount(body.paymentMode || "cash", body.accountId) : null;

    const out = await runTransaction(db, async (tx) => {
      const preparedItems: Array<Record<string, any>> = [];
      let totalRentalPaise = 0;

      for (const [vesselId, issuedQty] of qtyMap.entries()) {
        const vRef = doc(db, "vessels", vesselId);
        const vSnap = await tx.get(vRef);
        if (!vSnap.exists() || !vSnap.data().is_active) {
          throw Object.assign(new Error("Selected vessel is inactive or missing"), { status: 400 });
        }
        const v = vSnap.data();
        if (!v.rate_configured || v.daily_rate_paise === null) {
          throw Object.assign(
            new Error(`Daily rental rate for "${v.name_ta}" is not configured yet.`),
            { status: 400 }
          );
        }
        if (issuedQty > Number(v.available_stock)) {
          throw Object.assign(
            new Error(`Insufficient stock for "${v.name_ta}": requested ${issuedQty}, available ${v.available_stock}`),
            { status: 400 }
          );
        }
        const dailyRatePaise = Number(v.daily_rate_paise);
        const itemTotalPaise = calculateVesselItemRental(issuedQty, dailyRatePaise, rentalDays);
        totalRentalPaise += itemTotalPaise;
        const availAfter = Number(v.available_stock) - issuedQty;
        tx.update(vRef, { available_stock: availAfter, updated_at: nowIso() });

        preparedItems.push({
          id: newId(),
          vessel_id: vesselId,
          vessel_code: v.vessel_code,
          vessel_name_ta_snapshot: v.name_ta,
          vessel_name_en_snapshot: v.name_en,
          issued_qty: issuedQty,
          daily_rate_paise: dailyRatePaise,
          rental_days: rentalDays,
          item_total_paise: itemTotalPaise,
          returned_usable_qty: 0,
          damaged_qty: 0,
          missing_qty: 0,
          remaining_qty: issuedQty,
          availAfter
        });
      }

      if (advancePaise > totalRentalPaise) {
        throw Object.assign(new Error("Advance payment cannot exceed total vessel rental"), { status: 400 });
      }
      const balancePaise = totalRentalPaise - advancePaise;
      const paymentStatus = computePaymentStatus(totalRentalPaise, advancePaise, advancePaise);
      const issueId = newId();
      const issueCode = genCode("VI");
      const ts = nowIso();

      const issueDoc = {
        id: issueId,
        issue_code: issueCode,
        customer_id: customer.id,
        customer_name: customer.name,
        contact_number: customer.mobile,
        location: body.location?.trim() || customer.location || null,
        booking_id: body.bookingId || null,
        issue_date: issueDate,
        expected_return_date: expectedReturnDate,
        actual_return_date: null,
        rental_days: rentalDays,
        total_rental_paise: totalRentalPaise,
        advance_paid_paise: advancePaise,
        total_paid_paise: advancePaise,
        balance_paise: balancePaise,
        payment_status: paymentStatus,
        issue_status: "issued",
        issued_by: admin.id,
        issued_by_name: admin.fullName,
        notes: body.notes?.trim() || null,
        items: preparedItems.map(({ availAfter: _a, ...rest }) => rest),
        created_at: ts,
        updated_at: ts
      };
      tx.set(doc(db, "vessel_issues", issueId), issueDoc);

      for (const item of preparedItems) {
        tx.set(doc(db, "vessel_stock_movements", newId()), {
          vessel_id: item.vessel_id,
          movement_type: "issue",
          quantity_delta: -item.issued_qty,
          balance_after: item.availAfter,
          reference_type: "vessel_issue",
          reference_id: issueId,
          notes: `Issued to ${customer.name} (${issueCode}) for ${rentalDays} days`,
          created_by: admin.id,
          created_by_name: admin.fullName,
          created_at: ts
        });
      }

      if (advancePaise > 0 && account) {
        const payId = newId();
        const payCode = genCode("VPAY");
        tx.set(doc(db, "vessel_payments", payId), {
          id: payId,
          payment_code: payCode,
          issue_id: issueId,
          issue_code: issueCode,
          customer_id: customer.id,
          customer_name: customer.name,
          payment_date: issueDate,
          amount_paise: advancePaise,
          payment_mode: body.paymentMode || "cash",
          transaction_ref: body.transactionRef || null,
          idempotency_key: body.idempotencyKey || null,
          account_id: account.id,
          account_name: account.name_en,
          is_advance: true,
          is_reversal: false,
          notes: "Vessel rental advance payment",
          received_by: admin.id,
          received_by_name: admin.fullName,
          created_at: ts
        });

        addIncomeTx(tx, admin, {
          incomeDate: issueDate,
          category: "Vessel Rental Income",
          description: `Vessel rental advance ${issueCode} (${customer.name})`,
          amountPaise: advancePaise,
          paymentMode: body.paymentMode || "cash",
          transactionRef: body.transactionRef,
          accountId: account.id,
          accountName: account.name_en,
          sourceType: "vessel_payment",
          sourceId: payId
        });

        addLedgerTx(tx, admin, {
          txnDate: issueDate,
          accountId: account.id,
          accountName: account.name_en,
          direction: "credit",
          amountPaise: advancePaise,
          category: "Vessel Rental Income",
          description: `Vessel advance ${issueCode} - ${customer.name}`,
          referenceType: "vessel_payment",
          referenceId: payId,
          paymentMode: body.paymentMode || "cash",
          transactionRef: body.transactionRef
        });
      }

      const receipt = addReceiptTx(tx, admin, {
        receiptType: "vessel_issue",
        referenceType: "vessel_issue",
        referenceId: issueId,
        customerId: customer.id,
        customerName: customer.name,
        receiptDate: issueDate,
        totalAmountPaise: totalRentalPaise,
        paidAmountPaise: advancePaise,
        balanceAmountPaise: balancePaise,
        paymentMode: body.paymentMode || "cash",
        language: body.language || "en",
        payload: {
          issueCode,
          issueDate,
          expectedReturnDate,
          rentalDays,
          items: preparedItems.map((i) => ({
            nameTa: i.vessel_name_ta_snapshot,
            nameEn: i.vessel_name_en_snapshot,
            qty: i.issued_qty,
            dailyRatePaise: i.daily_rate_paise,
            rentalDays,
            itemTotalPaise: i.item_total_paise
          }))
        }
      });

      writeAuditTx(tx, admin, {
        action: "vessel_issued",
        module: "vessel_issues",
        entityType: "vessel_issue",
        entityId: issueId,
        details: { issueCode, rentalDays, totalRentalPaise }
      });

      return { issue: issueDoc, items: preparedItems, receipt };
    });

    return { data: out.issue, items: out.items, receipt: out.receipt } as T;
  }

  const viDetailMatch = pathname.match(/^\/api\/vessel-issues\/([^/]+)$/);
  if (viDetailMatch && method === "GET") {
    assertPerm(admin, "vessels.view", "vessel_issue.manage", "vessel_receive.manage");
    const id = viDetailMatch[1];
    const issue = await getDocById<Record<string, any>>("vessel_issues", id);
    if (!issue) throw Object.assign(new Error("Vessel issue not found"), { status: 404 });
    const [returns, payments, receipts] = await Promise.all([
      getAllDocs<Record<string, any>>("vessel_returns"),
      getAllDocs<Record<string, any>>("vessel_payments"),
      getAllDocs<Record<string, any>>("receipts")
    ]);
    const retIds = new Set(returns.filter((r) => r.issue_id === id).map((r) => r.id));
    const payIds = new Set(payments.filter((p) => p.issue_id === id).map((p) => p.id));
    return {
      data: issue,
      items: (issue.items || []).map((it: any) => ({
        ...it,
        remaining_qty:
          Number(it.issued_qty) -
          Number(it.returned_usable_qty || 0) -
          Number(it.damaged_qty || 0) -
          Number(it.missing_qty || 0)
      })),
      returns: returns.filter((r) => r.issue_id === id),
      payments: payments.filter((p) => p.issue_id === id),
      receipts: receipts
        .filter(
          (r) =>
            (r.reference_type === "vessel_issue" && r.reference_id === id) ||
            (r.reference_type === "vessel_return" && retIds.has(r.reference_id)) ||
            (r.reference_type === "vessel_payment" && payIds.has(r.reference_id))
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    } as T;
  }

  const viRetMatch = pathname.match(/^\/api\/vessel-issues\/([^/]+)\/returns$/);
  if (viRetMatch && method === "POST") {
    assertPerm(admin, "vessel_receive.manage");
    const id = viRetMatch[1];
    const returnDate = String(body.returnDate).slice(0, 10);

    const out = await runTransaction(db, async (tx) => {
      const issueRef = doc(db, "vessel_issues", id);
      const issueSnap = await tx.get(issueRef);
      if (!issueSnap.exists()) throw Object.assign(new Error("Vessel issue not found"), { status: 404 });
      const issue = issueSnap.data();
      const items: Array<Record<string, any>> = [...(issue.items || [])];

      const returnId = newId();
      const returnCode = genCode("VR");
      const receiptItems: Array<Record<string, any>> = [];
      const ts = nowIso();

      for (const reqItem of body.items as Array<{
        issueItemId: string;
        returnedUsableQty: number;
        damagedQty: number;
        missingQty: number;
      }>) {
        const totalInRet = reqItem.returnedUsableQty + reqItem.damagedQty + reqItem.missingQty;
        if (totalInRet === 0) continue;

        const idx = items.findIndex((it) => it.id === reqItem.issueItemId);
        if (idx === -1) throw Object.assign(new Error("Vessel issue item not found"), { status: 404 });
        const ii = items[idx];
        const outstanding =
          Number(ii.issued_qty) -
          Number(ii.returned_usable_qty || 0) -
          Number(ii.damaged_qty || 0) -
          Number(ii.missing_qty || 0);
        if (totalInRet > outstanding) {
          throw Object.assign(
            new Error(`Return quantity (${totalInRet}) exceeds remaining (${outstanding}) for ${ii.vessel_name_ta_snapshot}`),
            { status: 400 }
          );
        }

        const vRef = doc(db, "vessels", ii.vessel_id);
        const vSnap = await tx.get(vRef);
        const v = vSnap.data()!;
        const nextAvail = Number(v.available_stock) + reqItem.returnedUsableQty;

        tx.update(vRef, {
          available_stock: nextAvail,
          damaged_stock: Number(v.damaged_stock || 0) + reqItem.damagedQty,
          missing_stock: Number(v.missing_stock || 0) + reqItem.missingQty,
          updated_at: ts
        });

        items[idx] = {
          ...ii,
          returned_usable_qty: Number(ii.returned_usable_qty || 0) + reqItem.returnedUsableQty,
          damaged_qty: Number(ii.damaged_qty || 0) + reqItem.damagedQty,
          missing_qty: Number(ii.missing_qty || 0) + reqItem.missingQty,
          remaining_qty: outstanding - totalInRet
        };

        if (reqItem.returnedUsableQty > 0) {
          tx.set(doc(db, "vessel_stock_movements", newId()), {
            vessel_id: ii.vessel_id,
            movement_type: "return_usable",
            quantity_delta: reqItem.returnedUsableQty,
            balance_after: nextAvail,
            reference_type: "vessel_return",
            reference_id: returnId,
            notes: `Usable return from ${issue.issue_code}`,
            created_by: admin.id,
            created_by_name: admin.fullName,
            created_at: ts
          });
        }
        if (reqItem.damagedQty > 0) {
          tx.set(doc(db, "vessel_stock_movements", newId()), {
            vessel_id: ii.vessel_id,
            movement_type: "return_damaged",
            quantity_delta: reqItem.damagedQty,
            balance_after: nextAvail,
            reference_type: "vessel_return",
            reference_id: returnId,
            notes: `Damaged return from ${issue.issue_code}`,
            created_by: admin.id,
            created_by_name: admin.fullName,
            created_at: ts
          });
        }
        if (reqItem.missingQty > 0) {
          tx.set(doc(db, "vessel_stock_movements", newId()), {
            vessel_id: ii.vessel_id,
            movement_type: "mark_missing",
            quantity_delta: reqItem.missingQty,
            balance_after: nextAvail,
            reference_type: "vessel_return",
            reference_id: returnId,
            notes: `Confirmed missing in ${issue.issue_code}`,
            created_by: admin.id,
            created_by_name: admin.fullName,
            created_at: ts
          });
        }

        receiptItems.push({
          vesselNameTa: ii.vessel_name_ta_snapshot,
          issuedQty: ii.issued_qty,
          returnedUsableQty: reqItem.returnedUsableQty,
          damagedQty: reqItem.damagedQty,
          missingQty: reqItem.missingQty,
          remainingQty: outstanding - totalInRet
        });
      }

      if (receiptItems.length === 0) {
        throw Object.assign(new Error("At least one return quantity must be > 0"), { status: 400 });
      }

      const totalRemaining = items.reduce(
        (s, it) =>
          s +
          (Number(it.issued_qty) -
            Number(it.returned_usable_qty || 0) -
            Number(it.damaged_qty || 0) -
            Number(it.missing_qty || 0)),
        0
      );
      const nextStatus = totalRemaining === 0 ? "returned" : "partially_returned";

      tx.set(doc(db, "vessel_returns", returnId), {
        id: returnId,
        return_code: returnCode,
        issue_id: id,
        issue_code: issue.issue_code,
        customer_id: issue.customer_id,
        customer_name: issue.customer_name,
        return_date: returnDate,
        received_by: admin.id,
        received_by_name: admin.fullName,
        notes: body.notes || null,
        items: receiptItems,
        created_at: ts
      });

      tx.update(issueRef, {
        items,
        issue_status: nextStatus,
        actual_return_date: returnDate,
        updated_at: ts
      });

      const receipt = addReceiptTx(tx, admin, {
        receiptType: "vessel_return",
        referenceType: "vessel_return",
        referenceId: returnId,
        customerId: issue.customer_id,
        customerName: issue.customer_name,
        receiptDate: returnDate,
        totalAmountPaise: Number(issue.total_rental_paise),
        paidAmountPaise: Number(issue.total_paid_paise),
        balanceAmountPaise: Number(issue.balance_paise),
        language: body.language || "en",
        payload: {
          returnCode,
          issueCode: issue.issue_code,
          returnDate,
          items: receiptItems,
          remainingPendingItems: totalRemaining
        }
      });

      writeAuditTx(tx, admin, {
        action: "vessel_returned",
        module: "vessel_returns",
        entityType: "vessel_return",
        entityId: returnId,
        details: { returnCode, issueCode: issue.issue_code, totalRemaining, issueStatus: nextStatus }
      });

      return { returnId, returnCode, issueStatus: nextStatus, totalRemaining, receipt };
    });

    return { data: out } as T;
  }

  const viPayMatch = pathname.match(/^\/api\/vessel-issues\/([^/]+)\/payments$/);
  if (viPayMatch && method === "POST") {
    assertPerm(admin, "payments.manage");
    const id = viPayMatch[1];
    const paymentDate = String(body.paymentDate || getTodayIST()).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    const account = await resolveAccount(body.paymentMode, body.accountId);

    const out = await runTransaction(db, async (tx) => {
      if (body.idempotencyKey) {
        const idemRef = doc(db, "idempotency_locks", body.idempotencyKey);
        if ((await tx.get(idemRef)).exists()) {
          throw Object.assign(new Error("Duplicate payment request detected"), { status: 409 });
        }
        tx.set(idemRef, { reference_type: "vessel_payment", created_at: nowIso() });
      }

      const issueRef = doc(db, "vessel_issues", id);
      const issueSnap = await tx.get(issueRef);
      if (!issueSnap.exists()) throw Object.assign(new Error("Vessel issue not found"), { status: 404 });
      const issue = issueSnap.data();
      if (amountPaise > Number(issue.balance_paise)) {
        throw Object.assign(new Error("Payment exceeds remaining balance"), { status: 400 });
      }

      const payId = newId();
      const payCode = genCode("VPAY");
      const paymentDoc = {
        id: payId,
        payment_code: payCode,
        issue_id: id,
        issue_code: issue.issue_code,
        customer_id: issue.customer_id,
        customer_name: issue.customer_name,
        payment_date: paymentDate,
        amount_paise: amountPaise,
        payment_mode: body.paymentMode,
        transaction_ref: body.transactionRef || null,
        idempotency_key: body.idempotencyKey || null,
        account_id: account.id,
        account_name: account.name_en,
        is_advance: Boolean(body.isAdvance),
        is_reversal: false,
        notes: body.notes || null,
        received_by: admin.id,
        received_by_name: admin.fullName,
        created_at: nowIso()
      };
      tx.set(doc(db, "vessel_payments", payId), paymentDoc);

      const totalRental = Number(issue.total_rental_paise);
      const nextPaid = Number(issue.total_paid_paise) + amountPaise;
      const nextBalance = totalRental - nextPaid;
      const nextStatus = computePaymentStatus(totalRental, nextPaid, Number(issue.advance_paid_paise));
      const updatedIssue = {
        ...issue,
        total_paid_paise: nextPaid,
        balance_paise: nextBalance,
        payment_status: nextStatus,
        updated_at: nowIso()
      };
      tx.set(issueRef, updatedIssue);

      addIncomeTx(tx, admin, {
        incomeDate: paymentDate,
        category: "Vessel Rental Income",
        description: `Vessel payment ${payCode} for ${issue.issue_code} (${issue.customer_name})`,
        amountPaise,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef,
        accountId: account.id,
        accountName: account.name_en,
        sourceType: "vessel_payment",
        sourceId: payId
      });

      addLedgerTx(tx, admin, {
        txnDate: paymentDate,
        accountId: account.id,
        accountName: account.name_en,
        direction: "credit",
        amountPaise,
        category: "Vessel Rental Income",
        description: `Vessel rental payment ${issue.issue_code} - ${issue.customer_name}`,
        referenceType: "vessel_payment",
        referenceId: payId,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef
      });

      const receipt = addReceiptTx(tx, admin, {
        receiptType: "vessel_rental",
        referenceType: "vessel_payment",
        referenceId: payId,
        customerId: issue.customer_id,
        customerName: issue.customer_name,
        receiptDate: paymentDate,
        totalAmountPaise: totalRental,
        paidAmountPaise: amountPaise,
        balanceAmountPaise: nextBalance,
        paymentMode: body.paymentMode,
        language: body.language || "en",
        payload: {
          issueCode: issue.issue_code,
          paymentCode: payCode,
          totalPaidPaise: nextPaid,
          balancePaise: nextBalance
        }
      });

      writeAuditTx(tx, admin, {
        action: "vessel_payment_collected",
        module: "payments",
        entityType: "vessel_payment",
        entityId: payId,
        details: { issueCode: issue.issue_code, amountPaise }
      });

      return { payment: paymentDoc, issue: { id, ...updatedIssue }, receipt };
    });

    return { data: out } as T;
  }

  // ---------------- CUSTOMERS ----------------
  if (pathname === "/api/customers" && method === "GET") {
    assertPerm(admin, "customers.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const [customers, bookings, issues] = await Promise.all([
      getAllDocs<Record<string, any>>("customers"),
      getAllDocs<Record<string, any>>("bookings"),
      getAllDocs<Record<string, any>>("vessel_issues")
    ]);
    let rows: Array<Record<string, any>> = customers.map((c) => {
      const cBks = bookings.filter((b) => b.customer_id === c.id);
      const cVis = issues.filter((vi) => vi.customer_id === c.id);
      const outBk = cBks
        .filter((b) => b.booking_status !== "cancelled")
        .reduce((s, b) => s + Number(b.remaining_balance_paise || 0), 0);
      const outVi = cVis.reduce((s, vi) => s + Number(vi.balance_paise || 0), 0);
      return {
        ...c,
        booking_count: cBks.length,
        vessel_issue_count: cVis.length,
        outstanding_balance_paise: outBk + outVi
      };
    });
    if (search) {
      rows = rows.filter(
        (c) =>
          String(c.name).toLowerCase().includes(search) ||
          String(c.mobile).includes(search) ||
          String(c.customer_code).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: rows } as T;
  }

  if (pathname === "/api/customers" && method === "POST") {
    assertPerm(admin, "customers.manage");
    const cust = await findOrCreateCustomer({
      name: body.name,
      mobile: body.mobile,
      location: body.location,
      address: body.address
    });
    await writeAudit(admin, {
      action: "customer_created",
      module: "customers",
      entityType: "customer",
      entityId: cust.id
    });
    return { data: cust } as T;
  }

  const custMatch = pathname.match(/^\/api\/customers\/([^/]+)$/);
  if (custMatch && method === "GET") {
    assertPerm(admin, "customers.view");
    const id = custMatch[1];
    const cust = await getDocById<Record<string, any>>("customers", id);
    if (!cust) throw Object.assign(new Error("Customer not found"), { status: 404 });
    const [bookings, issues, returns, bkPays, viPays, receipts] = await Promise.all([
      getAllDocs<Record<string, any>>("bookings"),
      getAllDocs<Record<string, any>>("vessel_issues"),
      getAllDocs<Record<string, any>>("vessel_returns"),
      getAllDocs<Record<string, any>>("booking_payments"),
      getAllDocs<Record<string, any>>("vessel_payments"),
      getAllDocs<Record<string, any>>("receipts")
    ]);
    return {
      data: cust,
      bookings: bookings.filter((b) => b.customer_id === id),
      vesselIssues: issues.filter((vi) => vi.customer_id === id),
      vesselReturns: returns.filter((vr) => vr.customer_id === id),
      payments: ([
        ...bkPays.filter((p) => p.customer_id === id).map((p) => ({ ...p, source: "booking" })),
        ...viPays.filter((p) => p.customer_id === id).map((p) => ({ ...p, source: "vessel" }))
      ] as Array<Record<string, any>>).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
      receipts: receipts.filter((r) => r.customer_id === id)
    } as T;
  }

  // ---------------- CENTRAL PAYMENTS, RECEIPTS, INCOME, EXPENSES, DONATIONS, ACCOUNTS ----------------
  if (pathname === "/api/finance/payments" && method === "GET") {
    assertPerm(admin, "payments.manage", "reports.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const [bkPays, viPays, donations] = await Promise.all([
      getAllDocs<Record<string, any>>("booking_payments"),
      getAllDocs<Record<string, any>>("vessel_payments"),
      getAllDocs<Record<string, any>>("donations")
    ]);
    let combined: Array<Record<string, any>> = [
      ...bkPays.map((p) => ({ ...p, payment_source: "booking", reference_code: p.booking_code })),
      ...viPays.map((p) => ({ ...p, payment_source: "vessel", reference_code: p.issue_code })),
      ...donations.map((d) => ({
        ...d,
        payment_code: d.donation_code,
        payment_source: "donation",
        reference_code: d.donation_code,
        customer_name: d.donor_name,
        payment_date: d.donation_date
      }))
    ];
    if (search) {
      combined = combined.filter(
        (c) =>
          String(c.customer_name).toLowerCase().includes(search) ||
          String(c.payment_code).toLowerCase().includes(search) ||
          String(c.reference_code || "").toLowerCase().includes(search)
      );
    }
    combined.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: combined.slice(0, 200) } as T;
  }

  if (pathname === "/api/finance/receipts" && method === "GET") {
    assertPerm(admin, "payments.manage", "bookings.view", "vessels.view", "reports.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    let rows = await getAllDocs<Record<string, any>>("receipts");
    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.receipt_number).toLowerCase().includes(search) ||
          String(r.customer_name).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: rows.slice(0, 200) } as T;
  }

  const rcptReprintMatch = pathname.match(/^\/api\/finance\/receipts\/([^/]+)\/reprint$/);
  if (rcptReprintMatch && method === "POST") {
    assertPerm(admin, "payments.manage", "bookings.view", "vessels.view");
    const id = rcptReprintMatch[1];
    const cur = await getDocById<Record<string, any>>("receipts", id);
    if (!cur) throw Object.assign(new Error("Receipt not found"), { status: 404 });
    const nextCount = Number(cur.reprint_count || 0) + 1;
    await updateDoc(doc(db, "receipts", id), { reprint_count: nextCount });
    await writeAudit(admin, {
      action: "receipt_reprinted",
      module: "receipts",
      entityType: "receipt",
      entityId: id
    });
    return { data: { ...cur, reprint_count: nextCount } } as T;
  }

  if (pathname === "/api/finance/income" && method === "GET") {
    assertPerm(admin, "income.manage", "reports.view");
    const category = url.searchParams.get("category") || "";
    const today = getTodayIST();
    const monthStart = `${today.slice(0, 7)}-01`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const all = await getAllDocs<Record<string, any>>("income");
    const posted = all.filter((i) => i.status === "posted");
    const filtered = (category ? all.filter((i) => i.category === category) : all).sort((a, b) =>
      String(b.income_date).localeCompare(String(a.income_date))
    );
    return {
      data: filtered,
      summary: {
        dailyPaise: posted.filter((i) => i.income_date === today).reduce((s, i) => s + Number(i.amount_paise), 0),
        monthlyPaise: posted
          .filter((i) => i.income_date >= monthStart && i.income_date <= today)
          .reduce((s, i) => s + Number(i.amount_paise), 0),
        yearlyPaise: posted
          .filter((i) => i.income_date >= yearStart && i.income_date <= today)
          .reduce((s, i) => s + Number(i.amount_paise), 0)
      }
    } as T;
  }

  if (pathname === "/api/finance/income" && method === "POST") {
    assertPerm(admin, "income.manage");
    const incomeDate = String(body.incomeDate).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    const account = await resolveAccount(body.paymentMode, body.accountId);
    const out = await runTransaction(db, async (tx) => {
      const inc = addIncomeTx(tx, admin, {
        incomeDate,
        category: body.category,
        description: String(body.description).trim(),
        amountPaise,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef,
        accountId: account.id,
        accountName: account.name_en,
        sourceType: "manual",
        status: body.status || "posted",
        notes: body.notes
      });
      let receipt = null;
      if ((body.status || "posted") === "posted") {
        addLedgerTx(tx, admin, {
          txnDate: incomeDate,
          accountId: account.id,
          accountName: account.name_en,
          direction: "credit",
          amountPaise,
          category: body.category,
          description: String(body.description).trim(),
          referenceType: "income",
          referenceId: inc.id,
          paymentMode: body.paymentMode,
          transactionRef: body.transactionRef
        });
        receipt = addReceiptTx(tx, admin, {
          receiptType: "general_income",
          referenceType: "income",
          referenceId: inc.id,
          customerName: String(body.description).trim(),
          receiptDate: incomeDate,
          totalAmountPaise: amountPaise,
          paidAmountPaise: amountPaise,
          balanceAmountPaise: 0,
          paymentMode: body.paymentMode,
          language: body.language || "en",
          payload: { category: body.category, description: body.description }
        });
      }
      writeAuditTx(tx, admin, {
        action: "income_created",
        module: "income",
        entityType: "income",
        entityId: inc.id,
        details: { category: body.category, amountPaise }
      });
      return { income: inc, receipt };
    });
    return { data: out.income, receipt: out.receipt } as T;
  }

  const incRevMatch = pathname.match(/^\/api\/finance\/income\/([^/]+)\/reverse$/);
  if (incRevMatch && method === "POST") {
    assertPerm(admin, "income.manage");
    const id = incRevMatch[1];
    await runTransaction(db, async (tx) => {
      const refDoc = doc(db, "income", id);
      const snap = await tx.get(refDoc);
      if (!snap.exists()) throw Object.assign(new Error("Income entry not found"), { status: 404 });
      const cur = snap.data();
      if (cur.status !== "posted") throw Object.assign(new Error("Only posted income can be reversed"), { status: 400 });
      tx.update(refDoc, { status: "reversed", updated_at: nowIso() });
      addLedgerTx(tx, admin, {
        txnDate: getTodayIST(),
        accountId: cur.account_id,
        accountName: cur.account_name,
        direction: "debit",
        amountPaise: Number(cur.amount_paise),
        category: `${cur.category} (Reversal)`,
        description: `Reversal of ${cur.income_code}: ${body.reason || "Adjustment"}`,
        referenceType: "income_reversal",
        referenceId: id,
        paymentMode: cur.payment_mode,
        isReversal: true
      });
      writeAuditTx(tx, admin, {
        action: "income_reversed",
        module: "income",
        entityType: "income",
        entityId: id
      });
    });
    return { ok: true } as T;
  }

  if (pathname === "/api/finance/expenses" && method === "GET") {
    assertPerm(admin, "expenses.manage", "reports.view");
    const category = url.searchParams.get("category") || "";
    let rows = await getAllDocs<Record<string, any>>("expenses");
    if (category) rows = rows.filter((e) => e.category === category);
    rows.sort((a, b) => String(b.expense_date).localeCompare(String(a.expense_date)));
    return { data: rows } as T;
  }

  if (pathname === "/api/finance/expenses" && method === "POST") {
    assertPerm(admin, "expenses.manage");
    const expenseDate = String(body.expenseDate).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    const account = await resolveAccount(body.paymentMode, body.accountId);
    const exp = await runTransaction(db, async (tx) => {
      const id = newId();
      const expenseCode = genCode("EXP");
      const record = {
        id,
        expense_code: expenseCode,
        expense_date: expenseDate,
        category: body.category,
        description: String(body.description).trim(),
        amount_paise: amountPaise,
        payment_mode: body.paymentMode,
        account_id: account.id,
        account_name: account.name_en,
        bill_attachment_path: body.billAttachmentPath || null,
        bill_attachment_name: body.billAttachmentName || null,
        status: "posted",
        notes: body.notes || null,
        created_by: admin.id,
        created_by_name: admin.fullName,
        created_at: nowIso()
      };
      tx.set(doc(db, "expenses", id), record);
      addLedgerTx(tx, admin, {
        txnDate: expenseDate,
        accountId: account.id,
        accountName: account.name_en,
        direction: "debit",
        amountPaise,
        category: body.category,
        description: `${expenseCode}: ${record.description}`,
        referenceType: "expense",
        referenceId: id,
        paymentMode: body.paymentMode
      });
      writeAuditTx(tx, admin, {
        action: "expense_created",
        module: "expenses",
        entityType: "expense",
        entityId: id,
        details: { expenseCode, amountPaise }
      });
      return record;
    });
    return { data: exp } as T;
  }

  const expRevMatch = pathname.match(/^\/api\/finance\/expenses\/([^/]+)\/reverse$/);
  if (expRevMatch && method === "POST") {
    assertPerm(admin, "expenses.manage");
    const id = expRevMatch[1];
    await runTransaction(db, async (tx) => {
      const refDoc = doc(db, "expenses", id);
      const snap = await tx.get(refDoc);
      if (!snap.exists()) throw Object.assign(new Error("Expense not found"), { status: 404 });
      const cur = snap.data();
      if (cur.status !== "posted") throw Object.assign(new Error("Already reversed"), { status: 400 });
      tx.update(refDoc, { status: "reversed" });
      addLedgerTx(tx, admin, {
        txnDate: getTodayIST(),
        accountId: cur.account_id,
        accountName: cur.account_name,
        direction: "credit",
        amountPaise: Number(cur.amount_paise),
        category: `${cur.category} (Reversal)`,
        description: `Reversal of ${cur.expense_code}: ${body.reason || "Adjustment"}`,
        referenceType: "expense_reversal",
        referenceId: id,
        paymentMode: cur.payment_mode,
        isReversal: true
      });
      writeAuditTx(tx, admin, {
        action: "expense_reversed",
        module: "expenses",
        entityType: "expense",
        entityId: id
      });
    });
    return { ok: true } as T;
  }

  if (pathname === "/api/finance/expenses/upload-bill" && method === "POST") {
    assertPerm(admin, "expenses.manage");
    const cleanName = String(body.fileName || "bill").replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectPath = `temple-bills/${getTodayIST()}/${Date.now()}-${cleanName}`;
    try {
      const storage = getFirebaseStorage();
      await uploadString(ref(storage, objectPath), String(body.base64Data), "data_url");
      return { path: objectPath, fileName: cleanName } as T;
    } catch {
      return { path: `inline://${objectPath}`, fileName: cleanName } as T;
    }
  }

  if (pathname === "/api/finance/donations" && method === "GET") {
    assertPerm(admin, "donations.manage", "reports.view");
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    let rows = await getAllDocs<Record<string, any>>("donations");
    if (search) {
      rows = rows.filter(
        (d) =>
          String(d.donor_name).toLowerCase().includes(search) ||
          String(d.donation_code).toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(b.donation_date).localeCompare(String(a.donation_date)));
    return { data: rows } as T;
  }

  if (pathname === "/api/finance/donations" && method === "POST") {
    assertPerm(admin, "donations.manage");
    const donationDate = String(body.donationDate).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    const account = await resolveAccount(body.paymentMode, body.accountId);
    const customer = body.contactNumber?.trim()
      ? await findOrCreateCustomer({
          name: body.donorName,
          mobile: body.contactNumber,
          address: body.address
        })
      : null;

    const out = await runTransaction(db, async (tx) => {
      if (body.idempotencyKey) {
        const idemRef = doc(db, "idempotency_locks", body.idempotencyKey);
        if ((await tx.get(idemRef)).exists()) {
          throw Object.assign(new Error("Duplicate donation submission detected"), { status: 409 });
        }
        tx.set(idemRef, { reference_type: "donation", created_at: nowIso() });
      }
      const id = newId();
      const donationCode = genCode("DON");
      const donDoc = {
        id,
        donation_code: donationCode,
        customer_id: customer?.id || null,
        donor_name: String(body.donorName).trim(),
        contact_number: body.contactNumber || null,
        address: body.address || null,
        donation_date: donationDate,
        category: body.category || "General Donation",
        purpose: body.purpose || null,
        amount_paise: amountPaise,
        payment_mode: body.paymentMode,
        transaction_ref: body.transactionRef || null,
        idempotency_key: body.idempotencyKey || null,
        account_id: account.id,
        account_name: account.name_en,
        is_reversal: false,
        notes: body.notes || null,
        received_by: admin.id,
        received_by_name: admin.fullName,
        created_at: nowIso()
      };
      tx.set(doc(db, "donations", id), donDoc);

      addIncomeTx(tx, admin, {
        incomeDate: donationDate,
        category: "Donations",
        description: `Donation ${donationCode} from ${donDoc.donor_name}`,
        amountPaise,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef,
        accountId: account.id,
        accountName: account.name_en,
        sourceType: "donation",
        sourceId: id
      });

      addLedgerTx(tx, admin, {
        txnDate: donationDate,
        accountId: account.id,
        accountName: account.name_en,
        direction: "credit",
        amountPaise,
        category: "Donations",
        description: `Donation ${donationCode} - ${donDoc.donor_name}`,
        referenceType: "donation",
        referenceId: id,
        paymentMode: body.paymentMode,
        transactionRef: body.transactionRef
      });

      const receipt = addReceiptTx(tx, admin, {
        receiptType: "donation",
        referenceType: "donation",
        referenceId: id,
        customerId: customer?.id || null,
        customerName: donDoc.donor_name,
        receiptDate: donationDate,
        totalAmountPaise: amountPaise,
        paidAmountPaise: amountPaise,
        balanceAmountPaise: 0,
        paymentMode: body.paymentMode,
        language: body.language || "en",
        payload: { donationCode, category: donDoc.category, purpose: donDoc.purpose || "" }
      });

      writeAuditTx(tx, admin, {
        action: "donation_recorded",
        module: "donations",
        entityType: "donation",
        entityId: id,
        details: { donationCode, amountPaise }
      });

      return { donation: donDoc, receipt };
    });
    return { data: out.donation, receipt: out.receipt } as T;
  }

  // ---------------- ACCOUNTS & LEDGER ----------------
  if (
    (pathname === "/api/finance/accounts" || pathname === "/api/finance/accounts/reconciliation") &&
    method === "GET"
  ) {
    assertPerm(admin, "accounts.manage", "payments.manage", "reports.view");
    const [accounts, txns] = await Promise.all([
      getAllDocs<Record<string, any>>("financial_accounts"),
      getAllDocs<Record<string, any>>("financial_transactions")
    ]);
    const rows = accounts
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((acc) => {
        const accTxns = txns.filter((t) => t.account_id === acc.id);
        const credits = accTxns
          .filter((t) => t.direction === "credit")
          .reduce((s, t) => s + Number(t.amount_paise), 0);
        const debits = accTxns
          .filter((t) => t.direction === "debit")
          .reduce((s, t) => s + Number(t.amount_paise), 0);
        const closing = Number(acc.opening_balance_paise || 0) + credits - debits;
        return {
          ...acc,
          total_credits_paise: credits,
          total_debits_paise: debits,
          closing_balance_paise: closing,
          ledger_credits_paise: credits,
          ledger_debits_paise: debits,
          computed_closing_paise: closing,
          transaction_count: accTxns.length
        };
      });
    return { data: rows } as T;
  }

  if (pathname === "/api/finance/accounts" && method === "POST") {
    assertPerm(admin, "accounts.manage");
    const id = newId();
    const rec = {
      id,
      account_code: genShortCode("ACC"),
      name_en: String(body.nameEn).trim(),
      name_ta: String(body.nameTa).trim(),
      account_type: body.accountType,
      opening_balance_paise: Number(body.openingBalancePaise || 0),
      is_active: true,
      created_at: nowIso(),
      updated_at: nowIso()
    };
    await setDoc(doc(db, "financial_accounts", id), rec);
    await writeAudit(admin, {
      action: "account_created",
      module: "accounts",
      entityType: "financial_account",
      entityId: id
    });
    return { data: rec } as T;
  }

  if (pathname === "/api/finance/accounts/transfer" && method === "POST") {
    assertPerm(admin, "accounts.manage");
    if (body.fromAccountId === body.toAccountId) {
      throw Object.assign(new Error("Source and destination accounts must differ"), { status: 400 });
    }
    const transferDate = String(body.transferDate).slice(0, 10);
    const amountPaise = Number(body.amountPaise);
    await runTransaction(db, async (tx) => {
      const fromSnap = await tx.get(doc(db, "financial_accounts", body.fromAccountId));
      const toSnap = await tx.get(doc(db, "financial_accounts", body.toAccountId));
      if (!fromSnap.exists() || !toSnap.exists()) {
        throw Object.assign(new Error("Invalid account selected"), { status: 400 });
      }
      const fromName = fromSnap.data().name_en;
      const toName = toSnap.data().name_en;
      addLedgerTx(tx, admin, {
        txnDate: transferDate,
        accountId: body.fromAccountId,
        accountName: fromName,
        direction: "debit",
        amountPaise,
        category: "Account Transfer",
        description: `Transfer to ${toName}${body.notes ? ` - ${body.notes}` : ""}`,
        referenceType: "account_transfer",
        referenceId: body.toAccountId,
        paymentMode: "transfer"
      });
      addLedgerTx(tx, admin, {
        txnDate: transferDate,
        accountId: body.toAccountId,
        accountName: toName,
        direction: "credit",
        amountPaise,
        category: "Account Transfer",
        description: `Transfer from ${fromName}${body.notes ? ` - ${body.notes}` : ""}`,
        referenceType: "account_transfer",
        referenceId: body.fromAccountId,
        paymentMode: "transfer"
      });
      writeAuditTx(tx, admin, {
        action: "account_transfer",
        module: "accounts",
        details: { fromAccountId: body.fromAccountId, toAccountId: body.toAccountId, amountPaise }
      });
    });
    return { ok: true } as T;
  }

  const accLedgerMatch = pathname.match(/^\/api\/finance\/accounts\/([^/]+)\/ledger$/);
  if (accLedgerMatch && method === "GET") {
    assertPerm(admin, "accounts.manage", "reports.view");
    const rows = (await getAllDocs<Record<string, any>>("financial_transactions"))
      .filter((t) => t.account_id === accLedgerMatch[1])
      .sort((a, b) => String(b.txn_date).localeCompare(String(a.txn_date)));
    return { data: rows } as T;
  }

  // ---------------- 16 FINANCIAL & OPERATIONAL REPORTS ----------------
  const rptMatch = pathname.match(/^\/api\/reports\/([^/]+)$/);
  if (rptMatch && method === "GET") {
    assertPerm(admin, "reports.view");
    const reportType = rptMatch[1];
    const startDate = (url.searchParams.get("startDate") || "2000-01-01").slice(0, 10);
    const endDate = (url.searchParams.get("endDate") || "2099-12-31").slice(0, 10);
    const paymentStatus = url.searchParams.get("paymentStatus") || "";

    const [bookings, fnTypes, vesselIssues, vesselReturns, vessels, income, expenses, donations, txns, accounts] =
      await Promise.all([
        getAllDocs<Record<string, any>>("bookings"),
        getAllDocs<Record<string, any>>("function_types"),
        getAllDocs<Record<string, any>>("vessel_issues"),
        getAllDocs<Record<string, any>>("vessel_returns"),
        getAllDocs<Record<string, any>>("vessels"),
        getAllDocs<Record<string, any>>("income"),
        getAllDocs<Record<string, any>>("expenses"),
        getAllDocs<Record<string, any>>("donations"),
        getAllDocs<Record<string, any>>("financial_transactions"),
        getAllDocs<Record<string, any>>("financial_accounts")
      ]);
    const accTypeMap = new Map(accounts.map((a) => [a.id, a.account_type]));

    switch (reportType) {
      case "daily-booking":
      case "monthly-booking": {
        let rows = bookings.filter((b) => b.function_date >= startDate && b.function_date <= endDate);
        if (paymentStatus) rows = rows.filter((b) => b.payment_status === paymentStatus);
        return { reportType, rows } as T;
      }
      case "function-wise-collection": {
        const rows = fnTypes.map((ft) => {
          const matching = bookings.filter(
            (b) => b.function_type_id === ft.id && b.booking_status !== "cancelled" && b.function_date >= startDate && b.function_date <= endDate
          );
          return {
            name_en: ft.name_en,
            name_ta: ft.name_ta,
            booking_count: matching.length,
            total_booked_paise: matching.reduce((s, b) => s + Number(b.final_amount_paise), 0),
            total_collected_paise: matching.reduce((s, b) => s + Number(b.total_paid_paise), 0),
            total_balance_paise: matching.reduce((s, b) => s + Number(b.remaining_balance_paise), 0)
          };
        });
        return { reportType, rows } as T;
      }
      case "daily-vessel-issue":
        return {
          reportType,
          rows: vesselIssues
            .filter((vi) => vi.issue_date >= startDate && vi.issue_date <= endDate)
            .map(({ items: _i, ...rest }) => rest)
        } as T;
      case "vessel-return": {
        const rows = vesselReturns
          .filter((vr) => vr.return_date >= startDate && vr.return_date <= endDate)
          .flatMap((vr) =>
            (vr.items || []).map((it: any) => ({
              return_code: vr.return_code,
              return_date: vr.return_date,
              issue_code: vr.issue_code,
              customer_name: vr.customer_name,
              vessel_name_ta: it.vesselNameTa,
              returned_usable_qty: it.returnedUsableQty,
              damaged_qty: it.damagedQty,
              missing_qty: it.missingQty
            }))
          );
        return { reportType, rows } as T;
      }
      case "pending-vessel": {
        const rows = vesselIssues.flatMap((vi) =>
          (vi.items || [])
            .map((it: any) => ({
              issue_code: vi.issue_code,
              issue_date: vi.issue_date,
              expected_return_date: vi.expected_return_date,
              customer_name: vi.customer_name,
              contact_number: vi.contact_number,
              vessel_name_ta_snapshot: it.vessel_name_ta_snapshot,
              issued_qty: it.issued_qty,
              returned_qty: Number(it.returned_usable_qty || 0) + Number(it.damaged_qty || 0),
              missing_qty: Number(it.missing_qty || 0),
              pending_qty:
                Number(it.issued_qty) -
                Number(it.returned_usable_qty || 0) -
                Number(it.damaged_qty || 0) -
                Number(it.missing_qty || 0)
            }))
            .filter((r: any) => r.pending_qty > 0)
        );
        return { reportType, rows } as T;
      }
      case "vessel-rental-collection": {
        let rows = vesselIssues.filter((vi) => vi.issue_date >= startDate && vi.issue_date <= endDate);
        if (paymentStatus) rows = rows.filter((vi) => vi.payment_status === paymentStatus);
        return {
          reportType,
          rows: rows.map((vi) => ({
            issue_code: vi.issue_code,
            customer_name: vi.customer_name,
            issue_date: vi.issue_date,
            return_date: vi.actual_return_date || vi.expected_return_date,
            rental_days: vi.rental_days,
            total_rental_paise: vi.total_rental_paise,
            advance_paid_paise: vi.advance_paid_paise,
            additional_paid_paise: Number(vi.total_paid_paise) - Number(vi.advance_paid_paise),
            balance_paise: vi.balance_paise,
            payment_status: vi.payment_status
          }))
        } as T;
      }
      case "damaged-missing-vessel":
        return {
          reportType,
          rows: vessels.filter((v) => Number(v.damaged_stock || 0) > 0 || Number(v.missing_stock || 0) > 0)
        } as T;
      case "daily-income":
      case "monthly-income":
        return {
          reportType,
          rows: income.filter((i) => i.status === "posted" && i.income_date >= startDate && i.income_date <= endDate)
        } as T;
      case "expense":
        return {
          reportType,
          rows: expenses.filter((e) => e.status === "posted" && e.expense_date >= startDate && e.expense_date <= endDate)
        } as T;
      case "donation":
        return {
          reportType,
          rows: donations.filter((d) => !d.is_reversal && d.donation_date >= startDate && d.donation_date <= endDate)
        } as T;
      case "cash-account":
      case "bank-account": {
        const target = reportType === "cash-account" ? "cash" : "bank";
        return {
          reportType,
          rows: txns.filter(
            (t) =>
              accTypeMap.get(t.account_id) === target &&
              t.txn_date >= startDate &&
              t.txn_date <= endDate
          )
        } as T;
      }
      case "outstanding-payment":
        return {
          reportType,
          rows: [
            ...bookings
              .filter((b) => Number(b.remaining_balance_paise) > 0 && b.booking_status !== "cancelled")
              .map((b) => ({
                module: "Booking",
                reference_code: b.booking_code,
                customer_name: b.customer_name,
                contact_number: b.contact_number,
                ref_date: b.function_date,
                total_paise: b.final_amount_paise,
                paid_paise: b.total_paid_paise,
                balance_paise: b.remaining_balance_paise,
                payment_status: b.payment_status
              })),
            ...vesselIssues
              .filter((vi) => Number(vi.balance_paise) > 0)
              .map((vi) => ({
                module: "Vessel Rental",
                reference_code: vi.issue_code,
                customer_name: vi.customer_name,
                contact_number: vi.contact_number,
                ref_date: vi.issue_date,
                total_paise: vi.total_rental_paise,
                paid_paise: vi.total_paid_paise,
                balance_paise: vi.balance_paise,
                payment_status: vi.payment_status
              }))
          ]
        } as T;
      case "income-vs-expense": {
        const incMap: Record<string, number> = {};
        for (const i of income.filter((x) => x.status === "posted" && x.income_date >= startDate && x.income_date <= endDate)) {
          incMap[i.category] = (incMap[i.category] || 0) + Number(i.amount_paise);
        }
        const expMap: Record<string, number> = {};
        for (const e of expenses.filter((x) => x.status === "posted" && x.expense_date >= startDate && x.expense_date <= endDate)) {
          expMap[e.category] = (expMap[e.category] || 0) + Number(e.amount_paise);
        }
        const totalIncomePaise = Object.values(incMap).reduce((a, b) => a + b, 0);
        const totalExpensePaise = Object.values(expMap).reduce((a, b) => a + b, 0);
        return {
          reportType,
          incomeBreakdown: Object.entries(incMap).map(([category, total_paise]) => ({ category, total_paise })),
          expenseBreakdown: Object.entries(expMap).map(([category, total_paise]) => ({ category, total_paise })),
          summary: {
            totalIncomePaise,
            totalExpensePaise,
            netSurplusPaise: totalIncomePaise - totalExpensePaise
          }
        } as T;
      }
    }
  }

  // ---------------- FESTIVALS, USERS, AUDIT LOGS, SETTINGS ----------------
  if (pathname === "/api/admin/festivals" && method === "GET") {
    assertPerm(admin, "festivals.manage", "bookings.view");
    const rows = (await getAllDocs<Record<string, any>>("festivals_events")).sort((a, b) =>
      String(a.event_date).localeCompare(String(b.event_date))
    );
    return { data: rows } as T;
  }

  if (pathname === "/api/admin/festivals" && method === "POST") {
    assertPerm(admin, "festivals.manage");
    const id = newId();
    const rec = {
      id,
      event_code: genShortCode("EVT"),
      title_en: String(body.titleEn).trim(),
      title_ta: String(body.titleTa).trim(),
      event_date: String(body.eventDate).slice(0, 10),
      end_date: body.endDate ? String(body.endDate).slice(0, 10) : null,
      event_type: body.eventType,
      mandabam_id: body.mandabamId || null,
      blocks_mandabam: Boolean(body.blocksMandabam),
      budget_paise: Number(body.budgetPaise || 0),
      notes: body.notes || null,
      is_active: true,
      created_by: admin.id,
      created_at: nowIso(),
      updated_at: nowIso()
    };
    await setDoc(doc(db, "festivals_events", id), rec);
    await writeAudit(admin, {
      action: "festival_created",
      module: "festivals",
      entityType: "festival_event",
      entityId: id
    });
    return { data: rec } as T;
  }

  if (pathname === "/api/admin/users" && method === "GET") {
    assertPerm(admin, "users.manage");
    const rows = (await getAllDocs<Record<string, any>>("profiles")).sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at))
    );
    return { data: rows } as T;
  }

  if (pathname === "/api/admin/users" && method === "POST") {
    assertPerm(admin, "users.manage");
    const secondaryAuth = getSecondaryAuth();
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      String(body.email).trim().toLowerCase(),
      String(body.password)
    );
    await signOut(secondaryAuth);
    const roleDef = ROLE_DEFINITIONS[body.roleCode as RoleCode] || ROLE_DEFINITIONS.staff;
    const profile = {
      id: cred.user.uid,
      email: String(body.email).trim().toLowerCase(),
      full_name: String(body.fullName).trim(),
      phone: body.phone || null,
      role_code: roleDef.code,
      role_name_en: roleDef.name_en,
      role_name_ta: roleDef.name_ta,
      is_active: true,
      last_login_at: null,
      created_at: nowIso(),
      updated_at: nowIso()
    };
    await setDoc(doc(db, "profiles", cred.user.uid), profile);
    await writeAudit(admin, {
      action: "admin_user_created",
      module: "users",
      entityType: "profile",
      entityId: cred.user.uid,
      details: { email: profile.email, roleCode: roleDef.code }
    });
    return { data: profile } as T;
  }

  const usrMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (usrMatch && method === "PATCH") {
    assertPerm(admin, "users.manage");
    const id = usrMatch[1];
    const cur = await getDocById<Record<string, any>>("profiles", id);
    if (!cur) throw Object.assign(new Error("User not found"), { status: 404 });
    const roleDef = body.roleCode
      ? ROLE_DEFINITIONS[body.roleCode as RoleCode]
      : ROLE_DEFINITIONS[cur.role_code as RoleCode];
    const updated = {
      ...cur,
      full_name: body.fullName?.trim() ?? cur.full_name,
      phone: body.phone !== undefined ? body.phone : cur.phone,
      role_code: roleDef.code,
      role_name_en: roleDef.name_en,
      role_name_ta: roleDef.name_ta,
      is_active: body.isActive ?? cur.is_active,
      updated_at: nowIso()
    };
    await setDoc(doc(db, "profiles", id), updated);
    await writeAudit(admin, {
      action: "user_permissions_or_status_updated",
      module: "users",
      entityType: "profile",
      entityId: id,
      details: { roleCode: roleDef.code, isActive: updated.is_active }
    });
    return { data: updated } as T;
  }

  if (pathname === "/api/admin/audit-logs" && method === "GET") {
    assertPerm(admin, "audit_logs.view");
    const moduleFilter = url.searchParams.get("module") || "";
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    let rows = await getAllDocs<Record<string, any>>("audit_logs");
    if (moduleFilter) rows = rows.filter((l) => l.module === moduleFilter);
    if (search) {
      rows = rows.filter(
        (l) =>
          String(l.user_email || "").toLowerCase().includes(search) ||
          String(l.action || "").toLowerCase().includes(search)
      );
    }
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return { data: rows.slice(0, 300) } as T;
  }

  if (pathname === "/api/admin/settings" && method === "GET") {
    assertPerm(admin, "dashboard.view");
    const [settingsRows, mandabams] = await Promise.all([
      getAllDocs<Record<string, any>>("app_settings"),
      getAllDocs<Record<string, any>>("mandabams")
    ]);
    const map: Record<string, unknown> = {};
    for (const s of settingsRows) map[s.id] = s.value_json;
    return { settings: map, mandabams } as T;
  }

  const setKeyMatch = pathname.match(/^\/api\/admin\/settings\/([^/]+)$/);
  if (setKeyMatch && method === "PUT") {
    assertPerm(admin, "settings.manage");
    const key = setKeyMatch[1];
    await setDoc(
      doc(db, "app_settings", key),
      { value_json: body.value, updated_by: admin.id, updated_at: nowIso() },
      { merge: true }
    );
    await writeAudit(admin, {
      action: "setting_updated",
      module: "settings",
      entityType: "app_setting",
      entityId: key
    });
    return { data: { key, value_json: body.value } } as T;
  }

  if (pathname === "/api/admin/mandabams" && method === "POST") {
    assertPerm(admin, "settings.manage");
    const id = newId();
    const rec = {
      id,
      code: genShortCode("MDB"),
      name_en: String(body.nameEn).trim(),
      name_ta: String(body.nameTa).trim(),
      location: String(body.location).trim(),
      capacity: Number(body.capacity || 500),
      is_active: true,
      created_at: nowIso(),
      updated_at: nowIso()
    };
    await setDoc(doc(db, "mandabams", id), rec);
    return { data: rec } as T;
  }

  if (pathname === "/api/admin/backup/export" && method === "GET") {
    assertPerm(admin, "settings.manage");
    const cols = [
      "customers",
      "mandabams",
      "function_types",
      "function_rate_history",
      "bookings",
      "booking_payments",
      "vessels",
      "vessel_stock_movements",
      "vessel_issues",
      "vessel_returns",
      "vessel_payments",
      "donations",
      "income",
      "expenses",
      "financial_accounts",
      "financial_transactions",
      "receipts",
      "festivals_events",
      "app_settings"
    ];
    const snapshot: Record<string, unknown[]> = {};
    for (const c of cols) snapshot[c] = await getAllDocs(c);
    return {
      exportedAt: nowIso(),
      system: "Sri Pattumuthu Ayyanar Temple & Mandabam Management System",
      data: snapshot
    } as T;
  }

  throw Object.assign(new Error(`Unsupported endpoint: ${method} ${pathname}`), { status: 404 });
}
