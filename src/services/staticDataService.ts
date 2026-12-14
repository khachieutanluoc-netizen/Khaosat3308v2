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
import {
  parseNumericScore,
  parseParticipantsCsv,
  parseVietnamDateTimeToMs,
  serializeParticipantsToCsv,
} from '../utils/csvParser.ts';
import {
  buildAppsScriptSubmissionItem,
  DEFAULT_LIVE_SHEET,
  extractSpreadsheetId,
  fetchParticipantsFromAppsScript,
  fetchPublicGoogleSheetDirect,
  fetchPublicGoogleSheetWithDiscovery,
  mergeParticipantsProgress,
  postBatchSubmissionsToAppsScript,
  postSubmissionToAppsScript,
  validateAppsScriptWebAppUrl,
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
  pendingWrites: 'thpt_tan_luoc_pending_writes_v2',
  recentConfirmed: 'thpt_tan_luoc_recent_confirmed_v2',
  submissionBackup: 'thpt_tan_luoc_submission_backup_v2',
  legacyRecovered: 'thpt_tan_luoc_legacy_recovered_v2',
  lastBuildScriptUrl: 'thpt_tan_luoc_build_script_url_v2',
} as const;

const BROADCAST_CHANNEL_NAME = 'thpt-tan-luoc-survey-sync-v2';
const RECENT_CONFIRM_GRACE_MS = 25_000;

export type DriveSyncStatus = 'synced' | 'queued' | 'local-only';

export interface PendingWriteRecord {
  submissionId: string;
  participant: Participant;
  queuedAt: number;
}

export interface RecentConfirmedRecord {
  participant: Participant;
  confirmedAt: number;
}

export interface SubmissionBackupRecord {
  submissionId: string;
  participant: Participant;
  savedAt: string;
  syncedToDrive: boolean;
}

export interface PreservationStats {
  pendingWriteCount: number;
  backupCount: number;
  unsyncedBackupCount: number;
  hasValidAppsScript: boolean;
  appsScriptValidationError?: string;
}

let memoryParticipants: Participant[] = [];
let memorySheetConfig: SheetConfig = createDefaultSheetConfig();
let pendingWriteQueue: PendingWriteRecord[] = [];
let recentConfirmedWrites: RecentConfirmedRecord[] = [];
let submissionBackupJournal: SubmissionBackupRecord[] = [];
let needsLegacyRecovery = false;
let hasExplicitUrlScriptParam = false;
let runtimeSyncConfigLoaded = false;
let lastFingerprint = '';
let initializedFromStorage = false;
let inflightSyncPromise: Promise<StaticBootstrapPayload> | null = null;
let inflightFlushPromise: Promise<number> | null = null;

export interface StaticBootstrapPayload {
  participants: PublicParticipantSummary[];
  analytics: DashboardAnalytics;
  sheetConfig: SheetConfig;
  changed: boolean;
  pendingWriteCount: number;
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

function notifyCrossTabUpdate(): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    ch.postMessage({ type: 'sync', ts: Date.now() });
    ch.close();
  } catch {
    // Ignore unsupported / restricted contexts
  }
}

/**
 * Pure helper that takes authoritative rows read from Google Drive and overlays:
 * 1) Any unflushed local submissions still waiting in `pendingWriteQueue`
 * 2) Any freshly confirmed submissions within the short CDN grace window (`RECENT_CONFIRM_GRACE_MS`)
 *
 * Rows NOT in either overlay reflect the authoritative Google Drive state.
 */
export function applyPendingOverlaysToDriveData(
  driveRows: Participant[],
  pendingWrites: PendingWriteRecord[],
  recentConfirmed: RecentConfirmedRecord[],
  nowMs = Date.now()
): Participant[] {
  const activeOverlayParticipants: Participant[] = [];

  for (const item of recentConfirmed) {
    if (nowMs - item.confirmedAt <= RECENT_CONFIRM_GRACE_MS) {
      activeOverlayParticipants.push(item.participant);
    }
  }
  for (const item of pendingWrites) {
    activeOverlayParticipants.push(item.participant);
  }

  if (activeOverlayParticipants.length === 0) {
    return driveRows;
  }

  const dedupedOverlayMap = new Map<string, Participant>();
  for (const p of activeOverlayParticipants) {
    const prev = dedupedOverlayMap.get(p.id);
    if (!prev) {
      dedupedOverlayMap.set(p.id, p);
    } else {
      const merged = mergeParticipantsProgress([prev], [p], true);
      dedupedOverlayMap.set(p.id, merged[0]);
    }
  }

  return mergeParticipantsProgress(Array.from(dedupedOverlayMap.values()), driveRows, true);
}

