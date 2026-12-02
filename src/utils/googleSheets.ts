import {
  formatScoreDisplay,
  formatVietnamDateTime,
  parseParticipantsCsv,
  parseParticipantsFromMatrix,
} from './csvParser.ts';
import type { Participant } from '../types/survey.ts';

export const DEFAULT_LIVE_SHEET = {
  spreadsheetId: '1HW-gU6ijSFXpruQFSp1FkpgeAhF6ErLkgShqrXWSuew',
  spreadsheetUrl:
    'https://docs.google.com/spreadsheets/d/1HW-gU6ijSFXpruQFSp1FkpgeAhF6ErLkgShqrXWSuew/edit?gid=1037928379#gid=1037928379',
  sheetName: 'HocSinh',
  gid: '1037928379',
  sourceLabel: 'Google Sheet "Khảo sát" (Tab HocSinh)',
} as const;

/**
 * Extracts Google Spreadsheet ID from a full URL or returns the bare ID if valid.
 * Supports:
 * - https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit#gid=0
 * - https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/view
 * - bare ID string
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,})/);
  if (urlMatch) return urlMatch[1];

  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Extracts numeric gid parameter from a Google Sheets URL (query ?gid= or hash #gid=).
 */
export function extractSpreadsheetGid(input: string): string | null {
  const match = input.match(/[?&#]gid=(\d+)/);
  return match ? match[1] : null;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: SheetTabInfo[];
}

/**
 * Fetches spreadsheet metadata (title and actual sheet tab names — never hardcodes "Sheet1").
 */
export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties))`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể truy cập Google Sheet (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const sheets: SheetTabInfo[] = (data.sheets ?? []).map((s: any) => ({
    sheetId: s.properties?.sheetId ?? 0,
    title: s.properties?.title ?? 'Sheet1',
    rowCount: s.properties?.gridProperties?.rowCount ?? 0,
    columnCount: s.properties?.gridProperties?.columnCount ?? 0,
  }));

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Google Spreadsheet',
    sheets,
  };
}

/**
 * Reads all values from the selected sheet tab and parses them into Participant[].
 */
export async function readParticipantsFromGoogleSheet(
  spreadsheetId: string,
  sheetName: string,
  accessToken: string
): Promise<{ participants: Participant[]; headers: string[] }> {
  const escapedTab = `'${sheetName.replace(/'/g, "''")}'`;
  const range = `${escapedTab}!A1:I`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể đọc dữ liệu từ tab "${sheetName}" (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const values: string[][] = Array.isArray(data.values) ? data.values : [];
  const headers = values[0] ?? [];
  const participants = parseParticipantsFromMatrix(values);

  return { participants, headers };
}

function buildNameFallbackKey(p: Pick<Participant, 'targetGroup' | 'unit' | 'fullName'>): string {
  return `${p.targetGroup}|${p.unit.trim().toLowerCase()}|${p.fullName.trim().toLowerCase()}`;
}

/**
 * Builds the F:H column matrix (`Điểm đánh giá`, `Thời gian khảo sát`, `Số lần khảo sát`)
 * aligned to each row so writing back to Google Sheets preserves columns A..E untouched,
 * guarantees the highest score ever achieved is kept, and writes the latest survey timestamp.
 */
