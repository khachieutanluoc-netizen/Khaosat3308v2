import type { Participant, TargetGroup } from '../types/survey.ts';

/**
 * RFC-4180 compliant CSV parser that properly handles quoted commas (e.g. "JUAN, TSAI-SHIN"),
 * escaped quotes (""), CRLF/LF line endings, and BOM prefixes.
 */
export function parseCsvMatrix(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.length > 0));
}

export function normalizeTargetGroup(raw: string): TargetGroup {
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned.includes('cbql') ||
    cleaned.includes('gv') ||
    cleaned.includes('giáo viên') ||
    cleaned.includes('cán bộ') ||
    cleaned.includes('nhân viên')
  ) {
    return 'CBQL/GV/NV';
  }
  return 'Học sinh';
}

export function buildParticipantId(
  targetGroup: TargetGroup,
  unit: string,
  fullName: string,
  dob: string,
  occurrenceIndex: number
): string {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  const base = `${norm(targetGroup)}__${norm(unit)}__${norm(fullName)}__${norm(dob || 'nodob')}`;
  return occurrenceIndex > 0 ? `${base}__${occurrenceIndex}` : base;
}

export function formatScoreDisplay(score20: number | null, score10?: number | null): string {
  if (score20 === null || !Number.isFinite(score20)) return '';
  const s10 =
    score10 !== undefined && score10 !== null && Number.isFinite(score10)
      ? Number(score10.toFixed(2))
      : Number(((score20 / 20) * 10).toFixed(2));
  return `${score20}/20 (${s10}đ)`;
}

/**
 * Formats an ISO timestamp into deterministic Vietnam timezone string: DD/MM/YYYY HH:mm:ss.
 * If the input is already formatted as DD/MM/YYYY ..., preserves it cleanly.
 */