/**
 * Pure helper that rescues any locally completed participants (e.g. from earlier app versions
 * before `pendingWriteQueue` existed, or imported JSON backups) whose scores/attempts/timestamps
 * are ahead of what is currently stored on Google Drive. Guarantees zero lost survey results.
 */
export function detectUnsyncedLocalParticipants(
  cachedLocalRows: Participant[],
  driveRows: Participant[]
): Participant[] {
  if (cachedLocalRows.length === 0) return [];

  const driveById = new Map<string, Participant>();
  for (const d of driveRows) {
    driveById.set(d.id, d);
  }

  const unsynced: Participant[] = [];
  for (const local of cachedLocalRows) {
    if (local.bestScore === null || (local.attempts ?? 0) <= 0) continue;

    const remote = driveById.get(local.id);
    if (!remote) {
      unsynced.push(local);
      continue;
    }

    const remoteScore = remote.bestScore;
    const remoteAttempts = remote.attempts ?? 0;
    const localHasHigherScore = remoteScore === null || local.bestScore > remoteScore;
    const localHasMoreAttempts = (local.attempts ?? 0) > remoteAttempts;

    let localIsNewer = false;
    if (local.lastSubmittedAt && remote.lastSubmittedAt) {
      const lMs = parseVietnamDateTimeToMs(local.lastSubmittedAt);
      const rMs = parseVietnamDateTimeToMs(remote.lastSubmittedAt);
      if (Number.isFinite(lMs) && Number.isFinite(rMs) && lMs > rMs + 1000) {
        localIsNewer = true;
      }
    } else if (local.lastSubmittedAt && !remote.lastSubmittedAt) {
      localIsNewer = true;
    }

    if (localHasHigherScore || localHasMoreAttempts || localIsNewer) {
      const merged = mergeParticipantsProgress([remote], [local], true)[0];
      unsynced.push(merged);
    }
  }

  return unsynced;
}

function upsertBackupJournalEntry(participant: Participant, submissionId: string, syncedToDrive: boolean): void {
  const existingIdx = submissionBackupJournal.findIndex((b) => b.participant.id === participant.id);
  const nowIso = new Date().toISOString();
  if (existingIdx === -1) {
    submissionBackupJournal.push({
      submissionId,
      participant,
      savedAt: nowIso,
      syncedToDrive,
    });
  } else {
    const prev = submissionBackupJournal[existingIdx];
    const merged = mergeParticipantsProgress([prev.participant], [participant], true)[0];
    submissionBackupJournal[existingIdx] = {
      submissionId,
      participant: merged,
      savedAt: nowIso,
      syncedToDrive,
    };
  }
}

function enqueuePendingParticipant(participant: Participant, submissionId?: string): PendingWriteRecord {
  const id =
    submissionId ||
    `${participant.id}::${participant.lastSubmittedAt || Date.now()}::${participant.attempts}`;
  const existing = pendingWriteQueue.find((w) => w.participant.id === participant.id);
  const mergedParticipant = existing
    ? mergeParticipantsProgress([existing.participant], [participant], true)[0]
    : participant;
  const record: PendingWriteRecord = {
    submissionId: id,
    participant: mergedParticipant,
    queuedAt: Date.now(),
  };
  pendingWriteQueue = [
    ...pendingWriteQueue.filter((w) => w.participant.id !== participant.id),
    record,
  ];
  upsertBackupJournalEntry(mergedParticipant, id, false);
  return record;
}

function pruneExpiredRecentConfirmed(nowMs = Date.now()): void {
  recentConfirmedWrites = recentConfirmedWrites.filter(
    (r) => nowMs - r.confirmedAt <= RECENT_CONFIRM_GRACE_MS
  );
}