export function buildScoreAndAttemptsRangeValues(
  sheetRows: string[][],
  participantsById: Map<string, Participant>
): { values: string[][]; updatedCount: number } {
  const parsedFromSheet = parseParticipantsFromMatrix(sheetRows);
  const output: string[][] = [['Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát']];
  let updatedCount = 0;

  // Build unique fallback lookup by (targetGroup, unit, fullName) in case DOB was edited/added on Sheet
  const fallbackCounts = new Map<string, number>();
  const fallbackByName = new Map<string, Participant>();
  for (const p of participantsById.values()) {
    const key = buildNameFallbackKey(p);
    fallbackCounts.set(key, (fallbackCounts.get(key) ?? 0) + 1);
    fallbackByName.set(key, p);
  }

  const rowToMerged = new Map<
    number,
    { bestScore: number | null; bestScore10: number | null; lastSubmittedAt: string | null; attempts: number }
  >();

  for (const sheetPerson of parsedFromSheet) {
    let latest = participantsById.get(sheetPerson.id);
    if (!latest) {
      const key = buildNameFallbackKey(sheetPerson);
      if (fallbackCounts.get(key) === 1) {
        latest = fallbackByName.get(key);
      }
    }

    if (latest) {
      const mergedBest =
        latest.bestScore === null
          ? sheetPerson.bestScore
          : sheetPerson.bestScore === null
          ? latest.bestScore
          : Math.max(latest.bestScore, sheetPerson.bestScore);
      const mergedBest10 =
        mergedBest !== null ? Number(((mergedBest / 20) * 10).toFixed(2)) : null;
      const mergedAttempts = Math.max(latest.attempts ?? 0, sheetPerson.attempts ?? 0);
      const mergedSubmittedAt = latest.lastSubmittedAt || sheetPerson.lastSubmittedAt || null;

      rowToMerged.set(sheetPerson.rowIndex, {
        bestScore: mergedBest,
        bestScore10: mergedBest10,
        lastSubmittedAt: mergedSubmittedAt,
        attempts: mergedAttempts,
      });
    } else {
      rowToMerged.set(sheetPerson.rowIndex, {
        bestScore: sheetPerson.bestScore,
        bestScore10: sheetPerson.bestScore10,
        lastSubmittedAt: sheetPerson.lastSubmittedAt,
        attempts: sheetPerson.attempts,
      });
    }
  }

  for (let rowNum = 2; rowNum <= sheetRows.length; rowNum++) {
    const p = rowToMerged.get(rowNum);
    if (p && p.bestScore !== null && p.attempts > 0) {
      output.push([
        formatScoreDisplay(p.bestScore, p.bestScore10),
        formatVietnamDateTime(p.lastSubmittedAt),
        String(p.attempts),
      ]);
      updatedCount++;
    } else {
      output.push(['', '', '']);
    }
  }

  return { values: output, updatedCount };
}

/**
 * Writes highest score (col F), latest survey timestamp (col G), and attempt count (col H)
 * back to the Google Sheet. MUST only be called after explicit user confirmation dialog.
 */
export async function syncResultsToGoogleSheet(
  spreadsheetId: string,
  sheetName: string,
  participants: Participant[],
  accessToken: string
): Promise<{ updatedRows: number }> {
  const escapedTab = `'${sheetName.replace(/'/g, "''")}'`;
  const readRange = `${escapedTab}!A1:H`;

  const readRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(readRange)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!readRes.ok) {
    const errBody = await readRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể đọc lại bảng tính trước khi ghi (HTTP ${readRes.status}).`
    );
  }

  const readData = await readRes.json();
  const sheetRows: string[][] = Array.isArray(readData.values) ? readData.values : [];

  if (sheetRows.length < 2) {
    throw new Error('Bảng tính Google Sheet hiện không có dữ liệu người tham gia để cập nhật.');
  }

  const byId = new Map<string, Participant>();
  for (const p of participants) {
    byId.set(p.id, p);
  }

  const { values, updatedCount } = buildScoreAndAttemptsRangeValues(sheetRows, byId);
  const writeRange = `${escapedTab}!F1:H${values.length}`;

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: writeRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  if (!writeRes.ok) {
    const errBody = await writeRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể ghi kết quả vào Google Sheet (HTTP ${writeRes.status}).`
    );
  }

  return { updatedRows: updatedCount };
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime: string;
  webViewLink: string;
  shared: boolean;
  ownerName: string;
  ownerEmail: string;
}

/**
 * Lists Google Sheets files accessible to the signed-in user on Google Drive
 * (both owned and shared files), prioritizing sheets matching "Khảo sát".
 */
