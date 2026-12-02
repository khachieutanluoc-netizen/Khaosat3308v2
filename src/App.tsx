import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { TopBar, type ActiveTab } from './components/TopBar';
import { SurveyEntryView } from './components/SurveyEntryView';
import { ExamWorkspace } from './components/ExamWorkspace';
import { ResultReviewView } from './components/ResultReviewView';
import { DashboardView } from './components/DashboardView';
import { GoogleSheetsPanel } from './components/GoogleSheetsPanel';
import { generateShuffledExam } from './utils/quizEngine';
import { getAccessToken, googleSignIn, initAuth, logout } from './services/googleAuth';
import type {
  DashboardAnalytics,
  ExamSubmissionResult,
  PublicParticipantSummary,
  SheetConfig,
  ShuffledQuestion,
} from './types/survey';

type AppMode = 'browse' | 'exam' | 'result';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('survey');
  const [mode, setMode] = useState<AppMode>('browse');
  const [showAdminSheets, setShowAdminSheets] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('admin') === '1';
  });

  const [participants, setParticipants] = useState<PublicParticipantSummary[]>([]);
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig>({
    spreadsheetUrl: '',
    spreadsheetId: '',
    sheetName: '',
    appsScriptUrl: '',
    lastSyncedAt: null,
    sourceLabel: 'Google Sheet "Khảo sát" (Tab HocSinh)',
  });

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Active Survey State
  const [selectedParticipantId, setSelectedParticipantId] = useState('');
  const [activeParticipant, setActiveParticipant] = useState<PublicParticipantSummary | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<ShuffledQuestion[]>([]);
  const [isSubmittingExam, setIsSubmittingExam] = useState(false);
  const [latestResult, setLatestResult] = useState<ExamSubmissionResult | null>(null);
  const [lastSyncedAppsScript, setLastSyncedAppsScript] = useState(false);

  // Google Auth State (only used inside private ?admin=1 panel; strictly in-memory token)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const modeRef = useRef<AppMode>(mode);
  modeRef.current = mode;
  const pendingRealtimeRefreshRef = useRef(false);

  const loadBootstrap = useCallback(async (isSilent = false) => {
    if (!isSilent) {
      setIsLoading(true);
      setLoadError(null);
    }

    try {
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error('Không thể tải dữ liệu từ máy chủ.');
      const data = await res.json();
      setParticipants(data.participants || []);
      setAnalytics(data.analytics || null);
      if (data.sheetConfig) setSheetConfig(data.sheetConfig);
    } catch (err) {
      if (!isSilent) {
        setLoadError(err instanceof Error ? err.message : 'Lỗi kết nối máy chủ.');
      }
    } finally {
      if (!isSilent) setIsLoading(false);
    }
  }, []);

  // Initial automatic load from Drive-synced server
  useEffect(() => {
    loadBootstrap(false);
  }, [loadBootstrap]);

  // Real-time automatic sync via Server-Sent Events + visibility + fallback poll (zero user clicks)
  useEffect(() => {
    let eventSource: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      eventSource = new EventSource('/api/events');
      eventSource.addEventListener('sync', () => {
        if (modeRef.current === 'exam') {
          pendingRealtimeRefreshRef.current = true;
          return;
        }
        loadBootstrap(true);
      });
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && modeRef.current !== 'exam') {
        loadBootstrap(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const fallbackInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && modeRef.current !== 'exam') {
        loadBootstrap(true);
      }
    }, 30_000);

    return () => {
      eventSource?.close();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(fallbackInterval);
    };
  }, [loadBootstrap]);

  // Flush any queued real-time update immediately when exiting exam mode
  useEffect(() => {
    if (mode !== 'exam' && pendingRealtimeRefreshRef.current) {
      pendingRealtimeRefreshRef.current = false;
      loadBootstrap(true);
    }
  }, [mode, loadBootstrap]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(getAccessToken());
      }
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setAccessToken(res.accessToken);
    } catch (err) {
      console.error('Google Sign-In failed:', err);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setGoogleUser(null);
    setAccessToken(null);
  };

  const startNewExamFor = (participant: PublicParticipantSummary) => {
    // Request fullscreen synchronously inside user click gesture
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
    const shuffled = generateShuffledExam(participant.targetGroup);
    setActiveParticipant(participant);
    setActiveQuestions(shuffled);
    setLatestResult(null);
    setLastSyncedAppsScript(false);
    setMode('exam');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleSubmitExam = async (payload: {
    answers: Record<string, 'A' | 'B' | 'C' | 'D'>;
    durationSeconds: number;
    violationCount: number;
    autoSubmittedReason: 'manual' | 'timeout' | 'violations';
  }) => {
    if (!activeParticipant) return;
    setIsSubmittingExam(true);
    try {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          participantId: activeParticipant.id,
          questions: activeQuestions,
          answers: payload.answers,
          durationSeconds: payload.durationSeconds,
          violationCount: payload.violationCount,
          autoSubmittedReason: payload.autoSubmittedReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể chấm và lưu kết quả khảo sát.');
      }

      setLatestResult(data.result);
      setLastSyncedAppsScript(Boolean(data.syncedToAppsScript));
      if (data.analytics) setAnalytics(data.analytics);
      if (data.participantSummary) {
        const updated: PublicParticipantSummary = data.participantSummary;
        setActiveParticipant(updated);
        setParticipants((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      }
      setMode('result');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Submission error:', err);
      setLoadError(err instanceof Error ? err.message : 'Lỗi nộp bài.');
    } finally {
      setIsSubmittingExam(false);
    }
  };

  const handleCancelExam = () => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setMode('browse');
    setActiveTab('survey');
  };

  // Fullscreen distraction-free Exam mode
  if (mode === 'exam' && activeParticipant) {
    return (
      <ExamWorkspace
        participant={activeParticipant}
        questions={activeQuestions}
        isSubmitting={isSubmittingExam}
        onSubmitExam={handleSubmitExam}
        onCancelExam={handleCancelExam}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setShowAdminSheets(false);
          setActiveTab(tab);
          if (tab !== 'survey') {
            setMode('browse');
          } else if (mode === 'result' && !latestResult) {
            setMode('browse');
          }
        }}
        primaryLabel={activeTab === 'survey' ? 'Xem tiến độ' : 'Làm khảo sát'}
        onPrimaryAction={() => {
          setShowAdminSheets(false);
          if (activeTab === 'survey') {
            setActiveTab('dashboard');
            setMode('browse');
          } else {
            setActiveTab('survey');
            setMode('browse');
          }
        }}
      />

      {isLoading ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
            <div className="h-6 w-64 bg-slate-100 rounded animate-pulse" />
            <div className="h-4 w-96 max-w-full bg-slate-100 rounded animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
              <div className="h-64 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-64 bg-slate-100 rounded-lg animate-pulse" />
            </div>
          </div>
        </main>
      ) : loadError ? (
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-12">
          <div className="bg-white border border-red-200 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-red-800">Không thể tải dữ liệu khảo sát</h2>
            <p className="text-sm text-slate-600">{loadError}</p>
            <button
              type="button"
              onClick={() => loadBootstrap(false)}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Thử tải lại
            </button>
          </div>
        </main>
      ) : (
        <div className="flex-1">
          {showAdminSheets && analytics ? (
            <GoogleSheetsPanel
              sheetConfig={sheetConfig}
              analytics={analytics}
              googleUser={googleUser}
              accessToken={accessToken}
              isLoggingIn={isLoggingIn}
              onGoogleLogin={handleGoogleLogin}
              onGoogleLogout={handleGoogleLogout}
              onDataUpdated={({ participants: nextP, analytics: nextA, sheetConfig: nextC }) => {
                setParticipants(nextP);
                setAnalytics(nextA);
                setSheetConfig(nextC);
              }}
              onConfigUpdated={(nextC) => setSheetConfig(nextC)}
            />
          ) : (
            <>
              {activeTab === 'survey' && mode === 'result' && latestResult && (
                <ResultReviewView
                  result={latestResult}
                  syncedToAppsScript={lastSyncedAppsScript}
                  onRetakeExam={() => {
                    if (activeParticipant) startNewExamFor(activeParticipant);
                  }}
                  onGoToDashboard={() => {
                    setMode('browse');
                    setActiveTab('dashboard');
                  }}
                  onChangeParticipant={() => {
                    setSelectedParticipantId('');
                    setActiveParticipant(null);
                    setLatestResult(null);
                    setMode('browse');
                  }}
                />
              )}

              {activeTab === 'survey' && mode === 'browse' && (
                <SurveyEntryView
                  participants={participants}
                  sheetConfig={sheetConfig}
                  selectedParticipantId={selectedParticipantId}
                  onSelectParticipant={setSelectedParticipantId}
                  onStartExam={startNewExamFor}
                />
              )}

              {activeTab === 'dashboard' && analytics && (
                <DashboardView
                  analytics={analytics}
                  participants={participants}
                />
              )}
            </>
          )}
        </div>
      )}

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            Trường THPT Tân Lược · Sở GD&ĐT Vĩnh Long · Khảo sát An toàn Không gian mạng (QĐ 3308/QĐ-BGDĐT)
          </span>
          <span>Tổng đài Quốc gia Bảo vệ Trẻ em: 111 (24/7 miễn phí)</span>
        </div>
      </footer>
    </div>
  );
}
