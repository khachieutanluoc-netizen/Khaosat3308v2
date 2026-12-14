import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Code2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderSearch,
  LogOut,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  extractSpreadsheetId,
  fetchSpreadsheetMetadata,
  listDriveSpreadsheets,
  readParticipantsFromGoogleSheet,
  registerAppsScriptUrlInSheet,
  syncResultsToGoogleSheet,
  testAppsScriptConnection,
  type DriveSpreadsheetFile,
  type SheetTabInfo,
} from '../utils/googleSheets';
import {
  downloadLocalBackupJson,
  downloadResultsCsvClient,
  flushPendingWriteQueue,
  getFullParticipantsForAdminSync,
  getPreservationStats,
  importAndMergeBackupJson,
  importParticipantsStatic,
  loadPublicSheetStatic,
  markAllLocalPendingSynced,
  syncStaticSurveyData,
  updateStaticSheetConfig,
} from '../services/staticDataService';
import type { DashboardAnalytics, Participant, PublicParticipantSummary, SheetConfig } from '../types/survey';

interface GoogleSheetsPanelProps {
  sheetConfig: SheetConfig;
  analytics: DashboardAnalytics;
  googleUser: User | null;
  accessToken: string | null;
  isLoggingIn: boolean;
  onGoogleLogin: () => Promise<void>;
  onGoogleLogout: () => Promise<void>;
  onDataUpdated: (payload: {
    participants: PublicParticipantSummary[];
    analytics: DashboardAnalytics;
    sheetConfig: SheetConfig;
  }) => void;
  onConfigUpdated: (sheetConfig: SheetConfig) => void;
  onClose?: () => void;
}

