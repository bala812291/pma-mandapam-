import ExcelJS from "exceljs";
import { formatDateDDMMYYYY } from "../../shared/calculations";

export async function buildReportWorkbook(params: {
  sheetName: string;
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "PMA Temple & Mandabam Admin";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(params.sheetName.slice(0, 31));

  // Title Row
  sheet.addRow([`Sri Pattumuthu Ayyanar Temple & Mandabam - ${params.title}`]);
  sheet.mergeCells(1, 1, 1, Math.max(1, params.columns.length));
  const titleCell = sheet.getCell(1, 1);
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF541C2B" }
  };
  titleCell.alignment = { horizontal: "left", vertical: "middle" };
  sheet.getRow(1).height = 28;

  sheet.addRow([`Generated on ${formatDateDDMMYYYY(new Date())} (Asia/Kolkata)`]);
  sheet.addRow([]);

  // Header Row
  const headerRow = sheet.addRow(params.columns);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFF8E9" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF541C2B" }
    };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFC8A45D" } }
    };
  });

  // Data Rows
  for (const r of params.rows) {
    sheet.addRow(r);
  }

  // Auto column widths
  sheet.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len + 4 > maxLen) maxLen = Math.min(48, len + 4);
    });
    col.width = maxLen;
  });

  return workbook;
}

export async function downloadExcelReport(params: {
  sheetName: string;
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  filename: string;
}): Promise<void> {
  const wb = await buildReportWorkbook(params);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${params.filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
