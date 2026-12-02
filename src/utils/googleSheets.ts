import {
  formatScoreDisplay,
  formatVietnamDateTime,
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
