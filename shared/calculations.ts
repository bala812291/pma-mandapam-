import type { PaymentStatus, RentalDayMode } from "./types.js";

export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === "string" ? parseFloat(rupees) : rupees;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatINR(paise: number, showDecimals = false): string {
  const rupees = paiseToRupees(paise);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(rupees);
}

export function getTodayIST(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(new Date()); // YYYY-MM-DD
}

export function formatDateDDMMYYYY(dateInput?: string | Date | null): string {
  if (!dateInput) return "-";
  let yyyyMmDd: string;
  if (dateInput instanceof Date) {
    yyyyMmDd = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(dateInput);
  } else {
    const clean = dateInput.trim();
    if (/^\d{2}-\d{2}-\d{4}$/.test(clean)) return clean;
    if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
      yyyyMmDd = clean.slice(0, 10);
    } else {
      const parsed = new Date(clean);
      if (Number.isNaN(parsed.getTime())) return clean;
      yyyyMmDd = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(parsed);
    }
  }
  const [y, m, d] = yyyyMmDd.split("-");
  return `${d}-${m}-${y}`;
}

export function formatDateTimeIST(dateInput?: string | Date | null): string {
  if (!dateInput) return "-";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);
  const datePart = formatDateDDMMYYYY(d);
  const timePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(d);
  return `${datePart} ${timePart}`;
}

export function calculateBookingFinancials(params: {
  ratePaise: number;
  discountPaise?: number;
  manualAdjustmentPaise?: number;
  totalPaidPaise?: number;
  advancePaidPaise?: number;
  refunded?: boolean;
}): {
  finalAmountPaise: number;
  remainingBalancePaise: number;
  paymentStatus: PaymentStatus;
} {
  const rate = Math.max(0, Math.round(params.ratePaise));
  const discount = Math.max(0, Math.round(params.discountPaise ?? 0));
  const adjustment = Math.round(params.manualAdjustmentPaise ?? 0);
  const finalAmountPaise = Math.max(0, rate - discount + adjustment);
  const totalPaid = Math.max(0, Math.round(params.totalPaidPaise ?? 0));
  const remainingBalancePaise = Math.max(0, finalAmountPaise - totalPaid);

  let paymentStatus: PaymentStatus = "unpaid";
  if (params.refunded) {
    paymentStatus = "refunded";
  } else if (finalAmountPaise === 0 || totalPaid >= finalAmountPaise) {
    paymentStatus = totalPaid > 0 || finalAmountPaise === 0 ? "fully_paid" : "unpaid";
  } else if (totalPaid > 0) {
    paymentStatus =
      params.advancePaidPaise && totalPaid === params.advancePaidPaise
        ? "advance_paid"
        : "partially_paid";
  }

  return {
    finalAmountPaise,
    remainingBalancePaise,
    paymentStatus
  };
}

export function calculateRentalDays(
  issueDate: string,
  returnDate: string,
  mode: RentalDayMode = "inclusive"
): number {
  const start = new Date(`${issueDate.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${returnDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error("Invalid issue or return date");
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    throw new Error("Return date cannot be earlier than issue date");
  }
  return mode === "inclusive" ? diffDays + 1 : Math.max(1, diffDays);
}

export function calculateVesselItemRental(
  issuedQty: number,
  dailyRatePaise: number,
  rentalDays: number
): number {
  if (issuedQty <= 0 || rentalDays <= 0 || dailyRatePaise < 0) {
    throw new Error("Quantity, rental days, and daily rate must be valid positive values");
  }
  return Math.round(issuedQty) * Math.round(dailyRatePaise) * Math.round(rentalDays);
}

export function calculateVesselRemainingQty(params: {
  issuedQty: number;
  returnedUsableQty: number;
  damagedQty: number;
  missingQty: number;
}): number {
  const remaining =
    params.issuedQty -
    params.returnedUsableQty -
    params.damagedQty -
    params.missingQty;
  return Math.max(0, remaining);
}

export function computePaymentStatus(
  totalAmountPaise: number,
  totalPaidPaise: number,
  advancePaidPaise = 0
): PaymentStatus {
  if (totalPaidPaise <= 0) return "unpaid";
  if (totalPaidPaise >= totalAmountPaise) return "fully_paid";
  if (advancePaidPaise > 0 && totalPaidPaise <= advancePaidPaise) return "advance_paid";
  return "partially_paid";
}