export async function listDriveSpreadsheets(
  accessToken: string,
  searchQuery = ''
): Promise<DriveSpreadsheetFile[]> {
  const safeQuery = searchQuery.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const qParts = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    'trashed=false',
  ];
  if (safeQuery) {
    qParts.push(`name contains '${safeQuery}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink,shared,owners(displayName,emailAddress))',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể lấy danh sách Google Sheet từ Drive (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const files: DriveSpreadsheetFile[] = (Array.isArray(data.files) ? data.files : []).map((f: any) => ({
    id: String(f.id || ''),
    name: String(f.name || 'Không tiêu đề'),
    modifiedTime: String(f.modifiedTime || ''),
    webViewLink:
      String(f.webViewLink || '') || `https://docs.google.com/spreadsheets/d/${f.id}/edit`,
    shared: Boolean(f.shared),
    ownerName: String(f.owners?.[0]?.displayName || ''),
    ownerEmail: String(f.owners?.[0]?.emailAddress || ''),
  }));

  // Prioritize files whose name contains "khảo sát" / "khao sat"
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  return files.sort((a, b) => {
    const aMatch = norm(a.name).includes('khao sat') ? 1 : 0;
    const bMatch = norm(b.name).includes('khao sat') ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    return b.modifiedTime.localeCompare(a.modifiedTime);
  });
}

export interface SingleRowUpsertPlan {
  rowIndex: number;
  headerNeedsUpdate: boolean;
  scoreDisplay: string;
  timestampDisplay: string;
  attemptsDisplay: string;
  effectiveBestScore: number;
  effectiveAttempts: number;
}

/**
 * Pure helper that finds the exact 1-based row of a participant inside the live Google Sheet,
 * merges the highest score ever achieved, always updates the latest VN timestamp, and increments attempts.
 */
export function buildSingleRowUpsertPlan(
  sheetRows: string[][],
  participant: Pick<
    Participant,
    'id' | 'targetGroup' | 'unit' | 'fullName' | 'bestScore' | 'bestScore10' | 'attempts' | 'lastSubmittedAt'
  >
): SingleRowUpsertPlan | null {
  if (sheetRows.length < 2) return null;
  const parsedFromSheet = parseParticipantsFromMatrix(sheetRows);

  let matched = parsedFromSheet.find((p) => p.id === participant.id);
  if (!matched) {
    const targetKey = buildNameFallbackKey(participant);
    const sameNameMatches = parsedFromSheet.filter((p) => buildNameFallbackKey(p) === targetKey);
    if (sameNameMatches.length === 1) {
      matched = sameNameMatches[0];
    }
  }
  if (!matched) return null;

  const effectiveBestScore =
    participant.bestScore === null
      ? matched.bestScore ?? 0
      : matched.bestScore === null
      ? participant.bestScore
      : Math.max(participant.bestScore, matched.bestScore);

  const effectiveBestScore10 = Number(((effectiveBestScore / 20) * 10).toFixed(2));
  const effectiveAttempts = Math.max(participant.attempts ?? 0, matched.attempts ?? 0, 1);

  const headerRow = sheetRows[0] ?? [];
  const headerNeedsUpdate =
    !(headerRow[5] || '').trim() || !(headerRow[6] || '').trim() || !(headerRow[7] || '').trim();

  return {
    rowIndex: matched.rowIndex,
    headerNeedsUpdate,
    scoreDisplay: formatScoreDisplay(effectiveBestScore, effectiveBestScore10),
    timestampDisplay: formatVietnamDateTime(participant.lastSubmittedAt || matched.lastSubmittedAt),
    attemptsDisplay: String(effectiveAttempts),
    effectiveBestScore,
    effectiveAttempts,
  };
}

/**
 * Directly writes a single participant's highest score (col F), latest VN timestamp (col G),
 * and total attempt count (col H) into their exact row in Google Sheets.
 * MUST only be called after explicit user confirmation.
 */
