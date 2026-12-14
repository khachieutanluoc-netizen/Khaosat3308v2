import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { STAFF_QUESTIONS, STUDENT_QUESTIONS } from '../data/questionBank';
import {
  formatScoreDisplay,
  formatVietnamDateTime,
  parseNumericScore,
  parseParticipantsCsv,
  parseVietnamDateTimeToMs,
  serializeParticipantsToCsv,
} from './csvParser';
import { generateShuffledExam, gradeExamAndComputeUpdate, formatCountdown } from './quizEngine';
import {
  computeDashboardAnalytics,
  computeParticipantsFingerprint,
  filterPendingParticipants,
  toPublicParticipantSummary,
} from './analytics';
import {
  DEFAULT_LIVE_SHEET,
  buildPublicCsvExportUrl,
  buildPublicGvizJsonUrl,
  extractAppsScriptUrlFromMatrix,
  extractSpreadsheetGid,
  extractSpreadsheetId,
  buildScoreAndAttemptsRangeValues,
  buildSingleRowUpsertPlan,
  mergeParticipantsProgress,
  parseAppsScriptRosterResponse,
  parseGvizJsonToParticipants,
  validateAppsScriptWebAppUrl,
} from './googleSheets';
import { resolveStaticAssetUrl } from '../config/staticConfig';
import {
  applyPendingOverlaysToDriveData,
  detectUnsyncedLocalParticipants,
} from '../services/staticDataService';

test('Question bank matches official PDF Section IV answer key (20 staff + 20 student)', () => {
  assert.equal(STAFF_QUESTIONS.length, 20);
  assert.equal(STUDENT_QUESTIONS.length, 20);

  const expectedStaffKey = [
    'B', 'C', 'B', 'A', 'B', 'B', 'B', 'B', 'C', 'B',
    'C', 'B', 'B', 'B', 'A', 'B', 'A', 'C', 'B', 'B',
  ];
  const expectedStudentKey = [
    'B', 'B', 'B', 'B', 'B', 'C', 'B', 'B', 'B', 'B',
    'A', 'A', 'C', 'B', 'B', 'B', 'A', 'B', 'B', 'A',
  ];

  assert.deepEqual(
    STAFF_QUESTIONS.map((q) => q.correctOptionId),
    expectedStaffKey
  );
  assert.deepEqual(
    STUDENT_QUESTIONS.map((q) => q.correctOptionId),
    expectedStudentKey
  );

  for (const q of [...STAFF_QUESTIONS, ...STUDENT_QUESTIONS]) {
    assert.equal(q.options.length, 4);
    assert.ok(q.explanation.length > 20, `Question ${q.id} must have explanation`);
  }
});

test('CSV parser handles the updated attached school sheet (with staff DOB/gender and Thời gian khảo sát column)', () => {
  const csvPath = path.resolve(process.cwd(), 'public/assets/aistudio/Kh_o_s_t_6f80aa75');
  const raw = fs.readFileSync(csvPath, 'utf-8');
  const participants = parseParticipantsCsv(raw);

  assert.equal(participants.length, 1191);

  // Quoted comma name in 12A2
  const juan = participants.find((p) => p.fullName === 'JUAN, TSAI-SHIN');
  assert.ok(juan, 'Should parse quoted name JUAN, TSAI-SHIN');
  assert.equal(juan.unit, '12A2');
  assert.equal(juan.targetGroup, 'Học sinh');

  // Duplicate name in same class with different DOBs (12C1 Nguyễn Thị Kiều My)
  const kieuMys = participants.filter((p) => p.unit === '12C1' && p.fullName === 'Nguyễn Thị Kiều My');
  assert.equal(kieuMys.length, 2);
  assert.notEqual(kieuMys[0].id, kieuMys[1].id);

  // Staff records now include DOB & gender, and Thời gian khảo sát is NOT misread as attempts
  const staff = participants.filter((p) => p.targetGroup === 'CBQL/GV/NV');
  assert.equal(staff.length, 67);
  const hieu = staff.find((p) => p.fullName === 'NGUYỄN KHẮC HIẾU');
  assert.ok(hieu);
  assert.equal(hieu.unit, '26-27_(TOÁN - TIN)');
  assert.equal(hieu.dob, '22-02-1982');
  assert.equal(hieu.gender, 'Nam');
  assert.equal(hieu.attempts, 0);
  assert.equal(hieu.lastSubmittedAt, null);

  // Round-trip CSV serialization preserves quoted names, formatted max score, VN timestamp, and attempts
  const scoredHieu = {
    ...hieu,
    bestScore: 18,
    bestScore10: 9,
    attempts: 2,
    lastSubmittedAt: '2026-11-30T03:15:42.000Z', // 10:15:42 ICT
  };
  const serialized = serializeParticipantsToCsv([juan, scoredHieu]);
  const reparsed = parseParticipantsCsv(serialized);
  assert.equal(reparsed.length, 2);
  assert.equal(reparsed[0].fullName, 'JUAN, TSAI-SHIN');
  assert.equal(reparsed[1].bestScore, 18);
  assert.equal(reparsed[1].bestScore10, 9);
  assert.equal(reparsed[1].lastSubmittedAt, '30/11/2026 10:15:42');
  assert.equal(reparsed[1].attempts, 2);
});

