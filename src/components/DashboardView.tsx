import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  Copy,
  Download,
  Lock,
  Search,
  Users,
} from 'lucide-react';
import { filterPendingParticipants, formatUnitLabel } from '../utils/analytics';
import { serializePendingToCsv } from '../utils/csvParser';
import type { DashboardAnalytics, PublicParticipantSummary } from '../types/survey';

interface DashboardViewProps {
  analytics: DashboardAnalytics;
  participants: PublicParticipantSummary[];
}

type CategoryFilter = 'ALL' | 'CBQL/GV/NV' | 'Khối 10' | 'Khối 11' | 'Khối 12';

export const DashboardView: React.FC<DashboardViewProps> = ({
  analytics,
  participants,
}) => {
  const [unitCategoryFilter, setUnitCategoryFilter] = useState<CategoryFilter>('ALL');
  const [pendingGroupFilter, setPendingGroupFilter] = useState<string>('ALL');
  const [pendingUnitFilter, setPendingUnitFilter] = useState<string>('ALL');
  const [pendingSearch, setPendingSearch] = useState<string>('');
  const [pendingPage, setPendingPage] = useState<number>(1);
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);

  const PAGE_SIZE = 25;

  const filteredUnits = useMemo(() => {
    if (unitCategoryFilter === 'ALL') return analytics.byUnit;
    return analytics.byUnit.filter((u) => u.gradeOrCategory === unitCategoryFilter);
  }, [analytics.byUnit, unitCategoryFilter]);

  const unitChartData = useMemo(() => {
    return filteredUnits.map((u) => ({
      unitKey: u.unit,
      shortName:
        u.targetGroup === 'CBQL/GV/NV'
          ? formatUnitLabel(u.unit).slice(0, 18) + (formatUnitLabel(u.unit).length > 18 ? '…' : '')
          : u.unit,
      fullName: u.targetGroup === 'CBQL/GV/NV' ? formatUnitLabel(u.unit) : `Lớp ${u.unit}`,
      completed: u.completed,
      pending: u.pending,
      total: u.total,
      completionRate: u.completionRate,
    }));
  }, [filteredUnits]);

  const availablePendingUnits = useMemo(() => {
    return analytics.byUnit
      .filter((u) => pendingGroupFilter === 'ALL' || u.targetGroup === pendingGroupFilter)
      .map((u) => ({
        value: u.unit,
        label: u.targetGroup === 'CBQL/GV/NV' ? formatUnitLabel(u.unit) : `Lớp ${u.unit}`,
        pending: u.pending,
      }));
  }, [analytics.byUnit, pendingGroupFilter]);

  const pendingList = useMemo(() => {
    return filterPendingParticipants(participants, {
      targetGroup: pendingGroupFilter,
      unit: pendingUnitFilter,
      search: pendingSearch,
    });
  }, [participants, pendingGroupFilter, pendingUnitFilter, pendingSearch]);

  const totalPages = Math.max(1, Math.ceil(pendingList.length / PAGE_SIZE));
  const safePage = Math.min(pendingPage, totalPages);
  const paginatedPending = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return pendingList.slice(start, start + PAGE_SIZE);
  }, [pendingList, safePage]);

  const handleCopyPendingList = async () => {
    const header =
      pendingUnitFilter !== 'ALL'
        ? `DANH SÁCH CHƯA KHẢO SÁT AN TOÀN MẠNG (${formatUnitLabel(pendingUnitFilter)}) — ${pendingList.length} người:`
        : `DANH SÁCH CHƯA KHẢO SÁT AN TOÀN MẠNG — ${pendingList.length} người:`;

    const lines = pendingList.map(
      (p, idx) =>
        `${idx + 1}. ${p.fullName} (${
          p.targetGroup === 'CBQL/GV/NV' ? formatUnitLabel(p.unit) : `Lớp ${p.unit}`
        })`
    );
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2500);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  const handleExportPendingCsv = () => {
    const asParticipants = pendingList.map((p, idx) => ({
      ...p,
      rowIndex: idx + 2,
      bestScore: null,
      bestScore10: null,
      lastSubmittedAt: null,
      lastPassed: null,
      lastViolationCount: 0,
    }));
    const csv = serializePendingToCsv(asParticipants);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `chua-khao-sat-${pendingUnitFilter === 'ALL' ? 'toan-truong' : pendingUnitFilter}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUnitDrilldown = (unit: string, targetGroup: string) => {
    setPendingGroupFilter(targetGroup);
    setPendingUnitFilter(unit);
    setPendingPage(1);
    const el = document.getElementById('pending-list-section');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header & Privacy Commitment */}
      <div>
        <p className="text-xs font-medium text-slate-500 mb-1">
          Bảng điều khiển thống kê tiến độ · Trường THPT Tân Lược
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Tiến độ khảo sát theo Nhóm đối tượng và Tổ chuyên môn / Lớp
        </h1>
      </div>

      {/* Privacy Notice Banner (subtle hairline border, no thick left bar) */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center gap-3 text-sm text-slate-700">
        <Lock aria-hidden="true" className="w-4 h-4 text-blue-700 shrink-0" />
        <p>
          <strong className="text-slate-900">Cam kết bảo vệ quyền riêng tư:</strong> Bảng thống kê
          chỉ hiển thị tỷ lệ tiến độ và mức độ nắm vững tổng hợp theo nhóm/đơn vị,{' '}
          <strong>không công khai điểm số chi tiết của từng cá nhân</strong> nhằm bảo đảm tâm lý
          thoải mái cho người tham gia.
        </p>
      </div>

      {/* 4-Column KPI Strip */}
      <section aria-label="Chỉ số tổng quan" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Tổng đối tượng khảo sát</p>
          <p
            data-testid="kpi-total"
            className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums"
          >
            {analytics.totalParticipants.toLocaleString('vi-VN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {(analytics.byTargetGroup[0]?.total ?? 0).toLocaleString('vi-VN')} CBQL/GV/NV ·{' '}
            {(analytics.byTargetGroup[1]?.total ?? 0).toLocaleString('vi-VN')} Học sinh
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Đã hoàn thành khảo sát</p>
          <p
            data-testid="kpi-completed"
            className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 font-mono tabular-nums"
          >
            {analytics.completedCount.toLocaleString('vi-VN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Đạt tiến độ {analytics.completionRate}% · {analytics.totalAttempts.toLocaleString('vi-VN')} lượt làm
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Chưa tham gia khảo sát</p>
          <p
            data-testid="kpi-pending"
            className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 font-mono tabular-nums"
          >
            {analytics.pendingCount.toLocaleString('vi-VN')}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Còn{' '}
            {analytics.totalParticipants > 0
              ? ((analytics.pendingCount / analytics.totalParticipants) * 100).toFixed(1)
              : '0.0'}
            % cần đôn đốc
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Tỷ lệ Đạt yêu cầu (trên số đã làm)</p>
          <p
            data-testid="kpi-pass-rate"
            className="mt-2 text-2xl sm:text-3xl font-bold text-blue-700 font-mono tabular-nums"
          >
            {analytics.completedCount > 0 ? `${analytics.passRateAmongCompleted}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {analytics.averageScore10 !== null
              ? `Điểm TB chung: ${analytics.averageScore10.toFixed(2)}/10`
              : 'Chưa có lượt nộp bài'}
          </p>
        </div>
      </section>

      {/* Row 1 Charts: By Target Group / Grade & Anonymous Mastery Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section
          aria-labelledby="group-chart-title"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="group-chart-title" className="text-base font-semibold text-slate-900">
                Tiến độ theo Nhóm đối tượng & Khối lớp
              </h2>
              <p className="text-xs text-slate-500">
                So sánh số người đã hoàn thành và chưa khảo sát giữa CBQL/GV/NV và các khối 10, 11, 12.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2.5 h-2.5 rounded-xs bg-blue-700" />
                Đã khảo sát
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2.5 h-2.5 rounded-xs bg-slate-300" />
                Chưa khảo sát
              </span>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.byGradeCategory}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  formatter={(value: any, name: any) => [
                    `${Number(value).toLocaleString('vi-VN')} người`,
                    name === 'completed' ? 'Đã khảo sát' : 'Chưa khảo sát',
                  ]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="completed"
                  name="completed"
                  fill="#1D4ED8"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="pending"
                  name="pending"
                  fill="#CBD5E1"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {analytics.byGradeCategory.map((cat) => (
              <div key={cat.key}>
                <p className="font-semibold text-slate-800">{cat.label}</p>
                <p className="text-slate-500 tabular-nums">
                  {cat.completed}/{cat.total} ({cat.completionRate}%)
                </p>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="mastery-chart-title"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
        >
          <div>
            <h2 id="mastery-chart-title" className="text-base font-semibold text-slate-900">
              Phân bổ mức độ nắm vững (Ẩn danh)
            </h2>
            <p className="text-xs text-slate-500">
              Thống kê chung theo chuẩn QĐ 3308 — hoàn toàn không gắn tên cá nhân.
            </p>
          </div>

          {analytics.completedCount === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center">
              <Users aria-hidden="true" className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">Chưa có dữ liệu phân bổ điểm</p>
              <p className="mt-1 text-xs text-slate-500 max-w-xs">
                Biểu đồ sẽ tự động hiển thị ngay khi có người tham gia đầu tiên hoàn thành bài khảo sát.
              </p>
            </div>
          ) : (
            <>
              <div className="h-56 w-full my-2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.masteryDistribution.filter((d) => d.count > 0)}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={analytics.masteryDistribution.filter((d) => d.count > 0).length > 1 ? 2 : 0}
                      isAnimationActive={false}
                    >
                      {analytics.masteryDistribution
                        .filter((d) => d.count > 0)
                        .map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: any, name: any) => [`${value} người`, String(name)]}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 text-xs">
                {analytics.masteryDistribution.map((tier) => (
                  <div key={tier.key} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-slate-700">
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: tier.color }}
                      />
                      {tier.label}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {tier.count} ({tier.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Row 2: Progress by Organization Unit (Tổ CM / Lớp) */}
      <section
        aria-labelledby="unit-chart-title"
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="unit-chart-title" className="text-base font-semibold text-slate-900">
              Tiến độ chi tiết theo Tổ chuyên môn / Lớp học
            </h2>
            <p className="text-xs text-slate-500">
              Tỷ lệ phần trăm (%) hoàn thành của từng đơn vị. Bấm vào tên đơn vị trong bảng để lọc danh sách chưa khảo sát.
            </p>
          </div>

          <div
            role="group"
            aria-label="Lọc theo khối hoặc tổ chuyên môn"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          >
            {(['ALL', 'CBQL/GV/NV', 'Khối 10', 'Khối 11', 'Khối 12'] as CategoryFilter[]).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setUnitCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    unitCategoryFilter === cat
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat === 'ALL' ? 'Tất cả đơn vị' : cat}
                </button>
              )
            )}
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={unitChartData}
              margin={{ top: 8, right: 12, left: 0, bottom: 24 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="shortName"
                interval={0}
                angle={unitChartData.length > 10 ? -35 : 0}
                textAnchor={unitChartData.length > 10 ? 'end' : 'middle'}
                height={unitChartData.length > 10 ? 58 : 32}
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <Tooltip
                formatter={(value: any) => [`${value}%`, 'Tỷ lệ hoàn thành']}
                labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullName ?? _label}
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  fontSize: '12px',
                }}
              />
              <Bar
                dataKey="completionRate"
                fill="#1D4ED8"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Aggregate Unit Table (NO personal scores) */}
        <div className="overflow-x-auto border-t border-slate-100 pt-4">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2.5 pr-4">Tổ chuyên môn / Lớp</th>
                <th className="py-2.5 px-3">Nhóm</th>
                <th className="py-2.5 px-3 text-right">Tổng số</th>
                <th className="py-2.5 px-3 text-right">Đã khảo sát</th>
                <th className="py-2.5 px-3 text-right">Chưa khảo sát</th>
                <th className="py-2.5 px-3 text-right">Tiến độ</th>
                <th className="py-2.5 px-3 text-right">Tỷ lệ Đạt</th>
                <th className="py-2.5 pl-3 text-right">Điểm TB nhóm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUnits.map((u) => (
                <tr key={`${u.targetGroup}-${u.unit}`} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 pr-4 font-medium text-slate-900">
                    <button
                      type="button"
                      onClick={() => handleUnitDrilldown(u.unit, u.targetGroup)}
                      className="text-left hover:text-blue-700 hover:underline cursor-pointer"
                    >
                      {u.targetGroup === 'CBQL/GV/NV' ? formatUnitLabel(u.unit) : `Lớp ${u.unit}`}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                    {u.gradeOrCategory}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                    {u.total}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                    {u.completed}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                    {u.pending}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                    {u.completionRate.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                    {u.completed > 0 ? `${u.passRateAmongCompleted.toFixed(1)}%` : '—'}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-700">
                    {u.averageScore10 !== null ? `${u.averageScore10.toFixed(2)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 3: Pending / Uncompleted Participants List */}
      <section
        id="pending-list-section"
        aria-labelledby="pending-heading"
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="pending-heading" className="text-base font-semibold text-slate-900">
              Danh sách người chưa tham gia khảo sát ({pendingList.length.toLocaleString('vi-VN')})
            </h2>
            <p className="text-xs text-slate-500">
              Phục vụ Giáo viên chủ nhiệm và Tổ trưởng chuyên môn theo dõi, đôn đốc hoàn thành tiến độ 100%.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pendingList.length === 0}
              onClick={handleCopyPendingList}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedNotice ? (
                <>
                  <Check aria-hidden="true" className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="w-3.5 h-3.5" />
                  <span>Sao chép nhắc nhở</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={pendingList.length === 0}
              onClick={handleExportPendingCsv}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Xuất CSV chưa khảo sát</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="pending-group-filter" className="sr-only">
              Lọc theo đối tượng
            </label>
            <select
              id="pending-group-filter"
              value={pendingGroupFilter}
              onChange={(e) => {
                setPendingGroupFilter(e.target.value);
                setPendingUnitFilter('ALL');
                setPendingPage(1);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">Tất cả đối tượng</option>
              <option value="CBQL/GV/NV">CBQL / GV / NV</option>
              <option value="Học sinh">Học sinh</option>
            </select>
          </div>

          <div>
            <label htmlFor="pending-unit-filter" className="sr-only">
              Lọc theo lớp hoặc tổ chuyên môn
            </label>
            <select
              id="pending-unit-filter"
              value={pendingUnitFilter}
              onChange={(e) => {
                setPendingUnitFilter(e.target.value);
                setPendingPage(1);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">Tất cả Tổ CM / Lớp</option>
              {availablePendingUnits.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label} (còn {u.pending})
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              aria-label="Tìm người chưa khảo sát theo họ tên"
              value={pendingSearch}
              onChange={(e) => {
                setPendingSearch(e.target.value);
                setPendingPage(1);
              }}
              placeholder="Tìm theo họ và tên..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Table */}
        {pendingList.length === 0 ? (
          <div className="py-10 text-center text-sm text-emerald-700 font-medium bg-emerald-50/50 border border-emerald-200 rounded-lg">
            Tuyệt vời! Tất cả người tham gia trong phạm vi lọc này đều đã hoàn thành khảo sát.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-3 w-14">STT</th>
                    <th className="py-2.5 px-3">Họ và tên</th>
                    <th className="py-2.5 px-3">Đối tượng</th>
                    <th className="py-2.5 px-3">Lớp / Tổ chuyên môn</th>
                    <th className="py-2.5 pl-3 text-right">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedPending.map((person, idx) => (
                    <tr key={person.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 tabular-nums">
                        {(safePage - 1) * PAGE_SIZE + idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {person.fullName}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {person.targetGroup}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-700">
                        {person.targetGroup === 'CBQL/GV/NV'
                          ? formatUnitLabel(person.unit)
                          : `Lớp ${person.unit}`}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-xs font-medium text-amber-700 whitespace-nowrap">
                        Chưa khảo sát
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4 text-xs text-slate-600">
                <span className="tabular-nums">
                  Trang {safePage} / {totalPages} · Hiển thị {paginatedPending.length} /{' '}
                  {pendingList.length.toLocaleString('vi-VN')} người chưa khảo sát
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPendingPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Trang trước
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPendingPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Trang sau
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
};