const APPS_SCRIPT_TEMPLATE = `var SPREADSHEET_ID = "1HW-gU6ijSFXpruQFSp1FkpgeAhF6ErLkgShqrXWSuew";
var TARGET_SHEET_NAME = "HocSinh";

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getTargetSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  return ss.getSheetByName(TARGET_SHEET_NAME) || ss.getSheets()[0];
}

function normText_(s) {
  var str = String(s || "");
  if (typeof str.normalize === "function") str = str.normalize("NFC");
  return str.trim().replace(/\\s+/g, " ").toLowerCase();
}

function normDob_(s) {
  var raw = String(s || "").trim().replace(/-/g, "/");
  if (!raw) return "";
  var ymd = raw.match(/^(\\d{4})\\/(\\d{1,2})\\/(\\d{1,2})$/);
  if (ymd) return Number(ymd[3]) + "/" + Number(ymd[2]) + "/" + ymd[1];
  var dmy = raw.match(/^(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})$/);
  if (dmy) return Number(dmy[1]) + "/" + Number(dmy[2]) + "/" + dmy[3];
  return raw;
}

function parseScore20_(raw) {
  var str = String(raw || "").trim().replace(/,/g, ".");
  if (!str) return -1;
  var f20 = str.match(/^(\\d+(?:\\.\\d+)?)\\s*\\/\\s*20/);
  if (f20) return Math.round(Number(f20[1]));
  var f10 = str.match(/^(\\d+(?:\\.\\d+)?)\\s*\\/\\s*10/);
  if (f10) return Math.round((Number(f10[1]) / 10) * 20);
  var num = Number(str.replace(/[^0-9.]/g, ""));
  if (!isFinite(num) || num < 0) return -1;
  return num <= 10 ? Math.round((num / 10) * 20) : Math.round(num);
}

function parseVnDateMs_(raw) {
  var str = String(raw || "").trim();
  if (!str) return NaN;
  var m = str.match(/^(\\d{1,2})[\\/-](\\d{1,2})[\\/-](\\d{4})(?:\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?$/);
  if (m) {
    return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), (Number(m[4]) || 0) - 7, Number(m[5]) || 0, Number(m[6]) || 0);
  }
  return Date.parse(str);
}

// Đọc tức thì toàn bộ danh sách + kết quả (0ms trễ cache, hỗ trợ cả file riêng tư)
function doGet() {
  try {
    var sheet = getTargetSheet_();
    var rows = sheet.getDataRange().getDisplayValues();
    return jsonResponse_({
      ok: true,
      sheetName: sheet.getName(),
      rowCount: Math.max(0, rows.length - 1),
      rows: rows
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function upsertItemInSheet_(sheet, rows, data, cache) {
  var targetUnit = normText_(data.unit);
  var targetName = normText_(data.fullName);
  var targetDob  = normDob_(data.dob);

  var matchedIdx = -1;
  var fallbackMatches = [];
  for (var i = 1; i < rows.length; i++) {
    if (normText_(rows[i][1]) === targetUnit && normText_(rows[i][2]) === targetName) {
      fallbackMatches.push(i);
      var rowDob = normDob_(rows[i][3]);
      if (!targetDob || !rowDob || rowDob === targetDob) {
        matchedIdx = i;
        break;
      }
    }
  }
  if (matchedIdx === -1 && fallbackMatches.length === 1) {
    matchedIdx = fallbackMatches[0];
  }
  if (matchedIdx === -1) {
    return { ok: false, submissionId: data.submissionId || "", reason: "not_found" };
  }

  var rowNum = matchedIdx + 1;
  var subId = String(data.submissionId || "").trim();
  var cacheKey = subId ? "sub_" + Utilities.base64EncodeWebSafe(subId).slice(0, 120) : "";
  var seenInCache = cacheKey && cache.get(cacheKey) === "1";

  var existingScore20 = parseScore20_(rows[matchedIdx][5]);
  var incomingScore20 = Number(data.bestScore);
  var finalScoreDisplay = String(rows[matchedIdx][5] || "");
  if (!isFinite(existingScore20) || existingScore20 < 0 || incomingScore20 > existingScore20 || (incomingScore20 === existingScore20 && finalScoreDisplay.indexOf("(") === -1)) {
    finalScoreDisplay = String(data.bestScoreDisplay || "");
    sheet.getRange(rowNum, 6).setNumberFormat("@").setValue(finalScoreDisplay);
    rows[matchedIdx][5] = finalScoreDisplay;
  }

  var incomingTime = String(data.latestSubmittedAtDisplay || data.submittedAt || "").trim();
  var existingTime = String(rows[matchedIdx][6] || "").trim();
  var isDuplicateRetry = seenInCache || (existingTime && incomingTime && existingTime === incomingTime);

  var finalTime = existingTime;
  var inMs = parseVnDateMs_(incomingTime);
  var exMs = parseVnDateMs_(existingTime);
  if (!existingTime || (isFinite(inMs) && (!isFinite(exMs) || inMs >= exMs))) {
    finalTime = incomingTime;
    sheet.getRange(rowNum, 7).setNumberFormat("@").setValue(finalTime);
    rows[matchedIdx][6] = finalTime;
  }

  var existingAttempts = parseInt(rows[matchedIdx][7], 10) || 0;
  var incomingAttempts = Number(data.attempts) || 1;
  var nextAttempts = isDuplicateRetry
    ? Math.max(existingAttempts, incomingAttempts)
    : Math.max(existingAttempts + 1, incomingAttempts);
  sheet.getRange(rowNum, 8).setValue(nextAttempts);
  rows[matchedIdx][7] = String(nextAttempts);

  if (cacheKey) cache.put(cacheKey, "1", 21600);

  return {
    ok: true,
    submissionId: subId,
    row: rowNum,
    bestScoreDisplay: finalScoreDisplay,
    timestampDisplay: finalTime,
    attempts: nextAttempts
  };
}

// Ghi tức thì 1 kết quả (upsertResult) hoặc nhiều kết quả cùng lúc (batchUpsertResults)
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    var rawBody = (e && e.postData && e.postData.contents) || (e && e.parameter && e.parameter.payload) || "";
    if (!rawBody) {
      return jsonResponse_({ ok: false, error: "Thiếu dữ liệu gửi lên (empty body)." });
    }
    var payload = JSON.parse(rawBody);
    var sheet = getTargetSheet_();
    var rows = sheet.getDataRange().getDisplayValues();
    if (!rows.length) {
      return jsonResponse_({ ok: false, error: "Trang tính đang trống." });
    }
    if (!rows[0][5]) sheet.getRange(1, 6).setValue("Điểm đánh giá");
    if (!rows[0][6]) sheet.getRange(1, 7).setValue("Thời gian khảo sát");
    if (!rows[0][7]) sheet.getRange(1, 8).setValue("Số lần khảo sát");

    // Tự động đăng ký link Web App (/exec) vào ô I1 để mọi thiết bị truy cập link GitHub Pages cũ tự nhận diện không cần cài GitHub Actions
    if (payload.action === "registerScriptUrl") {
      var scriptUrl = String(payload.appsScriptUrl || "").trim();
      if (!/^https:\\/\\/script\\.google\\.com\\/.*\\/exec/.test(scriptUrl)) {
        return jsonResponse_({ ok: false, error: "Link Web App không hợp lệ (cần đuôi /exec)." });
      }
      sheet.getRange(1, 9).setNumberFormat("@").setValue(scriptUrl);
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, registeredCell: "I1", appsScriptUrl: scriptUrl });
    }

    var cache = CacheService.getScriptCache();

    if (payload.action === "batchUpsertResults" && Array.isArray(payload.items)) {
      var results = [];
      for (var k = 0; k < payload.items.length; k++) {
        results.push(upsertItemInSheet_(sheet, rows, payload.items[k], cache));
      }
      SpreadsheetApp.flush();
      return jsonResponse_({ ok: true, count: results.length, results: results });
    }

    var singleRes = upsertItemInSheet_(sheet, rows, payload, cache);
    SpreadsheetApp.flush();
    return jsonResponse_(singleRes);
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}`;

