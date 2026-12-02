import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Maximize2,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { EXAM_DURATION_SECONDS, MAX_VIOLATIONS, PASS_THRESHOLDS } from '../data/questionBank';
import { formatUnitLabel } from '../utils/analytics';
import type { PublicParticipantSummary, SheetConfig, TargetGroup } from '../types/survey';

interface SurveyEntryViewProps {
  participants: PublicParticipantSummary[];
  sheetConfig: SheetConfig;
  selectedParticipantId: string;
  onSelectParticipant: (id: string) => void;
  onStartExam: (participant: PublicParticipantSummary) => void;
}

export const SurveyEntryView: React.FC<SurveyEntryViewProps> = ({
  participants,
  sheetConfig,
  selectedParticipantId,
  onSelectParticipant,
  onStartExam,
}) => {
  const [targetGroup, setTargetGroup] = useState<TargetGroup>('Học sinh');
  const [selectedUnit, setSelectedUnit] = useState<string>('');
  const [nameSearch, setNameSearch] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const countsByGroup = useMemo(() => {
    let staff = 0;
    let student = 0;
    for (const p of participants) {
      if (p.targetGroup === 'CBQL/GV/NV') staff++;
      else student++;
    }
    return { staff, student };
  }, [participants]);

  const availableUnits = useMemo(() => {
    const set = new Set<string>();
    for (const p of participants) {
      if (p.targetGroup === targetGroup) {
        set.add(p.unit);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  }, [participants, targetGroup]);

  const effectiveUnit =
    selectedUnit && availableUnits.includes(selectedUnit) ? selectedUnit : availableUnits[0] ?? '';

  const filteredPeople = useMemo(() => {
    const query = nameSearch.trim().toLowerCase();
    return participants
      .filter((p) => {
        if (p.targetGroup !== targetGroup) return false;
        if (effectiveUnit && p.unit !== effectiveUnit) return false;
        if (query && !p.fullName.toLowerCase().includes(query) && !p.dob.includes(query)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [participants, targetGroup, effectiveUnit, nameSearch]);

  const selectedParticipant = useMemo(
    () => participants.find((p) => p.id === selectedParticipantId) ?? null,
    [participants, selectedParticipantId]
  );

  // Detect duplicate names within the same unit to append DOB in dropdown
  const duplicateNamesInUnit = useMemo(() => {
    const freq = new Map<string, number>();
    for (const p of filteredPeople) {
      const k = p.fullName.toLowerCase();
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    return freq;
  }, [filteredPeople]);

  const handleGroupChange = (nextGroup: TargetGroup) => {
    setTargetGroup(nextGroup);
    setSelectedUnit('');
    setNameSearch('');
    onSelectParticipant('');
    setValidationError(null);
  };

  const handleUnitChange = (nextUnit: string) => {
    setSelectedUnit(nextUnit);
    setNameSearch('');
    onSelectParticipant('');
    setValidationError(null);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParticipant || selectedParticipant.targetGroup !== targetGroup) {
      setValidationError('Vui lòng chọn đúng Họ và tên của bạn trong danh sách trước khi bắt đầu.');
      return;
    }
    setValidationError(null);
    onStartExam(selectedParticipant);
  };

  const threshold = PASS_THRESHOLDS[targetGroup];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      {/* Institutional Header Block */}
      <div className="max-w-3xl mb-8">
        <p className="text-xs font-medium text-slate-500 mb-2">
          Sở GD&ĐT Vĩnh Long · Trường THPT Tân Lược · QĐ 3308/QĐ-BGDĐT & CV 6310/SGDĐT
        </p>
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 leading-tight">
          Khảo sát kiến thức hỗ trợ học sinh tương tác an toàn trên không gian mạng
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
          Hệ thống đánh giá trực tuyến sau triển khai quán triệt Tài liệu tập huấn theo Quyết định
          3308/QĐ-BGDĐT. Dữ liệu danh sách đồng bộ trực tiếp từ bảng tính nguồn của nhà trường.
        </p>
      </div>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Identification Form (7 cols) */}
        <section
          aria-labelledby="form-heading"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between"
        >
          <form onSubmit={handleSubmitForm} className="space-y-6">
            <div>
              <h2 id="form-heading" className="text-lg font-semibold text-slate-900">
                1. Khai báo thông tin người khảo sát
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Chọn đúng đối tượng và đơn vị để hệ thống tự động tải ngân hàng câu hỏi phù hợp.
              </p>
            </div>

            {/* Step 1: Target Group Segmented Selector */}
            <div>
              <span className="block text-sm font-medium text-slate-700 mb-2">
                Đối tượng khảo sát
              </span>
              <div
                role="group"
                aria-label="Chọn đối tượng khảo sát"
                className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => handleGroupChange('Học sinh')}
                  className={`px-2 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    targetGroup === 'Học sinh'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Học sinh ({countsByGroup.student.toLocaleString('vi-VN')})
                </button>
                <button
                  type="button"
                  onClick={() => handleGroupChange('CBQL/GV/NV')}
                  className={`px-2 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    targetGroup === 'CBQL/GV/NV'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CBQL / GV / NV ({countsByGroup.staff.toLocaleString('vi-VN')})
                </button>
              </div>
            </div>

            {/* Step 2: Class / Department */}
            <div>
              <label
                htmlFor="unit-select"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                {targetGroup === 'CBQL/GV/NV' ? 'Tổ chuyên môn / Bộ phận' : 'Tên lớp'}
              </label>
              <select
                id="unit-select"
                value={effectiveUnit}
                onChange={(e) => handleUnitChange(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                {availableUnits.length === 0 ? (
                  <option value="">Chưa có dữ liệu đơn vị</option>
                ) : (
                  availableUnits.map((unit) => (
                    <option key={unit} value={unit}>
                      {targetGroup === 'CBQL/GV/NV' ? formatUnitLabel(unit) : `Lớp ${unit}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Step 3: Search & Select Full Name */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="participant-select"
                  className="block text-sm font-medium text-slate-700"
                >
                  Họ và tên
                </label>
                <span className="text-xs text-slate-500 tabular-nums">
                  {filteredPeople.length} người trong danh sách
                </span>
              </div>

              {/* Quick filter input */}
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  id="name-filter-input"
                  type="text"
                  value={nameSearch}
                  onChange={(e) => {
                    setNameSearch(e.target.value);
                    setValidationError(null);
                  }}
                  placeholder="Gõ nhanh tên để lọc trong lớp / tổ chuyên môn..."
                  className="w-full h-10 pl-10 pr-3.5 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <select
                id="participant-select"
                value={
                  selectedParticipant && selectedParticipant.unit === effectiveUnit
                    ? selectedParticipant.id
                    : ''
                }
                onChange={(e) => {
                  onSelectParticipant(e.target.value);
                  setValidationError(null);
                }}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                <option value="">-- Chọn Họ và tên của bạn --</option>
                {filteredPeople.map((person) => {
                  const isDup = (duplicateNamesInUnit.get(person.fullName.toLowerCase()) ?? 0) > 1;
                  const dobSuffix = person.dob ? ` (NS: ${person.dob})` : '';
                  const doneSuffix = person.hasCompleted
                    ? ` — Đã khảo sát ${person.attempts} lần`
                    : '';
                  return (
                    <option key={person.id} value={person.id}>
                      {person.fullName}
                      {isDup || person.dob ? dobSuffix : ''}
                      {doneSuffix}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Selected Participant Confirmation Strip */}
            {selectedParticipant && selectedParticipant.targetGroup === targetGroup && (
              <div
                data-testid="selected-participant-summary"
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <UserCheck aria-hidden="true" className="w-4 h-4 text-blue-700 shrink-0" />
                  <span>{selectedParticipant.fullName}</span>
                </div>
                <p className="text-xs text-slate-600 tabular-nums">
                  {selectedParticipant.targetGroup}
                  <span aria-hidden="true"> · </span>
                  {selectedParticipant.targetGroup === 'CBQL/GV/NV'
                    ? formatUnitLabel(selectedParticipant.unit)
                    : `Lớp ${selectedParticipant.unit}`}
                  {selectedParticipant.dob && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Ngày sinh: {selectedParticipant.dob}
                    </>
                  )}
                  {selectedParticipant.gender && (
                    <>
                      <span aria-hidden="true"> · </span>
                      {selectedParticipant.gender}
                    </>
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {selectedParticipant.attempts > 0
                    ? `Bạn đã thực hiện ${selectedParticipant.attempts} lượt khảo sát trước đó. Bạn vẫn có thể làm lại không giới hạn — hệ thống luôn giữ lại điểm cao nhất.`
                    : 'Chưa có lượt khảo sát nào được ghi nhận. Bạn có thể làm nhiều lần để củng cố kiến thức.'}
                </p>
              </div>
            )}

            {validationError && (
              <p role="alert" className="text-sm font-medium text-red-600">
                {validationError}
              </p>
            )}

            <div className="pt-2">
              <button
                type="submit"
                className="w-full h-12 px-6 bg-blue-700 hover:bg-blue-800 text-white text-sm sm:text-base font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                <span>Bắt đầu làm bài khảo sát (20 phút)</span>
                <ArrowRight aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>
          </form>

          {/* Subtle Source Metadata Footer (auto-synced in real time from Google Drive) */}
          <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500">
            Nguồn danh sách: <strong className="font-medium text-slate-700">{sheetConfig.sourceLabel}</strong> ·{' '}
            {participants.length.toLocaleString('vi-VN')} bản ghi (tự động đồng bộ từ Google Drive)
          </div>
        </section>

        {/* Right: Assessment Rules & Anti-Cheat Spec (5 cols) */}
        <aside
          aria-labelledby="rules-heading"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between"
        >
          <div className="space-y-6">
            <div>
              <h2 id="rules-heading" className="text-lg font-semibold text-slate-900">
                2. Quy chế và cấu trúc bài khảo sát
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Áp dụng cho nhóm <strong className="text-slate-700">{targetGroup}</strong>
              </p>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-3.5 flex items-start justify-between gap-4">
                <dt className="text-slate-600 flex items-center gap-2">
                  <Clock aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Thời gian làm bài</span>
                </dt>
                <dd className="font-semibold text-slate-900 tabular-nums text-right">
                  {Math.floor(EXAM_DURATION_SECONDS / 60)} phút đếm ngược
                </dd>
              </div>

              <div className="py-3.5 flex items-start justify-between gap-4">
                <dt className="text-slate-600 flex items-center gap-2">
                  <RefreshCw aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Đề thi & trộn ngẫu nhiên</span>
                </dt>
                <dd className="font-semibold text-slate-900 text-right">
                  20 câu · Trộn câu hỏi & đáp án
                </dd>
              </div>

              <div className="py-3.5 flex items-start justify-between gap-4">
                <dt className="text-slate-600 flex items-center gap-2">
                  <ShieldCheck aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Mức điểm đạt yêu cầu</span>
                </dt>
                <dd className="font-semibold text-slate-900 tabular-nums text-right">
                  ≥ {threshold.minCorrect}/20 câu ({threshold.minPercent}%)
                </dd>
              </div>

              <div className="py-3.5 flex items-start justify-between gap-4">
                <dt className="text-slate-600 flex items-center gap-2">
                  <Maximize2 aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Giám sát toàn màn hình</span>
                </dt>
                <dd className="font-semibold text-slate-900 tabular-nums text-right">
                  Tối đa {MAX_VIOLATIONS} lần vi phạm
                </dd>
              </div>
            </dl>

            <div className="space-y-3 pt-2 text-sm text-slate-600 leading-relaxed">
              <p className="font-semibold text-slate-900">Lưu ý quan trọng khi tham gia:</p>
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  Khi bấm bắt đầu, trình duyệt sẽ chuyển sang <strong>chế độ toàn màn hình</strong>.
                  Không chuyển tab, không thu nhỏ cửa sổ hay thoát toàn màn hình trong lúc làm bài.
                </li>
                <li>
                  Vi phạm quy chế tối đa <strong>{MAX_VIOLATIONS} lần</strong>; đến lần thứ{' '}
                  {MAX_VIOLATIONS}, hệ thống tự động khóa và nộp bài ngay lập tức.
                </li>
                <li>
                  Mỗi người được phép làm <strong>nhiều lần không giới hạn</strong>; hệ thống chỉ ghi
                  nhận <strong>điểm cao nhất</strong> cùng tổng số lượt vào bảng tính.
                </li>
                <li>
                  Sau khi nộp bài, bạn được <strong>xem lại toàn bộ bài làm</strong> kèm giải thích
                  chi tiết điều khoản pháp lý và căn cứ tài liệu QĐ 3308.
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500">
            Bảo mật quyền riêng tư: Bảng thống kê công khai chỉ hiển thị tiến độ tổng hợp, không
            công khai điểm số chi tiết của từng cá nhân.
          </div>
        </aside>
      </div>
    </main>
  );
};
