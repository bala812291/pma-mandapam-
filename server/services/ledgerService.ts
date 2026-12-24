import type { DbClient } from "../db.js";
import type { ReceiptType } from "../../shared/types.js";
import { generateCode, generateShortCode } from "../utils/codes.js";

export async function findOrCreateCustomer(
  tx: DbClient,
  input: {
    customerId?: string | null;
    name: string;
    mobile: string;
    location?: string | null;
    address?: string | null;
  }
): Promise<{ id: string; name: string; mobile: string; location: string | null }> {
  if (input.customerId) {
    const existing = await tx.query<{
      id: string;
      name: string;
      mobile: string;
      location: string | null;
    }>(`SELECT id, name, mobile, location FROM customers WHERE id = $1 LIMIT 1`, [
      input.customerId
    ]);
    if (existing.rows[0]) return existing.rows[0];
  }

  const byMobile = await tx.query<{
    id: string;
    name: string;
    mobile: string;
    location: string | null;
  }>(
    `SELECT id, name, mobile, location FROM customers WHERE mobile = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [input.mobile.trim(), input.name.trim()]
  );
  if (byMobile.rows[0]) return byMobile.rows[0];

  const code = generateShortCode("CUS");
  const inserted = await tx.query<{
    id: string;
    name: string;
    mobile: string;
    location: string | null;
  }>(
    `INSERT INTO customers (customer_code, name, mobile, location, address)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, mobile, location`,
    [
      code,
      input.name.trim(),
      input.mobile.trim(),
      input.location?.trim() || null,
      input.address?.trim() || null
    ]
  );
  return inserted.rows[0];
}

export async function resolveDefaultAccountId(
  tx: DbClient,
  paymentMode: string,
  explicitAccountId?: string | null
): Promise<string> {
  if (explicitAccountId) {
    const found = await tx.query<{ id: string }>(
      `SELECT id FROM financial_accounts WHERE id = $1 AND is_active = TRUE LIMIT 1`,
      [explicitAccountId]
    );
    if (!found.rows[0]) {
      throw Object.assign(new Error("Invalid financial account"), { status: 400 });
    }
    return found.rows[0].id;
  }

  const targetType = paymentMode === "cash" ? "cash" : "bank";
  const res = await tx.query<{ id: string }>(
    `SELECT id FROM financial_accounts WHERE account_type = $1 AND is_active = TRUE ORDER BY created_at ASC LIMIT 1`,
    [targetType]
  );
  if (res.rows[0]) return res.rows[0].id;

  const fallback = await tx.query<{ id: string }>(
    `SELECT id FROM financial_accounts WHERE is_active = TRUE ORDER BY created_at ASC LIMIT 1`
  );
  if (!fallback.rows[0]) {
    throw Object.assign(new Error("No active financial account configured"), { status: 400 });
  }
  return fallback.rows[0].id;
}

export async function postFinancialLedgerEntry(
  tx: DbClient,
  input: {
    txnDate: string;
    accountId: string;
    direction: "credit" | "debit";
    amountPaise: number;
    category: string;
    description: string;
    referenceType: string;
    referenceId: string;
    paymentMode: string;
    transactionRef?: string | null;
    isReversal?: boolean;
    reversalOfId?: string | null;
    createdBy?: string | null;
  }
): Promise<string> {
  const txnCode = generateCode("TXN");
  const res = await tx.query<{ id: string }>(
    `INSERT INTO financial_transactions (
      txn_code, txn_date, account_id, direction, amount_paise, category, description,
      reference_type, reference_id, payment_mode, transaction_ref, is_reversal, reversal_of_id, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
    RETURNING id`,
    [
      txnCode,
      input.txnDate,
      input.accountId,
      input.direction,
      input.amountPaise,
      input.category,
      input.description,
      input.referenceType,
      input.referenceId,
      input.paymentMode,
      input.transactionRef || null,
      Boolean(input.isReversal),
      input.reversalOfId || null,
      input.createdBy || null
    ]
  );
  return res.rows[0].id;
}

export async function postIncomeEntry(
  tx: DbClient,
  input: {
    incomeDate: string;
    category:
      | "Function Booking Income"
      | "Vessel Rental Income"
      | "Donations"
      | "Pooja Income"
      | "Festival Income"
      | "Other Income";
    description: string;
    amountPaise: number;
    paymentMode: string;
    transactionRef?: string | null;
    accountId: string;
    sourceType: "booking_payment" | "vessel_payment" | "donation" | "manual";
    sourceId?: string | null;
    status?: "draft" | "posted";
    notes?: string | null;
    createdBy?: string | null;
  }
): Promise<string> {
  const incomeCode = generateCode("INC");
  const res = await tx.query<{ id: string }>(
    `INSERT INTO income (
      income_code, income_date, category, description, amount_paise,
      payment_mode, transaction_ref, account_id, source_type, source_id, status, notes, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    RETURNING id`,
    [
      incomeCode,
      input.incomeDate,
      input.category,
      input.description,
      input.amountPaise,
      input.paymentMode,
      input.transactionRef || null,
      input.accountId,
      input.sourceType,
      input.sourceId || null,
      input.status ?? "posted",
      input.notes || null,
      input.createdBy || null
    ]
  );
  return res.rows[0].id;
}

export async function createReceiptRecord(
  tx: DbClient,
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
    issuedBy?: string | null;
  }
): Promise<{ id: string; receipt_number: string }> {
  const receiptNumber = generateCode("RCPT");
  const res = await tx.query<{ id: string; receipt_number: string }>(
    `INSERT INTO receipts (
      receipt_number, receipt_type, reference_type, reference_id,
      customer_id, customer_name, receipt_date,
      total_amount_paise, paid_amount_paise, balance_amount_paise,
      payment_mode, payload_json, language, issued_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
    RETURNING id, receipt_number`,
    [
      receiptNumber,
      input.receiptType,
      input.referenceType,
      input.referenceId,
      input.customerId || null,
      input.customerName,
      input.receiptDate,
      input.totalAmountPaise,
      input.paidAmountPaise,
      input.balanceAmountPaise,
      input.paymentMode || null,
      JSON.stringify(input.payload),
      input.language ?? "en",
      input.issuedBy || null
    ]
  );
  return res.rows[0];
}
