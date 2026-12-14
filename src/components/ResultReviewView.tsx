import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  RotateCcw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { formatUnitLabel } from '../utils/analytics';
import { formatVietnamDateTime } from '../utils/csvParser';
import type { ExamSubmissionResult } from '../types/survey';
import type { DriveSyncStatus } from '../services/staticDataService';

interface ResultReviewViewProps {
  result: ExamSubmissionResult;
  syncStatus: DriveSyncStatus;
  onRetakeExam: () => void;
  onGoToDashboard: () => void;
  onChangeParticipant: () => void;
}

type ReviewFilter = 'all' | 'incorrect' | 'correct';

export const ResultReviewView: React.FC<ResultReviewViewProps> = ({
  result,
  syncStatus,
  onRetakeExam,
  onGoToDashboard,
  onChangeParticipant,
}) => {
  const [filter, setFilter] = useState<ReviewFilter>('all');

  const incorrectCount = result.totalQuestions - result.score;

  const filteredItems = useMemo(() => {
    if (filter === 'incorrect') return result.review.filter((item) => !item.isCorrect);
    if (filter === 'correct') return result.review.filter((item) => item.isCorrect);
    return result.review;
  }, [result.review, filter]);

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m} phút ${s} giây`;
  };

  const reasonNote =
    result.autoSubmittedReason === 'timeout'
      ? 'Bài làm được tự động nộp do đã hết thời gian 20 phút.'
      : result.autoSubmittedReason === 'violations'
      ? 'Bài làm bị khóa và tự động nộp do vượt quá giới hạn 10 lần vi phạm quy chế.'
      : null;

  const latestTimeFormatted = formatVietnamDateTime(result.submittedAt);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-8">
      {/* Score Summary Card */}
      <section
        aria-labelledby="result-heading"
        className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-slate-100">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">
              {result.targetGroup} ·{' '}
              {result.targetGroup === 'CBQL/GV/NV'
                ? formatUnitLabel(result.unit)
                : `Lớp ${result.unit}`}
            </p>
            <h1 id="result-heading" className="text-2xl font-bold text-slate-900">
              Kết quả khảo sát — {result.participantName}
            </h1>
            {reasonNote && (
              <p className="mt-2 text-sm font-medium text-amber-700">{reasonNote}</p>
            )}
          </div>

          <div
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold border ${
              result.passed
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {result.passed ? (
              <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-emerald-600" />
            ) : (
              <XCircle aria-hidden="true" className="w-4 h-4 text-amber-600" />
            )}
            <span>
              {result.passed
                ? `Đạt yêu cầu (≥ ${result.passThreshold}/${result.totalQuestions} câu)`
                : `Chưa đạt yêu cầu (cần ≥ ${result.passThreshold}/${result.totalQuestions} câu)`}
            </span>
          </div>
        </div>

        {/* 4 Metric Columns */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-6 border-b border-slate-100">
          <div>
            <p className="text-xs text-slate-500">Điểm lượt này</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {result.score}/{result.totalQuestions}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              Quy đổi {result.score10.toFixed(1)}/10 · {result.percentage}%
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-500 flex items-center gap-1">
              <Award aria-hidden="true" className="w-3.5 h-3.5 text-blue-700" />
              <span>Điểm cao nhất đã lưu</span>
            </p>
            <p
              data-testid="best-score-value"
              className="mt-1 text-2xl font-bold text-blue-700 font-mono tabular-nums"
            >
              {result.bestScore}/{result.totalQuestions}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {result.isNewBest
                ? 'Kỷ lục mới được cập nhật'
                : `Giữ nguyên mức cao nhất (${result.bestScore10.toFixed(1)}/10)`}
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-500">Tổng số lần khảo sát</p>
            <p
              data-testid="attempts-count-value"
              className="mt-1 text-2xl font-bold text-slate-900 font-mono tabular-nums"
            >
              {result.attempts}
            </p>
            <p className="text-xs text-slate-500">Không giới hạn lượt làm</p>
          </div>

          <div>
            <p className="text-xs text-slate-500">Thời gian & Vi phạm</p>
            <p className="mt-1 text-base font-semibold text-slate-900 tabular-nums">
              {formatDuration(result.durationSeconds)}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              Ghi nhận vi phạm: {result.violationCount}/10
            </p>
          </div>
        </div>

        {/* Save confirmation & actions */}
        <div className="pt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-500 space-y-0.5">
            <p data-testid="drive-sync-status">
              {syncStatus === 'synced'
                ? 'Đã tự động đồng bộ điểm lớn nhất, thời gian khảo sát mới nhất và số lần lên Google Sheet trên Drive.'
                : syncStatus === 'queued'
                ? 'Kết quả đã được bảo toàn trên thiết bị và hệ thống đang tự động thử đồng bộ lại lên Google Sheet trên Drive.'
                : 'Kết quả đã được bảo toàn an toàn trên thiết bị này và cập nhật ngay vào thống kê (chưa cấu hình link Apps Script Web App để tự động ghi về Google Sheet chung).'}
            </p>
            <p data-testid="latest-submitted-at" className="font-mono text-slate-600 tabular-nums">
              Thời gian khảo sát mới nhất: {latestTimeFormatted}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onRetakeExam}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw aria-hidden="true" className="w-4 h-4" />
              <span>Làm lại (Đề trộn mới)</span>
            </button>
            <button
              type="button"
              onClick={onGoToDashboard}
              className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <BarChart3 aria-hidden="true" className="w-4 h-4" />
              <span>Xem Dashboard tiến độ</span>
            </button>
            <button
              type="button"
              onClick={onChangeParticipant}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UserPlus aria-hidden="true" className="w-4 h-4" />
              <span>Người khác khảo sát</span>
            </button>
          </div>
        </div>
      </section>

      {/* Answer Review & Legal Explanations */}
      <section aria-labelledby="review-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="review-heading" className="text-xl font-bold text-slate-900">
              Xem lại bài làm & Giải thích căn cứ
            </h2>
            <p className="text-sm text-slate-500">
              Đối chiếu đáp án và điều khoản tham chiếu từ Tài liệu tập huấn QĐ 3308/QĐ-BGDĐT.
            </p>
          </div>

          <div
            role="group"
            aria-label="Lọc câu hỏi xem lại"
            className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({result.totalQuestions})
            </button>
            <button
              type="button"
              onClick={() => setFilter('incorrect')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === 'incorrect'
                  ? 'bg-white text-red-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Câu sai / Chưa chọn ({incorrectCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('correct')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === 'correct'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Câu đúng ({result.score})
            </button>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Không có câu hỏi nào trong nhóm lọc này.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredItems.map((item) => (
              <article
                key={item.questionId}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 font-medium tabular-nums">
                    Câu {item.orderIndex} · {item.topic}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      item.isCorrect ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {item.isCorrect ? (
                      <>
                        <CheckCircle2 aria-hidden="true" className="w-4 h-4" />
                        Trả lời đúng
                      </>
                    ) : (
                      <>
                        <XCircle aria-hidden="true" className="w-4 h-4" />
                        {item.selectedOriginalId ? 'Trả lời chưa đúng' : 'Chưa chọn đáp án'}
                      </>
                    )}
                  </span>
                </div>

                <h3 className="text-base font-semibold text-slate-900 leading-relaxed">
                  {item.prompt}
                </h3>

                <div className="space-y-2">
                  {item.options.map((opt) => {
                    const isCorrectOpt = opt.originalId === item.correctOriginalId;
                    const isUserChoice = opt.originalId === item.selectedOriginalId;

                    let rowClass = 'border-slate-200 bg-white text-slate-700';
                    if (isCorrectOpt) {
                      rowClass = 'border-emerald-300 bg-emerald-50/70 text-emerald-950 font-medium';
                    } else if (isUserChoice && !isCorrectOpt) {
                      rowClass = 'border-red-300 bg-red-50/70 text-red-950';
                    }

                    return (
                      <div
                        key={opt.originalId}
                        className={`p-3 rounded-lg border text-sm flex items-start justify-between gap-3 ${rowClass}`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="font-bold shrink-0">{opt.displayLabel}.</span>
                          <span>{opt.text}</span>
                        </div>
                        <div className="text-xs font-semibold shrink-0 whitespace-nowrap">
                          {isCorrectOpt && <span className="text-emerald-700">Đáp án đúng</span>}
                          {isUserChoice && !isCorrectOpt && (
                            <span className="text-red-700">Bạn chọn</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Explanation Box — subtle hairline border, no thick left bar */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700 leading-relaxed">
                  <p className="font-semibold text-slate-900 flex items-center gap-1.5 mb-1">
                    <BookOpen aria-hidden="true" className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>Giải thích căn cứ</span>
                  </p>
                  <p>{item.explanation}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
};
