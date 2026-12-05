import './style.css';
import {
  EXAM_DURATION_MS,
  EXAM_LAWS_COUNT,
  EXAM_PASS_THRESHOLD,
  EXAM_SIGNS_COUNT,
  EXAM_TOTAL_QUESTIONS,
  buildExam,
  getPoolCounts,
  getProgressSummary,
  scoreAndRecordExam,
} from './engine/examBuilder.js';

const ACTIVE_SESSION_KEY = 'fl_class_e_active_session_v1';
const OPTION_LETTERS = ['A', 'B', 'C'];

const app = document.getElementById('app');

let state = {
  view: 'lobby', // 'lobby' | 'exam' | 'results'
  questions: [],
  answers: [],
  flagged: [],
  guessed: [],
  currentIndex: 0,
  startedAt: 0,
  endTime: 0,
  mapOpen: false,
  confirmSubmitOpen: false,
  results: null,
  reviewFilter: 'all', // 'all' | 'missed' | 'flagged' | 'guessed'
};

let timerInterval = null;

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatCountdown(ms) {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function saveActiveSession() {
  if (state.view !== 'exam') return;
  try {
    localStorage.setItem(
      ACTIVE_SESSION_KEY,
      JSON.stringify({
        questions: state.questions,
        answers: state.answers,
        flagged: state.flagged,
        guessed: state.guessed,
        currentIndex: state.currentIndex,
        startedAt: state.startedAt,
        endTime: state.endTime,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function clearActiveSession() {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

function loadActiveSession() {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.questions) ||
      parsed.questions.length !== EXAM_TOTAL_QUESTIONS
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function stopTimer() {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function startTimer() {
  stopTimer();
  timerInterval = setInterval(() => {
    if (state.view !== 'exam') {
      stopTimer();
      return;
    }
    const remaining = state.endTime - Date.now();
    const el = document.getElementById('exam-timer');
    if (el) {
      el.textContent = formatCountdown(remaining);
    }
    if (remaining <= 0) {
      stopTimer();
      finishExam();
    }
  }, 500);
}

function startNewExam() {
  const questions = buildExam();
  const now = Date.now();
  state = {
    view: 'exam',
    questions,
    answers: new Array(EXAM_TOTAL_QUESTIONS).fill(null),
    flagged: new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    guessed: new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    currentIndex: 0,
    startedAt: now,
    endTime: now + EXAM_DURATION_MS,
    mapOpen: false,
    confirmSubmitOpen: false,
    results: null,
    reviewFilter: 'all',
  };
  saveActiveSession();
  startTimer();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function resumeSavedExam() {
  const saved = loadActiveSession();
  if (!saved) {
    startNewExam();
    return;
  }
  state = {
    view: 'exam',
    questions: saved.questions,
    answers: saved.answers,
    flagged: saved.flagged,
    guessed: Array.isArray(saved.guessed) && saved.guessed.length === EXAM_TOTAL_QUESTIONS
      ? saved.guessed
      : new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    currentIndex: Math.min(EXAM_TOTAL_QUESTIONS - 1, Math.max(0, saved.currentIndex || 0)),
    startedAt: saved.startedAt,
    endTime: saved.endTime,
    mapOpen: false,
    confirmSubmitOpen: false,
    results: null,
    reviewFilter: 'all',
  };
  if (state.endTime <= Date.now()) {
    finishExam();
    return;
  }
  startTimer();
  render();
}

function finishExam() {
  stopTimer();
  const elapsedMs = Math.min(EXAM_DURATION_MS, Math.max(0, Date.now() - state.startedAt));
  const results = scoreAndRecordExam(state.questions, state.answers, elapsedMs, state.guessed);
  clearActiveSession();
  state.view = 'results';
  state.results = results;
  state.mapOpen = false;
  state.confirmSubmitOpen = false;
  state.reviewFilter = 'all';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function getAnsweredCount() {
  return state.answers.filter((a) => a !== null).length;
}

function renderLobby() {
  const pool = getPoolCounts();
  const summary = getProgressSummary();
  const savedSession = loadActiveSession();

  app.innerHTML = `
    <header class="bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-widest text-sky-300">FLHSMV Official Format</p>
          <h1 class="text-lg font-bold tracking-tight">Florida Class E Knowledge Exam</h1>
        </div>
        <span class="text-xs font-semibold px-2.5 py-1 rounded bg-white/10 text-slate-100">50 Questions</span>
      </div>
    </header>

    <main class="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h2 class="text-base font-bold text-slate-900 mb-3">Official Exam Parameters</h2>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Exam Length</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${EXAM_TOTAL_QUESTIONS} Questions</dd>
            <p class="text-xs text-slate-500 mt-0.5">${EXAM_LAWS_COUNT} Road Rules · ${EXAM_SIGNS_COUNT} Road Signs</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Time Limit</dt>
            <dd class="font-bold text-slate-900 mt-0.5">60 Minutes</dd>
            <p class="text-xs text-slate-500 mt-0.5">Auto-submits at 00:00</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Passing Score</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${EXAM_PASS_THRESHOLD} / ${EXAM_TOTAL_QUESTIONS} (80%)</dd>
            <p class="text-xs text-slate-500 mt-0.5">Results after submission only</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Verified Pool</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${pool.total} Questions</dd>
            <p class="text-xs text-slate-500 mt-0.5">${pool.laws} Laws · ${pool.signs} Signs</p>
          </div>
        </dl>

        <div class="mt-4 pt-4 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
          <p><strong>Exam conditions:</strong> No hints, no instant right/wrong feedback, and no running score during the test. Full explanations and official FLHSMV links unlock after you submit.</p>
          <p><strong>Adaptive selection:</strong> Prioritizes unseen questions first, then resurfaces previously missed items until answered correctly in two separate exams.</p>
        </div>
      </section>

      ${
        summary.attemptCount > 0 || summary.seenCount > 0
          ? `
        <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-4">
          <div class="flex items-center justify-between text-xs text-slate-600">
            <span>Pool Covered: <strong class="text-slate-900">${summary.seenCount} / ${summary.totalPool}</strong></span>
            <span>Completed Exams: <strong class="text-slate-900">${summary.attemptCount}</strong> (${summary.passedCount} passed)</span>
          </div>
          ${
            summary.lastAttempt
              ? `<p class="text-xs text-slate-500 mt-2">Last attempt: <strong class="text-slate-800">${summary.lastAttempt.totalCorrect}/${summary.lastAttempt.totalQuestions} (${summary.lastAttempt.percentage}%) — ${summary.lastAttempt.passed ? 'PASS' : 'FAIL'}</strong></p>`
              : ''
          }
        </section>
      `
          : ''
      }

      <div class="flex flex-col gap-3 mt-1">
        ${
          savedSession
            ? `
          <button
            id="btn-resume-exam"
            type="button"
            class="w-full py-3.5 px-5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] active:bg-[#0a1d2f] text-white font-semibold text-base shadow-xs cursor-pointer transition-colors"
          >
            Resume Exam in Progress (${savedSession.answers.filter((a) => a !== null).length}/50 Answered)
          </button>
          <button
            id="btn-start-exam"
            type="button"
            class="w-full py-3 px-5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-semibold text-sm border border-slate-300 cursor-pointer transition-colors"
          >
            Discard Saved & Start Fresh 50-Question Exam
          </button>
        `
            : `
          <button
            id="btn-start-exam"
            type="button"
            class="w-full py-4 px-5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] active:bg-[#0a1d2f] text-white font-semibold text-base shadow-xs cursor-pointer transition-colors"
          >
            Start 50-Question Exam
          </button>
        `
        }
      </div>
    </main>
  `;

  document.getElementById('btn-start-exam')?.addEventListener('click', startNewExam);
  document.getElementById('btn-resume-exam')?.addEventListener('click', resumeSavedExam);
}

function renderExam() {
  const q = state.questions[state.currentIndex];
  const selected = state.answers[state.currentIndex];
  const isFlagged = state.flagged[state.currentIndex];
  const isGuessed = state.guessed[state.currentIndex];
  const answeredCount = getAnsweredCount();
  const remainingMs = state.endTime - Date.now();

  app.innerHTML = `
    <header class="sticky top-0 z-20 bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm font-bold leading-tight">Question ${state.currentIndex + 1} of ${EXAM_TOTAL_QUESTIONS}</div>
          <div class="text-xs text-slate-300 mt-0.5 tabular-nums">Answered: ${answeredCount} / ${EXAM_TOTAL_QUESTIONS}</div>
        </div>

        <div class="flex items-center gap-2">
          <div
            id="exam-timer"
            aria-label="Time remaining"
            class="px-3 py-1.5 rounded-lg bg-slate-900/70 border border-white/15 font-mono text-sm font-bold tracking-wider tabular-nums"
          >
            ${formatCountdown(remainingMs)}
          </div>
          <button
            id="btn-toggle-map"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer transition-colors"
            aria-expanded="${state.mapOpen ? 'true' : 'false'}"
          >
            Map
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-5 flex flex-col gap-4">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-slate-500 uppercase tracking-wide">${escapeHtml(q.group === 'signs' ? 'Road Signs & Controls' : 'Road Rules & Traffic Laws')}</span>
        <button
          id="btn-flag"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
            isFlagged
              ? 'bg-amber-50 border-amber-400 text-amber-900'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
          }"
        >
          <span>${isFlagged ? '★ Flagged for Review' : '☆ Flag for Review'}</span>
        </button>
      </div>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        ${
          q.signId
            ? `
          <div class="mb-5 flex justify-center bg-slate-50 rounded-lg border border-slate-200/80 p-4">
            <img
              src="./signs/${encodeURIComponent(q.signId)}.svg"
              alt="Road sign illustration"
              class="w-36 h-36 sm:w-44 sm:h-44 object-contain"
              draggable="false"
            />
          </div>
        `
            : ''
        }

        <h2 class="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
          ${escapeHtml(q.question)}
        </h2>

        <div class="mt-5 flex flex-col gap-3" role="radiogroup" aria-label="Answer choices">
          ${q.options
            .map((opt, idx) => {
              const isSelected = selected === idx;
              return `
                <button
                  type="button"
                  data-option-index="${idx}"
                  role="radio"
                  aria-checked="${isSelected ? 'true' : 'false'}"
                  class="option-btn w-full text-left p-4 rounded-xl border-2 flex items-start gap-3.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#0f2942] bg-sky-50/70 text-slate-900'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                  }"
                >
                  <span
                    class="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${
                      isSelected
                        ? 'bg-[#0f2942] border-[#0f2942] text-white'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }"
                  >
                    ${OPTION_LETTERS[idx]}
                  </span>
                  <span class="text-sm sm:text-base leading-snug pt-0.5">${escapeHtml(opt)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              id="chk-guessed"
              type="checkbox"
              ${isGuessed ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-300 text-[#0f2942] focus:ring-[#0f2942] cursor-pointer"
            />
            <span>Guessed / Not sure</span>
          </label>
        </div>
      </section>
    </main>

    <footer class="sticky bottom-0 z-20 bg-white border-t border-slate-200">
      <div class="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
        <button
          id="btn-prev"
          type="button"
          ${state.currentIndex === 0 ? 'disabled' : ''}
          class="px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          Previous
        </button>

        <button
          id="btn-submit-trigger"
          type="button"
          class="px-4 py-3 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 font-semibold text-sm cursor-pointer transition-colors"
        >
          Submit Exam
        </button>

        <button
          id="btn-next"
          type="button"
          ${state.currentIndex === EXAM_TOTAL_QUESTIONS - 1 ? 'disabled' : ''}
          class="px-5 py-3 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          Next
        </button>
      </div>
    </footer>

    ${state.mapOpen ? renderQuestionMapModal() : ''}
    ${state.confirmSubmitOpen ? renderConfirmSubmitModal(answeredCount) : ''}
  `;

  document.querySelectorAll('.option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-option-index'));
      state.answers[state.currentIndex] = idx;
      saveActiveSession();
      renderExam();
    });
  });

  document.getElementById('btn-flag')?.addEventListener('click', () => {
    state.flagged[state.currentIndex] = !state.flagged[state.currentIndex];
    saveActiveSession();
    renderExam();
  });

  document.getElementById('chk-guessed')?.addEventListener('change', (e) => {
    state.guessed[state.currentIndex] = Boolean(e.target.checked);
    saveActiveSession();
  });

  document.getElementById('btn-prev')?.addEventListener('click', () => {
    if (state.currentIndex > 0) {
      state.currentIndex--;
      saveActiveSession();
      renderExam();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  });

  document.getElementById('btn-next')?.addEventListener('click', () => {
    if (state.currentIndex < EXAM_TOTAL_QUESTIONS - 1) {
      state.currentIndex++;
      saveActiveSession();
      renderExam();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  });

  document.getElementById('btn-toggle-map')?.addEventListener('click', () => {
    state.mapOpen = !state.mapOpen;
    state.confirmSubmitOpen = false;
    renderExam();
  });

  document.getElementById('btn-submit-trigger')?.addEventListener('click', () => {
    state.confirmSubmitOpen = true;
    state.mapOpen = false;
    renderExam();
  });

  if (state.mapOpen) {
    document.getElementById('btn-close-map')?.addEventListener('click', () => {
      state.mapOpen = false;
      renderExam();
    });
    document.getElementById('map-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'map-backdrop') {
        state.mapOpen = false;
        renderExam();
      }
    });
    document.querySelectorAll('.map-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        state.currentIndex = Number(cell.getAttribute('data-q-index'));
        state.mapOpen = false;
        saveActiveSession();
        renderExam();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    });
  }

  if (state.confirmSubmitOpen) {
    document.getElementById('btn-cancel-submit')?.addEventListener('click', () => {
      state.confirmSubmitOpen = false;
      renderExam();
    });
    document.getElementById('btn-confirm-submit')?.addEventListener('click', () => {
      finishExam();
    });
  }
}

function renderQuestionMapModal() {
  const flaggedCount = state.flagged.filter(Boolean).length;
  const answeredCount = getAnsweredCount();

  return `
    <div id="map-backdrop" class="fixed inset-0 z-30 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[85dvh] flex flex-col">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-slate-900">Question Map (1–50)</h3>
            <p class="text-xs text-slate-500 mt-0.5">Answered: ${answeredCount} · Unanswered: ${EXAM_TOTAL_QUESTIONS - answeredCount} · Flagged: ${flaggedCount}</p>
          </div>
          <button id="btn-close-map" type="button" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
            Close
          </button>
        </div>

        <div class="p-4 overflow-y-auto">
          <div class="grid grid-cols-5 sm:grid-cols-10 gap-2">
            ${state.questions
              .map((_, i) => {
                const isCurrent = i === state.currentIndex;
                const isAnswered = state.answers[i] !== null;
                const isFlagged = state.flagged[i];

                let cls = 'bg-slate-100 text-slate-700 border-slate-200';
                if (isAnswered) cls = 'bg-slate-700 text-white border-slate-700';
                if (isCurrent) cls = 'bg-[#0f2942] text-white border-[#0f2942] ring-2 ring-sky-400';

                return `
                  <button
                    type="button"
                    data-q-index="${i}"
                    class="map-cell relative h-10 rounded-lg border text-xs font-bold tabular-nums cursor-pointer transition-colors ${cls}"
                  >
                    ${i + 1}
                    ${
                      isFlagged
                        ? '<span class="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-400 border border-white" aria-label="Flagged"></span>'
                        : ''
                    }
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="mt-4 pt-3 border-t border-slate-200 flex flex-wrap gap-4 text-xs text-slate-600">
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-slate-700 inline-block"></span> Answered</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-slate-100 border border-slate-300 inline-block"></span> Unanswered</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-400 inline-block"></span> Flagged</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderConfirmSubmitModal(answeredCount) {
  const unanswered = EXAM_TOTAL_QUESTIONS - answeredCount;
  return `
    <div class="fixed inset-0 z-30 bg-slate-900/50 flex items-center justify-center p-4">
      <div class="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 p-5">
        <h3 class="text-base font-bold text-slate-900">Submit Exam for Grading?</h3>
        <p class="text-sm text-slate-600 mt-2">
          You have answered <strong>${answeredCount} of ${EXAM_TOTAL_QUESTIONS}</strong> questions.
          ${
            unanswered > 0
              ? `<span class="block mt-1.5 text-amber-800 font-medium">${unanswered} unanswered question${unanswered === 1 ? '' : 's'} will be marked incorrect.</span>`
              : 'All 50 questions have been answered.'
          }
        </p>
        <div class="mt-5 flex items-center justify-end gap-2.5">
          <button
            id="btn-cancel-submit"
            type="button"
            class="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-sm font-semibold cursor-pointer"
          >
            Return to Exam
          </button>
          <button
            id="btn-confirm-submit"
            type="button"
            class="px-4 py-2.5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-sm font-semibold cursor-pointer"
          >
            Submit & View Results
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderResults() {
  const r = state.results;
  const missedCount = r.totalQuestions - r.totalCorrect;
  const flaggedCount = state.flagged.filter(Boolean).length;
  const guessedCount = state.guessed.filter(Boolean).length;

  const reviewItems = state.questions
    .map((q, index) => ({
      q,
      index,
      userAnswer: state.answers[index],
      isCorrect: state.answers[index] === q.correctIndex,
      isFlagged: state.flagged[index],
      isGuessed: state.guessed[index],
    }))
    .filter((item) => {
      if (state.reviewFilter === 'missed') return !item.isCorrect;
      if (state.reviewFilter === 'flagged') return item.isFlagged;
      if (state.reviewFilter === 'guessed') return item.isGuessed;
      return true;
    });

  app.innerHTML = `
    <header class="bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-widest text-sky-300">Official Exam Result</p>
          <h1 class="text-lg font-bold tracking-tight">Post-Exam Review</h1>
        </div>
        <button
          id="btn-back-lobby"
          type="button"
          class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
        >
          Lobby
        </button>
      </div>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
      <section class="rounded-xl border-2 p-5 ${
        r.passed
          ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
          : 'bg-rose-50 border-rose-500 text-rose-950'
      }">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span class="inline-block px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
              r.passed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
            }">
              ${r.passed ? 'PASSED' : 'DID NOT PASS'}
            </span>
            <h2 class="text-2xl font-extrabold mt-2 tabular-nums">
              ${r.totalCorrect} / ${r.totalQuestions} (${r.percentage}%)
            </h2>
            <p class="text-xs mt-1 opacity-85">
              Passing threshold: ${EXAM_PASS_THRESHOLD}/${EXAM_TOTAL_QUESTIONS} (80%) · Time used: ${formatDuration(r.elapsedMs)}
            </p>
            <p class="text-xs mt-1 font-medium opacity-90">
              Lucky Guesses Queued for Brush-Up: <strong class="tabular-nums">${r.luckyGuessesCount}</strong>
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div class="bg-white/80 rounded-lg px-3 py-2 border border-black/10">
              <div class="text-slate-600">Road Rules</div>
              <div class="font-bold text-slate-900 text-sm tabular-nums">${r.lawsCorrect} / ${r.lawsTotal}</div>
            </div>
            <div class="bg-white/80 rounded-lg px-3 py-2 border border-black/10">
              <div class="text-slate-600">Road Signs</div>
              <div class="font-bold text-slate-900 text-sm tabular-nums">${r.signsCorrect} / ${r.signsTotal}</div>
            </div>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h3 class="text-sm font-bold text-slate-900 mb-3">Category Breakdown</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${r.categories
            .map((cat) => {
              const pct = Math.round((cat.correct / cat.total) * 100);
              return `
                <div class="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 border border-slate-200/80 text-xs">
                  <span class="font-medium text-slate-700 truncate pr-2">${escapeHtml(cat.category)}</span>
                  <span class="font-bold tabular-nums shrink-0 ${pct >= 80 ? 'text-emerald-700' : 'text-rose-700'}">
                    ${cat.correct}/${cat.total} (${pct}%)
                  </span>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex rounded-xl bg-slate-200/80 p-1 text-xs font-semibold">
          <button
            type="button"
            data-filter="all"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            All (${r.totalQuestions})
          </button>
          <button
            type="button"
            data-filter="missed"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'missed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Missed (${missedCount})
          </button>
          <button
            type="button"
            data-filter="flagged"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'flagged' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Flagged (${flaggedCount})
          </button>
          <button
            type="button"
            data-filter="guessed"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'guessed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Guessed (${guessedCount})
          </button>
        </div>

        <button
          id="btn-new-exam"
          type="button"
          class="px-4 py-2 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-xs font-semibold cursor-pointer"
        >
          Start New 50-Question Exam
        </button>
      </div>

      <section class="flex flex-col gap-4">
        ${
          reviewItems.length === 0
            ? `<div class="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">No questions match this filter.</div>`
            : reviewItems
                .map(({ q, index, userAnswer, isCorrect, isFlagged, isGuessed }) => {
                  return `
                    <article class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
                      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div class="flex items-center gap-2 text-xs">
                          <span class="font-bold text-slate-900">Q${index + 1}</span>
                          <span class="text-slate-500">${escapeHtml(q.category)}</span>
                          ${isFlagged ? '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">Flagged</span>' : ''}
                          ${isGuessed ? '<span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold">Guessed</span>' : ''}
                        </div>
                        <span class="px-2.5 py-0.5 rounded text-xs font-bold ${
                          isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }">
                          ${isCorrect ? 'Correct' : userAnswer === null ? 'Unanswered' : 'Incorrect'}
                        </span>
                      </div>

                      ${
                        q.signId
                          ? `
                        <div class="mb-3 flex justify-center bg-slate-50 rounded-lg border border-slate-200/80 p-3">
                          <img src="./signs/${encodeURIComponent(q.signId)}.svg" alt="Road sign" class="w-24 h-24 object-contain" />
                        </div>
                      `
                          : ''
                      }

                      <p class="text-sm sm:text-base font-semibold text-slate-900 leading-snug mb-3">
                        ${escapeHtml(q.question)}
                      </p>

                      <div class="flex flex-col gap-2 text-sm">
                        ${q.options
                          .map((opt, optIdx) => {
                            const isRightOpt = optIdx === q.correctIndex;
                            const isUserOpt = optIdx === userAnswer;

                            let optClass = 'bg-slate-50 border-slate-200 text-slate-700';
                            let badge = '';
                            if (isRightOpt) {
                              optClass = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-medium';
                              badge = '<span class="ml-auto text-xs font-bold text-emerald-700 shrink-0">Correct</span>';
                            } else if (isUserOpt && !isRightOpt) {
                              optClass = 'bg-rose-50 border-rose-400 text-rose-950 font-medium';
                              badge = '<span class="ml-auto text-xs font-bold text-rose-700 shrink-0">Your Answer</span>';
                            }

                            return `
                              <div class="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border ${optClass}">
                                <span class="font-bold shrink-0">${OPTION_LETTERS[optIdx]}.</span>
                                <span>${escapeHtml(opt)}</span>
                                ${badge}
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      <div class="mt-3.5 pt-3.5 border-t border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed">
                        <p>${escapeHtml(q.explanation)}</p>
                        <a
                          href="${escapeHtml(q.sourceUrl)}"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="inline-block mt-2 text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                        >
                          Official FLHSMV / Florida Statutes Reference ↗
                        </a>
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              id="chk-guessed"
              type="checkbox"
              ${isGuessed ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-300 text-[#0f2942] focus:ring-[#0f2942] cursor-pointer"
            />
            <span>Guessed / Not sure</span>
          </label>
        </div>
      </section>
    </main>
  `;

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewFilter = btn.getAttribute('data-filter');
      renderResults();
    });
  });

  document.getElementById('btn-new-exam')?.addEventListener('click', startNewExam);
  document.getElementById('btn-back-lobby')?.addEventListener('click', () => {
    state.view = 'lobby';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
}

function render() {
  if (state.view === 'lobby') {
    renderLobby();
  } else if (state.view === 'exam') {
    renderExam();
  } else {
    renderResults();
  }
}

// Keyboard shortcuts during exam: 1-3 or A-C to pick option, ArrowLeft/ArrowRight to navigate, F to flag
window.addEventListener('keydown', (e) => {
  if (state.view !== 'exam' || state.mapOpen || state.confirmSubmitOpen) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key.toLowerCase();
  if (key === '1' || key === 'a') {
    state.answers[state.currentIndex] = 0;
    saveActiveSession();
    renderExam();
  } else if (key === '2' || key === 'b') {
    state.answers[state.currentIndex] = 1;
    saveActiveSession();
    renderExam();
  } else if (key === '3' || key === 'c') {
    state.answers[state.currentIndex] = 2;
    saveActiveSession();
    renderExam();
  } else if (key === 'arrowleft' && state.currentIndex > 0) {
    state.currentIndex--;
    saveActiveSession();
    renderExam();
  } else if (key === 'arrowright' && state.currentIndex < EXAM_TOTAL_QUESTIONS - 1) {
    state.currentIndex++;
    saveActiveSession();
    renderExam();
  } else if (key === 'f') {
    state.flagged[state.currentIndex] = !state.flagged[state.currentIndex];
    saveActiveSession();
    renderExam();
  }
});

// Register offline Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is non-fatal in unsupported contexts
    });
  });
}

render();
