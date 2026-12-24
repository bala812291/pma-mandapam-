import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDateDDMMYYYY, formatINR } from "../../shared/calculations";

export interface ReceiptPdfInput {
  receiptNumber: string;
  receiptType: string;
  customerName: string;
  receiptDate: string;
  referenceId: string;
  totalAmountPaise: number;
  paidAmountPaise: number;
  balanceAmountPaise: number;
  paymentMode?: string | null;
  language?: "en" | "ta";
  detailsRows?: Array<[string, string]>;
  items?: Array<{
    name: string;
    qty: string | number;
    rate?: string;
    days?: string | number;
    total: string;
  }>;
}

/**
 * Renders Tamil Unicode text cleanly onto an offscreen canvas using the browser's
 * native HarfBuzz/DirectWrite shaping engine so Tamil ligatures never break in jsPDF.
 */
function renderTextBannerPng(
  text: string,
  opts: { fontSizePx: number; color: string; bold?: boolean; widthPx?: number }
): { dataUrl: string; widthMm: number; heightMm: number } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const scale = 2;
  const w = opts.widthPx ?? 1000;
  const h = Math.ceil(opts.fontSizePx * 1.6);
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = opts.color;
  ctx.font = `${opts.bold ? "700" : "500"} ${opts.fontSizePx}px "Noto Sans Tamil", Inter, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, h / 2);
  return {
    dataUrl: canvas.toDataURL("image/png"),
    widthMm: w * 0.16,
    heightMm: h * 0.16
  };
}

export function buildReceiptPdf(input: ReceiptPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const isTamil = input.language === "ta";

  // Maroon Temple Header Band
  doc.setFillColor(84, 28, 43); // #541C2B
  doc.rect(0, 0, 210, 34, "F");
  doc.setFillColor(200, 164, 93); // #C8A45D gold accent line
  doc.rect(0, 34, 210, 1.5, "F");

  doc.setTextColor(255, 248, 233);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("SRI PATTUMUTHU AYYANAR TEMPLE & MANDABAM", 14, 13);

  const tamilBanner = renderTextBannerPng(
    "ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மற்றும் மண்டபம்",
    { fontSizePx: 22, color: "#E6CE9A", bold: true, widthPx: 900 }
  );
  if (tamilBanner) {
    doc.addImage(tamilBanner.dataUrl, "PNG", 14, 16, 130, 6);
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(255, 248, 233);
  doc.text(
    isTamil
      ? "அதிகாரப்பூர்வ ரசீது / OFFICIAL RECEIPT"
      : "OFFICIAL ADMINISTRATION RECEIPT",
    14,
    29
  );

  // Receipt Meta
  doc.setTextColor(41, 41, 41);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Receipt No: ${input.receiptNumber}`, 14, 46);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Date: ${formatDateDDMMYYYY(input.receiptDate)}`, 150, 46);
  doc.text(`Type: ${input.receiptType.replace(/_/g, " ").toUpperCase()}`, 14, 53);
  doc.text(`Ref ID: ${input.referenceId}`, 150, 53);

  // Customer block
  doc.setDrawColor(200, 164, 93);
  doc.setFillColor(255, 248, 233);
  doc.roundedRect(14, 58, 182, 16, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.text(isTamil ? "Customer / Name:" : "Customer / Donor Name:", 18, 65);
  doc.setFont("helvetica", "normal");
  const custBanner = /[^\x00-\x7F]/.test(input.customerName)
    ? renderTextBannerPng(input.customerName, { fontSizePx: 20, color: "#292929", bold: true })
    : null;
  if (custBanner) {
    doc.addImage(custBanner.dataUrl, "PNG", 64, 60.5, 110, 6);
  } else {
    doc.text(input.customerName, 65, 65);
  }
  doc.text(`Payment Mode: ${(input.paymentMode || "N/A").toUpperCase()}`, 18, 71);

  let nextY = 82;

  if (input.detailsRows && input.detailsRows.length > 0) {
    autoTable(doc, {
      startY: nextY,
      head: [[isTamil ? "விவரம் / Field" : "Particulars", isTamil ? "மதிப்பு / Value" : "Details"]],
      body: input.detailsRows,
      theme: "grid",
      headStyles: { fillColor: [84, 28, 43], textColor: [255, 248, 233] },
      styles: { fontSize: 9.5 }
    });
    nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  if (input.items && input.items.length > 0) {
    autoTable(doc, {
      startY: nextY,
      head: [["Item", "Qty", "Rate/Day", "Days", "Total"]],
      body: input.items.map((it) => [
        it.name,
        String(it.qty),
        it.rate || "-",
        it.days !== undefined ? String(it.days) : "-",
        it.total
      ]),
      theme: "striped",
      headStyles: { fillColor: [84, 28, 43], textColor: [255, 248, 233] },
      styles: { fontSize: 9 }
    });
    nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  // Totals box
  doc.setDrawColor(84, 28, 43);
  doc.rect(110, nextY, 86, 26);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Total Amount:", 114, nextY + 7);
  doc.text(formatINR(input.totalAmountPaise, true), 192, nextY + 7, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.text("Paid Amount:", 114, nextY + 14);
  doc.text(formatINR(input.paidAmountPaise, true), 192, nextY + 14, { align: "right" });
  doc.text("Balance Due:", 114, nextY + 21);
  doc.text(formatINR(input.balanceAmountPaise, true), 192, nextY + 21, { align: "right" });

  // Signature footer
  const sigY = Math.max(nextY + 46, 250);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.line(14, sigY, 72, sigY);
  doc.text("Customer Signature", 14, sigY + 5);

  doc.line(138, sigY, 196, sigY);
  doc.text("Authorized Temple Admin Signature", 138, sigY + 5);

  return doc;
}

export function downloadReceiptPdf(input: ReceiptPdfInput): void {
  const doc = buildReceiptPdf(input);
  doc.save(`${input.receiptNumber}.pdf`);
}

export function exportReportPdf(params: {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  filename: string;
}): jsPDF {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFillColor(84, 28, 43);
  doc.rect(0, 0, 297, 22, "F");
  doc.setTextColor(255, 248, 233);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`Sri Pattumuthu Ayyanar Temple & Mandabam - ${params.title}`, 12, 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(params.subtitle || `Generated on ${formatDateDDMMYYYY(new Date())} (IST)`, 12, 17);

  autoTable(doc, {
    startY: 28,
    head: [params.columns],
    body: params.rows.map((r) => r.map((c) => String(c ?? ""))),
    headStyles: { fillColor: [84, 28, 43], textColor: [255, 248, 233] },
    styles: { fontSize: 8.5 }
  });

  if (typeof window !== "undefined") {
    doc.save(`${params.filename}.pdf`);
  }
  return doc;
}
