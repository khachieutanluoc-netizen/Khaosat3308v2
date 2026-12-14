import { PASS_THRESHOLDS } from '../data/questionBank.ts';
import type {
  DashboardAnalytics,
  GroupSummary,
  MasteryDistribution,
  Participant,
  PublicParticipantSummary,
  TargetGroup,
  UnitStats,
} from '../types/survey.ts';

export function getGradeCategory(targetGroup: TargetGroup, unit: string): string {
  if (targetGroup === 'CBQL/GV/NV') return 'CBQL/GV/NV';
  const trimmed = unit.trim();
  if (trimmed.startsWith('10')) return 'Khối 10';
  if (trimmed.startsWith('11')) return 'Khối 11';
  if (trimmed.startsWith('12')) return 'Khối 12';
  return 'Học sinh khác';
}

export function formatUnitLabel(unit: string): string {
  // Clean up "26-27_(TOÁN - TIN)" -> "Tổ Toán - Tin" style display while keeping exact key for lookup
  const match = unit.match(/^\d{2}-\d{2}_\((.+)\)$/);
  if (match) {
    return match[1];
  }
  return unit;
}

function summarizeList(key: string, label: string, list: Participant[]): GroupSummary {
  const total = list.length;
  const completedList = list.filter((p) => p.bestScore !== null && p.attempts > 0);
  const completed = completedList.length;
  const pending = total - completed;
  const completionRate = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;

  let passedCount = 0;
  let score10Sum = 0;
  for (const p of completedList) {
    const threshold = PASS_THRESHOLDS[p.targetGroup].minCorrect;
    if ((p.bestScore ?? 0) >= threshold) passedCount++;
    score10Sum += p.bestScore10 ?? ((p.bestScore ?? 0) / 20) * 10;
  }

  const passRateAmongCompleted =
    completed > 0 ? Number(((passedCount / completed) * 100).toFixed(1)) : 0;
  const averageScore10 = completed > 0 ? Number((score10Sum / completed).toFixed(2)) : null;

  return {
    key,
    label,
    total,
    completed,
    pending,
    completionRate,
    passedCount,
    passRateAmongCompleted,
    averageScore10,
  };
}

/**
 * Computes privacy-safe aggregate statistics ONLY.
 * Individual scores are NEVER exposed in the dashboard output.
 */