export async function upsertSingleParticipantResultToGoogleSheet(
  spreadsheetId: string,
  sheetName: string,
  participant: Pick<
    Participant,
    'id' | 'targetGroup' | 'unit' | 'fullName' | 'bestScore' | 'bestScore10' | 'attempts' | 'lastSubmittedAt'
  >,
  accessToken: string
): Promise<SingleRowUpsertPlan> {
  const escapedTab = `'${sheetName.replace(/'/g, "''")}'`;
  const readRange = `${escapedTab}!A1:H`;

  const readRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(readRange)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!readRes.ok) {
    const errBody = await readRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể đọc Google Sheet trước khi ghi (HTTP ${readRes.status}).`
    );
  }

  const readData = await readRes.json();
  const sheetRows: string[][] = Array.isArray(readData.values) ? readData.values : [];
  const plan = buildSingleRowUpsertPlan(sheetRows, participant);

  if (!plan) {
    throw new Error(
      `Không tìm thấy dòng của "${participant.fullName}" (${participant.unit}) trên tab "${sheetName}".`
    );
  }

  const batchData: Array<{ range: string; values: string[][] }> = [];
  if (plan.headerNeedsUpdate) {
    batchData.push({
      range: `${escapedTab}!F1:H1`,
      values: [['Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát']],
    });
  }
  batchData.push({
    range: `${escapedTab}!F${plan.rowIndex}:H${plan.rowIndex}`,
    values: [[plan.scoreDisplay, plan.timestampDisplay, plan.attemptsDisplay]],
  });

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: batchData,
      }),
    }
  );

  if (!writeRes.ok) {
    const errBody = await writeRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Không thể ghi kết quả vào dòng ${plan.rowIndex} trên Google Sheet (HTTP ${writeRes.status}).`
    );
  }

  return plan;
}

/**
 * Builds the direct public Google Sheets CSV export URL (`/export?format=csv`),
 * which supports CORS directly from browsers (including GitHub Pages) and avoids
 * the header-merging bug present in `/gviz/tq?tqx=out:csv`.
 */
export function buildPublicCsvExportUrl(spreadsheetUrlOrId: string): string {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }
  const gid =
    extractSpreadsheetGid(spreadsheetUrlOrId) ??
    (spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId ? DEFAULT_LIVE_SHEET.gid : null);

  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/export?format=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`;
}

/**
 * Builds the Google Visualization JSON endpoint (`/gviz/tq?tqx=out:json&headers=1`)
 * as a clean CORS-enabled structured JSON fallback for public Google Sheets.
 */
export function buildPublicGvizJsonUrl(spreadsheetUrlOrId: string): string {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }
  const gid =
    extractSpreadsheetGid(spreadsheetUrlOrId) ??
    (spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId ? DEFAULT_LIVE_SHEET.gid : null);

  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?tqx=out:json&headers=1${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`;
}

function formatGvizCellValue(cell: { v?: unknown; f?: unknown } | null | undefined): string {
  if (!cell) return '';
  if (cell.f !== undefined && cell.f !== null && String(cell.f).trim() !== '') {
    return String(cell.f).trim();
  }
  if (cell.v === undefined || cell.v === null) return '';
  const raw = String(cell.v).trim();
  const dateMatch = raw.match(/^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]) + 1;
    const day = Number(dateMatch[3]);
    const pad = (n: number) => String(n).padStart(2, '0');
    if (dateMatch[4] !== undefined) {
      return `${pad(day)}/${pad(month)}/${year} ${pad(Number(dateMatch[4]))}:${pad(
        Number(dateMatch[5])
      )}:${pad(Number(dateMatch[6]))}`;
    }
    return `${pad(day)}/${pad(month)}/${year}`;
  }
  return raw;
}

/**
 * Parses Google Visualization `setResponse(...)` JSON text into Participant[].
 */
export function parseGvizJsonToParticipants(rawText: string): Participant[] {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  let parsed: {
    table?: {
      cols?: Array<{ label?: string }>;
      rows?: Array<{ c?: Array<{ v?: unknown; f?: unknown } | null> }>;
    };
  };
  try {
    parsed = JSON.parse(rawText.slice(start, end + 1));
  } catch {
    return [];
  }

  const cols = parsed.table?.cols ?? [];
  const rows = parsed.table?.rows ?? [];
  if (cols.length === 0 || rows.length === 0) return [];

  const headerRow = cols.map((c) => String(c.label ?? '').trim());
  const matrix: string[][] = [headerRow];
  for (const r of rows) {
    const cells = Array.isArray(r.c) ? r.c : [];
    matrix.push(cols.map((_, idx) => formatGvizCellValue(cells[idx])));
  }

  return parseParticipantsFromMatrix(matrix);
}

