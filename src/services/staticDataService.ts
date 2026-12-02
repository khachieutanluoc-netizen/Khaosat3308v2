import {
  createDefaultSheetConfig,
  resolveStaticAssetUrl,
  STATIC_DEFAULTS,
} from '../config/staticConfig.ts';
import { getQuestionsByGroup } from '../data/questionBank.ts';
import {
  computeDashboardAnalytics,
  computeParticipantsFingerprint,
  toPublicParticipantSummary,
} from '../utils/analytics.ts';
import { parseParticipantsCsv, serializeParticipantsToCsv } from '../utils/csvParser.ts';
import {
  DEFAULT_LIVE_SHEET,
  extractSpreadsheetId,
  fetchParticipantsFromAppsScript,
  fetchPublicGoogleSheetDirect,
  mergeParticipantsProgress,
  postSubmissionToAppsScript,
} from '../utils/googleSheets.ts';
import { gradeExamAndComputeUpdate } from '../utils/quizEngine.ts';
import type {
  DashboardAnalytics,
  ExamSubmissionResult,
  Participant,
  PublicParticipantSummary,
  SheetConfig,
  ShuffledQuestion,
} from '../types/survey.ts';

const STORAGE_KEYS = {
  participants: 'thpt_tan_luoc_participants_v2',
  sheetConfig: 'thpt_tan_luoc_sheet_config_v2',
} as const;

let memoryParticipants: Participant[] = [];
let memorySheetConfig: SheetConfig = createDefaultSheetConfig();
let lastFingerprint = '';
let initializedFromStorage = false;
let inflightSyncPromise: Promise<StaticBootstrapPayload> | null = null;

export interface StaticBootstrapPayload {
  participants: PublicParticipantSummary[];
  analytics: DashboardAnalytics;
  sheetConfig: SheetConfig;
  changed: boolean;
}

function safeReadStorage<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / private browsing errors gracefully
  }
}

function hydrateFromStorageAndUrlOnce(): void {
  if (initializedFromStorage) return;
  initializedFromStorage = true;

  const defaultCfg = createDefaultSheetConfig();
  const savedCfg = safeReadStorage<Partial<SheetConfig>>(STORAGE_KEYS.sheetConfig);
  let mergedCfg: SheetConfig = {
    ...defaultCfg,
    ...(savedCfg ?? {}),
    spreadsheetUrl: savedCfg?.spreadsheetUrl || defaultCfg.spreadsheetUrl,
    spreadsheetId: savedCfg?.spreadsheetId || defaultCfg.spreadsheetId,
    sheetName: savedCfg?.sheetName || defaultCfg.sheetName,
    appsScriptUrl: savedCfg?.appsScriptUrl || defaultCfg.appsScriptUrl,
    sourceLabel: savedCfg?.sourceLabel || defaultCfg.sourceLabel,
  };

  // Optional zero-build URL overrides: ?script=https://script.google.com/... or ?sheet=...
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramScript = params.get('script')?.trim();
    const paramSheet = params.get('sheet')?.trim();
    let cfgMutated = false;

    if (paramScript && /^https:\/\/script\.google\.com\//.test(paramScript)) {
      mergedCfg = { ...mergedCfg, appsScriptUrl: paramScript };
      cfgMutated = true;
    }
    if (paramSheet) {
      const sheetId = extractSpreadsheetId(paramSheet);
      if (sheetId) {
        mergedCfg = {
          ...mergedCfg,
          spreadsheetUrl: paramSheet,
          spreadsheetId: sheetId,
          sourceLabel:
            sheetId === DEFAULT_LIVE_SHEET.spreadsheetId
              ? DEFAULT_LIVE_SHEET.sourceLabel
              : `Google Sheet (${sheetId.slice(0, 8)}…)`,
        };
        cfgMutated = true;
      }
    }
    if (cfgMutated) {
      safeWriteStorage(STORAGE_KEYS.sheetConfig, mergedCfg);
    }
  }

  memorySheetConfig = mergedCfg;

  const savedParticipants = safeReadStorage<Participant[]>(STORAGE_KEYS.participants);
  if (Array.isArray(savedParticipants) && savedParticipants.length > 0) {
    memoryParticipants = savedParticipants;
    lastFingerprint = computeParticipantsFingerprint(memoryParticipants);
  }
}

