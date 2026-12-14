import {
  formatScoreDisplay,
  formatVietnamDateTime,
  parseCsvMatrix,
  parseParticipantsCsv,
  parseParticipantsFromMatrix,
  parseVietnamDateTimeToMs,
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

function pickNewestTimestamp(a: string | null | undefined, b: string | null | undefined): string | null {
  const aTrim = a?.trim() || null;
  const bTrim = b?.trim() || null;
  if (!aTrim) return bTrim;
  if (!bTrim) return aTrim;
  const aMs = parseVietnamDateTimeToMs(aTrim);
  const bMs = parseVietnamDateTimeToMs(bTrim);
  if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
    return aMs >= bMs ? aTrim : bTrim;
  }
  if (Number.isFinite(aMs)) return aTrim;
  if (Number.isFinite(bMs)) return bTrim;
  return aTrim;
}

/**
 * Builds the F:H column matrix (`Điểm đánh giá`, `Thời gian khảo sát`, `Số lần khảo sát`)
 * aligned to each row so writing back to Google Sheets preserves columns A..E untouched,
 * guarantees the highest score ever achieved is kept, and writes the latest survey timestamp.
 */
export function buildScoreAndAttemptsRangeValues(
  sheetRows: string[][],
  participantsById: Map<string, Participant>
): { values: Array<Array<string | number>>; updatedCount: number } {
  const parsedFromSheet = parseParticipantsFromMatrix(sheetRows);
  const output: Array<Array<string | number>> = [['Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát']];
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
      const mergedSubmittedAt = pickNewestTimestamp(latest.lastSubmittedAt, sheetPerson.lastSubmittedAt);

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
        p.attempts,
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
    )}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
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
    timestampDisplay: formatVietnamDateTime(
      pickNewestTimestamp(participant.lastSubmittedAt, matched.lastSubmittedAt)
    ),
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

  const batchData: Array<{ range: string; values: Array<Array<string | number>> }> = [];
  if (plan.headerNeedsUpdate) {
    batchData.push({
      range: `${escapedTab}!F1:H1`,
      values: [['Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát']],
    });
  }
  batchData.push({
    range: `${escapedTab}!F${plan.rowIndex}:H${plan.rowIndex}`,
    values: [[plan.scoreDisplay, plan.timestampDisplay, plan.effectiveAttempts]],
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
        valueInputOption: 'RAW',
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
export function buildPublicCsvExportUrl(spreadsheetUrlOrId: string, cacheBust?: number): string {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }
  const gid =
    extractSpreadsheetGid(spreadsheetUrlOrId) ??
    (spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId ? DEFAULT_LIVE_SHEET.gid : null);

  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/export?format=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ''}${
    cacheBust !== undefined ? `&_t=${encodeURIComponent(String(cacheBust))}` : ''
  }`;
}

/**
 * Builds the Google Visualization JSON endpoint (`/gviz/tq?tqx=out:json&headers=1`)
 * as a clean CORS-enabled structured JSON fallback for public Google Sheets.
 */
export function buildPublicGvizJsonUrl(spreadsheetUrlOrId: string, cacheBust?: number): string {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }
  const gid =
    extractSpreadsheetGid(spreadsheetUrlOrId) ??
    (spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId ? DEFAULT_LIVE_SHEET.gid : null);

  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?tqx=out:json&headers=1${gid ? `&gid=${encodeURIComponent(gid)}` : ''}${
    cacheBust !== undefined ? `&_t=${encodeURIComponent(String(cacheBust))}` : ''
  }`;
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
      const prevMs = parseVietnamDateTimeToMs(prev.lastSubmittedAt);
      const itemMs = parseVietnamDateTimeToMs(item.lastSubmittedAt);
      if (Number.isFinite(prevMs) && Number.isFinite(itemMs)) {
        mergedLastSubmittedAt = itemMs >= prevMs ? item.lastSubmittedAt : prev.lastSubmittedAt;
      } else if (Number.isFinite(itemMs) && !Number.isFinite(prevMs)) {
        mergedLastSubmittedAt = item.lastSubmittedAt;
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
 * Scans metadata columns I..Z (column index >= 8) in rows 1..3 of the Google Sheet
 * for a valid deployed Apps Script Web App URL (`https://script.google.com/macros/s/.../exec`).
 * Enables zero-GitHub-config automatic activation across all 1,191 users on the existing public URL.
 */
export function extractAppsScriptUrlFromMatrix(matrix: string[][]): string | null {
  const maxRows = Math.min(matrix.length, 3);
  for (let r = 0; r < maxRows; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    for (let c = 8; c < row.length; c++) {
      const cell = (row[c] ?? '').trim();
      if (!cell) continue;
      const match = cell.match(/https:\/\/script\.google\.com\/(?:a\/[^/\s]+\/)?macros\/s\/[a-zA-Z0-9_-]+\/exec(?:\?[^\s"']*)?/);
      if (match && validateAppsScriptWebAppUrl(match[0]).valid) {
        return match[0];
      }
    }
  }
  return null;
}

function parseGvizJsonToMatrix(rawText: string): string[][] {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return [];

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
  return matrix;
}

/**
 * Reads a public/link-shared Google Sheet directly from the browser (zero backend server)
 * and also discovers any Apps Script Web App `/exec` URL published in cell I1 (cols I..Z, rows 1..3).
 */
export async function fetchPublicGoogleSheetWithDiscovery(
  spreadsheetUrlOrId: string
): Promise<{ participants: Participant[]; discoveredAppsScriptUrl: string | null }> {
  const cacheBust = Date.now();
  const csvUrl = buildPublicCsvExportUrl(spreadsheetUrlOrId, cacheBust);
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
        const matrix = parseCsvMatrix(text);
        const parsed = parseParticipantsFromMatrix(matrix);
        if (parsed.length > 0) {
          return {
            participants: parsed,
            discoveredAppsScriptUrl: extractAppsScriptUrlFromMatrix(matrix),
          };
        }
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
    const gvizUrl = buildPublicGvizJsonUrl(spreadsheetUrlOrId, cacheBust);
    const res = await fetch(gvizUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    if (res.ok) {
      const text = await res.text();
      const matrix = parseGvizJsonToMatrix(text);
      const parsed = parseParticipantsFromMatrix(matrix);
      if (parsed.length > 0) {
        return {
          participants: parsed,
          discoveredAppsScriptUrl: extractAppsScriptUrlFromMatrix(matrix),
        };
      }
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
 * Reads a public/link-shared Google Sheet directly from the browser (zero backend server).
 * Tries cache-busted `/export?format=csv` first, then automatically falls back to `/gviz/tq?tqx=out:json&headers=1`.
 */
export async function fetchPublicGoogleSheetDirect(spreadsheetUrlOrId: string): Promise<Participant[]> {
  const { participants } = await fetchPublicGoogleSheetWithDiscovery(spreadsheetUrlOrId);
  return participants;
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

export interface AppsScriptPostResult {
  ok: boolean;
  row?: number;
  attempts?: number;
  bestScoreDisplay?: string;
  timestampDisplay?: string;
  error?: string;
}

export function validateAppsScriptWebAppUrl(rawUrl: string): { valid: boolean; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Chưa cấu hình đường dẫn Google Apps Script Web App.' };
  }
  if (!/^https:\/\/script\.google\.com\//.test(trimmed)) {
    return { valid: false, error: 'Đường dẫn Apps Script phải bắt đầu bằng https://script.google.com/...' };
  }
  if (/\/dev(?:$|\?)/.test(trimmed)) {
    return {
      valid: false,
      error:
        'Đường dẫn đang kết thúc bằng "/dev" (chế độ thử nghiệm riêng tư). Hãy triển khai bản chính thức (Web app) có đuôi "/exec".',
    };
  }
  return { valid: true };
}

export function buildAppsScriptSubmissionItem(participant: Participant, submissionId?: string) {
  return {
    submissionId: submissionId || `${participant.id}::${participant.lastSubmittedAt || Date.now()}`,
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
  };
}

/**
 * Posts a participant's updated max score (col F), latest VN timestamp (col G),
 * and attempt count (col H) directly from the browser to a Google Apps Script Web App (`doPost`).
 * Uses `text/plain;charset=utf-8` to avoid CORS preflight failures and sends `submissionId`
 * so retries remain idempotent without double-counting attempts.
 */
export async function postSubmissionToAppsScript(
  appsScriptUrl: string,
  participant: Participant,
  submissionId?: string
): Promise<AppsScriptPostResult> {
  const trimmed = appsScriptUrl.trim();
  const check = validateAppsScriptWebAppUrl(trimmed);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const body = JSON.stringify({
    action: 'upsertResult',
    ...buildAppsScriptSubmissionItem(participant, submissionId),
  });

  let lastError = 'Không nhận được phản hồi từ Google Apps Script.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(trimmed, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      });
      if (res.ok) {
        const text = await res.text();
        if (text.trim().startsWith('<')) {
          lastError = 'Apps Script yêu cầu đăng nhập — hãy kiểm tra quyền triển khai "Anyone" (Bất kỳ ai).';
          continue;
        }
        try {
          const parsed = JSON.parse(text);
          if (parsed && parsed.ok === false) {
            return {
              ok: false,
              error:
                parsed.reason === 'not_found'
                  ? 'Không tìm thấy dòng tương ứng trên Google Sheet.'
                  : String(parsed.error || parsed.reason || 'Apps Script từ chối ghi dữ liệu.'),
            };
          }
          return {
            ok: true,
            row: typeof parsed?.row === 'number' ? parsed.row : undefined,
            attempts: typeof parsed?.attempts === 'number' ? parsed.attempts : undefined,
            bestScoreDisplay:
              typeof parsed?.bestScoreDisplay === 'string' ? parsed.bestScoreDisplay : undefined,
            timestampDisplay:
              typeof parsed?.timestampDisplay === 'string' ? parsed.timestampDisplay : undefined,
          };
        } catch {
          // Plain text 200 OK still indicates Apps Script received the submission
          return { ok: true };
        }
      } else {
        lastError = `Google Apps Script trả về mã HTTP ${res.status}.`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Lỗi kết nối mạng tới Apps Script.';
      if (attempt === 1) {
        console.warn('Direct Apps Script write-back skipped/failed:', err);
      }
    }
  }
  return { ok: false, error: lastError };
}

export interface AppsScriptBatchPostResult {
  ok: boolean;
  succeededIds: string[];
  failedIds: string[];
  error?: string;
}

/**
 * Sends multiple queued/recovered submissions in one atomic Apps Script POST (`batchUpsertResults`),
 * automatically falling back to sequential single upserts if an older Apps Script doesn't support batching.
 */
export async function postBatchSubmissionsToAppsScript(
  appsScriptUrl: string,
  items: Array<{ submissionId: string; participant: Participant }>
): Promise<AppsScriptBatchPostResult> {
  const trimmed = appsScriptUrl.trim();
  const check = validateAppsScriptWebAppUrl(trimmed);
  if (!check.valid) {
    return { ok: false, succeededIds: [], failedIds: items.map((i) => i.submissionId), error: check.error };
  }
  if (items.length === 0) {
    return { ok: true, succeededIds: [], failedIds: [] };
  }
  if (items.length === 1) {
    const single = await postSubmissionToAppsScript(trimmed, items[0].participant, items[0].submissionId);
    return single.ok
      ? { ok: true, succeededIds: [items[0].submissionId], failedIds: [] }
      : { ok: false, succeededIds: [], failedIds: [items[0].submissionId], error: single.error };
  }

  try {
    const res = await fetch(trimmed, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'batchUpsertResults',
        items: items.map((i) => buildAppsScriptSubmissionItem(i.participant, i.submissionId)),
      }),
    });

    if (res.ok) {
      const text = await res.text();
      if (!text.trim().startsWith('<')) {
        const parsed = JSON.parse(text);
        if (parsed && parsed.ok === true && Array.isArray(parsed.results)) {
          const succeededIds: string[] = [];
          const failedIds: string[] = [];
          for (const entry of parsed.results) {
            if (entry?.ok && typeof entry.submissionId === 'string') {
              succeededIds.push(entry.submissionId);
            } else if (typeof entry?.submissionId === 'string') {
              failedIds.push(entry.submissionId);
            }
          }
          if (succeededIds.length + failedIds.length > 0) {
            return { ok: failedIds.length === 0, succeededIds, failedIds };
          }
        }
      }
    }
  } catch {
    // Fall through to sequential single-item fallback for older Apps Script deployments
  }

  const succeededIds: string[] = [];
  const failedIds: string[] = [];
  let lastError: string | undefined;
  for (const item of items) {
    const res = await postSubmissionToAppsScript(trimmed, item.participant, item.submissionId);
    if (res.ok) {
      succeededIds.push(item.submissionId);
    } else {
      failedIds.push(item.submissionId);
      lastError = res.error;
    }
  }
  return {
    ok: failedIds.length === 0,
    succeededIds,
    failedIds,
    error: lastError,
  };
}

/**
 * Verifies live read connectivity to a deployed Google Apps Script Web App (`doGet`).
 */
export async function testAppsScriptConnection(
  appsScriptUrl: string
): Promise<{ ok: boolean; rowCount: number; completedCount?: number; sheetName?: string; error?: string }> {
  const trimmed = appsScriptUrl.trim();
  const check = validateAppsScriptWebAppUrl(trimmed);
  if (!check.valid) {
    return { ok: false, rowCount: 0, error: check.error };
  }
  try {
    const sep = trimmed.includes('?') ? '&' : '?';
    const res = await fetch(`${trimmed}${sep}action=getRoster&_t=${Date.now()}`, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, rowCount: 0, error: `HTTP ${res.status} khi kết nối Apps Script.` };
    }
    const text = await res.text();
    if (text.trim().startsWith('<')) {
      return {
        ok: false,
        rowCount: 0,
        error: 'Web App trả về trang HTML. Kiểm tra lại hàm doGet() và đặt quyền truy cập là "Anyone" (Bất kỳ ai).',
      };
    }
    const data = JSON.parse(text);
    if (data && data.ok === false) {
      return {
        ok: false,
        rowCount: 0,
        error: String(data.error || 'Apps Script báo lỗi nội bộ khi đọc bảng tính.'),
      };
    }
    const participants = parseAppsScriptRosterResponse(data);
    const completedCount = participants.filter((p) => p.bestScore !== null && p.attempts > 0).length;
    return {
      ok: participants.length > 0,
      rowCount: participants.length,
      completedCount,
      sheetName: typeof data?.sheetName === 'string' ? data.sheetName : undefined,
      error:
        participants.length === 0
          ? 'Kết nối được nhưng không đọc được dòng danh sách hợp lệ.'
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      rowCount: 0,
      error: err instanceof Error ? err.message : 'Lỗi kết nối tới Apps Script.',
    };
  }
}

/**
 * Registers the validated Apps Script Web App `/exec` URL directly into cell I1
 * of the target Google Sheet via `doPost({ action: 'registerScriptUrl' })` so every
 * student and teacher opening the existing public GitHub Pages URL discovers it automatically.
 */
export async function registerAppsScriptUrlInSheet(
  appsScriptUrl: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = appsScriptUrl.trim();
  const check = validateAppsScriptWebAppUrl(trimmed);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }
  try {
    const res = await fetch(trimmed, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'registerScriptUrl',
        appsScriptUrl: trimmed,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const text = await res.text();
    if (text.trim().startsWith('<')) {
      return { ok: false, error: 'Web App chưa cấp quyền Anyone.' };
    }
    const parsed = JSON.parse(text);
    return { ok: Boolean(parsed?.ok), error: parsed?.error ? String(parsed.error) : undefined };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể ghi link tự động vào ô I1.',
    };
  }
}


