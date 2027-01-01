import "server-only";

import { SheetsError } from "./client";

/** Año cuyo libro es el base (GOOGLE_SHEETS_SPREADSHEET_ID). */
const BASE_YEAR = 2026;

/**
 * Id del libro CUADRO DE PERSONAL del año indicado.
 * 2026 usa GOOGLE_SHEETS_SPREADSHEET_ID; el resto,
 * GOOGLE_SHEETS_SPREADSHEET_ID_<año>.
 */
export function resolveSpreadsheetId(year: number): string {
  if (year === BASE_YEAR) {
    return requireId(
      process.env.GOOGLE_SHEETS_SPREADSHEET_ID,
      "GOOGLE_SHEETS_SPREADSHEET_ID",
    );
  }

  return requireId(
    process.env[`GOOGLE_SHEETS_SPREADSHEET_ID_${year}`],
    `GOOGLE_SHEETS_SPREADSHEET_ID_${year}`,
  );
}

function requireId(raw: string | undefined, name: string): string {
  const id = raw?.trim() ?? "";

  if (!id) throw new SheetsError(`Falta ${name} en el entorno.`);

  return id;
}