function persistMemoryStore(): void {
  safeWriteStorage(STORAGE_KEYS.participants, memoryParticipants);
  safeWriteStorage(STORAGE_KEYS.sheetConfig, memorySheetConfig);
}

function buildPublicPayload(changed: boolean): StaticBootstrapPayload {
  return {
    participants: memoryParticipants.map(toPublicParticipantSummary),
    analytics: computeDashboardAnalytics(memoryParticipants),
    sheetConfig: { ...memorySheetConfig },
    changed,
  };
}

async function fetchBundledSeedCsv(): Promise<Participant[]> {
  const seedUrl = resolveStaticAssetUrl(STATIC_DEFAULTS.seedCsvRelativePath);
  const res = await fetch(seedUrl, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error('Không thể tải tệp danh sách dự phòng tích hợp.');
  }
  const text = await res.text();
  return parseParticipantsCsv(text);
}

/**
 * Loads live roster & results directly in the browser (zero backend server).
 * Priority:
 *   1. Google Apps Script `doGet` (if appsScriptUrl is configured and supports doGet)
 *   2. Direct public Google Sheet (`/export?format=csv`, fallback `/gviz/tq?tqx=out:json&headers=1`)
 *   3. Local cached browser data or bundled static seed CSV (offline fallback)
 */
export async function syncStaticSurveyData(): Promise<StaticBootstrapPayload> {
  hydrateFromStorageAndUrlOnce();

  if (inflightSyncPromise) {
    return inflightSyncPromise;
  }

  inflightSyncPromise = (async () => {
    let incoming: Participant[] | null = null;
    let sourceLabel = memorySheetConfig.sourceLabel;
    let liveSyncSucceeded = false;

    const appsScriptUrl = memorySheetConfig.appsScriptUrl?.trim();
    const sheetTarget = memorySheetConfig.spreadsheetUrl || memorySheetConfig.spreadsheetId;

    // 1. Try Apps Script doGet first when configured (supports even private Google Sheets)
    if (appsScriptUrl && /^https:\/\/script\.google\.com\//.test(appsScriptUrl)) {
      try {
        const fromScript = await fetchParticipantsFromAppsScript(appsScriptUrl);
        if (fromScript.length > 0) {
          incoming = fromScript;
          liveSyncSucceeded = true;
        }
      } catch {
        // Older Apps Script may only implement doPost — fall through to direct public Sheet read
      }
    }

    // 2. Direct public Google Sheet read from browser (CORS-enabled)
    if (!incoming && sheetTarget) {
      try {
        const fromSheet = await fetchPublicGoogleSheetDirect(sheetTarget);
        if (fromSheet.length > 0) {
          incoming = fromSheet;
          liveSyncSucceeded = true;
        }
      } catch (err) {
        console.warn(
          'Direct public Google Sheet fetch failed, falling back to local/seed cache:',
          err instanceof Error ? err.message : err
        );
      }
    }

    // 3. Offline / bundled seed CSV fallback if memory & localStorage are empty
    if (!incoming && memoryParticipants.length === 0) {
      incoming = await fetchBundledSeedCsv();
      sourceLabel = `${memorySheetConfig.sourceLabel} (Bản dự phòng ngoại tuyến)`;
    }

    if (incoming && incoming.length > 0) {
      const merged = mergeParticipantsProgress(memoryParticipants, incoming, true);
      const nextFingerprint = computeParticipantsFingerprint(merged);
      const changed = nextFingerprint !== lastFingerprint || memoryParticipants.length === 0;

      memoryParticipants = merged;
      lastFingerprint = nextFingerprint;

      if (liveSyncSucceeded) {
        memorySheetConfig = {
          ...memorySheetConfig,
          lastSyncedAt: new Date().toISOString(),
        };
      } else {
        memorySheetConfig = {
          ...memorySheetConfig,
          sourceLabel,
        };
      }

      if (changed || liveSyncSucceeded) {
        persistMemoryStore();
      }
      return buildPublicPayload(changed);
    }

    if (memoryParticipants.length === 0) {
      throw new Error(
        'Không thể tải danh sách người khảo sát từ Google Sheet. Vui lòng kiểm tra kết nối mạng và quyền chia sẻ bảng tính.'
      );
    }

    return buildPublicPayload(false);
  })();

  try {
    return await inflightSyncPromise;
  } finally {
    inflightSyncPromise = null;
  }
}

/**
 * Re-reads localStorage when another browser tab on the same device submits a survey.
 */
