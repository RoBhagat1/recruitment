import Papa from 'papaparse';

// Applicant text that starts with =, +, -, @, tab, CR or LF can run as a formula
// when the CSV is opened in Sheets or Excel. papaparse's default check
// (/^[=+\-@\t\r].*$/) misses multi-line cells, so test only the first character.
const FORMULA_START = /^[=+\-@\t\r\n]/;

export function toSafeCsv(rows: Record<string, unknown>[]): string {
  return Papa.unparse(rows, { escapeFormulae: FORMULA_START });
}
