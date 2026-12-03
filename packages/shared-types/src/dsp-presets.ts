export interface CompressorParameters { thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; makeupDb: number }
export const COMPRESSOR_PRESETS = Object.freeze({
  WEAK: Object.freeze({ thresholdDb: -12, ratio: 2, attackMs: 8, releaseMs: 100, makeupDb: 0 }),
  MEDIUM: Object.freeze({ thresholdDb: -18, ratio: 3, attackMs: 8, releaseMs: 100, makeupDb: 0 }),
  STRONG: Object.freeze({ thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 80, makeupDb: 3 }),
});
export type CompressorPreset = "OFF" | keyof typeof COMPRESSOR_PRESETS;
export function isCompressorPreset(value: unknown): value is CompressorPreset { return value === "OFF" || typeof value === "string" && Object.hasOwn(COMPRESSOR_PRESETS, value); }
export function compressorPreset(enabled: boolean, parameters: CompressorParameters): CompressorPreset | "CUSTOM" {
  if (!enabled) return "OFF";
  for (const name of ["WEAK", "MEDIUM", "STRONG"] as const) if ((Object.keys(COMPRESSOR_PRESETS[name]) as Array<keyof CompressorParameters>).every(key => parameters[key] === COMPRESSOR_PRESETS[name][key])) return name;
  return "CUSTOM";
}
export function applyCompressorPreset(target: { compressorEnabled: boolean; compressor: CompressorParameters }, name: CompressorPreset): void {
  target.compressorEnabled = name !== "OFF";
  if (name !== "OFF") Object.assign(target.compressor, COMPRESSOR_PRESETS[name]);
}