export function reloadFromLocalStorageIfChanged(): StaticBootstrapPayload | null {
  hydrateFromStorageAndUrlOnce();
  const savedParticipants = safeReadStorage<Participant[]>(STORAGE_KEYS.participants);
  const savedCfg = safeReadStorage<SheetConfig>(STORAGE_KEYS.sheetConfig);
  if (!Array.isArray(savedParticipants) || savedParticipants.length === 0) return null;

  const nextFp = computeParticipantsFingerprint(savedParticipants);
  if (nextFp === lastFingerprint) return null;

  memoryParticipants = savedParticipants;
  lastFingerprint = nextFp;
  if (savedCfg) {
    memorySheetConfig = { ...memorySheetConfig, ...savedCfg };
  }
  return buildPublicPayload(true);
}

/**
 * Grades an exam completely client-side against the official QĐ 3308 question bank,
 * preserves the highest score, updates latest VN timestamp + attempt count in local cache,
 * and posts directly to the configured Google Apps Script Web App URL.
 */
export async function submitExamStatic(payload: {
  participantId: string;
  questions: ShuffledQuestion[];
  answers: Record<string, 'A' | 'B' | 'C' | 'D'>;
  durationSeconds: number;
  violationCount: number;
  autoSubmittedReason: 'manual' | 'timeout' | 'violations';
}): Promise<{
  result: ExamSubmissionResult;
  analytics: DashboardAnalytics;
  participantSummary: PublicParticipantSummary;
  syncedToAppsScript: boolean;
}> {
  hydrateFromStorageAndUrlOnce();

  const idx = memoryParticipants.findIndex((p) => p.id === payload.participantId);
  if (idx === -1) {
    throw new Error('Không tìm thấy thông tin người tham gia trong danh sách nguồn.');
  }

  const participant = memoryParticipants[idx];
  const officialBank = getQuestionsByGroup(participant.targetGroup);
  const bankById = new Map(officialBank.map((q) => [q.id, q]));

  const verifiedQuestions: ShuffledQuestion[] = [];
  for (const q of payload.questions) {
    const canonical = bankById.get(q.id);
    if (!canonical) continue;
    verifiedQuestions.push({
      ...q,
      prompt: canonical.prompt,
      topic: canonical.topic,
      correctOriginalId: canonical.correctOptionId,
      explanation: canonical.explanation,
    });
  }

  if (verifiedQuestions.length === 0) {
    throw new Error('Danh sách câu hỏi không khớp với ngân hàng đề.');
  }

  const { result, updatedParticipant } = gradeExamAndComputeUpdate({
    participant,
    questions: verifiedQuestions,
    answers: payload.answers,
    durationSeconds: payload.durationSeconds,
    violationCount: payload.violationCount,
    autoSubmittedReason: payload.autoSubmittedReason,
  });

  memoryParticipants = memoryParticipants.map((p, i) => (i === idx ? updatedParticipant : p));
  lastFingerprint = computeParticipantsFingerprint(memoryParticipants);
  persistMemoryStore();

  let syncedToAppsScript = false;
  if (memorySheetConfig.appsScriptUrl?.trim()) {
    syncedToAppsScript = await postSubmissionToAppsScript(
      memorySheetConfig.appsScriptUrl,
      updatedParticipant
    );
    if (syncedToAppsScript) {
      memorySheetConfig = {
        ...memorySheetConfig,
        lastSyncedAt: new Date().toISOString(),
      };
      persistMemoryStore();
    }
  }

  return {
    result,
    analytics: computeDashboardAnalytics(memoryParticipants),
    participantSummary: toPublicParticipantSummary(updatedParticipant),
    syncedToAppsScript,
  };
}

/**
 * Admin: updates Sheet URL / tab / Apps Script Web App URL in local browser config.
 */
