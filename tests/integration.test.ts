import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbExecutor } from "../server/db.js";
import { createApp } from "../server/app.js";
import { hashPassword } from "../server/auth.js";

let pglite: PGlite;
let db: DbExecutor;
let app: ReturnType<typeof createApp>;

let superAdminToken = "";
let staffToken = "";
let accountantToken = "";

describe("PMA Temple & Mandabam Full PostgreSQL Integration Tests", () => {
  beforeAll(async () => {
    pglite = new PGlite();
    await pglite.waitReady;

    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/001_schema.sql"),
      "utf8"
    );
    const seedSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/003_seed.sql"),
      "utf8"
    );

    await pglite.exec(schemaSql);
    await pglite.exec(seedSql);

    db = {
      async query(sql, params = []) {
        const res = await pglite.query(sql, params);
        return { rows: res.rows as any[], rowCount: res.affectedRows ?? res.rows.length };
      },
      async transaction(fn) {
        return pglite.transaction(async (tx) => {
          return fn({
            async query(sql, params = []) {
              const res = await tx.query(sql, params);
              return { rows: res.rows as any[], rowCount: res.affectedRows ?? res.rows.length };
            }
          });
        });
      },
      async close() {
        await pglite.close();
      }
    };

    // Seed test admin users across roles
    const rolesRes = await db.query<{ id: string; code: string }>(`SELECT id, code FROM roles`);
    const roleId = (code: string) => rolesRes.rows.find((r) => r.code === code)!.id;
    const pwHash = hashPassword("Admin@1234");

    await db.query(
      `INSERT INTO profiles (id, email, full_name, role_id, password_hash, is_active) VALUES
        ($1, 'super@pmatemple.org', 'Super Admin', $2, $3, TRUE),
        ($4, 'staff@pmatemple.org', 'Temple Staff', $5, $3, TRUE),
        ($6, 'acc@pmatemple.org', 'Temple Accountant', $7, $3, TRUE)`,
      [
        crypto.randomUUID(),
        roleId("super_admin"),
        pwHash,
        crypto.randomUUID(),
        roleId("staff"),
        crypto.randomUUID(),
        roleId("accountant")
      ]
    );

    app = createApp(db);
  });

  afterAll(async () => {
    await db?.close();
  });

  it("enforces admin-only login and rejects invalid credentials", async () => {
    const bad = await request(app)
      .post("/api/auth/login")
      .send({ email: "super@pmatemple.org", password: "wrongpassword" });
    expect(bad.status).toBe(401);

    const noAuth = await request(app).get("/api/dashboard/summary");
    expect(noAuth.status).toBe(401);

    const superLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "super@pmatemple.org", password: "Admin@1234" });
    expect(superLogin.status).toBe(200);
    superAdminToken = superLogin.body.accessToken;

    const staffLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "staff@pmatemple.org", password: "Admin@1234" });
    expect(staffLogin.status).toBe(200);
    staffToken = staffLogin.body.accessToken;

    const accLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "acc@pmatemple.org", password: "Admin@1234" });
    expect(accLogin.status).toBe(200);
    accountantToken = accLogin.body.accessToken;
  });

  it("enforces role-based access control (RBAC) across modules", async () => {
    // Staff cannot edit function rates or manage users
    const staffRateEdit = await request(app)
      .post("/api/function-rates")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ nameEn: "Test", nameTa: "சோதனை", baseRatePaise: 100000 });
    expect(staffRateEdit.status).toBe(403);

    const accBookingCreate = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({});
    expect(accBookingCreate.status).toBe(403);
  });

  it("seeds all 34 initial vessels including unconfigured லேடிமிடி and 6 initial function rates", async () => {
    const vesselsRes = await request(app)
      .get("/api/vessels")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(vesselsRes.status).toBe(200);
    expect(vesselsRes.body.data.length).toBe(34);

    const ledimidi = vesselsRes.body.data.find((v: any) => v.name_ta === "லேடிமிடி");
    expect(ledimidi).toBeTruthy();
    expect(ledimidi.initial_stock).toBe(12);
    expect(ledimidi.daily_rate_paise).toBeNull();
    expect(ledimidi.rate_configured).toBe(false);

    const ratesRes = await request(app)
      .get("/api/function-rates")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(ratesRes.status).toBe(200);
    expect(ratesRes.body.data.length).toBe(6);
  });

  it("creates booking with rate snapshot, prevents duplicate confirmed booking, collects payment, and preserves snapshot after rate edit", async () => {
    const ratesRes = await request(app)
      .get("/api/function-rates")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const marriage = ratesRes.body.data.find((r: any) => r.name_en === "Marriage");
    expect(Number(marriage.base_rate_paise)).toBe(6000000); // ₹60,000

    // Create confirmed booking with discount ₹5,000, manual adjustment +₹1,000, advance ₹20,000
    const bkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        customerName: "Senthil Kumar",
        contactNumber: "9876500001",
        location: "Madurai",
        bookingDate: "2026-12-24",
        functionDate: "2027-01-15",
        functionTypeId: marriage.id,
        discountPaise: 500000,
        manualAdjustmentPaise: 100000,
        paymentOption: "upi",
        advanceAmountPaise: 2000000,
        transactionRef: "UPI-BK-001",
        idempotencyKey: "bk-idem-1",
        bookingStatus: "confirmed"
      });
    expect(bkRes.status).toBe(201);
    const bk = bkRes.body.data;
    expect(Number(bk.final_amount_paise)).toBe(5600000); // ₹56,000
    expect(Number(bk.remaining_balance_paise)).toBe(3600000); // ₹36,000
    expect(bk.payment_status).toBe("advance_paid");

    // Duplicate confirmed booking for same mandabam & date must fail with 409
    const dupBk = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        customerName: "Another Customer",
        contactNumber: "9876500002",
        functionDate: "2027-01-15",
        functionTypeId: marriage.id,
        bookingStatus: "confirmed"
      });
    expect(dupBk.status).toBe(409);

    // Duplicate payment with same idempotencyKey must fail with 409
    const pay1 = await request(app)
      .post(`/api/bookings/${bk.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({
        amountPaise: 1600000,
        paymentMode: "cash",
        idempotencyKey: "pay-idem-1"
      });
    expect(pay1.status).toBe(201);
    expect(Number(pay1.body.data.booking.remaining_balance_paise)).toBe(2000000);

    const dupPay = await request(app)
      .post(`/api/bookings/${bk.id}/payments`)
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({
        amountPaise: 1600000,
        paymentMode: "cash",
        idempotencyKey: "pay-idem-1"
      });
    expect(dupPay.status).toBe(409);

    // Update Marriage rate to ₹75,000 -> existing booking must STILL be ₹56,000!
    const rateUpd = await request(app)
      .patch(`/api/function-rates/${marriage.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ baseRatePaise: 7500000, reason: "2027 revision" });
    expect(rateUpd.status).toBe(200);

    const bkCheck = await request(app)
      .get(`/api/bookings/${bk.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(Number(bkCheck.body.data.final_amount_paise)).toBe(5600000);
  });

  it("enforces per-day vessel rental, stock checks, partial returns, damaged/missing stock rules & ledger reconciliation", async () => {
    const vesselsRes = await request(app)
      .get("/api/vessels")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const vaazhi = vesselsRes.body.data.find((v: any) => v.name_ta === "வாழி"); // stock 19, ₹10/day
    const chair = vesselsRes.body.data.find((v: any) => v.name_ta === "பந்தி சேர்"); // stock 50, ₹10/day
    const ledimidi = vesselsRes.body.data.find((v: any) => v.name_ta === "லேடிமிடி"); // unconfigured rate

    // Cannot issue vessel with unconfigured rate
    const unconfIssue = await request(app)
      .post("/api/vessel-issues")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({
        customerName: "Raja",
        contactNumber: "9999988888",
        issueDate: "2026-12-10",
        expectedReturnDate: "2026-12-12",
        items: [{ vesselId: ledimidi.id, issuedQty: 2 }]
      });
    expect(unconfIssue.status).toBe(400);

    // Cannot adjust stock to negative
    const negStock = await request(app)
      .post(`/api/vessels/${vaazhi.id}/stock`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ delta: -50, reason: "Invalid test" });
    expect(negStock.status).toBe(400);

    // Issue 5 வாழி + 10 பந்தி சேர் for 3 inclusive days (10th to 12th)
    // Total = (5 * ₹10 * 3) + (10 * ₹10 * 3) = ₹150 + ₹300 = ₹450 (45000 paise)
    const issueRes = await request(app)
      .post("/api/vessel-issues")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({
        customerName: "Karthik",
        contactNumber: "9123456789",
        location: "Trichy",
        issueDate: "2026-12-10",
        expectedReturnDate: "2026-12-12",
        advancePaymentPaise: 15000, // ₹150 advance
        paymentMode: "cash",
        items: [
          { vesselId: vaazhi.id, issuedQty: 5 },
          { vesselId: chair.id, issuedQty: 10 }
        ]
      });
    expect(issueRes.status).toBe(201);
    const issue = issueRes.body.data;
    expect(issue.rental_days).toBe(3);
    expect(Number(issue.total_rental_paise)).toBe(45000);
    expect(Number(issue.balance_paise)).toBe(30000);

    // Check available stock decreased: வாழி 19-5=14, பந்தி சேர் 50-10=40
    const afterIssueVessels = await request(app)
      .get("/api/vessels")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(afterIssueVessels.body.data.find((v: any) => v.id === vaazhi.id).available_stock).toBe(14);
    expect(afterIssueVessels.body.data.find((v: any) => v.id === chair.id).available_stock).toBe(40);

    // Fetch issue detail to get issueItemIds
    const detail = await request(app)
      .get(`/api/vessel-issues/${issue.id}`)
      .set("Authorization", `Bearer ${staffToken}`);
    const vaazhiItem = detail.body.items.find((i: any) => i.vessel_id === vaazhi.id);
    const chairItem = detail.body.items.find((i: any) => i.vessel_id === chair.id);

    // Partial return: வாழி -> 3 usable, 1 damaged, 1 missing (total 5 returned/accounted); chair -> 6 usable (4 still pending!)
    const retRes = await request(app)
      .post(`/api/vessel-issues/${issue.id}/returns`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({
        returnDate: "2026-12-12",
        items: [
          { issueItemId: vaazhiItem.id, returnedUsableQty: 3, damagedQty: 1, missingQty: 1 },
          { issueItemId: chairItem.id, returnedUsableQty: 6, damagedQty: 0, missingQty: 0 }
        ]
      });
    expect(retRes.status).toBe(201);
    expect(retRes.body.data.issueStatus).toBe("partially_returned");
    expect(retRes.body.data.totalRemaining).toBe(4);

    // Verify stock rules: ONLY usable returned added back to available_stock!
    // வாழி: 14 + 3 = 17 available, 1 damaged, 1 missing
    // பந்தி சேர்: 40 + 6 = 46 available
    const afterRetVessels = await request(app)
      .get("/api/vessels")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const vAfter = afterRetVessels.body.data.find((v: any) => v.id === vaazhi.id);
    expect(vAfter.available_stock).toBe(17);
    expect(vAfter.damaged_stock).toBe(1);
    expect(vAfter.missing_stock).toBe(1);

    // Returning more than remaining 4 chairs must fail
    const overRet = await request(app)
      .post(`/api/vessel-issues/${issue.id}/returns`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({
        returnDate: "2026-12-13",
        items: [{ issueItemId: chairItem.id, returnedUsableQty: 5, damagedQty: 0, missingQty: 0 }]
      });
    expect(overRet.status).toBe(400);

    // Record expense from Cash account (₹1,000 = 100000 paise) and verify accounts reconciliation
    const expRes = await request(app)
      .post("/api/finance/expenses")
      .set("Authorization", `Bearer ${accountantToken}`)
      .send({
        expenseDate: "2026-12-24",
        category: "Electricity",
        description: "Mandabam EB Bill",
        amountPaise: 100000,
        paymentMode: "cash"
      });
    expect(expRes.status).toBe(201);

    // Verify dashboard & account reconciliation match exact ledger numbers:
    // Credits to Cash: Booking payment ₹16,000 (1600000) + Vessel advance ₹150 (15000) = 1615000
    // Debits from Cash: Expense ₹1,000 (100000)
    // Cash Closing = 1615000 - 100000 = 1515000 paise (₹15,150)
    // Bank Closing (UPI booking advance ₹20,000 = 2000000)
    const dash = await request(app)
      .get("/api/dashboard/summary")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.kpis.cashInHandPaise).toBe(1515000);
    expect(dash.body.kpis.bankBalancePaise).toBe(2000000);

    // Verify audit logs cannot be deleted or updated at database level
    await expect(db.query(`DELETE FROM audit_logs`)).rejects.toThrow(/immutable/i);
  });
});