/**
 * Parses JSON response returned by Google Apps Script `doGet` Web App.
 * Supports `{ rows: string[][] }`, `{ csv: string }`, or `{ participants: Participant[] }`.
 */
export function parseAppsScriptRosterResponse(payload: unknown): Participant[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;

  if (Array.isArray(obj.rows) && obj.rows.length >= 2) {
    const matrix = obj.rows.map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
    );
    return parseParticipantsFromMatrix(matrix);
  }

  if (typeof obj.csv === 'string' && obj.csv.trim().length > 0) {
    return parseParticipantsCsv(obj.csv);
  }

  if (Array.isArray(obj.participants)) {
    return obj.participants as Participant[];
  }

  return [];
}

/**
 * Merges incoming sheet roster rows with existing progress, always keeping the
 * highest score, the maximum attempt count, and the newest submission timestamp.
 */
export function mergeParticipantsProgress(
  existing: Participant[],
  incoming: Participant[],
  preserveExistingProgress = true
): Participant[] {
  if (!preserveExistingProgress || existing.length === 0) return incoming;

  const existingById = new Map<string, Participant>();
  const existingNameCounts = new Map<string, number>();
  const existingByName = new Map<string, Participant>();

  for (const p of existing) {
    existingById.set(p.id, p);
    const key = buildNameFallbackKey(p);
    existingNameCounts.set(key, (existingNameCounts.get(key) ?? 0) + 1);
    existingByName.set(key, p);
  }

  return incoming.map((item) => {
    let prev = existingById.get(item.id);
    if (!prev) {
      const key = buildNameFallbackKey(item);
      if (existingNameCounts.get(key) === 1) {
        prev = existingByName.get(key);
      }
    }
    if (!prev) return item;

    const mergedBest =
      prev.bestScore === null
        ? item.bestScore
        : item.bestScore === null
        ? prev.bestScore
        : Math.max(prev.bestScore, item.bestScore);

    const mergedAttempts = Math.max(prev.attempts ?? 0, item.attempts ?? 0);
    const mergedBest10 =
      mergedBest !== null ? Number(((mergedBest / 20) * 10).toFixed(2)) : null;
    const minCorrect = item.targetGroup === 'CBQL/GV/NV' ? 16 : 15;

    let mergedLastSubmittedAt = prev.lastSubmittedAt ?? item.lastSubmittedAt;
    if (prev.lastSubmittedAt && item.lastSubmittedAt) {
      const prevMs = Date.parse(prev.lastSubmittedAt);
      const itemMs = Date.parse(item.lastSubmittedAt);
      if (Number.isFinite(prevMs) && Number.isFinite(itemMs)) {
        mergedLastSubmittedAt = itemMs > prevMs ? item.lastSubmittedAt : prev.lastSubmittedAt;
      }
    }

    return {
      ...item,
      bestScore: mergedBest,
      bestScore10: mergedBest10,
      attempts: mergedAttempts,
      lastSubmittedAt: mergedLastSubmittedAt,
      lastPassed: mergedBest !== null ? mergedBest >= minCorrect : null,
      lastViolationCount: prev.lastViolationCount ?? 0,
    };
  });
}

/**
 * Reads a public/link-shared Google Sheet directly from the browser (zero backend server).
 * Tries `/export?format=csv` first, then automatically falls back to `/gviz/tq?tqx=out:json&headers=1`.
 */
