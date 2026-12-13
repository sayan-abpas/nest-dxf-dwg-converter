export interface FidelityDifference {
  handle: string;
  type: string;
  reason: string;
}

/** Result of comparing the source drawing with the converted one. */
export interface FidelityReport {
  /** PASSED: every checked object survived unchanged. REVIEW: see details. */
  verdict: 'PASSED' | 'REVIEW';
  checked: number;
  identical: number;
  changed: number;
  missing: number;
  byType: { type: string; source: number; result: number }[];
  layers: { source: number; result: number; missing: string[] };
  blocks: { source: number; result: number; missing: string[] };
  differences: FidelityDifference[];
  notes: string[];
}