test('Quiz engine retains HIGHEST score while ALWAYS updating latest survey timestamp across attempts', () => {
  let seed = 42;
  const deterministicRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const staffExam = generateShuffledExam('CBQL/GV/NV', deterministicRng);
  assert.equal(staffExam.length, 20);
  assert.ok(staffExam.every((q) => q.bank === 'CBQL/GV/NV'));
  assert.ok(staffExam.every((q) => q.options.length === 4));

  const originalOrder = STAFF_QUESTIONS.map((q) => q.id);
  const shuffledOrder = staffExam.map((q) => q.id);
  assert.notDeepEqual(shuffledOrder, originalOrder);

  const mockTeacher = {
    id: 'teacher-1',
    rowIndex: 1140,
    targetGroup: 'CBQL/GV/NV' as const,
    unit: '26-27_(TOÁN - TIN)',
    fullName: 'NGUYỄN KHẮC HIẾU',
    dob: '22-02-1982',
    gender: 'Nam',
    bestScore: null,
    bestScore10: null,
    attempts: 0,
    lastSubmittedAt: null,
    lastPassed: null,
    lastViolationCount: 0,
  };

  // Attempt 1: 18/20 at T1
  const t1 = '2026-11-30T02:00:00.000Z';
  const answers1: Record<string, 'A' | 'B' | 'C' | 'D'> = {};
  staffExam.forEach((q, idx) => {
    if (idx < 18) {
      answers1[q.id] = q.correctOriginalId;
    } else {
      const wrong = q.options.find((o) => o.originalId !== q.correctOriginalId)!;
      answers1[q.id] = wrong.originalId;
    }
  });

  const run1 = gradeExamAndComputeUpdate({
    participant: mockTeacher,
    questions: staffExam,
    answers: answers1,
    durationSeconds: 320,
    violationCount: 1,
    autoSubmittedReason: 'manual',
    submittedAt: t1,
  });

  assert.equal(run1.result.score, 18);
  assert.equal(run1.result.score10, 9);
  assert.equal(run1.result.passed, true);
  assert.equal(run1.result.bestScore, 18);
  assert.equal(run1.result.isNewBest, true);
  assert.equal(run1.result.attempts, 1);
  assert.equal(run1.updatedParticipant.lastSubmittedAt, t1);

  // Attempt 2: lower score (12/20) at T2 -> bestScore MUST stay 18, attempts = 2, lastSubmittedAt = T2!
  const t2 = '2026-11-30T03:30:15.000Z';
  const answers2: Record<string, 'A' | 'B' | 'C' | 'D'> = {};
  staffExam.forEach((q, idx) => {
    if (idx < 12) {
      answers2[q.id] = q.correctOriginalId;
    } else {
      const wrong = q.options.find((o) => o.originalId !== q.correctOriginalId)!;
      answers2[q.id] = wrong.originalId;
    }
  });

  const run2 = gradeExamAndComputeUpdate({
    participant: run1.updatedParticipant,
    questions: staffExam,
    answers: answers2,
    durationSeconds: 400,
    violationCount: 0,
    autoSubmittedReason: 'manual',
    submittedAt: t2,
  });

  assert.equal(run2.result.score, 12);
  assert.equal(run2.result.passed, false);
  assert.equal(run2.result.bestScore, 18);
  assert.equal(run2.result.isNewBest, false);
  assert.equal(run2.result.attempts, 2);
  assert.equal(run2.updatedParticipant.bestScore, 18);
  assert.equal(run2.updatedParticipant.attempts, 2);
  assert.equal(run2.updatedParticipant.lastSubmittedAt, t2);
  assert.equal(formatVietnamDateTime(t2), '30/11/2026 10:30:15');
  assert.equal(formatScoreDisplay(18, 9), '18/20 (9đ)');

  assert.equal(formatCountdown(1200), '20:00');
  assert.equal(formatCountdown(65), '01:05');
});