export function updateStaticSheetConfig(partial: Partial<SheetConfig>): SheetConfig {
  hydrateFromStorageAndUrlOnce();

  const nextUrl =
    typeof partial.spreadsheetUrl === 'string'
      ? partial.spreadsheetUrl.trim()
      : memorySheetConfig.spreadsheetUrl;
  const extractedId = nextUrl ? extractSpreadsheetId(nextUrl) ?? '' : '';

  memorySheetConfig = {
    ...memorySheetConfig,
    spreadsheetUrl: nextUrl,
    spreadsheetId: extractedId || memorySheetConfig.spreadsheetId,
    sheetName:
      typeof partial.sheetName === 'string' ? partial.sheetName.trim() : memorySheetConfig.sheetName,
    appsScriptUrl:
      typeof partial.appsScriptUrl === 'string'
        ? partial.appsScriptUrl.trim()
        : memorySheetConfig.appsScriptUrl,
    lastSyncedAt:
      typeof partial.lastSyncedAt === 'string' ? partial.lastSyncedAt : memorySheetConfig.lastSyncedAt,
    sourceLabel:
      typeof partial.sourceLabel === 'string' && partial.sourceLabel.trim()
        ? partial.sourceLabel.trim()
        : memorySheetConfig.sourceLabel,
  };

  persistMemoryStore();
  return { ...memorySheetConfig };
}

/**
 * Admin: imports participants from Google Drive OAuth read or local CSV upload.
 */
export function importParticipantsStatic(options: {
  participants?: Participant[];
  csvText?: string;
  sourceLabel?: string;
  spreadsheetUrl?: string;
  sheetName?: string;
  preserveExistingProgress?: boolean;
}): StaticBootstrapPayload & { importedCount: number } {
  hydrateFromStorageAndUrlOnce();

  let parsed: Participant[] = [];
  if (typeof options.csvText === 'string' && options.csvText.trim().length > 0) {
    parsed = parseParticipantsCsv(options.csvText);
  } else if (Array.isArray(options.participants)) {
    parsed = options.participants;
  }

  if (parsed.length === 0) {
    throw new Error(
      'Không tìm thấy bản ghi người tham gia hợp lệ (cần các cột: Đối tượng Khảo sát, Tên lớp/Tổ CM, Họ và tên).'
    );
  }

  memoryParticipants = mergeParticipantsProgress(
    memoryParticipants,
    parsed,
    options.preserveExistingProgress ?? true
  );
  lastFingerprint = computeParticipantsFingerprint(memoryParticipants);

  const nextUrl =
    typeof options.spreadsheetUrl === 'string'
      ? options.spreadsheetUrl.trim()
      : memorySheetConfig.spreadsheetUrl;

  memorySheetConfig = {
    ...memorySheetConfig,
    spreadsheetUrl: nextUrl,
    spreadsheetId: nextUrl
      ? extractSpreadsheetId(nextUrl) ?? memorySheetConfig.spreadsheetId
      : memorySheetConfig.spreadsheetId,
    sheetName: options.sheetName ? options.sheetName.trim() : memorySheetConfig.sheetName,
    lastSyncedAt: new Date().toISOString(),
    sourceLabel:
      options.sourceLabel?.trim() || 'Dữ liệu đồng bộ từ Google Sheets',
  };

  persistMemoryStore();
  return {
    ...buildPublicPayload(true),
    importedCount: memoryParticipants.length,
  };
}

/**
 * Admin: fetches a public/view-shared Google Sheet directly from the browser.
 */
export async function loadPublicSheetStatic(options: {
  spreadsheetUrl: string;
  sheetName?: string;
  preserveExistingProgress?: boolean;
}): Promise<StaticBootstrapPayload & { importedCount: number }> {
  const urlStr = options.spreadsheetUrl.trim();
  const spreadsheetId = extractSpreadsheetId(urlStr);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }

  const parsed = await fetchPublicGoogleSheetDirect(urlStr);
  return importParticipantsStatic({
    participants: parsed,
    spreadsheetUrl: urlStr,
    sheetName: options.sheetName,
    sourceLabel:
      spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId
        ? DEFAULT_LIVE_SHEET.sourceLabel
        : `Google Sheet (${spreadsheetId.slice(0, 8)}…)`,
    preserveExistingProgress: options.preserveExistingProgress ?? true,
  });
}

/**
 * Admin-only helper: returns full Participant[] records for OAuth write-back or CSV export.
 */
export function getFullParticipantsForAdminSync(): Participant[] {
  hydrateFromStorageAndUrlOnce();
  return memoryParticipants.map((p) => ({ ...p }));
}

/**
 * Admin-only helper: triggers a direct client-side CSV download with UTF-8 BOM.
 */
export function downloadResultsCsvClient(): void {
  hydrateFromStorageAndUrlOnce();
  const csv = serializeParticipantsToCsv(memoryParticipants);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ket-qua-khao-sat-an-toan-mang-thpt-tan-luoc.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
