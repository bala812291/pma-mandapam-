export type RoleCode =
  | "super_admin"
  | "temple_admin"
  | "accountant"
  | "booking_manager"
  | "staff";

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";
export type PaymentStatus =
  | "unpaid"
  | "advance_paid"
  | "partially_paid"
  | "fully_paid"
  | "refunded";

export type RentalDayMode = "inclusive" | "exclusive_min1";

export type ReceiptType =
  | "booking"
  | "advance_payment"
  | "final_payment"
  | "vessel_issue"
  | "vessel_return"
  | "vessel_rental"
  | "donation"
  | "general_income";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  roleCode: RoleCode;
  roleNameEn: string;
  roleNameTa: string;
  permissions: string[];
  isActive: boolean;
}

export interface DashboardSummary {
  kpis: {
    totalBookings: number;
    todaysBookings: number;
    upcomingBookings: number;
    confirmedBookings: number;
    pendingBookings: number;
    completedBookings: number;
    todaysCollectionPaise: number;
    monthlyCollectionPaise: number;
    outstandingBookingPaise: number;
    totalVesselRentalCollectionPaise: number;
    outstandingVesselPaise: number;
    totalTempleIncomePaise: number;
    totalExpensesPaise: number;
    cashInHandPaise: number;
    bankBalancePaise: number;
  };
  bookingStatusBreakdown: Array<{ status: string; count: number }>;
  incomeByCategory: Array<{ category: string; amountPaise: number }>;
  expenseByCategory: Array<{ category: string; amountPaise: number }>;
  monthlyTrend: Array<{ month: string; incomePaise: number; expensePaise: number }>;
  recentPayments: Array<Record<string, unknown>>;
  recentBookings: Array<Record<string, unknown>>;
  upcomingFunctions: Array<Record<string, unknown>>;
  vesselSummary: {
    totalTypes: number;
    totalInitialStock: number;
    totalAvailableStock: number;
    totalDamagedStock: number;
    totalMissingStock: number;
    currentlyIssuedQty: number;
    unconfiguredRateCount: number;
  };
  outstandingPayments: Array<Record<string, unknown>>;
}