export function computeDashboardAnalytics(participants: Participant[]): DashboardAnalytics {
  const totalParticipants = participants.length;
  const completedList = participants.filter((p) => p.bestScore !== null && p.attempts > 0);
  const completedCount = completedList.length;
  const pendingCount = totalParticipants - completedCount;
  const completionRate =
    totalParticipants > 0 ? Number(((completedCount / totalParticipants) * 100).toFixed(1)) : 0;

  let passedCount = 0;
  let score10Sum = 0;
  let totalAttempts = 0;

  let excellentCount = 0;
  let passedOnlyCount = 0;
  let needsReviewCount = 0;

  for (const p of participants) {
    totalAttempts += p.attempts ?? 0;
    if (p.bestScore !== null && p.attempts > 0) {
      const threshold = PASS_THRESHOLDS[p.targetGroup].minCorrect;
      const s20 = p.bestScore;
      const s10 = p.bestScore10 ?? (s20 / 20) * 10;
      score10Sum += s10;

      if (s20 >= threshold) {
        passedCount++;
        if (s20 >= 18) {
          excellentCount++;
        } else {
          passedOnlyCount++;
        }
      } else {
        needsReviewCount++;
      }
    }
  }

  const passRateAmongCompleted =
    completedCount > 0 ? Number(((passedCount / completedCount) * 100).toFixed(1)) : 0;
  const averageScore10 =
    completedCount > 0 ? Number((score10Sum / completedCount).toFixed(2)) : null;

  // By Target Group
  const staffList = participants.filter((p) => p.targetGroup === 'CBQL/GV/NV');
  const studentList = participants.filter((p) => p.targetGroup === 'Học sinh');

  const byTargetGroup: GroupSummary[] = [
    summarizeList('CBQL/GV/NV', 'CBQL / Giáo viên / Nhân viên', staffList),
    summarizeList('Học sinh', 'Học sinh THPT', studentList),
  ];

  // By Grade / Category
  const categoryOrder = ['CBQL/GV/NV', 'Khối 10', 'Khối 11', 'Khối 12'];
  const categoryMap = new Map<string, Participant[]>();
  for (const p of participants) {
    const cat = getGradeCategory(p.targetGroup, p.unit);
    const arr = categoryMap.get(cat) ?? [];
    arr.push(p);
    categoryMap.set(cat, arr);
  }

  const byGradeCategory: GroupSummary[] = [];
  for (const cat of categoryOrder) {
    const list = categoryMap.get(cat);
    if (list && list.length > 0) {
      byGradeCategory.push(summarizeList(cat, cat, list));
    }
  }
  for (const [cat, list] of categoryMap.entries()) {
    if (!categoryOrder.includes(cat) && list.length > 0) {
      byGradeCategory.push(summarizeList(cat, cat, list));
    }
  }

  // By Unit (Lớp / Tổ CM)
  const unitMap = new Map<string, { targetGroup: TargetGroup; list: Participant[] }>();
  for (const p of participants) {
    const mapKey = `${p.targetGroup}::${p.unit}`;
    const existing = unitMap.get(mapKey);
    if (existing) {
      existing.list.push(p);
    } else {
      unitMap.set(mapKey, { targetGroup: p.targetGroup, list: [p] });
    }
  }

  const byUnit: UnitStats[] = Array.from(unitMap.entries())
    .map(([, entry]) => {
      const unit = entry.list[0].unit;
      const summary = summarizeList(unit, unit, entry.list);
      const unitAttempts = entry.list.reduce((acc, item) => acc + (item.attempts ?? 0), 0);
      return {
        unit,
        targetGroup: entry.targetGroup,
        gradeOrCategory: getGradeCategory(entry.targetGroup, unit),
        total: summary.total,
        completed: summary.completed,
        pending: summary.pending,
        completionRate: summary.completionRate,
        passedCount: summary.passedCount,
        passRateAmongCompleted: summary.passRateAmongCompleted,
        averageScore10: summary.averageScore10,
        totalAttempts: unitAttempts,
      };
    })
    .sort((a, b) => {
      if (a.targetGroup !== b.targetGroup) {
        return a.targetGroup === 'CBQL/GV/NV' ? -1 : 1;
      }
      return a.unit.localeCompare(b.unit, 'vi', { numeric: true });
    });

  const pct = (n: number) => (completedCount > 0 ? Number(((n / completedCount) * 100).toFixed(1)) : 0);

  const masteryDistribution: MasteryDistribution[] = [
    {
      key: 'excellent',
      label: 'Xuất sắc (≥ 18/20 câu)',
      count: excellentCount,
      percentage: pct(excellentCount),
      color: '#059669',
    },
    {
      key: 'passed',
      label: 'Đạt yêu cầu (ngưỡng đạt – 17 câu)',
      count: passedOnlyCount,
      percentage: pct(passedOnlyCount),
      color: '#2563EB',
    },
    {
      key: 'needsReview',
      label: 'Cần củng cố (< ngưỡng đạt)',
      count: needsReviewCount,
      percentage: pct(needsReviewCount),
      color: '#D97706',
    },
  ];

  return {
    totalParticipants,
    completedCount,
    pendingCount,
    completionRate,
    passedCount,
    passRateAmongCompleted,
    averageScore10,
    totalAttempts,
    byTargetGroup,
    byGradeCategory,
    byUnit,
    masteryDistribution,
  };
}

/**
 * Strips all personal score fields before sending participant list to the client
 * so individual scores cannot even be inspected in network payloads.
 */
export function toPublicParticipantSummary(p: Participant): PublicParticipantSummary {
  return {
    id: p.id,
    targetGroup: p.targetGroup,
    unit: p.unit,
    fullName: p.fullName,
    dob: p.dob,
    gender: p.gender,
    hasCompleted: p.bestScore !== null && p.attempts > 0,
    attempts: p.attempts ?? 0,
  };
}

export function filterPendingParticipants(
  participants: PublicParticipantSummary[],
  filters: {
    targetGroup?: string;
    unit?: string;
    search?: string;
  }
): PublicParticipantSummary[] {
  const searchLower = (filters.search ?? '').trim().toLowerCase();
  return participants.filter((p) => {
    if (p.hasCompleted) return false;
    if (filters.targetGroup && filters.targetGroup !== 'ALL' && p.targetGroup !== filters.targetGroup) {
      return false;
    }
    if (filters.unit && filters.unit !== 'ALL' && p.unit !== filters.unit) {
      return false;
    }
    if (searchLower) {
      const hay = `${p.fullName} ${p.unit} ${p.dob}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });
}

/**
 * Computes a fast deterministic fingerprint of the participants list so the
 * server's background Drive poller only persists and broadcasts SSE updates
 * when rows, scores, attempts, or timestamps genuinely change.
 */
export function computeParticipantsFingerprint(participants: Participant[]): string {
  let hash = 2166136261;
  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    const line = `${p.id}|${p.targetGroup}|${p.unit}|${p.fullName}|${p.dob}|${p.gender}|${p.bestScore ?? ''}|${p.attempts}|${p.lastSubmittedAt ?? ''}\n`;
    for (let j = 0; j < line.length; j++) {
      hash ^= line.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `${participants.length}:${(hash >>> 0).toString(16)}`;
}

