// Installed fonts for the font picker.

/** A font family installed on this computer, from its files' own headers. */
export interface FontFamilyInfo {
  /** The name CSS finds it by: the font's own English family name. */
  family: string;
  /** The family's name in other languages, from the font itself, by language tag (zh-CN: 微软雅黑). */
  local?: Record<string, string>;
  /** Every upright face is fixed-pitch. */
  mono: boolean;
  /** Covers Chinese, Japanese or Korean. */
  cjk: boolean;
  /** Weights the upright faces have, ascending; a variable font adds the standard weights in its range. */
  weights: number[];
  /** A variable font's weight range. */
  variable?: [number, number];
  italic: boolean;
}

/** Response of GET /api/fonts. */
export interface FontsResponse {
  fonts: FontFamilyInfo[];
  /** Font files found and read. */
  files: number;
  /** Files that could not be read as fonts. */
  skipped: number;
  ms: number;
  platform: string;
  scannedAt: string;
}