test('Analytics protects individual privacy and accurately tracks pending participants', () => {
  const sample = parseParticipantsCsv(
    [
      'Đối tượng Khảo sát,Tên lớp/Tổ CM,Họ và tên,Ngày sinh,Giới tính,Điểm đánh giá,Thời gian khảo sát,Số lần khảo sát',
      'Học sinh,10A1,Nguyễn A,01/01/2011,Nam,16/20 (8đ),30/11/2026 09:00:00,2',
      'Học sinh,10A1,Trần B,02/02/2011,Nữ,,,',
      'CBQL/GV/NV,26-27_(TOÁN - TIN),Thầy C,22-02-1982,Nam,18/20 (9đ),30/11/2026 09:15:00,1',
    ].join('\n')
  );

  const analytics = computeDashboardAnalytics(sample);
  assert.equal(analytics.totalParticipants, 3);
  assert.equal(analytics.completedCount, 2);
  assert.equal(analytics.pendingCount, 1);
  assert.equal(analytics.passedCount, 2);
  assert.equal(analytics.totalAttempts, 3);

  // Public summary strips all score fields
  const publicSummaries = sample.map(toPublicParticipantSummary);
  assert.equal('bestScore' in publicSummaries[0], false);
  assert.equal('bestScore10' in publicSummaries[0], false);

  const pending = filterPendingParticipants(publicSummaries, { targetGroup: 'ALL' });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].fullName, 'Trần B');

  // Fingerprint stays identical for unchanged data and changes immediately when any field updates
  const fp1 = computeParticipantsFingerprint(sample);
  const fp2 = computeParticipantsFingerprint(sample);
  assert.equal(fp1, fp2);
  const modified = sample.map((p, idx) => (idx === 1 ? { ...p, bestScore: 17, attempts: 1 } : p));
  assert.notEqual(fp1, computeParticipantsFingerprint(modified));
});

