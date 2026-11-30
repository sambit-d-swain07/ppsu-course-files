/**
 * Shared whole-number rubric math & validation helpers.
 * Used across Entry UI, Preview, Merged PDF, and Save API.
 */

export interface RubricBreakdown {
  a: number;
  b: number;
  c: number;
  d: number;
  total: number;
}

/**
 * Splits `totalMark` (0..maxMark) into 4 whole-number criteria (A, B, C, D)
 * as evenly as possible, giving any remainder from A onward.
 * Example: 6 -> 2, 2, 1, 1.
 */
export function generateWholeBreakdown(totalMark: number, maxMark = 20): RubricBreakdown {
  const clamped = Math.max(0, Math.min(maxMark, Math.round(Number(totalMark) || 0)));
  const base = Math.floor(clamped / 4);
  const rem = clamped % 4;
  const a = base + (rem >= 1 ? 1 : 0);
  const b = base + (rem >= 2 ? 1 : 0);
  const c = base + (rem >= 3 ? 1 : 0);
  const d = base;
  return { a, b, c, d, total: a + b + c + d };
}

/**
 * Computes whole-number averages for 2.1 Practicals:
 * - Avg of 10: Math.round(unroundedAvg10) (.5 rounded upward)
 * - Avg of 20: Math.round(unroundedAvg10 * 2) (computed from unrounded average)
 */
export function calcWholeStudentAverages(row: any, numP: number): { avg10: number; avg20: number } {
  if (numP <= 0) return { avg10: 0, avg20: 0 };
  let sum = 0;
  for (let i = 1; i <= numP; i++) {
    sum += Number(row?.practicals?.[`P${i}`] ?? 0) || 0;
  }
  const rawAvg10 = sum / numP;
  return {
    avg10: Math.round(rawAvg10),
    avg20: Math.round(rawAvg10 * 2),
  };
}

/**
 * Validates that a typed or CSV mark is a whole number within [0, maxCap].
 */
export function validateWholeNumberMark(
  rawValue: unknown,
  maxCap: number
): { valid: boolean; parsed: number | ''; error?: string } {
  if (rawValue === null || rawValue === undefined) {
    return { valid: true, parsed: '' };
  }
  const rawStr = String(rawValue).trim();
  if (rawStr === '') {
    return { valid: true, parsed: '' };
  }
  if (!/^\d+$/.test(rawStr)) {
    const num = Number(rawStr);
    if (!Number.isNaN(num) && (num < 0 || num > maxCap)) {
      return { valid: false, parsed: rawValue as any, error: `Enter a whole number (0-${maxCap})` };
    }
    return { valid: false, parsed: rawValue as any, error: 'Enter a whole number' };
  }
  const num = Number(rawStr);
  if (!Number.isInteger(num) || num < 0 || num > maxCap) {
    return { valid: false, parsed: rawValue as any, error: `Enter a whole number (0-${maxCap})` };
  }
  return { valid: true, parsed: num };
}