function hydrateFromStorageAndUrlOnce(): void {
  if (initializedFromStorage) return;
  initializedFromStorage = true;

  const defaultCfg = createDefaultSheetConfig();
  const savedCfg = safeReadStorage<Partial<SheetConfig>>(STORAGE_KEYS.sheetConfig);
  const prevBuildScriptUrl = safeReadStorage<string>(STORAGE_KEYS.lastBuildScriptUrl) ?? '';
  const currentBuildScriptUrl = defaultCfg.appsScriptUrl.trim();

  // If the repo deployed a new non-empty VITE_APPS_SCRIPT_URL, upgrade automatically
  const shouldAdoptNewBuildScript =
    Boolean(currentBuildScriptUrl) && currentBuildScriptUrl !== prevBuildScriptUrl;

  let mergedCfg: SheetConfig = {
    ...defaultCfg,
    ...(savedCfg ?? {}),
    spreadsheetUrl: savedCfg?.spreadsheetUrl || defaultCfg.spreadsheetUrl,
    spreadsheetId: savedCfg?.spreadsheetId || defaultCfg.spreadsheetId,
    sheetName: savedCfg?.sheetName || defaultCfg.sheetName,
    appsScriptUrl: shouldAdoptNewBuildScript
      ? currentBuildScriptUrl
      : savedCfg?.appsScriptUrl || currentBuildScriptUrl,
    sourceLabel: savedCfg?.sourceLabel || defaultCfg.sourceLabel,
  };

  if (shouldAdoptNewBuildScript) {
    safeWriteStorage(STORAGE_KEYS.lastBuildScriptUrl, currentBuildScriptUrl);
    safeWriteStorage(STORAGE_KEYS.sheetConfig, mergedCfg);
  }

  // Optional zero-build URL overrides: ?script=https://script.google.com/... or ?sheet=...
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramScript = params.get('script')?.trim();
    const paramSheet = params.get('sheet')?.trim();
    let cfgMutated = false;

    if (paramScript && validateAppsScriptWebAppUrl(paramScript).valid) {
      mergedCfg = { ...mergedCfg, appsScriptUrl: paramScript };
      hasExplicitUrlScriptParam = true;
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

  const savedPending = safeReadStorage<PendingWriteRecord[]>(STORAGE_KEYS.pendingWrites);
  if (Array.isArray(savedPending)) {
    pendingWriteQueue = savedPending.filter((item) => item && item.submissionId && item.participant);
  }

  const savedRecent = safeReadStorage<RecentConfirmedRecord[]>(STORAGE_KEYS.recentConfirmed);
  if (Array.isArray(savedRecent)) {
    recentConfirmedWrites = savedRecent.filter((item) => item && item.participant);
    pruneExpiredRecentConfirmed();
  }

  const savedBackup = safeReadStorage<SubmissionBackupRecord[]>(STORAGE_KEYS.submissionBackup);
  if (Array.isArray(savedBackup)) {
    submissionBackupJournal = savedBackup.filter((item) => item && item.participant);
    // Ensure any unsynced backup records are also represented in pendingWriteQueue
    for (const entry of submissionBackupJournal) {
      if (!entry.syncedToDrive && !pendingWriteQueue.some((w) => w.participant.id === entry.participant.id)) {
        pendingWriteQueue.push({
          submissionId: entry.submissionId,
          participant: entry.participant,
          queuedAt: Date.now(),
        });
      }
    }
  }

  const savedParticipants = safeReadStorage<Participant[]>(STORAGE_KEYS.participants);
  if (Array.isArray(savedParticipants) && savedParticipants.length > 0) {
    memoryParticipants = savedParticipants;
    lastFingerprint = computeParticipantsFingerprint(memoryParticipants);

    // One-time legacy preservation: if older localStorage had completed scores before pendingWriteQueue existed
    const alreadyRecovered = safeReadStorage<boolean>(STORAGE_KEYS.legacyRecovered);
    if (!alreadyRecovered && savedParticipants.some((p) => p.bestScore !== null && p.attempts > 0)) {
      needsLegacyRecovery = true;
    }
  }
}

function persistMemoryStore(): void {
  pruneExpiredRecentConfirmed();
  safeWriteStorage(STORAGE_KEYS.participants, memoryParticipants);
  safeWriteStorage(STORAGE_KEYS.sheetConfig, memorySheetConfig);
  safeWriteStorage(STORAGE_KEYS.pendingWrites, pendingWriteQueue);
  safeWriteStorage(STORAGE_KEYS.recentConfirmed, recentConfirmedWrites);
  safeWriteStorage(STORAGE_KEYS.submissionBackup, submissionBackupJournal);
}

function buildPublicPayload(changed: boolean): StaticBootstrapPayload {
  return {
    participants: memoryParticipants.map(toPublicParticipantSummary),
    analytics: computeDashboardAnalytics(memoryParticipants),
    sheetConfig: { ...memorySheetConfig },
    changed,
    pendingWriteCount: pendingWriteQueue.length,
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
 * Fires a best-effort `navigator.sendBeacon` for any pending writes when the browser tab
 * is closing (`pagehide`) so submissions in flight are never lost on mobile/desktop close.
 */
export function sendPendingWritesViaBeacon(): void {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
  hydrateFromStorageAndUrlOnce();
  const appsScriptUrl = memorySheetConfig.appsScriptUrl?.trim() || '';
  if (!validateAppsScriptWebAppUrl(appsScriptUrl).valid || pendingWriteQueue.length === 0) {
    return;
  }

  try {
    const payload =
      pendingWriteQueue.length === 1
        ? JSON.stringify({
            action: 'upsertResult',
            ...buildAppsScriptSubmissionItem(
              pendingWriteQueue[0].participant,
              pendingWriteQueue[0].submissionId
            ),
          })
        : JSON.stringify({
            action: 'batchUpsertResults',
            items: pendingWriteQueue.map((item) =>
              buildAppsScriptSubmissionItem(item.participant, item.submissionId)
            ),
          });
    const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' });
    navigator.sendBeacon(appsScriptUrl, blob);
  } catch {
    // Best-effort unload delivery
  }
}

/**
 * Automatically retries any queued or recovered submissions that have not yet been written
 * to Google Sheets via Apps Script, using atomic batching when multiple records wait.
 */
export async function flushPendingWriteQueue(): Promise<number> {
  hydrateFromStorageAndUrlOnce();
  const appsScriptUrl = memorySheetConfig.appsScriptUrl?.trim() || '';
  if (!validateAppsScriptWebAppUrl(appsScriptUrl).valid) {
    return 0;
  }
  if (pendingWriteQueue.length === 0) {
    return 0;
  }
  if (inflightFlushPromise) {
    return inflightFlushPromise;
  }

  inflightFlushPromise = (async () => {
    const snapshot = [...pendingWriteQueue];
    const now = Date.now();
    const batchRes = await postBatchSubmissionsToAppsScript(appsScriptUrl, snapshot);
    const succeededSet = new Set(batchRes.succeededIds);

    let flushedCount = 0;
    const remaining: PendingWriteRecord[] = [];
    for (const item of snapshot) {
      if (succeededSet.has(item.submissionId)) {
        flushedCount++;
        recentConfirmedWrites.push({
          participant: item.participant,
          confirmedAt: now,
        });
        upsertBackupJournalEntry(item.participant, item.submissionId, true);
      } else {
        remaining.push(item);
      }
    }

    // Preserve any newly queued entries added while batch request was in flight
    const snapshotIds = new Set(snapshot.map((s) => s.submissionId));
    const newlyAdded = pendingWriteQueue.filter((w) => !snapshotIds.has(w.submissionId));
    pendingWriteQueue = [...remaining, ...newlyAdded];

    if (flushedCount > 0) {
      memorySheetConfig = {
        ...memorySheetConfig,
        lastSyncedAt: new Date().toISOString(),
      };
      persistMemoryStore();
      notifyCrossTabUpdate();
    }
    return flushedCount;
  })();

  try {
    return await inflightFlushPromise;
  } finally {
    inflightFlushPromise = null;
  }
}

async function loadOptionalRuntimeSyncConfigOnce(): Promise<void> {
  if (runtimeSyncConfigLoaded || typeof fetch !== 'function') return;
  runtimeSyncConfigLoaded = true;
  if (hasExplicitUrlScriptParam) return;
  try {
    const configUrl = resolveStaticAssetUrl('sync-config.json');
    const res = await fetch(`${configUrl}${configUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return;
    const cfg = (await res.json()) as Partial<SheetConfig>;
    const fileScript = typeof cfg?.appsScriptUrl === 'string' ? cfg.appsScriptUrl.trim() : '';
    if (fileScript && validateAppsScriptWebAppUrl(fileScript).valid && !memorySheetConfig.appsScriptUrl?.trim()) {
      memorySheetConfig = {
        ...memorySheetConfig,
        appsScriptUrl: fileScript,
      };
      persistMemoryStore();
    }
  } catch {
    // Optional static config file — ignore if unavailable
  }
}

/**
 * Loads live roster & results directly in the browser (zero backend server).
 * Priority:
 *   0. Load optional static `sync-config.json` once + flush any queued local submissions if Apps Script is active
 *   1. Google Apps Script `doGet` (if appsScriptUrl is configured and supports doGet — 0ms cache lag)
 *   2. Direct public Google Sheet (cache-busted `/export?format=csv`, fallback `/gviz/tq?tqx=out:json&headers=1`)
 *      + automatic discovery of Apps Script `/exec` URL from cell I1 (zero GitHub config needed!)
 *   3. Local cached browser data or bundled static seed CSV (offline fallback)
 */
export async function syncStaticSurveyData(): Promise<StaticBootstrapPayload> {
  hydrateFromStorageAndUrlOnce();

  if (inflightSyncPromise) {
    return inflightSyncPromise;
  }

  inflightSyncPromise = (async () => {
    await loadOptionalRuntimeSyncConfigOnce();

    let appsScriptUrl = memorySheetConfig.appsScriptUrl?.trim() || '';
    let hasValidScript = validateAppsScriptWebAppUrl(appsScriptUrl).valid;

    // 0. Flush any queued local writes before pulling fresh Drive snapshot
    if (pendingWriteQueue.length > 0 && hasValidScript) {
      await flushPendingWriteQueue().catch(() => 0);
    }

    let incoming: Participant[] | null = null;
    let sourceLabel = memorySheetConfig.sourceLabel;
    let liveSyncSucceeded = false;

    const sheetTarget = memorySheetConfig.spreadsheetUrl || memorySheetConfig.spreadsheetId;

    // 1. Try Apps Script doGet first when configured (0ms cache lag & supports private sheets)
    if (hasValidScript) {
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

    // 2. Direct public Google Sheet read from browser (CORS-enabled, cache-busted) + cell I1 discovery
    if (!incoming && sheetTarget) {
      try {
        const { participants: fromSheet, discoveredAppsScriptUrl } =
          await fetchPublicGoogleSheetWithDiscovery(sheetTarget);
        if (
          discoveredAppsScriptUrl &&
          !hasExplicitUrlScriptParam &&
          discoveredAppsScriptUrl !== appsScriptUrl &&
          validateAppsScriptWebAppUrl(discoveredAppsScriptUrl).valid
        ) {
          appsScriptUrl = discoveredAppsScriptUrl;
          hasValidScript = true;
          memorySheetConfig = {
            ...memorySheetConfig,
            appsScriptUrl: discoveredAppsScriptUrl,
          };
          persistMemoryStore();
          notifyCrossTabUpdate();
          // Immediately flush any queued/preserved local submissions to Google Sheet!
          if (pendingWriteQueue.length > 0) {
            await flushPendingWriteQueue().catch(() => 0);
          }
        }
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
      // Rescue any unsynced local results saved in earlier app versions before wiping cache
      if (needsLegacyRecovery && liveSyncSucceeded) {
        const rescued = detectUnsyncedLocalParticipants(memoryParticipants, incoming);
        for (const p of rescued) {
          enqueuePendingParticipant(p);
        }
        needsLegacyRecovery = false;
        safeWriteStorage(STORAGE_KEYS.legacyRecovered, true);

        if (rescued.length > 0 && hasValidScript) {
          await flushPendingWriteQueue().catch(() => 0);
        }
      }

      // Mark any pendingWriteQueue items as synced if Google Drive already reflects >= their score & attempts
      if (liveSyncSucceeded && pendingWriteQueue.length > 0) {
        const driveById = new Map(incoming.map((p) => [p.id, p]));
        const stillPending: PendingWriteRecord[] = [];
        for (const item of pendingWriteQueue) {
          const remote = driveById.get(item.participant.id);
          const remoteAlreadyHasIt =
            remote &&
            remote.bestScore !== null &&
            item.participant.bestScore !== null &&
            remote.bestScore >= item.participant.bestScore &&
            remote.attempts >= item.participant.attempts;
          if (remoteAlreadyHasIt) {
            upsertBackupJournalEntry(remote, item.submissionId, true);
          } else {
            stillPending.push(item);
          }
        }
        pendingWriteQueue = stillPending;
      }

      pruneExpiredRecentConfirmed();

      // Google Drive is authoritative; overlay unflushed pending writes + short CDN grace window
      const reconciled = applyPendingOverlaysToDriveData(
        incoming,
        pendingWriteQueue,
        recentConfirmedWrites
      );
      const nextFingerprint = computeParticipantsFingerprint(reconciled);
      const changed = nextFingerprint !== lastFingerprint || memoryParticipants.length === 0;

      memoryParticipants = reconciled;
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
 * Re-reads localStorage when another browser tab on the same device submits a survey
 * or finishes a Drive sync.
 */
export function reloadFromLocalStorageIfChanged(): StaticBootstrapPayload | null {
  hydrateFromStorageAndUrlOnce();
  const savedParticipants = safeReadStorage<Participant[]>(STORAGE_KEYS.participants);
  const savedCfg = safeReadStorage<SheetConfig>(STORAGE_KEYS.sheetConfig);
  const savedPending = safeReadStorage<PendingWriteRecord[]>(STORAGE_KEYS.pendingWrites);
  const savedRecent = safeReadStorage<RecentConfirmedRecord[]>(STORAGE_KEYS.recentConfirmed);
  const savedBackup = safeReadStorage<SubmissionBackupRecord[]>(STORAGE_KEYS.submissionBackup);

  if (Array.isArray(savedPending)) pendingWriteQueue = savedPending;
  if (Array.isArray(savedRecent)) {
    recentConfirmedWrites = savedRecent;
    pruneExpiredRecentConfirmed();
  }
  if (Array.isArray(savedBackup)) submissionBackupJournal = savedBackup;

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
 * Subscribes to instant cross-tab updates via BroadcastChannel + storage events.
 */
export function subscribeCrossTabSync(
  onUpdate: (payload: StaticBootstrapPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const checkAndEmit = () => {
    const updated = reloadFromLocalStorageIfChanged();
    if (updated) {
      onUpdate(updated);
    }
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = () => checkAndEmit();
    } catch {
      channel = null;
    }
  }

  window.addEventListener('storage', checkAndEmit);

  return () => {
    channel?.close();
    window.removeEventListener('storage', checkAndEmit);
  };
}

/**
 * Grades an exam completely client-side against the official QĐ 3308 question bank,
 * permanently preserves the submission in the durable local backup journal + pending queue,
 * immediately updates local state + Dashboard stats (0ms latency), broadcasts to other tabs,
 * and pushes directly to Google Drive via Apps Script (with automatic retry queue on failure).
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
  syncStatus: DriveSyncStatus;
  syncError?: string;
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

  const { result, updatedParticipant: initialUpdated } = gradeExamAndComputeUpdate({
    participant,
    questions: verifiedQuestions,
    answers: payload.answers,
    durationSeconds: payload.durationSeconds,
    violationCount: payload.violationCount,
    autoSubmittedReason: payload.autoSubmittedReason,
  });

  let finalParticipant = initialUpdated;
  let finalResult = result;
  const submissionId = `${finalParticipant.id}::${finalParticipant.lastSubmittedAt || Date.now()}::${finalParticipant.attempts}`;

  // Queue + journal immediately so even if tab closes mid-request, submission is 100% preserved
  enqueuePendingParticipant(finalParticipant, submissionId);

  // Immediately update local memory + storage + cross-tab broadcast for instant Dashboard stats
  memoryParticipants = memoryParticipants.map((p, i) => (i === idx ? finalParticipant : p));
  lastFingerprint = computeParticipantsFingerprint(memoryParticipants);
  persistMemoryStore();
  notifyCrossTabUpdate();

  let syncStatus: DriveSyncStatus = 'local-only';
  let syncError: string | undefined;
  const appsScriptUrl = memorySheetConfig.appsScriptUrl?.trim() || '';
  const urlCheck = validateAppsScriptWebAppUrl(appsScriptUrl);

  if (urlCheck.valid) {
    const postRes = await postSubmissionToAppsScript(
      appsScriptUrl,
      finalParticipant,
      submissionId
    );
    if (postRes.ok) {
      syncStatus = 'synced';
      // Reconcile with authoritative attempts/bestScore returned by Apps Script (multi-device accuracy)
      const confirmedAttempts =
        postRes.attempts !== undefined
          ? Math.max(finalParticipant.attempts, postRes.attempts)
          : finalParticipant.attempts;
      const confirmedParsedScore = postRes.bestScoreDisplay
        ? parseNumericScore(postRes.bestScoreDisplay)
        : null;
      const confirmedBestScore =
        confirmedParsedScore?.score20 !== null && confirmedParsedScore?.score20 !== undefined
          ? Math.max(finalParticipant.bestScore ?? 0, confirmedParsedScore.score20)
          : finalParticipant.bestScore;
      const confirmedBest10 =
        confirmedBestScore !== null
          ? Number(((confirmedBestScore / 20) * 10).toFixed(2))
          : finalParticipant.bestScore10;

      finalParticipant = {
        ...finalParticipant,
        bestScore: confirmedBestScore,
        bestScore10: confirmedBest10,
        attempts: confirmedAttempts,
      };
      finalResult = {
        ...finalResult,
        bestScore: confirmedBestScore ?? finalResult.bestScore,
        bestScore10: confirmedBest10 ?? finalResult.bestScore10,
        attempts: confirmedAttempts,
      };

      pendingWriteQueue = pendingWriteQueue.filter((w) => w.submissionId !== submissionId);
      upsertBackupJournalEntry(finalParticipant, submissionId, true);
      recentConfirmedWrites = [
        ...recentConfirmedWrites.filter((r) => r.participant.id !== finalParticipant.id),
        { participant: finalParticipant, confirmedAt: Date.now() },
      ];
      memoryParticipants = memoryParticipants.map((p, i) => (i === idx ? finalParticipant : p));
      lastFingerprint = computeParticipantsFingerprint(memoryParticipants);
      memorySheetConfig = {
        ...memorySheetConfig,
        lastSyncedAt: new Date().toISOString(),
      };
      persistMemoryStore();
      notifyCrossTabUpdate();
    } else {
      syncStatus = 'queued';
      syncError = postRes.error;
    }
  } else {
    syncError = urlCheck.error;
  }

  return {
    result: finalResult,
    analytics: computeDashboardAnalytics(memoryParticipants),
    participantSummary: toPublicParticipantSummary(finalParticipant),
    syncStatus,
    syncError,
  };
}

/**
 * Admin: returns preservation and sync queue health metrics for this browser.
 */
export function getPreservationStats(): PreservationStats {
  hydrateFromStorageAndUrlOnce();
  const check = validateAppsScriptWebAppUrl(memorySheetConfig.appsScriptUrl || '');
  return {
    pendingWriteCount: pendingWriteQueue.length,
    backupCount: submissionBackupJournal.length,
    unsyncedBackupCount: submissionBackupJournal.filter((b) => !b.syncedToDrive).length,
    hasValidAppsScript: check.valid,
    appsScriptValidationError: check.valid ? undefined : check.error,
  };
}

/**
 * Admin: exports all completed & preserved results on this browser as a JSON backup file
 * so results from school lab PCs or offline devices can be merged and pushed to Google Sheets.
 */
export function downloadLocalBackupJson(): number {
  hydrateFromStorageAndUrlOnce();
  const completedMap = new Map<string, Participant>();

  for (const p of memoryParticipants) {
    if (p.bestScore !== null && p.attempts > 0) {
      completedMap.set(p.id, p);
    }
  }
  for (const b of submissionBackupJournal) {
    const prev = completedMap.get(b.participant.id);
    completedMap.set(
      b.participant.id,
      prev ? mergeParticipantsProgress([prev], [b.participant], true)[0] : b.participant
    );
  }
  for (const q of pendingWriteQueue) {
    const prev = completedMap.get(q.participant.id);
    completedMap.set(
      q.participant.id,
      prev ? mergeParticipantsProgress([prev], [q.participant], true)[0] : q.participant
    );
  }

  const records = Array.from(completedMap.values());
  const exportPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    sourceSheetId: memorySheetConfig.spreadsheetId,
    count: records.length,
    participants: records,
  };

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sao-luu-ket-qua-khao-sat-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return records.length;
}

/**
 * Admin: imports a JSON backup file exported from another browser/device, merges all higher scores
 * & newest timestamps into memory, queues them for Drive write-back, and auto-flushes if Apps Script is active.
 */
export async function importAndMergeBackupJson(
  jsonText: string
): Promise<StaticBootstrapPayload & { mergedCount: number; flushedCount: number }> {
  hydrateFromStorageAndUrlOnce();
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Tệp JSON sao lưu không hợp lệ.');
  }

  const rawList: Participant[] = Array.isArray(parsed)
    ? (parsed as Participant[])
    : Array.isArray((parsed as { participants?: unknown })?.participants)
    ? ((parsed as { participants: Participant[] }).participants)
    : [];

  const validCompleted = rawList.filter(
    (p) => p && typeof p.id === 'string' && typeof p.fullName === 'string' && p.bestScore !== null && (p.attempts ?? 0) > 0
  );
  if (validCompleted.length === 0) {
    throw new Error('Không tìm thấy kết quả khảo sát hợp lệ nào trong tệp sao lưu.');
  }

  // Merge into current roster while keeping highest scores + newest timestamps
  memoryParticipants = mergeParticipantsProgress(validCompleted, memoryParticipants, true);
  for (const p of validCompleted) {
    const updated = memoryParticipants.find((m) => m.id === p.id) ?? p;
    enqueuePendingParticipant(updated);
  }

  lastFingerprint = computeParticipantsFingerprint(memoryParticipants);
  persistMemoryStore();
  notifyCrossTabUpdate();

  const flushedCount = await flushPendingWriteQueue().catch(() => 0);

  return {
    ...buildPublicPayload(true),
    mergedCount: validCompleted.length,
    flushedCount,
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
  notifyCrossTabUpdate();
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
    sourceLabel: options.sourceLabel?.trim() || 'Dữ liệu đồng bộ từ Google Sheets',
  };

  persistMemoryStore();
  notifyCrossTabUpdate();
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
 * Admin-only helper: returns full Participant[] records for OAuth write-back or CSV export,
 * guaranteed to include all queued and backed-up local results.
 */
export function getFullParticipantsForAdminSync(): Participant[] {
  hydrateFromStorageAndUrlOnce();
  const overlayList = [
    ...submissionBackupJournal.map((b) => b.participant),
    ...pendingWriteQueue.map((w) => w.participant),
  ];
  const merged =
    overlayList.length > 0
      ? mergeParticipantsProgress(overlayList, memoryParticipants, true)
      : memoryParticipants;
  return merged.map((p) => ({ ...p }));
}

/**
 * Admin-only helper: marks pending writes as cleared after successful Google Sheets OAuth bulk write-back.
 */
export function markAllLocalPendingSynced(): void {
  hydrateFromStorageAndUrlOnce();
  const now = Date.now();
  for (const item of pendingWriteQueue) {
    recentConfirmedWrites.push({ participant: item.participant, confirmedAt: now });
    upsertBackupJournalEntry(item.participant, item.submissionId, true);
  }
  pendingWriteQueue = [];
  persistMemoryStore();
  notifyCrossTabUpdate();
}

/**
 * Admin-only helper: triggers a direct client-side CSV download with UTF-8 BOM.
 */
export function downloadResultsCsvClient(): void {
  const all = getFullParticipantsForAdminSync();
  const csv = serializeParticipantsToCsv(all);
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