export function formatVietnamDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  // Already in DD/MM/YYYY HH:mm(:ss) format (e.g. read back from Google Sheet)
  if (/^\d{2}\/\d{2}\/\d{4}(\s+\d{2}:\d{2}(:\d{2})?)?$/.test(trimmed)) {
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(parsed);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

/**
 * Parses either an ISO-8601 timestamp or a Vietnam-locale timestamp
 * (`DD/MM/YYYY HH:mm:ss`, `DD/MM/YYYY HH:mm`, `DD-MM-YYYY HH:mm:ss`, or `DD/MM/YYYY`)
 * into UTC epoch milliseconds (treating local VN strings as UTC+7).
 * Prevents `Date.parse("02/12/2026")` from misinterpreting DD/MM/YYYY as US MM/DD/YYYY.
 */
export function parseVietnamDateTimeToMs(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  const trimmed = value.trim();
  if (!trimmed) return Number.NaN;

  const vnMatch = trimmed.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (vnMatch) {
    const day = Number(vnMatch[1]);
    const month = Number(vnMatch[2]);
    const year = Number(vnMatch[3]);
    const hour = vnMatch[4] !== undefined ? Number(vnMatch[4]) : 0;
    const minute = vnMatch[5] !== undefined ? Number(vnMatch[5]) : 0;
    const second = vnMatch[6] !== undefined ? Number(vnMatch[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31) return Number.NaN;
    // Asia/Ho_Chi_Minh is fixed UTC+7 (no DST)
    return Date.UTC(year, month - 1, day, hour - 7, minute, second);
  }

  return Date.parse(trimmed);
}

export function parseNumericScore(raw: string | undefined): { score20: number | null; score10: number | null } {
  if (!raw) return { score20: null, score10: null };
  const cleaned = raw.trim().replace(/,/g, '.');
  if (!cleaned) return { score20: null, score10: null };

  // Support "18/20", "18/20 (9đ)", "18/20 (9.5đ)", "18/20 câu"
  const fraction20Match = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*20(?:\b|\s|\(|$)/i);
  if (fraction20Match) {
    const s20 = Math.min(20, Math.max(0, Math.round(Number(fraction20Match[1]))));
    return { score20: s20, score10: Number(((s20 / 20) * 10).toFixed(2)) };
  }

  // Support "9/10", "8.5/10"
  const fraction10Match = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*10(?:\b|\s|\(|$)/i);
  if (fraction10Match) {
    const raw10 = Math.min(10, Math.max(0, Number(fraction10Match[1])));
    const score10 = Number(raw10.toFixed(2));
    const score20 = Math.min(20, Math.max(0, Math.round((score10 / 10) * 20)));
    return { score20, score10 };
  }

  // Support "9đ", "8.5 đ", "8.5 điểm"
  const unitScoreMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:đ|d|điểm|diem)(?:\s|$|\))/i);
  if (unitScoreMatch) {
    const num = Number(unitScoreMatch[1]);
    if (Number.isFinite(num) && num >= 0) {
      if (num <= 10) {
        const score10 = Number(num.toFixed(2));
        return { score20: Math.min(20, Math.round((score10 / 10) * 20)), score10 };
      }
      const score20 = Math.min(20, Math.round(num));
      return { score20, score10: Number(((score20 / 20) * 10).toFixed(2)) };
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return { score20: null, score10: null };

  if (num <= 10) {
    const score10 = Number(num.toFixed(2));
    const score20 = Math.round((score10 / 10) * 20);
    return { score20, score10 };
  }
  const score20 = Math.min(20, Math.round(num));
  return { score20, score10: Number(((score20 / 20) * 10).toFixed(2)) };
}

function findColumnIndex(headers: string[], candidates: string[], fallbackIndex: number): number {
  const lowerHeaders = headers.map((h) => h.toLowerCase().trim());
  for (const candidate of candidates) {
    const idx = lowerHeaders.findIndex((h) => h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return fallbackIndex;
}

function findOptionalColumnIndex(headers: string[], candidates: string[]): number {
  const lowerHeaders = headers.map((h) => h.toLowerCase().trim());
  for (const candidate of candidates) {
    const idx = lowerHeaders.findIndex((h) => h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseParticipantsFromMatrix(matrix: string[][]): Participant[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0];

  const groupIdx = findColumnIndex(headers, ['đối tượng', 'nhóm'], 0);
  const unitIdx = findColumnIndex(headers, ['lớp', 'tổ', 'đơn vị'], 1);
  const nameIdx = findColumnIndex(headers, ['họ và tên', 'họ tên', 'tên'], 2);
  const dobIdx = findColumnIndex(headers, ['ngày sinh', 'sinh'], 3);
  const genderIdx = findColumnIndex(headers, ['giới tính', 'giới'], 4);
  const scoreIdx = findColumnIndex(headers, ['điểm đánh giá', 'điểm cao nhất', 'điểm'], 5);
  const detectedSubmittedAtIdx = findOptionalColumnIndex(headers, [
    'thời gian khảo sát',
    'thời gian',
    'ngày khảo sát',
  ]);
  const detectedAttemptsIdx = findOptionalColumnIndex(headers, ['số lần khảo sát', 'số lần', 'lượt']);
  // Fallback to canonical columns G (6) and H (7) if sheet headers in G1/H1 are blank
  const submittedAtIdx = detectedSubmittedAtIdx >= 0 ? detectedSubmittedAtIdx : 6;
  const attemptsIdx = detectedAttemptsIdx >= 0 ? detectedAttemptsIdx : 7;

  const seenKeys = new Map<string, number>();
  const participants: Participant[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const fullName = (row[nameIdx] ?? '').trim();
    const unit = (row[unitIdx] ?? '').trim();
    const rawGroup = (row[groupIdx] ?? '').trim();
    if (!fullName || !unit) continue;

    const targetGroup = normalizeTargetGroup(rawGroup);
    const dob = (row[dobIdx] ?? '').trim();
    const gender = (row[genderIdx] ?? '').trim();

    const parsedScore = parseNumericScore(row[scoreIdx]);
    const rawSubmittedAt = (row[submittedAtIdx] ?? '').trim();
    const rawAttempts = (row[attemptsIdx] ?? '').trim();

    let attempts = Number.parseInt(rawAttempts, 10);
    if (!Number.isFinite(attempts) || attempts < 0) {
      attempts = 0;
    }
    // Guarantee any row with a recorded score counts as at least 1 completed attempt
    if (parsedScore.score20 !== null && attempts === 0) {
      attempts = 1;
    }

    const dedupeKey = `${targetGroup}|${unit}|${fullName}|${dob}`;
    const count = seenKeys.get(dedupeKey) ?? 0;
    seenKeys.set(dedupeKey, count + 1);

    const id = buildParticipantId(targetGroup, unit, fullName, dob, count);
    const minCorrect = targetGroup === 'CBQL/GV/NV' ? 16 : 15;

    participants.push({
      id,
      rowIndex: i + 1, // 1-based spreadsheet row (header = row 1, first data = row 2)
      targetGroup,
      unit,
      fullName,
      dob,
      gender,
      bestScore: parsedScore.score20,
      bestScore10: parsedScore.score10,
      attempts,
      lastSubmittedAt: rawSubmittedAt || null,
      lastPassed: parsedScore.score20 !== null ? parsedScore.score20 >= minCorrect : null,
      lastViolationCount: 0,
    });
  }

  return participants;
}

export function parseParticipantsCsv(rawCsv: string): Participant[] {
  return parseParticipantsFromMatrix(parseCsvMatrix(rawCsv));
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeParticipantsToCsv(participants: Participant[]): string {
  const header = [
    'Đối tượng Khảo sát',
    'Tên lớp/Tổ CM',
    'Họ và tên',
    'Ngày sinh',
    'Giới tính',
    'Điểm đánh giá',
    'Thời gian khảo sát',
    'Số lần khảo sát',
  ];

  const lines = [header.map(escapeCsvCell).join(',')];
  for (const p of participants) {
    const scoreDisplay = formatScoreDisplay(p.bestScore, p.bestScore10);
    const submittedAtDisplay = formatVietnamDateTime(p.lastSubmittedAt);
    const attemptsDisplay = p.attempts > 0 ? p.attempts : '';
    lines.push(
      [
        p.targetGroup,
        p.unit,
        p.fullName,
        p.dob,
        p.gender,
        scoreDisplay,
        submittedAtDisplay,
        attemptsDisplay,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\n');
}

export function serializePendingToCsv(participants: Participant[]): string {
  const header = ['STT', 'Đối tượng Khảo sát', 'Tên lớp/Tổ CM', 'Họ và tên', 'Ngày sinh', 'Trạng thái'];
  const lines = [header.map(escapeCsvCell).join(',')];
  participants.forEach((p, idx) => {
    lines.push(
      [idx + 1, p.targetGroup, p.unit, p.fullName, p.dob, 'Chưa khảo sát']
        .map(escapeCsvCell)
        .join(',')
    );
  });
  return '\uFEFF' + lines.join('\n');
}
