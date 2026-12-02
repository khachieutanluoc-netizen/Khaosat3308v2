import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatScoreDisplay,
  formatVietnamDateTime,
  parseParticipantsCsv,
  serializeParticipantsToCsv,
} from './src/utils/csvParser.ts';
import {
  computeDashboardAnalytics,
  computeParticipantsFingerprint,
  toPublicParticipantSummary,
} from './src/utils/analytics.ts';
import { gradeExamAndComputeUpdate } from './src/utils/quizEngine.ts';
import {
  DEFAULT_LIVE_SHEET,
  extractSpreadsheetGid,
  extractSpreadsheetId,
} from './src/utils/googleSheets.ts';
import { getQuestionsByGroup } from './src/data/questionBank.ts';
import type { Participant, SheetConfig, ShuffledQuestion } from './src/types/survey.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
let activeDataDir = path.resolve(__dirname, 'data');
let activeStorePath = path.join(activeDataDir, 'survey-store.json');

function resolveSeedCsvPath(): string {
  const candidates = [
    path.resolve(__dirname, 'public/assets/aistudio/Kh_o_s_t_6f80aa75'),
    path.resolve(__dirname, 'dist/assets/aistudio/Kh_o_s_t_6f80aa75'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}
const SEED_CSV_PATH = resolveSeedCsvPath();

interface SurveyStore {
  participants: Participant[];
  sheetConfig: SheetConfig;
}

const ENV_SHEET_URL = (process.env.GOOGLE_SHEET_URL || DEFAULT_LIVE_SHEET.spreadsheetUrl).trim();
const ENV_APPS_SCRIPT_URL = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();

const DEFAULT_SHEET_CONFIG: SheetConfig = {
  spreadsheetUrl: ENV_SHEET_URL,
  spreadsheetId: extractSpreadsheetId(ENV_SHEET_URL) ?? DEFAULT_LIVE_SHEET.spreadsheetId,
  sheetName: DEFAULT_LIVE_SHEET.sheetName,
  appsScriptUrl: ENV_APPS_SCRIPT_URL,
  lastSyncedAt: null,
  sourceLabel: DEFAULT_LIVE_SHEET.sourceLabel,
};

function mergeParticipantsList(
  existing: Participant[],
  incoming: Participant[],
  preserveExistingProgress: boolean
): Participant[] {
  if (!preserveExistingProgress || existing.length === 0) return incoming;

  const existingById = new Map<string, Participant>();
  const existingNameCounts = new Map<string, number>();
  const existingByName = new Map<string, Participant>();

  const nameKey = (p: Participant) =>
    `${p.targetGroup}|${p.unit.trim().toLowerCase()}|${p.fullName.trim().toLowerCase()}`;

  for (const p of existing) {
    existingById.set(p.id, p);
    const key = nameKey(p);
    existingNameCounts.set(key, (existingNameCounts.get(key) ?? 0) + 1);
    existingByName.set(key, p);
  }

  return incoming.map((item) => {
    let prev = existingById.get(item.id);
    if (!prev) {
      const key = nameKey(item);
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

    // Pick newest timestamp when both exist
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

function loadInitialStore(): SurveyStore {
  let seedParticipants: Participant[] = [];
  if (fs.existsSync(SEED_CSV_PATH)) {
    const csvContent = fs.readFileSync(SEED_CSV_PATH, 'utf-8');
    seedParticipants = parseParticipantsCsv(csvContent);
  }

  const storeCandidates = [
    activeStorePath,
    path.join(os.tmpdir(), 'thpt-tan-luoc-survey-store.json'),
  ];
  const existingStorePath = storeCandidates.find((p) => fs.existsSync(p));

  if (existingStorePath) {
    try {
      const raw = fs.readFileSync(existingStorePath, 'utf-8');
      const parsed = JSON.parse(raw) as SurveyStore;
      if (Array.isArray(parsed.participants) && parsed.participants.length > 0) {
        // Check if existing store has staff missing DOB while updated seed CSV has staff DOB populated
        const hasStaffMissingDob = parsed.participants.some(
          (p) => p.targetGroup === 'CBQL/GV/NV' && !p.dob
        );
        const seedHasStaffDob = seedParticipants.some(
          (p) => p.targetGroup === 'CBQL/GV/NV' && Boolean(p.dob)
        );
        const participants =
          hasStaffMissingDob && seedHasStaffDob
            ? mergeParticipantsList(parsed.participants, seedParticipants, true)
            : parsed.participants;

        const hadEmptySheetConfig = !parsed.sheetConfig?.spreadsheetId;
        const nextStore: SurveyStore = {
          participants,
          sheetConfig: {
            ...DEFAULT_SHEET_CONFIG,
            ...(parsed.sheetConfig || {}),
            spreadsheetUrl: parsed.sheetConfig?.spreadsheetUrl || DEFAULT_SHEET_CONFIG.spreadsheetUrl,
            spreadsheetId: parsed.sheetConfig?.spreadsheetId || DEFAULT_SHEET_CONFIG.spreadsheetId,
            sheetName: parsed.sheetConfig?.sheetName || DEFAULT_SHEET_CONFIG.sheetName,
            appsScriptUrl: parsed.sheetConfig?.appsScriptUrl || DEFAULT_SHEET_CONFIG.appsScriptUrl,
            sourceLabel: hadEmptySheetConfig
              ? DEFAULT_SHEET_CONFIG.sourceLabel
              : parsed.sheetConfig?.sourceLabel || DEFAULT_SHEET_CONFIG.sourceLabel,
          },
        };
        if ((hasStaffMissingDob && seedHasStaffDob) || hadEmptySheetConfig) {
          saveStore(nextStore);
        }
        return nextStore;
      }
    } catch (err) {
      console.error('Failed to read existing survey store, falling back to seed CSV:', err);
    }
  }

  const store: SurveyStore = {
    participants: seedParticipants,
    sheetConfig: { ...DEFAULT_SHEET_CONFIG },
  };
  saveStore(store);
  return store;
}

function saveStore(store: SurveyStore): void {
  const tryWrite = (dir: string, targetPath: string) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, targetPath);
  };

  try {
    tryWrite(activeDataDir, activeStorePath);
  } catch (err) {
    // Cloud Run read-only workspace fallback to /tmp
    const fallbackDir = os.tmpdir();
    const fallbackPath = path.join(fallbackDir, 'thpt-tan-luoc-survey-store.json');
    try {
      tryWrite(fallbackDir, fallbackPath);
      activeDataDir = fallbackDir;
      activeStorePath = fallbackPath;
    } catch (fallbackErr) {
      console.warn('Unable to persist survey store to disk, keeping in memory:', err, fallbackErr);
    }
  }
}

let store: SurveyStore = loadInitialStore();
let storeFingerprint = computeParticipantsFingerprint(store.participants);

// Connected Server-Sent Events (SSE) clients for zero-click real-time UI updates
const sseClients = new Set<express.Response>();
let syncVersion = 1;

function broadcastRealtimeSync(reason: 'drive-sync' | 'submission' | 'admin-update'): void {
  syncVersion++;
  const payload = JSON.stringify({
    type: 'sync',
    reason,
    version: syncVersion,
    syncedAt: store.sheetConfig.lastSyncedAt || new Date().toISOString(),
  });
  for (const client of sseClients) {
    try {
      client.write(`event: sync\ndata: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function forwardToAppsScriptIfConfigured(participant: Participant): Promise<boolean> {
  const url = store.sheetConfig.appsScriptUrl?.trim();
  if (!url || !/^https:\/\/script\.google\.com\//.test(url)) {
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
      const res = await fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      });
      if (res.ok) return true;
    } catch (err) {
      if (attempt === 1) {
        console.warn('Apps Script sync skipped/failed:', err);
      }
    }
  }
  return false;
}

function mergeImportedParticipants(
  incoming: Participant[],
  preserveExistingProgress: boolean
): Participant[] {
  return mergeParticipantsList(store.participants, incoming, preserveExistingProgress);
}

let lastLivePullMs = 0;
let livePullPromise: Promise<boolean> | null = null;
const LIVE_PULL_TTL_MS = 10_000;
const BACKGROUND_DRIVE_POLL_MS = 15_000;

async function fetchPublicGoogleSheetCsv(spreadsheetUrlOrId: string): Promise<Participant[]> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.');
  }

  const gid =
    extractSpreadsheetGid(spreadsheetUrlOrId) ??
    (spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId ? DEFAULT_LIVE_SHEET.gid : null);

  // Use /export?format=csv (never /gviz/tq?tqx=out:csv, which corrupts headers on mixed date formats)
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/export?format=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`;

  const response = await fetch(exportUrl, {
    redirect: 'follow',
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!response.ok) {
    throw new Error(
      'Không thể đọc file Google Sheet ở chế độ công khai. Nếu file đang ở chế độ riêng tư, hãy đăng nhập Google để kết nối trực tiếp.'
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();
  if (contentType.includes('text/html') || text.trim().startsWith('<!DOCTYPE html')) {
    throw new Error(
      'File Google Sheet đang ở chế độ riêng tư. Hãy đăng nhập bằng tài khoản Google ở nút "Sign in with Google" để đọc và ghi dữ liệu trực tiếp.'
    );
  }

  const parsed = parseParticipantsCsv(text);
  if (parsed.length === 0) {
    throw new Error(
      'Đọc được bảng tính nhưng không có dòng dữ liệu hợp lệ (kiểm tra lại tên cột nguồn).'
    );
  }
  return parsed;
}

async function syncFromLiveSheetIfDue(force = false): Promise<boolean> {
  const targetUrl = store.sheetConfig.spreadsheetUrl || store.sheetConfig.spreadsheetId;
  if (!targetUrl) return false;

  const now = Date.now();
  if (!force && now - lastLivePullMs < LIVE_PULL_TTL_MS) {
    return false;
  }
  if (livePullPromise) {
    return livePullPromise;
  }

  livePullPromise = (async () => {
    lastLivePullMs = Date.now();
    try {
      const parsed = await fetchPublicGoogleSheetCsv(targetUrl);
      const merged = mergeParticipantsList(store.participants, parsed, true);
      const nextFingerprint = computeParticipantsFingerprint(merged);
      const changed = nextFingerprint !== storeFingerprint;

      store.participants = merged;
      storeFingerprint = nextFingerprint;
      store.sheetConfig = {
        ...store.sheetConfig,
        lastSyncedAt: new Date().toISOString(),
      };

      if (changed) {
        saveStore(store);
        broadcastRealtimeSync('drive-sync');
      }
      return changed;
    } catch (err) {
      console.warn('Live public Google Sheet pull skipped:', err instanceof Error ? err.message : err);
      return false;
    } finally {
      livePullPromise = null;
    }
  })();

  return livePullPromise;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Pull fresh live roster from shared Drive Google Sheet on startup and keep syncing automatically
  syncFromLiveSheetIfDue(true).catch(() => {});
  const drivePollTimer = setInterval(() => {
    syncFromLiveSheetIfDue(false).catch(() => {});
  }, BACKGROUND_DRIVE_POLL_MS);
  drivePollTimer.unref?.();

  // Real-time Server-Sent Events stream (zero-click automatic sync across all connected browsers)
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        version: syncVersion,
        syncedAt: store.sheetConfig.lastSyncedAt,
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Public bootstrap: NEVER includes individual scores, only public summary + aggregate analytics
  app.get('/api/bootstrap', async (req, res) => {
    const forceLive = req.query.live === '1';
    await syncFromLiveSheetIfDue(forceLive);
    const publicParticipants = store.participants.map(toPublicParticipantSummary);
    const analytics = computeDashboardAnalytics(store.participants);
    res.json({
      participants: publicParticipants,
      analytics,
      sheetConfig: store.sheetConfig,
    });
  });

  // Submit exam: grades server-side against official bank, updates bestScore & unlimited attempts
  app.post('/api/submissions', async (req, res) => {
    const {
      participantId,
      questions,
      answers,
      durationSeconds,
      violationCount,
      autoSubmittedReason,
    } = req.body ?? {};

    if (!participantId || typeof participantId !== 'string') {
      return res.status(400).json({ error: 'Thiếu mã người tham gia khảo sát.' });
    }

    const idx = store.participants.findIndex((p) => p.id === participantId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Không tìm thấy thông tin người tham gia trong danh sách nguồn.' });
    }

    const participant = store.participants[idx];
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'Dữ liệu bài làm không hợp lệ.' });
    }

    // Re-attach canonical answers & explanations from official bank to prevent tampering
    const officialBank = getQuestionsByGroup(participant.targetGroup);
    const bankById = new Map(officialBank.map((q) => [q.id, q]));

    const verifiedQuestions: ShuffledQuestion[] = [];
    for (const q of questions as ShuffledQuestion[]) {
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
      return res.status(400).json({ error: 'Danh sách câu hỏi không khớp với ngân hàng đề.' });
    }

    const safeReason =
      autoSubmittedReason === 'timeout' || autoSubmittedReason === 'violations'
        ? autoSubmittedReason
        : 'manual';

    const { result, updatedParticipant } = gradeExamAndComputeUpdate({
      participant,
      questions: verifiedQuestions,
      answers: typeof answers === 'object' && answers !== null ? answers : {},
      durationSeconds: Number.isFinite(Number(durationSeconds)) ? Number(durationSeconds) : 0,
      violationCount: Number.isFinite(Number(violationCount)) ? Number(violationCount) : 0,
      autoSubmittedReason: safeReason,
    });

    store.participants[idx] = updatedParticipant;
    storeFingerprint = computeParticipantsFingerprint(store.participants);
    saveStore(store);
    broadcastRealtimeSync('submission');

    const syncedToAppsScript = await forwardToAppsScriptIfConfigured(updatedParticipant);

    const analytics = computeDashboardAnalytics(store.participants);
    return res.json({
      result,
      analytics,
      participantSummary: toPublicParticipantSummary(updatedParticipant),
      ownParticipantRecord: updatedParticipant,
      syncedToAppsScript,
    });
  });

  // Admin: update Google Sheet link / Apps Script config
  app.post('/api/admin/config', (req, res) => {
    const { spreadsheetUrl, sheetName, appsScriptUrl, lastSyncedAt, sourceLabel } = req.body ?? {};

    const nextUrl = typeof spreadsheetUrl === 'string' ? spreadsheetUrl.trim() : store.sheetConfig.spreadsheetUrl;
    const extractedId = nextUrl ? extractSpreadsheetId(nextUrl) ?? '' : '';

    store.sheetConfig = {
      ...store.sheetConfig,
      spreadsheetUrl: nextUrl,
      spreadsheetId: extractedId,
      sheetName: typeof sheetName === 'string' ? sheetName.trim() : store.sheetConfig.sheetName,
      appsScriptUrl:
        typeof appsScriptUrl === 'string' ? appsScriptUrl.trim() : store.sheetConfig.appsScriptUrl,
      lastSyncedAt:
        typeof lastSyncedAt === 'string' ? lastSyncedAt : store.sheetConfig.lastSyncedAt,
      sourceLabel:
        typeof sourceLabel === 'string' && sourceLabel.trim()
          ? sourceLabel.trim()
          : store.sheetConfig.sourceLabel,
    };

    saveStore(store);
    return res.json({ sheetConfig: store.sheetConfig });
  });

  // Admin: import source data from authenticated Google Sheet or uploaded CSV
  app.post('/api/admin/import-source', (req, res) => {
    const {
      participants,
      csvText,
      sourceLabel,
      spreadsheetUrl,
      sheetName,
      preserveExistingProgress = true,
    } = req.body ?? {};

    let parsed: Participant[] = [];
    if (typeof csvText === 'string' && csvText.trim().length > 0) {
      parsed = parseParticipantsCsv(csvText);
    } else if (Array.isArray(participants)) {
      parsed = participants as Participant[];
    }

    if (parsed.length === 0) {
      return res.status(400).json({
        error: 'Không tìm thấy bản ghi người tham gia hợp lệ (cần các cột: Đối tượng Khảo sát, Tên lớp/Tổ CM, Họ và tên).',
      });
    }

    store.participants = mergeImportedParticipants(parsed, Boolean(preserveExistingProgress));
    storeFingerprint = computeParticipantsFingerprint(store.participants);
    const now = new Date().toISOString();
    const nextUrl = typeof spreadsheetUrl === 'string' ? spreadsheetUrl.trim() : store.sheetConfig.spreadsheetUrl;
    store.sheetConfig = {
      ...store.sheetConfig,
      spreadsheetUrl: nextUrl,
      spreadsheetId: nextUrl ? extractSpreadsheetId(nextUrl) ?? store.sheetConfig.spreadsheetId : store.sheetConfig.spreadsheetId,
      sheetName: typeof sheetName === 'string' && sheetName ? sheetName : store.sheetConfig.sheetName,
      lastSyncedAt: now,
      sourceLabel:
        typeof sourceLabel === 'string' && sourceLabel.trim()
          ? sourceLabel.trim()
          : 'Dữ liệu đồng bộ từ Google Sheets',
    };
    saveStore(store);
    broadcastRealtimeSync('admin-update');

    return res.json({
      importedCount: store.participants.length,
      participants: store.participants.map(toPublicParticipantSummary),
      analytics: computeDashboardAnalytics(store.participants),
      sheetConfig: store.sheetConfig,
    });
  });

  // Admin: fetch public/view-shared Google Sheet via CSV export URL (no CORS issues)
  app.post('/api/admin/load-public-sheet', async (req, res) => {
    const { spreadsheetUrl, sheetName, preserveExistingProgress = true } = req.body ?? {};
    const urlStr = String(spreadsheetUrl || '').trim();
    const spreadsheetId = extractSpreadsheetId(urlStr);
    if (!spreadsheetId) {
      return res.status(400).json({ error: 'Link Google Sheet không hợp lệ. Vui lòng dán đầy đủ đường dẫn bảng tính.' });
    }

    try {
      const parsed = await fetchPublicGoogleSheetCsv(urlStr);
      store.participants = mergeImportedParticipants(parsed, Boolean(preserveExistingProgress));
      storeFingerprint = computeParticipantsFingerprint(store.participants);
      store.sheetConfig = {
        ...store.sheetConfig,
        spreadsheetUrl: urlStr,
        spreadsheetId,
        sheetName: sheetName ? String(sheetName).trim() : store.sheetConfig.sheetName,
        lastSyncedAt: new Date().toISOString(),
        sourceLabel:
          spreadsheetId === DEFAULT_LIVE_SHEET.spreadsheetId
            ? DEFAULT_LIVE_SHEET.sourceLabel
            : `Google Sheet (${spreadsheetId.slice(0, 8)}…)`,
      };
      saveStore(store);
      broadcastRealtimeSync('admin-update');

      return res.json({
        importedCount: store.participants.length,
        participants: store.participants.map(toPublicParticipantSummary),
        analytics: computeDashboardAnalytics(store.participants),
        sheetConfig: store.sheetConfig,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối tới Google Sheets.';
      const status = msg.includes('riêng tư') ? 403 : 400;
      return res.status(status).json({ error: msg });
    }
  });

  // Admin: returns full records ONLY for Google Sheet write-back sync or CSV export
  app.get('/api/admin/sync-payload', (_req, res) => {
    res.json({
      participants: store.participants,
      completedCount: store.participants.filter((p) => p.bestScore !== null && p.attempts > 0).length,
      sheetConfig: store.sheetConfig,
    });
  });

  // Admin: download full CSV with max score + attempt count
  app.get('/api/admin/export-csv', (_req, res) => {
    const csv = serializeParticipantsToCsv(store.participants);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="ket-qua-khao-sat-an-toan-mang-thpt-tan-luoc.csv"'
    );
    res.send(csv);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT} (${store.participants.length} participants loaded)`);
  });
}

createServer();
