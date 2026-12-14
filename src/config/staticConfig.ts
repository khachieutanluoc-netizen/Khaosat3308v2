import { DEFAULT_LIVE_SHEET, extractSpreadsheetGid, extractSpreadsheetId } from '../utils/googleSheets.ts';
import type { SheetConfig } from '../types/survey.ts';

const viteEnv: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env
    ? ((import.meta as { env?: Record<string, string | undefined> }).env as Record<string, string | undefined>)
    : {};

const CONFIGURED_SHEET_URL = (viteEnv.VITE_GOOGLE_SHEET_URL || DEFAULT_LIVE_SHEET.spreadsheetUrl).trim();
const CONFIGURED_SHEET_NAME = (viteEnv.VITE_GOOGLE_SHEET_NAME || DEFAULT_LIVE_SHEET.sheetName).trim();
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzNpsNz1a4zZQVA2pwc_aLilxs-7fnv169iAa5iQYOJARHY9f5IksVDLr0RJdxH8cg41w/exec';
const CONFIGURED_APPS_SCRIPT_URL = (viteEnv.VITE_APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL).trim();

export const STATIC_DEFAULTS = {
  spreadsheetUrl: CONFIGURED_SHEET_URL,
  spreadsheetId: extractSpreadsheetId(CONFIGURED_SHEET_URL) ?? DEFAULT_LIVE_SHEET.spreadsheetId,
  gid: extractSpreadsheetGid(CONFIGURED_SHEET_URL) ?? DEFAULT_LIVE_SHEET.gid,
  sheetName: CONFIGURED_SHEET_NAME,
  appsScriptUrl: CONFIGURED_APPS_SCRIPT_URL,
  sourceLabel:
    extractSpreadsheetId(CONFIGURED_SHEET_URL) === DEFAULT_LIVE_SHEET.spreadsheetId
      ? DEFAULT_LIVE_SHEET.sourceLabel
      : `Google Sheet (${(extractSpreadsheetId(CONFIGURED_SHEET_URL) ?? 'nguồn').slice(0, 8)}…)`,
  seedCsvRelativePath: 'assets/aistudio/Kh_o_s_t_6f80aa75',
  backgroundPollMs: 15_000,
  dashboardPollMs: 10_000,
} as const;

export function createDefaultSheetConfig(): SheetConfig {
  return {
    spreadsheetUrl: STATIC_DEFAULTS.spreadsheetUrl,
    spreadsheetId: STATIC_DEFAULTS.spreadsheetId,
    sheetName: STATIC_DEFAULTS.sheetName,
    appsScriptUrl: STATIC_DEFAULTS.appsScriptUrl,
    lastSyncedAt: null,
    sourceLabel: STATIC_DEFAULTS.sourceLabel,
  };
}

/**
 * Resolves a public/ asset path safely under both root `/` and GitHub Pages subpaths
 * like `/Khaosat3308v2/`.
 */
export function resolveStaticAssetUrl(relativePath: string, baseUrlOverride?: string): string {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const rawBase = baseUrlOverride ?? viteEnv.BASE_URL ?? './';

  if (rawBase === './' || rawBase === '') {
    return `./${cleanRel}`;
  }
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalizedBase}${cleanRel}`;
}
