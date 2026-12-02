import { getQuestionsByGroup, PASS_THRESHOLDS } from '../data/questionBank.ts';
import type {
  BankQuestion,
  ExamSubmissionResult,
  Participant,
  QuestionReviewItem,
  ShuffledOption,
  ShuffledQuestion,
  TargetGroup,
} from '../types/survey.ts';

const LABELS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Selects the appropriate question bank for the participant's target group,
 * shuffles question order AND shuffles the 4 options inside each question while
 * keeping exact mapping to originalId so grading & explanation remain 100% accurate.
 */
export function generateShuffledExam(
  targetGroup: TargetGroup,
  rng: () => number = Math.random
): ShuffledQuestion[] {
  const bank: BankQuestion[] = getQuestionsByGroup(targetGroup);
  const shuffledQuestions = shuffleArray(bank, rng);

  return shuffledQuestions.map((q) => {
    const shuffledOpts = shuffleArray(q.options, rng);
    const options: ShuffledOption[] = shuffledOpts.map((opt, idx) => ({
      displayLabel: LABELS[idx],
      originalId: opt.id,
      text: opt.text,
    }));

    return {
      id: q.id,
      bank: q.bank,
      originalNumber: q.number,
      topic: q.topic,
      prompt: q.prompt,
      options,
      correctOriginalId: q.correctOptionId,
      explanation: q.explanation,
    };
  });
}

export interface GradeExamInput {
  participant: Participant;
  questions: ShuffledQuestion[];
  answers: Record<string, 'A' | 'B' | 'C' | 'D'>; // questionId -> selected originalId
  durationSeconds: number;
  violationCount: number;
  autoSubmittedReason: 'manual' | 'timeout' | 'violations';
  submittedAt?: string;
}

export function gradeExamAndComputeUpdate(input: GradeExamInput): {
  result: ExamSubmissionResult;
  updatedParticipant: Participant;
} {
  const {
    participant,
    questions,
    answers,
    durationSeconds,
    violationCount,
    autoSubmittedReason,
    submittedAt = new Date().toISOString(),
  } = input;

  let correctCount = 0;
  const review: QuestionReviewItem[] = questions.map((q, index) => {
    const selectedOriginalId = answers[q.id] ?? null;
    const isCorrect = selectedOriginalId === q.correctOriginalId;
    if (isCorrect) correctCount++;

    return {
      questionId: q.id,
      orderIndex: index + 1,
      topic: q.topic,
      prompt: q.prompt,
      options: q.options,
      selectedOriginalId,
      correctOriginalId: q.correctOriginalId,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const totalQuestions = questions.length;
  const score10 = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 10).toFixed(2)) : 0;
  const percentage = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const passThreshold = PASS_THRESHOLDS[participant.targetGroup].minCorrect;
  const passed = correctCount >= passThreshold;

  // Unlimited attempts, ALWAYS retain the HIGHEST score ever achieved
  const previousBest = participant.bestScore;
  const isNewBest = previousBest === null || correctCount > previousBest;
  const bestScore = previousBest === null ? correctCount : Math.max(previousBest, correctCount);
  const bestScore10 = Number(((bestScore / totalQuestions) * 10).toFixed(2));
  const attempts = (participant.attempts ?? 0) + 1;

  const updatedParticipant: Participant = {
    ...participant,
    bestScore,
    bestScore10,
    attempts,
    lastSubmittedAt: submittedAt,
    lastPassed: bestScore >= passThreshold,
    lastViolationCount: violationCount,
  };

  const result: ExamSubmissionResult = {
    participantId: participant.id,
    participantName: participant.fullName,
    targetGroup: participant.targetGroup,
    unit: participant.unit,
    score: correctCount,
    totalQuestions,
    score10,
    percentage,
    passThreshold,
    passed,
    bestScore,
    bestScore10,
    isNewBest,
    attempts,
    durationSeconds,
    violationCount,
    autoSubmittedReason,
    submittedAt,
    review,
  };

  return { result, updatedParticipant };
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
