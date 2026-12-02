import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Maximize2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { EXAM_DURATION_SECONDS, MAX_VIOLATIONS } from '../data/questionBank';
import { formatUnitLabel } from '../utils/analytics';
import { formatCountdown } from '../utils/quizEngine';
import type {
  PublicParticipantSummary,
  ShuffledQuestion,
  ViolationEvent,
} from '../types/survey';

interface ExamWorkspaceProps {
  participant: PublicParticipantSummary;
  questions: ShuffledQuestion[];
  isSubmitting: boolean;
  onSubmitExam: (payload: {
    answers: Record<string, 'A' | 'B' | 'C' | 'D'>;
    durationSeconds: number;
    violationCount: number;
    autoSubmittedReason: 'manual' | 'timeout' | 'violations';
  }) => void;
  onCancelExam: () => void;
}

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  participant,
  questions,
  isSubmitting,
  onSubmitExam,
  onCancelExam,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, 'A' | 'B' | 'C' | 'D'>>({});
  const [remainingSeconds, setRemainingSeconds] = useState(EXAM_DURATION_SECONDS);
  const [violations, setViolations] = useState<ViolationEvent[]>([]);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [activeWarning, setActiveWarning] = useState<string | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  const violationsRef = useRef(violations);
  const remainingRef = useRef(remainingSeconds);
  const lastViolationAtRef = useRef(0);
  const enteredFullscreenOnceRef = useRef(false);
  const initialWindowAreaRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth * window.innerHeight : 0
  );

  answersRef.current = answers;
  violationsRef.current = violations;
  remainingRef.current = remainingSeconds;

  const triggerSubmit = useCallback(
    (reason: 'manual' | 'timeout' | 'violations', overrideViolationCount?: number) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setShowSubmitModal(false);

      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }

      const elapsed = Math.max(1, EXAM_DURATION_SECONDS - remainingRef.current);
      onSubmitExam({
        answers: answersRef.current,
        durationSeconds: elapsed,
        violationCount: overrideViolationCount ?? violationsRef.current.length,
        autoSubmittedReason: reason,
      });
    },
    [onSubmitExam]
  );

  const recordViolation = useCallback(
    (reason: string) => {
      if (submittedRef.current) return;
      const now = Date.now();
      // Debounce simultaneous blur + visibilitychange + fullscreenchange events (1200ms)
      if (now - lastViolationAtRef.current < 1200) return;
      lastViolationAtRef.current = now;

      setViolations((prev) => {
        const nextCount = prev.length + 1;
        const nextList: ViolationEvent[] = [
          ...prev,
          {
            timestamp: new Date().toLocaleTimeString('vi-VN'),
            reason,
            count: nextCount,
          },
        ];

        if (nextCount >= MAX_VIOLATIONS) {
          setActiveWarning(
            `Bạn đã vi phạm ${MAX_VIOLATIONS}/${MAX_VIOLATIONS} lần (${reason}). Hệ thống đang tự động nộp bài.`
          );
          setTimeout(() => {
            triggerSubmit('violations', nextCount);
          }, 250);
        } else {
          setActiveWarning(
            `Cảnh báo vi phạm lần ${nextCount}/${MAX_VIOLATIONS}: ${reason}. Còn ${
              MAX_VIOLATIONS - nextCount
            } lần trước khi hệ thống tự động nộp bài.`
          );
        }

        return nextList;
      });
    },
    [triggerSubmit]
  );

  const requestFullscreenMode = useCallback(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          enteredFullscreenOnceRef.current = true;
          setIsFullscreen(true);
        })
        .catch(() => {
          // Browser may block automatic fullscreen without gesture or in headless env
        });
    }
  }, []);

  // Countdown timer (20 minutes)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          triggerSubmit('timeout');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [triggerSubmit]);

  // Anti-cheat proctoring listeners: tab switch, blur, exit fullscreen, window shrink
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('Chuyển sang tab khác hoặc ẩn cửa sổ trình duyệt');
      }
    };

    const handleWindowBlur = () => {
      if (!document.hidden) {
        recordViolation('Rời khỏi cửa sổ làm bài sang ứng dụng khác');
      }
    };

    const handleFullscreenChange = () => {
      const currentlyFull = Boolean(document.fullscreenElement);
      setIsFullscreen(currentlyFull);
      if (currentlyFull) {
        enteredFullscreenOnceRef.current = true;
      } else if (enteredFullscreenOnceRef.current && !submittedRef.current) {
        recordViolation('Thoát chế độ toàn màn hình (Fullscreen)');
      }
    };

    const handleResize = () => {
      const currentArea = window.innerWidth * window.innerHeight;
      if (
        initialWindowAreaRef.current > 0 &&
        currentArea < initialWindowAreaRef.current * 0.65 &&
        !document.fullscreenElement
      ) {
        recordViolation('Thu nhỏ kích thước cửa sổ làm bài');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('resize', handleResize);
    };
  }, [recordViolation]);

  const currentQuestion = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;
  const unansweredCount = questions.length - answeredCount;
  const isLowTime = remainingSeconds <= 300 && remainingSeconds > 60;
  const isCriticalTime = remainingSeconds <= 60;

  const handleSelectOption = (questionId: string, originalId: 'A' | 'B' | 'C' | 'D') => {
    setAnswers((prev) => ({ ...prev, [questionId]: originalId }));
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Focused Exam Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">
              {participant.fullName}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {participant.targetGroup} ·{' '}
              {participant.targetGroup === 'CBQL/GV/NV'
                ? formatUnitLabel(participant.unit)
                : `Lớp ${participant.unit}`}
            </p>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            {/* Timer */}
            <div
              data-testid="exam-timer"
              aria-live="off"
              className={`flex items-center gap-1.5 font-mono text-sm sm:text-base font-bold tabular-nums px-3 py-1.5 rounded-lg border ${
                isCriticalTime
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : isLowTime
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <Clock aria-hidden="true" className="w-4 h-4 shrink-0" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>

            {/* Violation Counter */}
            <div
              data-testid="violation-counter"
              className={`flex items-center gap-1.5 text-xs sm:text-sm font-semibold tabular-nums px-3 py-1.5 rounded-lg border ${
                violations.length >= 7
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : violations.length > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <ShieldAlert aria-hidden="true" className="w-4 h-4 shrink-0" />
              <span>
                Vi phạm: {violations.length}/{MAX_VIOLATIONS}
              </span>
            </div>

            {!isFullscreen && (
              <button
                type="button"
                onClick={requestFullscreenMode}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 aria-hidden="true" className="w-3.5 h-3.5" />
                <span>Toàn màn hình</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowSubmitModal(true)}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send aria-hidden="true" className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Đang nộp...' : 'Nộp bài'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Active Violation Alert Bar */}
      {activeWarning && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-200 px-4 py-3"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-medium text-amber-900">
              <AlertTriangle aria-hidden="true" className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{activeWarning}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!isFullscreen && (
                <button
                  type="button"
                  onClick={() => {
                    requestFullscreenMode();
                    setActiveWarning(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md cursor-pointer whitespace-nowrap"
                >
                  Mở lại toàn màn hình
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveWarning(null)}
                className="px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 rounded-md cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Split Stage */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Question Stage (8 cols) */}
          <section
            aria-label="Nội dung câu hỏi"
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
          >
            {currentQuestion && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-4">
                  <span className="font-semibold text-blue-700 tabular-nums">
                    Câu {currentIndex + 1} / {questions.length}
                  </span>
                  <span>{currentQuestion.topic}</span>
                </div>

                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 leading-relaxed mb-6">
                  {currentQuestion.prompt}
                </h2>

                <div role="radiogroup" aria-label={`Các phương án cho câu ${currentIndex + 1}`} className="space-y-3">
                  {currentQuestion.options.map((opt) => {
                    const isSelected = answers[currentQuestion.id] === opt.originalId;
                    return (
                      <button
                        key={opt.originalId}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectOption(currentQuestion.id, opt.originalId)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          isSelected
                            ? 'border-blue-700 ring-1 ring-blue-700 bg-blue-50 text-slate-900 font-medium'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                            isSelected
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {opt.displayLabel}
                        </span>
                        <span className="text-sm sm:text-base leading-relaxed">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Prev / Next Bar */}
                <div className="mt-8 pt-5 border-t border-slate-100 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronLeft aria-hidden="true" className="w-4 h-4" />
                    <span>Câu trước</span>
                  </button>

                  {currentIndex < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Câu tiếp theo</span>
                      <ChevronRight aria-hidden="true" className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setShowSubmitModal(true)}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send aria-hidden="true" className="w-4 h-4" />
                      <span>Hoàn tất & Nộp bài</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Right Question Palette & Proctoring Log (4 cols) */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">Danh sách câu hỏi</h3>
                <span className="text-xs font-medium text-slate-600 tabular-nums">
                  Đã trả lời: {answeredCount}/{questions.length}
                </span>
              </div>

              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-4">
                <div
                  className="h-full bg-blue-700 transition-all duration-200"
                  style={{ width: `${(answeredCount / Math.max(1, questions.length)) * 100}%` }}
                />
              </div>

              <div className="grid grid-cols-5 gap-2">
                {questions.map((q, idx) => {
                  const isAnswered = Boolean(answers[q.id]);
                  const isCurrent = idx === currentIndex;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      aria-label={`Chuyển đến câu ${idx + 1}${isAnswered ? ' (đã trả lời)' : ' (chưa trả lời)'}`}
                      className={`h-10 rounded-lg text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-blue-700 text-white ring-2 ring-blue-300'
                          : isAnswered
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5 text-emerald-600" />
                  Đã chọn ({answeredCount})
                </span>
                <span>Chưa chọn ({unansweredCount})</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Giám sát phiên làm bài</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Hệ thống ghi nhận các hành vi chuyển tab, rời cửa sổ, thoát toàn màn hình hoặc thu
                nhỏ trình duyệt. Tối đa {MAX_VIOLATIONS} lần vi phạm.
              </p>

              {violations.length > 0 ? (
                <ul className="space-y-1.5 max-h-36 overflow-y-auto text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  {violations.map((v) => (
                    <li key={`${v.count}-${v.timestamp}`} className="tabular-nums">
                      Lần {v.count} ({v.timestamp}): {v.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-emerald-700 font-medium">
                  Trạng thái bình thường · Chưa ghi nhận vi phạm nào.
                </p>
              )}

              <button
                type="button"
                onClick={onCancelExam}
                className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-800 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Thoát phiên khảo sát (không lưu kết quả)
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* Confirm Submission Modal */}
      {showSubmitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 id="submit-modal-title" className="text-lg font-semibold text-slate-900">
              Xác nhận nộp bài khảo sát
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Bạn đã trả lời{' '}
              <strong className="text-slate-900 tabular-nums">
                {answeredCount}/{questions.length}
              </strong>{' '}
              câu hỏi.
              {unansweredCount > 0
                ? ` Hiện vẫn còn ${unansweredCount} câu chưa chọn đáp án. Bạn có chắc chắn muốn nộp bài ngay không?`
                : ' Tất cả câu hỏi đã được hoàn thành. Sau khi nộp, bạn có thể xem lại đáp án và giải thích chi tiết.'}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Quay lại làm tiếp
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => triggerSubmit('manual')}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {isSubmitting ? 'Đang chấm điểm...' : 'Xác nhận nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