export const GoogleSheetsPanel: React.FC<GoogleSheetsPanelProps> = ({
  sheetConfig,
  analytics,
  googleUser,
  accessToken,
  isLoggingIn,
  onGoogleLogin,
  onGoogleLogout,
  onDataUpdated,
  onConfigUpdated,
  onClose,
}) => {
  const [sheetUrl, setSheetUrl] = useState(sheetConfig.spreadsheetUrl || '');
  const [selectedTab, setSelectedTab] = useState(sheetConfig.sheetName || '');
  const [availableTabs, setAvailableTabs] = useState<SheetTabInfo[]>([]);
  const [spreadsheetTitle, setSpreadsheetTitle] = useState<string>('');
  const [appsScriptUrl, setAppsScriptUrl] = useState(sheetConfig.appsScriptUrl || '');
  const [preserveExisting, setPreserveExisting] = useState(true);

  // Google Drive spreadsheet browser state
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [showWriteConfirmModal, setShowWriteConfirmModal] = useState(false);
  const [pendingSyncParticipants, setPendingSyncParticipants] = useState<Participant[]>([]);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  useEffect(() => {
    if (sheetConfig.spreadsheetUrl) setSheetUrl(sheetConfig.spreadsheetUrl);
    if (sheetConfig.sheetName) setSelectedTab(sheetConfig.sheetName);
    if (sheetConfig.appsScriptUrl) setAppsScriptUrl(sheetConfig.appsScriptUrl);
  }, [sheetConfig.spreadsheetUrl, sheetConfig.sheetName, sheetConfig.appsScriptUrl]);

  const parsedSpreadsheetId = extractSpreadsheetId(sheetUrl);

  const fetchDriveFiles = useCallback(
    async (query = '') => {
      if (!accessToken) return;
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const files = await listDriveSpreadsheets(accessToken, query);
        setDriveFiles(files);
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách Google Sheet từ Google Drive.'
        );
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [accessToken]
  );

  useEffect(() => {
    if (accessToken) {
      fetchDriveFiles('');
    } else {
      setDriveFiles([]);
      setDriveError(null);
    }
  }, [accessToken, fetchDriveFiles]);

  const handleSelectDriveFileAndLoad = async (file: DriveSpreadsheetFile) => {
    if (!accessToken) return;
    setStatusMessage(null);
    setBusyAction(`drive:${file.id}`);
    try {
      setSheetUrl(file.webViewLink);
      const meta = await fetchSpreadsheetMetadata(file.id, accessToken);
      setSpreadsheetTitle(meta.title);
      setAvailableTabs(meta.sheets);
      const defaultTab = meta.sheets[0]?.title || '';
      setSelectedTab(defaultTab);
      if (!defaultTab) {
        throw new Error('Không tìm thấy trang tính nào trong bảng tính đã chọn.');
      }

      const { participants } = await readParticipantsFromGoogleSheet(
        file.id,
        defaultTab,
        accessToken
      );
      if (participants.length === 0) {
        throw new Error(
          `Bảng tính "${file.name}" (tab "${defaultTab}") không có dòng danh sách hợp lệ (cần cột: Đối tượng Khảo sát, Tên lớp/Tổ CM, Họ và tên).`
        );
      }

      const saveData = importParticipantsStatic({
        participants,
        spreadsheetUrl: file.webViewLink,
        sheetName: defaultTab,
        sourceLabel: `Google Drive · ${meta.title} (${defaultTab})`,
        preserveExistingProgress: preserveExisting,
      });

      onDataUpdated({
        participants: saveData.participants,
        analytics: saveData.analytics,
        sheetConfig: saveData.sheetConfig,
      });
      setStatusMessage({
        type: 'success',
        text: `Đã kết nối trực tiếp file "${meta.title}" (tab "${defaultTab}") và tải ${saveData.importedCount.toLocaleString(
          'vi-VN'
        )} người tham gia từ Google Drive.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đọc file Google Sheet từ Drive.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectTabs = async () => {
    setStatusMessage(null);
    if (!parsedSpreadsheetId) {
      setStatusMessage({
        type: 'error',
        text: 'Link Google Sheet không hợp lệ. Vui lòng dán đường dẫn dạng https://docs.google.com/spreadsheets/d/...',
      });
      return;
    }
    if (!accessToken) {
      setStatusMessage({
        type: 'error',
        text: 'Vui lòng bấm "Sign in with Google" trước để lấy danh sách tab trong bảng tính của bạn.',
      });
      return;
    }

    setBusyAction('inspect');
    try {
      const meta = await fetchSpreadsheetMetadata(parsedSpreadsheetId, accessToken);
      setSpreadsheetTitle(meta.title);
      setAvailableTabs(meta.sheets);
      const defaultTab =
        meta.sheets.find((s) => s.title === selectedTab)?.title || meta.sheets[0]?.title || '';
      setSelectedTab(defaultTab);

      const nextCfg = updateStaticSheetConfig({
        spreadsheetUrl: sheetUrl.trim(),
        sheetName: defaultTab,
      });
      onConfigUpdated(nextCfg);

      setStatusMessage({
        type: 'success',
        text: `Đã kết nối bảng tính "${meta.title}" (${meta.sheets.length} trang tính). Chọn tab và bấm "Tải danh sách nguồn".`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đọc thông tin bảng tính.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullFromGoogleSheet = async () => {
    setStatusMessage(null);
    if (!parsedSpreadsheetId) {
      setStatusMessage({
        type: 'error',
        text: 'Vui lòng nhập link Google Sheet hợp lệ trước khi tải dữ liệu nguồn.',
      });
      return;
    }

    setBusyAction('pull');
    try {
      // Path A: Authenticated Google Sheets API (private or shared sheets)
      if (accessToken) {
        let tabToRead = selectedTab;
        if (!tabToRead) {
          const meta = await fetchSpreadsheetMetadata(parsedSpreadsheetId, accessToken);
          setSpreadsheetTitle(meta.title);
          setAvailableTabs(meta.sheets);
          tabToRead = meta.sheets[0]?.title || '';
          setSelectedTab(tabToRead);
        }
        if (!tabToRead) {
          throw new Error('Không tìm thấy trang tính nào trong file Google Sheet.');
        }

        const { participants } = await readParticipantsFromGoogleSheet(
          parsedSpreadsheetId,
          tabToRead,
          accessToken
        );
        if (participants.length === 0) {
          throw new Error(
            `Tab "${tabToRead}" không có dữ liệu hợp lệ (cần cột: Đối tượng Khảo sát, Tên lớp/Tổ CM, Họ và tên).`
          );
        }

        const saveData = importParticipantsStatic({
          participants,
          spreadsheetUrl: sheetUrl.trim(),
          sheetName: tabToRead,
          sourceLabel: `Google Sheets · ${spreadsheetTitle || parsedSpreadsheetId.slice(0, 8)} (${tabToRead})`,
          preserveExistingProgress: preserveExisting,
        });

        onDataUpdated({
          participants: saveData.participants,
          analytics: saveData.analytics,
          sheetConfig: saveData.sheetConfig,
        });
        setStatusMessage({
          type: 'success',
          text: `Đã đồng bộ thành công ${saveData.importedCount.toLocaleString(
            'vi-VN'
          )} người tham gia từ tab "${tabToRead}".`,
        });
      } else {
        // Path B: Direct browser fetch of public/view-shared Google Sheet (zero backend server)
        const data = await loadPublicSheetStatic({
          spreadsheetUrl: sheetUrl.trim(),
          sheetName: selectedTab.trim(),
          preserveExistingProgress: preserveExisting,
        });

        onDataUpdated({
          participants: data.participants,
          analytics: data.analytics,
          sheetConfig: data.sheetConfig,
        });
        setStatusMessage({
          type: 'success',
          text: `Đã tải ${data.importedCount.toLocaleString(
            'vi-VN'
          )} người tham gia trực tiếp từ liên kết Google Sheet.`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu từ Google Sheet.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 1 of write-back: Prepare payload and show MANDATORY explicit confirmation dialog
  const handlePrepareWriteBack = async () => {
    setStatusMessage(null);
    if (!accessToken) {
      setStatusMessage({
        type: 'error',
        text: 'Vui lòng bấm "Sign in with Google" để có quyền ghi điểm cao nhất, thời gian khảo sát mới nhất và số lần vào Google Sheet.',
      });
      return;
    }
    if (!parsedSpreadsheetId) {
      setStatusMessage({
        type: 'error',
        text: 'Vui lòng nhập link Google Sheet cần ghi nhận kết quả.',
      });
      return;
    }

    setBusyAction('prepare-sync');
    try {
      let tabToUse = selectedTab;
      if (!tabToUse) {
        const meta = await fetchSpreadsheetMetadata(parsedSpreadsheetId, accessToken);
        setSpreadsheetTitle(meta.title);
        setAvailableTabs(meta.sheets);
        tabToUse = meta.sheets[0]?.title || '';
        setSelectedTab(tabToUse);
      }

      setPendingSyncParticipants(getFullParticipantsForAdminSync());
      setShowWriteConfirmModal(true);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể chuẩn bị dữ liệu đồng bộ.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Step 2 of write-back: Execute ONLY after explicit user click on Confirm button
  const handleConfirmWriteBack = async () => {
    setShowWriteConfirmModal(false);
    if (!accessToken || !parsedSpreadsheetId || !selectedTab) return;

    setBusyAction('push');
    try {
      const { updatedRows } = await syncResultsToGoogleSheet(
        parsedSpreadsheetId,
        selectedTab,
        pendingSyncParticipants,
        accessToken
      );

      markAllLocalPendingSynced();
      const now = new Date().toISOString();
      const nextCfg = updateStaticSheetConfig({
        spreadsheetUrl: sheetUrl.trim(),
        sheetName: selectedTab,
        lastSyncedAt: now,
      });
      onConfigUpdated(nextCfg);

      setStatusMessage({
        type: 'success',
        text: `Đã ghi nhận điểm lớn nhất (cột F), thời gian khảo sát mới nhất (cột G) và số lần (cột H) cho ${updatedRows.toLocaleString(
          'vi-VN'
        )} người đã hoàn thành vào tab "${selectedTab}".`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể ghi kết quả vào Google Sheet.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveAppsScriptUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    setBusyAction('save-script');
    try {
      const nextCfg = updateStaticSheetConfig({
        spreadsheetUrl: sheetUrl.trim(),
        sheetName: selectedTab.trim(),
        appsScriptUrl: appsScriptUrl.trim(),
      });
      onConfigUpdated(nextCfg);

      if (appsScriptUrl.trim()) {
        const trimmedUrl = appsScriptUrl.trim();
        const [testRes, regRes] = await Promise.all([
          testAppsScriptConnection(trimmedUrl),
          registerAppsScriptUrlInSheet(trimmedUrl),
        ]);
        const refreshed = await syncStaticSurveyData();
        onDataUpdated({
          participants: refreshed.participants,
          analytics: refreshed.analytics,
          sheetConfig: refreshed.sheetConfig,
        });
        if (testRes.ok && regRes.ok) {
          setStatusMessage({
            type: 'success',
            text: `Đã kích hoạt đồng bộ tự động cho toàn trường (đọc được ${testRes.rowCount.toLocaleString(
              'vi-VN'
            )} dòng từ tab "${testRes.sheetName || 'HocSinh'}" và tự ghi link vào ô I1 trên Google Sheet). Toàn bộ người dùng mở link công khai cũ sẽ tự động ghi điểm mà không cần chỉnh GitHub Actions!`,
          });
        } else if (testRes.ok) {
          setStatusMessage({
            type: 'success',
            text: `Đã kết nối thành công Apps Script (${testRes.rowCount.toLocaleString(
              'vi-VN'
            )} dòng). Để mọi thiết bị tự nhận diện không cần chỉnh GitHub, hãy dán link /exec này vào ô I1 trên Google Sheet (hoặc cập nhật lại mã Apps Script mới nhất).`,
          });
        } else {
          setStatusMessage({
            type: 'error',
            text: `Đã lưu link nhưng chưa kết nối được Apps Script: ${testRes.error || 'Kiểm tra lại quyền Anyone và đuôi /exec.'}`,
          });
        }
      } else {
        setStatusMessage({
          type: 'success',
          text: 'Đã cập nhật cấu hình Apps Script.',
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi lưu cấu hình.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestAppsScript = async () => {
    setStatusMessage(null);
    setBusyAction('test-script');
    try {
      const res = await testAppsScriptConnection(appsScriptUrl);
      if (res.ok) {
        setStatusMessage({
          type: 'success',
          text: `Kết nối Apps Script hoạt động tốt! Đọc tức thì ${res.rowCount.toLocaleString(
            'vi-VN'
          )} bản ghi từ tab "${res.sheetName || 'HocSinh'}".`,
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || 'Không thể kết nối tới Apps Script Web App.',
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyShareableLink = () => {
    const trimmed = appsScriptUrl.trim();
    if (!trimmed || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('admin');
    url.searchParams.set('script', trimmed);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopiedShareLink(true);
    setTimeout(() => setCopiedShareLink(false), 2500);
  };

  const handleFlushPendingQueue = async () => {
    setStatusMessage(null);
    setBusyAction('flush-pending');
    try {
      const flushed = await flushPendingWriteQueue();
      const refreshed = await syncStaticSurveyData();
      onDataUpdated({
        participants: refreshed.participants,
        analytics: refreshed.analytics,
        sheetConfig: refreshed.sheetConfig,
      });
      setStatusMessage({
        type: flushed > 0 ? 'success' : 'error',
        text:
          flushed > 0
            ? `Đã đẩy thành công ${flushed.toLocaleString('vi-VN')} kết quả chờ lên Google Sheet và làm mới thống kê.`
            : 'Chưa đẩy được kết quả chờ. Hãy kiểm tra lại đường dẫn Apps Script Web App (/exec) và quyền truy cập Anyone.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi khi đẩy kết quả chờ lên Google Sheet.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleJsonBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage(null);
    setBusyAction('json-import');
    try {
      const text = await file.text();
      const res = await importAndMergeBackupJson(text);
      onDataUpdated({
        participants: res.participants,
        analytics: res.analytics,
        sheetConfig: res.sheetConfig,
      });
      setStatusMessage({
        type: 'success',
        text: `Đã gộp an toàn ${res.mergedCount.toLocaleString('vi-VN')} kết quả từ tệp "${file.name}"${
          res.flushedCount > 0
            ? ` và tự động ghi ${res.flushedCount.toLocaleString('vi-VN')} kết quả lên Google Sheet.`
            : ' (đã bảo toàn trên trình duyệt; gắn Apps Script hoặc bấm "Ghi điểm lớn nhất & thời gian lên Sheet" để đẩy lên Drive).'
        }`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi khi nhập tệp JSON sao lưu.',
      });
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage(null);
    setBusyAction('csv');
    try {
      const csvText = await file.text();
      const data = importParticipantsStatic({
        csvText,
        sourceLabel: `Tệp CSV tải lên (${file.name})`,
        preserveExistingProgress: preserveExisting,
      });

      onDataUpdated({
        participants: data.participants,
        analytics: data.analytics,
        sheetConfig: data.sheetConfig,
      });
      setStatusMessage({
        type: 'success',
        text: `Đã cập nhật nguồn dữ liệu với ${data.importedCount.toLocaleString(
          'vi-VN'
        )} người từ tệp "${file.name}".`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi đọc tệp CSV.',
      });
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const preservationStats = getPreservationStats();

  const completedInPayload = pendingSyncParticipants.filter(
    (p) => p.bestScore !== null && p.attempts > 0
  ).length;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 mb-1">
            Quản trị nguồn dữ liệu & Đồng bộ hai chiều trực tiếp với Google Drive
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Kết nối Google Drive & Google Sheets
          </h1>
          <p className="mt-2 text-sm text-slate-600 max-w-3xl">
            Chọn trực tiếp file Google Sheet đã chia sẻ trên Google Drive để lấy danh sách người
            tham gia và ghi nhận lại <strong>Điểm đánh giá lớn nhất (cột F)</strong>,{' '}
            <strong>Thời gian khảo sát mới nhất (cột G)</strong> cùng{' '}
            <strong>Số lần khảo sát (cột H)</strong> vào đúng bảng tính đó.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ kết nối Google Drive"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        )}
      </div>

      {statusMessage && (
        <div
          role="status"
          className={`rounded-xl border p-4 flex items-start gap-3 text-sm ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 aria-hidden="true" className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle aria-hidden="true" className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <p>{statusMessage.text}</p>
        </div>
      )}

      {/* Section 1: Google Sign-In */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Bước 1. Đăng nhập tài khoản Google Drive
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Đăng nhập Google để tìm chọn trực tiếp file Google Sheet (bao gồm file đã chia sẻ) và
              ghi điểm lớn nhất (F), thời gian khảo sát mới nhất (G), số lần khảo sát (H).
            </p>
          </div>

          {googleUser && accessToken ? (
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-sm font-semibold text-slate-900">
                  {googleUser.displayName || 'Tài khoản Google'}
                </p>
                <p className="text-xs text-slate-500">{googleUser.email}</p>
              </div>
              <button
                type="button"
                onClick={onGoogleLogout}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut aria-hidden="true" className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={onGoogleLogin}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Đang đăng nhập...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          )}
        </div>

        {/* Direct Google Drive Spreadsheet Browser (shown automatically once signed in) */}
        {accessToken && (
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderSearch aria-hidden="true" className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Chọn trực tiếp bảng tính Google Sheet từ Drive của bạn (kể cả file đã chia sẻ)
                </h3>
              </div>
              <button
                type="button"
                disabled={isLoadingDrive}
                onClick={() => fetchDriveFiles(driveSearch)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 ${isLoadingDrive ? 'animate-spin' : ''}`}
                />
                <span>Tải lại danh sách Drive</span>
              </button>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  aria-hidden="true"
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  type="text"
                  value={driveSearch}
                  onChange={(e) => setDriveSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      fetchDriveFiles(driveSearch);
                    }
                  }}
                  placeholder="Tìm tên file Google Sheet (ví dụ: Khảo sát)..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="button"
                disabled={isLoadingDrive}
                onClick={() => fetchDriveFiles(driveSearch)}
                className="px-4 h-10 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Tìm trên Drive
              </button>
            </div>

            {driveError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {driveError}
              </p>
            )}

            {isLoadingDrive ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Đang quét danh sách bảng tính Google Sheets trên Drive...
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500 bg-slate-50 rounded-lg border border-slate-200">
                Không tìm thấy file Google Sheet nào khớp từ khóa. Bạn có thể dán trực tiếp link
                Google Sheet ở Bước 2 bên dưới.
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {driveFiles.map((file) => {
                  const isSelected = file.id === parsedSpreadsheetId;
                  const isBusy = busyAction === `drive:${file.id}`;
                  return (
                    <div
                      key={file.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm ${
                        isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate flex items-center gap-2">
                          <FileSpreadsheet
                            aria-hidden="true"
                            className="w-4 h-4 text-emerald-700 shrink-0"
                          />
                          <span className="truncate">{file.name}</span>
                          {file.shared && (
                            <span className="text-[11px] font-medium text-blue-700 shrink-0">
                              · Đã chia sẻ
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {file.ownerName ? `${file.ownerName} · ` : ''}
                          Cập nhật:{' '}
                          {file.modifiedTime
                            ? new Date(file.modifiedTime).toLocaleString('vi-VN')
                            : '—'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleSelectDriveFileAndLoad(file)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                            : 'bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50'
                        }`}
                      >
                        {isBusy
                          ? 'Đang tải...'
                          : isSelected
                          ? 'Đang kết nối · Tải lại'
                          : 'Chọn & Tải trực tiếp'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Google Sheet URL & Two-way Sync */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Bước 2. Liên kết file Google Sheet nguồn & Đồng bộ kết quả
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Nguồn hiện tại: <strong className="text-slate-700">{sheetConfig.sourceLabel}</strong> ·{' '}
            {analytics.totalParticipants.toLocaleString('vi-VN')} người ·{' '}
            {analytics.completedCount.toLocaleString('vi-VN')} người đã có điểm.
            {sheetConfig.lastSyncedAt && (
              <>
                {' '}
                · Đồng bộ gần nhất:{' '}
                {new Date(sheetConfig.lastSyncedAt).toLocaleString('vi-VN')}
              </>
            )}
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="sheet-url-input" className="block text-sm font-medium text-slate-700 mb-1.5">
              Đường dẫn (Link) Google Sheet
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="sheet-url-input"
                type="url"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/1abc.../edit"
                className="flex-1 h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                disabled={busyAction !== null || !parsedSpreadsheetId}
                onClick={handleInspectTabs}
                className="px-4 h-11 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`w-4 h-4 ${busyAction === 'inspect' ? 'animate-spin' : ''}`}
                />
                <span>Kiểm tra trang tính</span>
              </button>
            </div>
            {parsedSpreadsheetId && (
              <p className="mt-1.5 text-xs text-slate-500 font-mono">
                Spreadsheet ID: {parsedSpreadsheetId}
                {spreadsheetTitle ? ` · ${spreadsheetTitle}` : ''}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="sheet-tab-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Tên trang tính (Tab) chứa danh sách
              </label>
              {availableTabs.length > 0 ? (
                <select
                  id="sheet-tab-input"
                  value={selectedTab}
                  onChange={(e) => setSelectedTab(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {availableTabs.map((t) => (
                    <option key={t.sheetId} value={t.title}>
                      {t.title}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="sheet-tab-input"
                  type="text"
                  value={selectedTab}
                  onChange={(e) => setSelectedTab(e.target.value)}
                  placeholder="Tự động lấy tab đầu tiên nếu để trống"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer pb-2.5">
              <input
                type="checkbox"
                checked={preserveExisting}
                onChange={(e) => setPreserveExisting(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Giữ lại điểm cao nhất & số lần đã làm khi cập nhật nguồn</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={busyAction !== null || !parsedSpreadsheetId}
              onClick={handlePullFromGoogleSheet}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <CloudDownload aria-hidden="true" className="w-4 h-4" />
              <span>
                {busyAction === 'pull' ? 'Đang tải danh sách...' : 'Tải danh sách nguồn từ Sheet'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || !parsedSpreadsheetId}
              onClick={handlePrepareWriteBack}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <CloudUpload aria-hidden="true" className="w-4 h-4" />
              <span>
                {busyAction === 'push'
                  ? 'Đang ghi vào Sheet...'
                  : 'Ghi điểm lớn nhất & thời gian lên Sheet'}
              </span>
            </button>

            {sheetUrl && parsedSpreadsheetId && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:text-blue-700 flex items-center gap-1.5"
              >
                <span>Mở Google Sheet</span>
                <ExternalLink aria-hidden="true" className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Section 3: Automatic Real-Time Webhook (Apps Script) & Result Preservation / Backup */}
      {!preservationStats.hasValidAppsScript && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 space-y-1.5"
        >
          <p className="font-semibold flex items-center gap-2">
            <AlertCircle aria-hidden="true" className="w-4 h-4 text-amber-700 shrink-0" />
            <span>Kích hoạt ghi điểm tự động cho toàn trường (không cần chỉnh GitHub hay đổi link đã công khai)</span>
          </p>
          <p className="text-xs text-amber-900 leading-relaxed">
            Chỉ cần triển khai mã Apps Script bên dưới (chọn <strong>Thực thi với tư cách: Tôi</strong>{' '}
            và <strong>Ai có quyền truy cập: Bất kỳ ai</strong> để lấy link đuôi{' '}
            <code className="font-mono">/exec</code>), rồi dán vào ô bên dưới và bấm{' '}
            <strong>Lưu &amp; Kích hoạt toàn trường</strong> (hoặc dán thẳng link{' '}
            <code className="font-mono">/exec</code> vào <strong>ô I1</strong> trên tab{' '}
            <code className="font-mono">HocSinh</code> của Google Sheet). Mọi học sinh và giáo viên mở
            đúng link công khai cũ sẽ tự động nhận diện và đẩy toàn bộ kết quả lên Google Sheet ngay lập tức.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Code2 aria-hidden="true" className="w-4 h-4 text-blue-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Tự động ghi ngay khi học sinh nộp bài (Apps Script Web App)
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Dán đường dẫn Web App Apps Script (đuôi <code>/exec</code>) và bấm kích hoạt — hệ thống sẽ
            tự lưu link này vào <strong>ô I1</strong> của Google Sheet để toàn bộ người dùng tự đồng bộ
            không cần cấu hình GitHub Actions.
          </p>

          <form onSubmit={handleSaveAppsScriptUrl} className="space-y-3">
            <label htmlFor="apps-script-input" className="sr-only">
              URL Google Apps Script Web App
            </label>
            <input
              id="apps-script-input"
              type="url"
              value={appsScriptUrl}
              onChange={(e) => setAppsScriptUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                {busyAction === 'save-script' ? 'Đang kích hoạt...' : 'Lưu & Kích hoạt toàn trường'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null || !appsScriptUrl.trim()}
                onClick={handleTestAppsScript}
                className="px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {busyAction === 'test-script' ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
              </button>
              {appsScriptUrl.trim() && (
                <button
                  type="button"
                  onClick={handleCopyShareableLink}
                  className="px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
                >
                  {copiedShareLink ? 'Đã sao chép link chia sẻ!' : 'Sao chép link cho học sinh'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAppsScriptCode((v) => !v)}
                className="px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
              >
                {showAppsScriptCode ? 'Ẩn mã mẫu Apps Script' : 'Xem mã mẫu Apps Script'}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(APPS_SCRIPT_TEMPLATE).catch(() => {});
                  setCopiedScript(true);
                  setTimeout(() => setCopiedScript(false), 2500);
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                {copiedScript ? 'Đã sao chép mã!' : 'Sao chép mã Apps Script'}
              </button>
            </div>
          </form>

          {showAppsScriptCode && (
            <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
              {APPS_SCRIPT_TEMPLATE}
            </pre>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet aria-hidden="true" className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Bảo toàn kết quả, Sao lưu JSON & Xuất CSV
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Mọi bài làm trên trình duyệt này đều được ghi vào sổ bảo toàn cục bộ (không bị mất khi tải
            lại). Thầy/cô có thể đẩy nhanh các kết quả chờ lên Google Sheet, hoặc sao lưu/gộp kết quả
            từ nhiều máy phòng máy tính thành 1 bản tổng hợp hoàn chỉnh.
          </p>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span className="tabular-nums">
              Đang chờ đẩy lên Drive: <strong>{preservationStats.pendingWriteCount}</strong> · Sổ bảo
              toàn máy này: <strong>{preservationStats.backupCount}</strong>
            </span>
            {preservationStats.pendingWriteCount > 0 && preservationStats.hasValidAppsScript && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleFlushPendingQueue}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md cursor-pointer"
              >
                {busyAction === 'flush-pending'
                  ? 'Đang đẩy lên Drive...'
                  : 'Đẩy ngay kết quả chờ lên Sheet'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                const count = downloadLocalBackupJson();
                setStatusMessage({
                  type: 'success',
                  text: `Đã xuất tệp sao lưu JSON gồm ${count.toLocaleString('vi-VN')} kết quả đã hoàn thành.`,
                });
              }}
              className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Sao lưu JSON kết quả</span>
            </button>

            <label className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer">
              <Upload aria-hidden="true" className="w-3.5 h-3.5" />
              <span>{busyAction === 'json-import' ? 'Đang gộp...' : 'Nhập & Gộp JSON máy khác'}</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleJsonBackupImport}
                className="hidden"
              />
            </label>

            <label className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer">
              <Upload aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Tải lên CSV nguồn mới</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => downloadResultsCsvClient()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Tải xuống CSV kết quả</span>
            </button>
          </div>
        </section>
      </div>

      {/* Mandatory Confirmation Dialog before Mutating Google Sheet */}
      {showWriteConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sync-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <h3 id="sync-confirm-title" className="text-lg font-semibold text-slate-900">
              Xác nhận ghi kết quả vào Google Sheets
            </h3>
            <div className="text-sm text-slate-600 space-y-2 leading-relaxed">
              <p>
                Thao tác này sẽ cập nhật cột <strong>F (Điểm đánh giá — lớn nhất)</strong>, cột{' '}
                <strong>G (Thời gian khảo sát — mới nhất)</strong> và cột{' '}
                <strong>H (Số lần khảo sát)</strong> trên bảng tính của bạn:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-slate-700">
                <li>
                  Bảng tính: <strong>{spreadsheetTitle || parsedSpreadsheetId}</strong>
                </li>
                <li>
                  Trang tính (Tab): <strong>{selectedTab}</strong>
                </li>
                <li>
                  Số bản ghi đã có kết quả sẽ được ghi:{' '}
                  <strong className="tabular-nums">
                    {completedInPayload.toLocaleString('vi-VN')}
                  </strong>{' '}
                  / {pendingSyncParticipants.length.toLocaleString('vi-VN')} dòng.
                </li>
              </ul>
              <p className="text-xs text-slate-500">
                Các cột thông tin nguồn (A đến E: Đối tượng, Lớp/Tổ CM, Họ tên, Ngày sinh, Giới tính)
                sẽ được giữ nguyên không bị thay đổi.
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowWriteConfirmModal(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmWriteBack}
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Xác nhận ghi vào Google Sheet
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