test('Google Sheets URL parser and F:H sync range builder write max score + latest VN timestamp + attempts', () => {
  assert.equal(
    extractSpreadsheetId(DEFAULT_LIVE_SHEET.spreadsheetUrl),
    '1HW-gU6ijSFXpruQFSp1FkpgeAhF6ErLkgShqrXWSuew'
  );
  assert.equal(extractSpreadsheetGid(DEFAULT_LIVE_SHEET.spreadsheetUrl), '1037928379');
  assert.equal(extractSpreadsheetId('invalid-short'), null);

  const rows = [
    ['Đối tượng Khảo sát', 'Tên lớp/Tổ CM', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Điểm đánh giá', 'Thời gian khảo sát'],
    ['Học sinh', '10A1', 'Nguyễn A', '01/01/2011', 'Nam', '20/20 (10đ)', '29/11/2026 08:00:00'],
    ['CBQL/GV/NV', '26-27_(TOÁN - TIN)', 'Thầy C', '22-02-1982', 'Nam', '', ''],
  ];
  const parsed = parseParticipantsCsv(rows.map((r) => r.join(',')).join('\n'));
  // Simulate lower local score for Nguyễn A than already on sheet -> sheet's 20/20 must be preserved!
  parsed[0].bestScore = 15;
  parsed[0].bestScore10 = 7.5;
  parsed[0].attempts = 2;
  parsed[0].lastSubmittedAt = '2026-11-30T04:05:06.000Z';

  // Simulate new submission for Thầy C
  parsed[1].bestScore = 19;
  parsed[1].bestScore10 = 9.5;
  parsed[1].attempts = 3;
  parsed[1].lastSubmittedAt = '2026-11-30T05:10:20.000Z';

  const map = new Map(parsed.map((p) => [p.id, p]));
  const { values, updatedCount } = buildScoreAndAttemptsRangeValues(rows, map);
  assert.equal(updatedCount, 2);
  assert.deepEqual(values[0], ['Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát']);
  assert.deepEqual(values[1], ['20/20 (10đ)', '30/11/2026 11:05:06', 2]);
  assert.deepEqual(values[2], ['19/20 (9.5đ)', '30/11/2026 12:10:20', 3]);

  // Single-row direct upsert plan targets exact spreadsheet row & preserves higher existing score
  const singlePlan = buildSingleRowUpsertPlan(rows, parsed[0]);
  assert.ok(singlePlan);
  assert.equal(singlePlan.rowIndex, 2);
  assert.equal(singlePlan.headerNeedsUpdate, true); // Col H header missing on 7-col sheet
  assert.equal(singlePlan.scoreDisplay, '20/20 (10đ)');
  assert.equal(singlePlan.timestampDisplay, '30/11/2026 11:05:06');
  assert.equal(singlePlan.attemptsDisplay, '2');
});

test('Static GitHub Pages helpers parse GViz JSON, Apps Script doGet rows, merge progress, and resolve /Khaosat3308v2/ paths', () => {
  // Public URL builders always include gid for default live sheet
  const csvUrl = buildPublicCsvExportUrl(DEFAULT_LIVE_SHEET.spreadsheetUrl);
  assert.ok(csvUrl.includes('/export?format=csv&gid=1037928379'));
  const gvizUrl = buildPublicGvizJsonUrl(DEFAULT_LIVE_SHEET.spreadsheetUrl);
  assert.ok(gvizUrl.includes('/gviz/tq?tqx=out:json&headers=1&gid=1037928379'));

  // Parse Google Visualization JSON setResponse payload
  const gvizSample = `/*O_o*/google.visualization.Query.setResponse(${JSON.stringify({
    status: 'ok',
    table: {
      cols: [
        { label: 'Đối tượng Khảo sát' },
        { label: 'Tên lớp/Tổ CM' },
        { label: 'Họ và tên' },
        { label: 'Ngày sinh' },
        { label: 'Giới tính' },
        { label: 'Điểm đánh giá' },
        { label: 'Thời gian khảo sát' },
        { label: 'Số lần khảo sát' },
      ],
      rows: [
        {
          c: [
            { v: 'Học sinh' },
            { v: '10A1' },
            { v: 'Biện Nguyễn Trùng Dương' },
            { v: '22/04/2011' },
            { v: 'Nam' },
            { v: '20/20 (10đ)' },
            { v: 'Date(2026,11,2,7,6,55)', f: '02/12/2026 07:06:55' },
            { v: 2, f: '2' },
          ],
        },
      ],
    },
  })});`;

  const fromGviz = parseGvizJsonToParticipants(gvizSample);
  assert.equal(fromGviz.length, 1);
  assert.equal(fromGviz[0].fullName, 'Biện Nguyễn Trùng Dương');
  assert.equal(fromGviz[0].bestScore, 20);
  assert.equal(fromGviz[0].attempts, 2);
  assert.ok(fromGviz[0].lastSubmittedAt);

  // Parse Apps Script doGet `{ ok: true, rows: [...] }` payload
  const fromScript = parseAppsScriptRosterResponse({
    ok: true,
    rows: [
      ['Đối tượng Khảo sát', 'Tên lớp/Tổ CM', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát'],
      ['Học sinh', '10A1', 'Biện Nguyễn Trùng Dương', '22/04/2011', 'Nam', '18/20 (9đ)', '02/12/2026 08:00:00', '3'],
    ],
  });
  assert.equal(fromScript.length, 1);
  assert.equal(fromScript[0].bestScore, 18);
  assert.equal(fromScript[0].attempts, 3);

  // Merging existing (20/20, 2 attempts) with incoming (18/20, 3 attempts, newer time) keeps 20/20, 3 attempts, and newer time!
  const merged = mergeParticipantsProgress(fromGviz, fromScript, true);
  assert.equal(merged[0].bestScore, 20);
  assert.equal(merged[0].attempts, 3);
  assert.equal(merged[0].lastSubmittedAt, fromScript[0].lastSubmittedAt);

  // Subpath asset URL resolution for root `/`, relative `./`, and GitHub Pages `/Khaosat3308v2/`
  assert.equal(
    resolveStaticAssetUrl('assets/aistudio/Kh_o_s_t_6f80aa75', './'),
    './assets/aistudio/Kh_o_s_t_6f80aa75'
  );
  assert.equal(
    resolveStaticAssetUrl('/assets/aistudio/Kh_o_s_t_6f80aa75', '/Khaosat3308v2/'),
    '/Khaosat3308v2/assets/aistudio/Kh_o_s_t_6f80aa75'
  );
  assert.equal(
    resolveStaticAssetUrl('assets/aistudio/Kh_o_s_t_6f80aa75', '/Khaosat3308v2'),
    '/Khaosat3308v2/assets/aistudio/Kh_o_s_t_6f80aa75'
  );
});

test('Vietnam DD/MM/YYYY timestamp comparison, cache-busting, and authoritative Drive reconciliation work accurately', () => {
  // 02/12/2026 07:06:55 VN (UTC+7) === 2026-12-02T00:06:55.000Z (NOT Feb 12!)
  const dec2Ms = parseVietnamDateTimeToMs('02/12/2026 07:06:55');
  assert.equal(dec2Ms, Date.parse('2026-12-02T00:06:55.000Z'));

  // Day > 12 (14/12/2026 18:45:00) must parse cleanly and beat older ISO timestamp
  const dec14Ms = parseVietnamDateTimeToMs('14/12/2026 18:45:00');
  assert.equal(dec14Ms, Date.parse('2026-12-14T11:45:00.000Z'));
  assert.ok(dec14Ms > dec2Ms);

  // Cache-bust param appended cleanly to public sheet export URL
  const bustedUrl = buildPublicCsvExportUrl(DEFAULT_LIVE_SHEET.spreadsheetUrl, 1799999999);
  assert.ok(bustedUrl.includes('&_t=1799999999'));

  // Merge picks newer DD/MM/YYYY timestamp over older ISO timestamp
  const baseRows = parseParticipantsCsv(
    [
      'Đối tượng Khảo sát,Tên lớp/Tổ CM,Họ và tên,Ngày sinh,Giới tính,Điểm đánh giá,Thời gian khảo sát,Số lần khảo sát',
      'Học sinh,10A1,Nguyễn Gia Bảo,25/06/2011,Nam,,,',
    ].join('\n')
  );
  const olderIso = [{ ...baseRows[0], bestScore: 16, bestScore10: 8, attempts: 1, lastSubmittedAt: '2026-12-02T00:06:55.000Z' }];
  const newerVn = [{ ...baseRows[0], bestScore: 14, bestScore10: 7, attempts: 2, lastSubmittedAt: '14/12/2026 18:45:00' }];
  const merged = mergeParticipantsProgress(olderIso, newerVn, true);
  assert.equal(merged[0].bestScore, 16); // Keeps highest score
  assert.equal(merged[0].attempts, 2); // Keeps max attempts
  assert.equal(merged[0].lastSubmittedAt, '14/12/2026 18:45:00'); // Picks newer DD/MM/YYYY timestamp!

  // Authoritative Drive reconciliation:
  // 1) When no pending writes & grace window expired, cleared Drive row stays cleared
  const now = 1_700_000_000_000;
  const expiredRecent = [{ participant: olderIso[0], confirmedAt: now - 60_000 }];
  const afterReset = applyPendingOverlaysToDriveData(baseRows, [], expiredRecent, now);
  assert.equal(afterReset[0].bestScore, null);
  assert.equal(afterReset[0].attempts, 0);

  // 2) Within 25s grace window after confirmed Apps Script write, score is protected from CSV CDN lag
  const freshRecent = [{ participant: olderIso[0], confirmedAt: now - 5_000 }];
  const duringGrace = applyPendingOverlaysToDriveData(baseRows, [], freshRecent, now);
  assert.equal(duringGrace[0].bestScore, 16);
  assert.equal(duringGrace[0].attempts, 1);

  // 3) Unflushed pending writes remain overlaid on top of Drive rows until delivered
  const pending = [{ submissionId: 'sub-1', participant: olderIso[0], queuedAt: now - 120_000 }];
  const withPending = applyPendingOverlaysToDriveData(baseRows, pending, [], now);
  assert.equal(withPending[0].bestScore, 16);
  assert.equal(withPending[0].attempts, 1);
});

test('Result preservation rescues unsynced local scores, handles varied score formats, and rejects /dev Apps Script URLs', () => {
  // Varied score formats in Google Sheets column F
  assert.deepEqual(parseNumericScore('17/20 (8.5đ)'), { score20: 17, score10: 8.5 });
  assert.deepEqual(parseNumericScore('8,5/10'), { score20: 17, score10: 8.5 });
  assert.deepEqual(parseNumericScore('9,5 điểm'), { score20: 19, score10: 9.5 });
  assert.deepEqual(parseNumericScore('10đ'), { score20: 20, score10: 10 });

  // Blank G/H headers and score with attempts=0 must still count as completed (attempts=1)
  const missingHeadersCsv = [
    'Đối tượng Khảo sát,Tên lớp/Tổ CM,Họ và tên,Ngày sinh,Giới tính,Điểm đánh giá,,',
    'Học sinh,10A1,Nguyễn Văn X,01/01/2011,Nam,18/20 (9đ),14/12/2026 10:00:00,0',
    'Học sinh,10A1,Trần Thị Y,02/02/2011,Nữ,8.5/10,14/12/2026 11:00:00,2',
  ].join('\n');
  const parsedRows = parseParticipantsCsv(missingHeadersCsv);
  assert.equal(parsedRows[0].bestScore, 18);
  assert.equal(parsedRows[0].attempts, 1);
  assert.equal(parsedRows[0].lastSubmittedAt, '14/12/2026 10:00:00');
  assert.equal(parsedRows[1].bestScore, 17);
  assert.equal(parsedRows[1].attempts, 2);

  const stats = computeDashboardAnalytics(parsedRows);
  assert.equal(stats.completedCount, 2);
  assert.equal(stats.pendingCount, 0);
  assert.equal(stats.totalAttempts, 3);

  // Legacy result preservation: rescues local scores ahead of Drive without losing anything
  const driveRows = parseParticipantsCsv(
    [
      'Đối tượng Khảo sát,Tên lớp/Tổ CM,Họ và tên,Ngày sinh,Giới tính,Điểm đánh giá,Thời gian khảo sát,Số lần khảo sát',
      'Học sinh,10A1,Nguyễn Văn X,01/01/2011,Nam,,,',
      'Học sinh,10A1,Trần Thị Y,02/02/2011,Nữ,20/20 (10đ),14/12/2026 11:00:00,2',
    ].join('\n')
  );
  const localCache = [
    { ...driveRows[0], bestScore: 16, bestScore10: 8, attempts: 1, lastSubmittedAt: '14/12/2026 12:00:00' },
    { ...driveRows[1], bestScore: 20, bestScore10: 10, attempts: 2, lastSubmittedAt: '14/12/2026 11:00:00' },
  ];
  const rescued = detectUnsyncedLocalParticipants(localCache, driveRows);
  assert.equal(rescued.length, 1);
  assert.equal(rescued[0].fullName, 'Nguyễn Văn X');
  assert.equal(rescued[0].bestScore, 16);

  // Apps Script Web App URL validation
  assert.equal(validateAppsScriptWebAppUrl('').valid, false);
  assert.equal(
    validateAppsScriptWebAppUrl('https://script.google.com/macros/s/AKfycb123/dev').valid,
    false
  );
  assert.equal(
    validateAppsScriptWebAppUrl('https://script.google.com/macros/s/AKfycb123/exec').valid,
    true
  );

  // Automatic zero-GitHub-config discovery from cell I1 of Google Sheet matrix
  const sheetMatrixWithI1 = [
    [
      'Đối tượng Khảo sát', 'Tên lớp/Tổ CM', 'Họ và tên', 'Ngày sinh', 'Giới tính',
      'Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát',
      'https://script.google.com/macros/s/AKfycb_test_12345/exec',
    ],
    ['Học sinh', '10A1', 'Nguyễn Gia Bảo', '25/06/2011', 'Nam', '', '', '', ''],
  ];
  assert.equal(
    extractAppsScriptUrlFromMatrix(sheetMatrixWithI1),
    'https://script.google.com/macros/s/AKfycb_test_12345/exec'
  );
  // Ignores /dev URLs in cell I1
  const sheetMatrixWithDev = [
    [
      'Đối tượng Khảo sát', 'Tên lớp/Tổ CM', 'Họ và tên', 'Ngày sinh', 'Giới tính',
      'Điểm đánh giá', 'Thời gian khảo sát', 'Số lần khảo sát',
      'https://script.google.com/macros/s/AKfycb_test_12345/dev',
    ],
  ];
  assert.equal(extractAppsScriptUrlFromMatrix(sheetMatrixWithDev), null);
});




