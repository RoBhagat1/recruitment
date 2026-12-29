import Papa from 'papaparse';

// Applicant text that starts with =, +, -, @, tab, CR or LF can run as a formula
// when the CSV is opened in Sheets or Excel. papaparse's default check
// (/^[=+\-@\t\r].*$/) misses multi-line cells, so test only the first character.
const FORMULA_START = /^[=+\-@\t\r\n]/;

export function toSafeCsv(rows: Record<string, unknown>[]): string {
  // papaparse takes the columns from the first row only; rows can differ
  // (an application with one grader has no grader_2_* keys), so use them all
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return Papa.unparse(rows, { escapeFormulae: FORMULA_START, columns });
}