export async function fetchPublicGoogleSheetDirect(spreadsheetUrlOrId: string): Promise<Participant[]> {
  const csvUrl = buildPublicCsvExportUrl(spreadsheetUrlOrId);
  let lastError: string | null = null;

  try {
    const response = await fetch(csvUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    if (response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const text = await response.text();
      if (!contentType.includes('text/html') && !text.trim().startsWith('<!DOCTYPE html')) {
        const parsed = parseParticipantsCsv(text);
        if (parsed.length > 0) return parsed;
        lastError = 'Đọc được bảng tính nhưng không có dòng dữ liệu hợp lệ (kiểm tra lại tên cột nguồn).';
      } else {
        lastError =
          'File Google Sheet đang ở chế độ riêng tư. Hãy bật chia sẻ công khai (Bất kỳ ai có đường liên kết đều có thể xem) hoặc cấu hình Apps Script Web App.';
      }
    } else {
      lastError = `Không thể đọc file Google Sheet công khai (HTTP ${response.status}).`;
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Lỗi mạng khi đọc CSV Google Sheet.';
  }

  // Secondary CORS-enabled fallback: Google Visualization JSON
  try {
    const gvizUrl = buildPublicGvizJsonUrl(spreadsheetUrlOrId);
    const res = await fetch(gvizUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    if (res.ok) {
      const text = await res.text();
      const parsed = parseGvizJsonToParticipants(text);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Fall through to throw primary error
  }

  throw new Error(
    lastError ||
      'Không thể đọc file Google Sheet ở chế độ công khai. Hãy kiểm tra quyền chia sẻ hoặc dùng Apps Script Web App.'
  );
}

/**
 * Fetches live participant rows directly from a deployed Google Apps Script Web App (`doGet`).
 */
export async function fetchParticipantsFromAppsScript(appsScriptUrl: string): Promise<Participant[]> {
  const trimmed = appsScriptUrl.trim();
  if (!/^https:\/\/script\.google\.com\//.test(trimmed)) {
    throw new Error('Link Apps Script Web App không hợp lệ.');
  }

  const sep = trimmed.includes('?') ? '&' : '?';
  const url = `${trimmed}${sep}action=getRoster&_t=${Date.now()}`;
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Không thể đọc dữ liệu từ Apps Script (HTTP ${res.status}).`);
  }

  const text = await res.text();
  if (text.trim().startsWith('<')) {
    throw new Error('Apps Script chưa hỗ trợ đọc danh sách (doGet) hoặc chưa cấp quyền Anyone.');
  }

  const data = JSON.parse(text);
  const participants = parseAppsScriptRosterResponse(data);
  if (participants.length === 0) {
    throw new Error('Apps Script không trả về danh sách người tham gia hợp lệ.');
  }
  return participants;
}

/**
 * Posts a participant's updated max score (col F), latest VN timestamp (col G),
 * and attempt count (col H) directly from the browser to a Google Apps Script Web App (`doPost`).
 * Uses `text/plain;charset=utf-8` to avoid CORS preflight failures.
 */
export async function postSubmissionToAppsScript(
  appsScriptUrl: string,
  participant: Participant
): Promise<boolean> {
  const trimmed = appsScriptUrl.trim();
  if (!/^https:\/\/script\.google\.com\//.test(trimmed)) {
    return false;
  }

  const body = JSON.stringify({
    action: 'upsertResult',
    targetGroup: participant.targetGroup,
    unit: participant.unit,
    fullName: participant.fullName,
    dob: participant.dob,
    bestScore: participant.bestScore,
    bestScore10: participant.bestScore10,
    bestScoreDisplay: formatScoreDisplay(participant.bestScore, participant.bestScore10),
    attempts: participant.attempts,
    submittedAt: participant.lastSubmittedAt,
    latestSubmittedAtDisplay: formatVietnamDateTime(participant.lastSubmittedAt),
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(trimmed, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      });
      if (res.ok) {
        try {
          const parsed = await res.json();
          if (parsed && parsed.ok === false) {
            return false;
          }
        } catch {
          // Plain text 200 OK still indicates Apps Script received the submission
        }
        return true;
      }
    } catch (err) {
      if (attempt === 1) {
        console.warn('Direct Apps Script write-back skipped/failed:', err);
      }
    }
  }
  return false;
}

