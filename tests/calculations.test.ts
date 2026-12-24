import { describe, expect, it } from "vitest";
import {
  calculateBookingFinancials,
  calculateRentalDays,
  calculateVesselItemRental,
  calculateVesselRemainingQty,
  formatDateDDMMYYYY,
  formatINR
} from "../shared/calculations.js";
import { buildReceiptPdf } from "../src/lib/pdfExport.js";
import { buildReportWorkbook } from "../src/lib/excelExport.js";
import { en } from "../src/i18n/en.js";
import { ta } from "../src/i18n/ta.js";

describe("Financial & Date Calculations", () => {
  it("calculates booking final amount with discount and positive/negative manual adjustment", () => {
    const res1 = calculateBookingFinancials({
      ratePaise: 6000000, // ₹60,000
      discountPaise: 500000, // ₹5,000
      manualAdjustmentPaise: 250000, // +₹2,500
      totalPaidPaise: 2000000, // ₹20,000 advance
      advancePaidPaise: 2000000
    });
    expect(res1.finalAmountPaise).toBe(5750000);
    expect(res1.remainingBalancePaise).toBe(3750000);
    expect(res1.paymentStatus).toBe("advance_paid");

    const res2 = calculateBookingFinancials({
      ratePaise: 600000, // ₹6,000
      discountPaise: 0,
      manualAdjustmentPaise: -100000, // -₹1,000
      totalPaidPaise: 500000,
      advancePaidPaise: 200000
    });
    expect(res2.finalAmountPaise).toBe(500000);
    expect(res2.remainingBalancePaise).toBe(0);
    expect(res2.paymentStatus).toBe("fully_paid");
  });

  it("calculates multi-day rental days and per-day vessel rental correctly", () => {
    // Example from prompt: வாழி, Qty 5, Daily Rate ₹10 (1000 paise), 3 Days => ₹150 (15000 paise)
    const daysInclusive = calculateRentalDays("2026-12-10", "2026-12-12", "inclusive");
    expect(daysInclusive).toBe(3);

    const daysExclusive = calculateRentalDays("2026-12-10", "2026-12-12", "exclusive_min1");
    expect(daysExclusive).toBe(2);

    const rentalPaise = calculateVesselItemRental(5, 1000, daysInclusive);
    expect(rentalPaise).toBe(15000); // ₹150
  });

  it("calculates vessel remaining quantity after usable, damaged, and missing returns", () => {
    const remaining = calculateVesselRemainingQty({
      issuedQty: 10,
      returnedUsableQty: 6,
      damagedQty: 1,
      missingQty: 1
    });
    expect(remaining).toBe(2);
  });

  it("formats dates in DD-MM-YYYY and INR currency", () => {
    expect(formatDateDDMMYYYY("2026-12-24")).toBe("24-12-2026");
    expect(formatINR(6000000)).toContain("60,000");
  });
});

describe("PDF Receipt, Excel Report & Tamil Localization", () => {
  it("generates a valid PDF receipt document", () => {
    const doc = buildReceiptPdf({
      receiptNumber: "RCPT-20261224-ABC123",
      receiptType: "vessel_rental",
      customerName: "Murugan",
      receiptDate: "2026-12-24",
      referenceId: "VI-20261224-001",
      totalAmountPaise: 45000,
      paidAmountPaise: 20000,
      balanceAmountPaise: 25000,
      paymentMode: "upi",
      language: "en",
      items: [
        { name: "வாழி", qty: 5, rate: "₹10", days: 3, total: "₹150" },
        { name: "பந்தி சேர்", qty: 10, rate: "₹10", days: 3, total: "₹300" }
      ]
    });
    const output = doc.output("arraybuffer");
    expect(output.byteLength).toBeGreaterThan(1000);
  });

  it("generates a valid ExcelJS report workbook", async () => {
    const wb = await buildReportWorkbook({
      sheetName: "Vessel Rental",
      title: "Vessel Rental Collection",
      columns: ["Issue ID", "Customer", "Rental Days", "Total"],
      rows: [["VI-001", "Murugan", 3, "₹450.00"]]
    });
    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(1500);
  });

  it("has complete Tamil translations for all navigation and module keys", () => {
    const enNavKeys = Object.keys(en.nav).sort();
    const taNavKeys = Object.keys(ta.nav).sort();
    expect(taNavKeys).toEqual(enNavKeys);
    expect(taNavKeys.length).toBe(17);
    expect(ta.nav.functionRates).toBe("விழா கட்டண நிர்வாகம்");
    expect(ta.nav.vessels).toBe("பாத்திரங்கள் நிர்வாகம்");
    expect(ta.nav.vesselIssue).toBe("பாத்திரங்கள் கொடுத்தல்");
    expect(ta.nav.vesselReceive).toBe("பாத்திரங்கள் பெறுதல்");
  });
});
