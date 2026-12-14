// Test column: MCQ practice + written Q&A graded from typing or photos.

import { api } from './api.js';
import { addActivity, classToLevel, getProfile, uid, updateActivity } from './store.js';
import {
  compressImage,
  escapeHtml as esc,
  rotateStatus,
  scrollPanelToTop,
  toast,
} from './ui.js';

const MCQ_LOADING = [
  'Choosing the right questions…',
  'Writing fair answer options…',
  'Checking the answer key…',
];

const QA_LOADING = [
  'Planning short-answer questions…',
  'Writing the marking scheme…',
  'Polishing the test…',
];

const GRADE_LOADING = [
  'Reading your handwriting…',
  'Checking your answers against the mark scheme…',
  'Adding up your marks…',
];

let setup = { type: 'mcq', count: 5 };
let quiz = null;
let activityId = '';
let generating = false;
let grading = false;
let photoBusy = false;
let elements = null;
let stopGradingRotation = null;
let draftTimer = null;

function scoreHeadline(percent) {
  if (percent >= 90) return 'Outstanding work.';
  if (percent >= 75) return 'Really strong work.';
  if (percent >= 60) return 'Good progress.';
  if (percent >= 40) return 'Solid start.';
  return 'Keep going — practice pays off.';
}

function quizPercent() {
  if (!quiz) return null;

  if (quiz.type === 'mcq') {
    if (!quiz.submitted || !quiz.score?.total) return null;
    return Math.round((quiz.score.correct / quiz.score.total) * 100);
  }

  const grades = quiz.grade?.questions;
  if (!quiz.submitted || !Array.isArray(grades) || !grades.length) return null;

  const totalMax = quiz.questions.reduce((sum, question) => sum + (question.marks || 0), 0);
  const totalScore = grades.reduce((sum, grade) => sum + (grade.score || 0), 0);
  return totalMax ? Math.round((totalScore / totalMax) * 100) : null;
}

function quizSnapshot() {
  if (!quiz) return null;
  return {
    type: quiz.type,
    title: quiz.title,
    instructions: quiz.instructions,
    questions: quiz.questions,
    meta: quiz.meta,
    answers: quiz.answers,
    submitted: quiz.submitted,
    score: quiz.score,
    grade: quiz.grade,
  };
}

function recordTest(status) {
  if (!quiz) return;
  if (!activityId) activityId = uid('test');

  const percent = quizPercent();
  const completed = status === 'completed' && Number.isFinite(percent);
  const entry = {
    id: activityId,
    type: 'test',
    title: quiz.title,
    subtitle: `${quiz.type === 'mcq' ? 'MCQ' : 'Written'} · ${quiz.meta.topic || 'Practice test'} · ${quiz.meta.difficulty || 'Medium'}`,
    preview: completed
      ? `Scored ${percent}% · ${quiz.questions.length} questions`
      : `${quiz.questions.length} questions · in progress`,
    status: completed ? 'completed' : 'in-progress',
    data: { quiz: quizSnapshot(), percent: completed ? percent : null },
  };

  if (entry.status === 'completed') updateActivity(activityId, entry);
  else addActivity(entry);
}

function saveDraft() {
  if (!quiz || quiz.submitted || quiz.grading || generating) return;
  recordTest('in-progress');
}

function saveDraftSoon() {
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(saveDraft, 700);
}

function heroHtml({ score, max, percent, message, stats = [] }) {
  return `
    <div class="result-hero">
      <div class="score-row">
        <span class="score-big">${score}</span>
        <span class="score-max">/ ${max}</span>
        <span class="score-percent">${percent}%</span>
      </div>
      <h4>${esc(scoreHeadline(percent))}</h4>
      <p>${esc(message)}</p>
      ${
        stats.length
          ? `<div class="result-stats">${stats.map((item) => `<span class="result-stat">${esc(item)}</span>`).join('')}</div>`
          : ''
      }
    </div>`;
}

function toolbarHtml() {
  const typeLabel = quiz.type === 'mcq' ? 'MCQ' : 'Q&A';
  return `
    <div class="result-toolbar">
      <button type="button" class="ghost-sm" data-action="new">← New test</button>
      <div class="toolbar-actions">
        <span class="quiz-badge ${quiz.type === 'qa' ? 'mint' : ''}">${typeLabel}</span>
        <span class="quiz-badge amber">${esc(quiz.meta.difficulty || 'Medium')}</span>
      </div>
    </div>`;
}

function headerHtml() {
  const typeLabel = quiz.type === 'mcq' ? 'Multiple choice' : 'Written answers';
  return `
    <div class="quiz-head">
      <div class="quiz-eyebrow">
        <span class="quiz-badge ${quiz.type === 'qa' ? 'mint' : ''}">${typeLabel}</span>
        <span>${quiz.questions.length} questions</span>
        <span>·</span>
        <span>${esc(quiz.meta.difficulty || 'Medium')}</span>
      </div>
      <h3>${esc(quiz.title)}</h3>
      <p>${esc(quiz.instructions)}</p>
    </div>`;
}

function reviewActionsHtml() {
  return `
    <div class="grade-actions">
      <button type="button" class="btn-secondary" data-action="retake">Try again</button>
      <button type="button" class="btn-secondary" data-action="new">New test</button>
    </div>`;
}

/* ---------------- MCQ ---------------- */

function mcqCardHtml(question, index) {
  const selected = quiz.answers[index];
  const review = quiz.submitted;

  const options = question.options
    .map((option, optionIndex) => {
      const classes = ['option-btn'];
      if (!review && selected === optionIndex) classes.push('selected');
      if (review && optionIndex === question.answerIndex) classes.push('is-correct');
      if (review && selected === optionIndex && selected !== question.answerIndex) {
        classes.push('is-wrong');
      }

      return `
        <button type="button" class="${classes.join(' ')}" data-q="${index}" data-option="${optionIndex}" ${review ? 'disabled' : ''}>
          <span class="option-letter">${'ABCD'[optionIndex] || optionIndex + 1}</span>
          <span>${esc(option)}</span>
        </button>`;
    })
    .join('');

  const correct = selected === question.answerIndex;
  const mark = review
    ? `<span class="q-marks ${correct ? 'ok' : 'bad'}">${correct ? 'Correct' : 'Review'}</span>`
    : '<span class="q-marks">MCQ</span>';

  const explanation =
    review && question.explanation
      ? `<div class="explain-box"><strong>Why</strong>${esc(question.explanation)}</div>`
      : '';

  return `
    <article class="quiz-card" id="question-${index}">
      <div class="quiz-card-head">
        <span class="q-index">Question ${index + 1}</span>
        ${mark}
      </div>
      <p class="q-text">${esc(question.question)}</p>
      <div class="options">${options}</div>
      ${explanation}
    </article>`;
}

function renderMcq() {
  const answered = quiz.answers.filter((value) => Number.isInteger(value)).length;
  const total = quiz.questions.length;
  const allAnswered = answered === total;

  let content = toolbarHtml() + headerHtml();

  if (!quiz.submitted) {
    content += `
      <div class="progress-row">
        <span class="progress-text" id="quizProgressText">${answered} of ${total} answered</span>
        <div class="progress-track"><div class="progress-fill" id="quizProgressFill" style="width:${(answered / total) * 100}%"></div></div>
      </div>`;
  }

  if (quiz.submitted) {
    const percent = Math.round((quiz.score.correct / total) * 100);
    content += heroHtml({
      score: quiz.score.correct,
      max: total,
      percent,
      message:
        quiz.score.correct === total
          ? 'A perfect score. Review the explanations to lock it in.'
          : 'Read the explanations below, then try the test again to close the gaps.',
      stats: [`${quiz.score.correct} correct`, `${total - quiz.score.correct} to review`],
    });
  }

  content += quiz.questions.map(mcqCardHtml).join('');

  if (!quiz.submitted) {
    content += `
      <div class="quiz-actions">
        <button type="button" class="btn-primary" id="quizSubmit" ${allAnswered ? '' : 'disabled'}>Submit answers</button>
        <p class="quiz-hint" id="quizActionHint">${allAnswered ? 'Ready — submit to see your score.' : `${total - answered} question${total - answered === 1 ? '' : 's'} left.`}</p>
      </div>`;
  } else {
    content += reviewActionsHtml();
  }

  elements.quiz.innerHTML = `<div class="quiz-shell" data-type="mcq">${content}</div>`;
}

function updateMcqProgress() {
  const total = quiz.questions.length;
  const answered = quiz.answers.filter((value) => Number.isInteger(value)).length;
  const allAnswered = answered === total;

  const text = document.getElementById('quizProgressText');
  const fill = document.getElementById('quizProgressFill');
  const submit = document.getElementById('quizSubmit');
  const hint = document.getElementById('quizActionHint');

  if (text) text.textContent = `${answered} of ${total} answered`;
  if (fill) fill.style.width = `${(answered / total) * 100}%`;
  if (submit) submit.disabled = !allAnswered;
  if (hint) {
    hint.textContent = allAnswered
      ? 'Ready — submit to see your score.'
      : `${total - answered} question${total - answered === 1 ? '' : 's'} left.`;
  }
}

/* ---------------- Q&A ---------------- */

function qaCardHtml(question, index) {
  return `
    <article class="quiz-card qa-card">
      <div class="quiz-card-head">
        <span class="q-index">Question ${index + 1}</span>
        <span class="q-marks">${question.marks} marks</span>
      </div>
      <p class="q-text">${esc(question.question)}</p>
      <div class="qa-answer-label">Your answer</div>
      <textarea class="qa-textarea" data-qa="${index}" placeholder="Type your answer here, or attach a photo of your notebook below…">${esc(quiz.answers[index] || '')}</textarea>
    </article>`;
}

function uploadBoxHtml() {
  const photos = quiz.photos;
  const atLimit = photos.length >= 3;

  const thumbs = photos
    .map(
      (photo, index) => `
        <div class="thumb">
          <img src="${photo.dataUrl}" alt="Handwritten answer photo ${index + 1}">
          <button type="button" class="thumb-remove" data-remove-photo="${index}" aria-label="Remove photo ${index + 1}" title="Remove photo">×</button>
        </div>`,
    )
    .join('');

  return `
    <div class="upload-box ${photos.length ? 'has-photos' : ''}" id="qaUploadBox">
      <input type="file" id="qaPhotoInput" accept="image/*" multiple hidden>
      ${
        photos.length
          ? `<div class="thumbs">${thumbs}</div>`
          : `<div class="upload-empty">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"></path>
                <circle cx="12" cy="13" r="3.5"></circle>
              </svg>
              <strong>Upload your handwritten answers</strong>
              <span>JPG, PNG or WEBP · up to 3 photos</span>
            </div>`
      }
      <div class="upload-actions">
        <button type="button" class="btn-soft" id="qaPhotoPick" ${atLimit ? 'disabled' : ''}>
          ${photos.length ? '+ Add another photo' : 'Choose from photos'}
        </button>
        <span class="upload-status">${photos.length}/3 photos${photos.length ? ' · AI will read your handwriting' : ''}</span>
      </div>
      <p class="upload-note">Number each answer on the page and keep it well lit. Photos are sent only to Gemini for grading.</p>
    </div>`;
}

function updateQaActionState() {
  if (!quiz || quiz.submitted) return;

  const typed = quiz.answers.filter((answer) => String(answer || '').trim()).length;
  const photoCount = quiz.photos.length;
  const total = quiz.questions.length;
  const ready = (typed > 0 || photoCount > 0) && !photoBusy;

  const text = document.getElementById('quizProgressText');
  const fill = document.getElementById('quizProgressFill');
  const submit = document.getElementById('quizSubmit');
  const hint = document.getElementById('quizActionHint');

  if (text) {
    text.textContent = `${typed} of ${total} typed${photoCount ? ` · ${photoCount} photo${photoCount === 1 ? '' : 's'}` : ''}`;
  }
  if (fill) fill.style.width = `${(typed / total) * 100}%`;
  if (submit) submit.disabled = !ready;
  if (hint) {
    hint.textContent = photoBusy
      ? 'Adding your photo…'
      : ready
        ? 'MobKit AI will mark your answers against the mark scheme.'
        : 'Type an answer or add a photo to continue.';
  }
}

function gradeCardHtml(question, grade, index) {
  const ratio = grade.max > 0 ? grade.score / grade.max : 0;
  const badgeClass = ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'warn' : 'bad';
  const corrected = grade.corrected
    ? `<div class="grade-corrected"><strong>Improved answer</strong>${esc(grade.corrected)}</div>`
    : '';
  const modelAnswer = question.modelAnswer
    ? `<details class="model-answer"><summary>See model answer</summary><p>${esc(question.modelAnswer)}</p></details>`
    : '';

  return `
    <article class="grade-card">
      <div class="grade-top">
        <span class="verdict-badge ${badgeClass}">${esc(grade.verdict)}</span>
        <span class="grade-score">${grade.score} / ${grade.max}</span>
      </div>
      <div class="grade-question">Q${index + 1} · ${esc(question.question)}</div>
      <p class="grade-feedback">${esc(grade.feedback)}</p>
      ${corrected}
      ${modelAnswer}
    </article>`;
}

function renderQa() {
  let content = toolbarHtml() + headerHtml();

  if (!quiz.submitted) {
    const typed = quiz.answers.filter((answer) => String(answer || '').trim()).length;
    const photoCount = quiz.photos.length;
    const ready = (typed > 0 || photoCount > 0) && !photoBusy;

    content += `
      <div class="progress-row">
        <span class="progress-text" id="quizProgressText">${typed} of ${quiz.questions.length} typed${photoCount ? ` · ${photoCount} photo${photoCount === 1 ? '' : 's'}` : ''}</span>
        <div class="progress-track"><div class="progress-fill" id="quizProgressFill" style="width:${(typed / quiz.questions.length) * 100}%"></div></div>
      </div>`;

    content += quiz.questions.map(qaCardHtml).join('');
    content += uploadBoxHtml();
    content += `
      <div class="quiz-actions">
        <button type="button" class="btn-primary" id="quizSubmit" ${ready ? '' : 'disabled'}>Check my answers with AI</button>
        <p class="quiz-hint" id="quizActionHint">${ready ? 'MobKit AI will mark your answers against the mark scheme.' : 'Type an answer or add a photo to continue.'}</p>
      </div>`;
  } else {
    const grades = quiz.grade?.questions || [];
    const totalMax = quiz.questions.reduce((sum, question) => sum + question.marks, 0);
    const totalScore = grades.reduce((sum, grade) => sum + grade.score, 0);
    const percent = totalMax ? Math.round((totalScore / totalMax) * 100) : 0;
    const fullMarks = grades.filter((grade) => grade.score === grade.max).length;

    content += heroHtml({
      score: totalScore,
      max: totalMax,
      percent,
      message: quiz.grade?.overall || 'Here is how your answers look.',
      stats: [`${fullMarks} full marks`, `${grades.length} questions graded`],
    });

    content += `<div class="grade-list">${quiz.questions
      .map((question, index) => {
        const grade = grades.find((item) => item.index === index + 1) || {
          index: index + 1,
          score: 0,
          max: question.marks,
          verdict: 'Not graded',
          feedback: 'No feedback was returned for this question.',
          corrected: '',
        };
        return gradeCardHtml(question, grade, index);
      })
      .join('')}</div>`;

    if (quiz.grade?.tips?.length) {
      content += `
        <div class="tips-box">
          <h5>Next steps</h5>
          <ul>${quiz.grade.tips.map((tip) => `<li>${esc(tip)}</li>`).join('')}</ul>
        </div>`;
    }

    content += reviewActionsHtml();
  }

  elements.quiz.innerHTML = `<div class="quiz-shell" data-type="qa">${content}</div>`;
}

/* ---------------- rendering ---------------- */

function renderQuiz({ preserveScroll = false } = {}) {
  if (!elements || !quiz) return;

  const previousScroll = elements.body.scrollTop;
  elements.quiz.hidden = false;

  if (quiz.grading) {
    stopGradingRotation?.();
    elements.quiz.innerHTML = `
      <div class="quiz-shell">
        <div class="result-toolbar"><span class="ghost-sm">Marking…</span></div>
        <div class="loading-state">
          <div class="loader-orb">
            <img src="logo.svg" alt="">
            <span class="orbit-dot"></span>
          </div>
          <h3>Marking your answers…</h3>
          <p id="gradeLoadingText">Reading your handwriting…</p>
          <div class="skeleton-lines" aria-hidden="true"><span></span><span></span><span class="short"></span></div>
        </div>
      </div>`;
    stopGradingRotation = rotateStatus(document.getElementById('gradeLoadingText'), GRADE_LOADING);
    scrollPanelToTop(elements.body);
    return;
  }

  stopGradingRotation?.();
  stopGradingRotation = null;

  if (quiz.type === 'mcq') renderMcq();
  else renderQa();

  if (preserveScroll) {
    elements.body.scrollTop = previousScroll;
  } else {
    scrollPanelToTop(elements.body);
  }
}

/* ---------------- actions ---------------- */

function resetForRetake() {
  window.clearTimeout(draftTimer);
  quiz.answers =
    quiz.type === 'mcq' ? quiz.questions.map(() => null) : quiz.questions.map(() => '');
  quiz.photos = [];
  quiz.submitted = false;
  quiz.score = null;
  quiz.grade = null;
  quiz.grading = false;
  activityId = '';
  renderQuiz();
}

async function addPhotos(fileList) {
  if (!quiz || quiz.submitted || quiz.grading) return;

  const files = Array.from(fileList || []);
  if (!files.length) return;

  if (quiz.photos.length >= 3) {
    toast('You can attach up to 3 photos.', 'info');
    return;
  }

  const room = 3 - quiz.photos.length;
  const batch = files.slice(0, room);
  if (files.length > room) {
    toast(`Only ${room} more photo${room === 1 ? '' : 's'} can be added.`, 'info');
  }

  photoBusy = true;
  updateQaActionState();

  for (const file of batch) {
    try {
      const dataUrl = await compressImage(file);
      quiz.photos.push({ dataUrl, name: file.name || 'answer-photo.jpg' });
    } catch (error) {
      toast(error?.message || 'Could not add that photo.', 'error', 5000);
    }
  }

  photoBusy = false;
  if (quiz) renderQuiz({ preserveScroll: true });
}

async function gradeWrittenAnswers() {
  if (!quiz || grading) return;
  window.clearTimeout(draftTimer);

  const typed = quiz.answers.some((answer) => String(answer || '').trim());
  if (!typed && !quiz.photos.length) {
    toast('Type an answer or add a photo of your answers first.', 'error');
    return;
  }

  grading = true;
  quiz.grading = true;
  renderQuiz();

  try {
    const data = await api(
      '/api/grade',
      {
        topic: quiz.meta.topic,
        questions: quiz.questions.map((question) => ({
          question: question.question,
          modelAnswer: question.modelAnswer || '',
          keyPoints: question.keyPoints || [],
          marks: question.marks || 5,
        })),
        answers: quiz.answers.map((answer) => String(answer || '').trim()),
        images: quiz.photos.map((photo) => photo.dataUrl),
      },
      { timeout: 240_000 },
    );

    if (!data?.grade?.questions?.length) {
      throw new Error('The AI did not send back grades. Please try again.');
    }

    quiz.grade = data.grade;
    quiz.submitted = true;
    quiz.grading = false;
    recordTest('completed');
    renderQuiz();
    toast('Your answers are graded. Read the feedback below.', 'success', 5000);
  } catch (error) {
    quiz.grading = false;
    quiz.submitted = false;
    renderQuiz({ preserveScroll: true });
    toast(error?.message || 'Could not grade your answers. Please try again.', 'error', 6500);
  } finally {
    grading = false;
    stopGradingRotation?.();
    stopGradingRotation = null;
  }
}

function submitMcq() {
  if (!quiz || quiz.type !== 'mcq' || quiz.submitted) return;
  window.clearTimeout(draftTimer);

  if (quiz.answers.some((answer) => !Number.isInteger(answer))) {
    toast('Answer every question before submitting.', 'error');
    return;
  }

  const correct = quiz.questions.reduce(
    (total, question, index) => total + (quiz.answers[index] === question.answerIndex ? 1 : 0),
    0,
  );

  quiz.score = { correct, total: quiz.questions.length };
  quiz.submitted = true;
  recordTest('completed');
  renderQuiz();
  toast(
    correct === quiz.questions.length ? 'Perfect score!' : `You scored ${correct} / ${quiz.questions.length}.`,
    correct === quiz.questions.length ? 'success' : 'info',
    5000,
  );
}

function showSetup() {
  window.clearTimeout(draftTimer);
  quiz = null;
  activityId = '';
  grading = false;
  photoBusy = false;
  stopGradingRotation?.();
  stopGradingRotation = null;
  elements.quiz.innerHTML = '';
  elements.quiz.hidden = true;
  elements.loading.hidden = true;
  elements.setup.hidden = false;
  scrollPanelToTop(elements.body);
}

/* ---------------- test generation ---------------- */

async function generateTest(event) {
  event.preventDefault();
  if (generating) return;

  const topic = elements.topic.value.trim();
  if (!topic) {
    toast('Add a topic for your test.', 'error');
    elements.topic.focus();
    return;
  }

  const profile = getProfile();
  const request = {
    topic,
    description: elements.source.value.trim(),
    type: setup.type,
    count: setup.count,
    difficulty: elements.difficulty.value,
    level: classToLevel(profile?.studentClass),
    studentClass: profile?.studentClass || '',
  };

  generating = true;
  elements.setup.hidden = true;
  elements.quiz.hidden = true;
  elements.loading.hidden = false;
  scrollPanelToTop(elements.body);

  const stopRotation = rotateStatus(
    elements.loadingText,
    setup.type === 'qa' ? QA_LOADING : MCQ_LOADING,
  );

  try {
    const data = await api('/api/quiz', request, { timeout: 240_000 });
    if (!data?.test?.questions?.length) {
      throw new Error('The AI sent back an incomplete test. Please try again.');
    }

    const type = data.type === 'qa' ? 'qa' : 'mcq';
    activityId = '';
    quiz = {
      type,
      title: data.test.title,
      instructions: data.test.instructions,
      questions: data.test.questions,
      meta: {
        topic,
        level: data.meta?.level || 'High school',
        difficulty: data.meta?.difficulty || request.difficulty,
      },
      answers: type === 'mcq' ? data.test.questions.map(() => null) : data.test.questions.map(() => ''),
      photos: [],
      submitted: false,
      grading: false,
      score: null,
      grade: null,
    };

    recordTest('in-progress');
    elements.loading.hidden = true;
    renderQuiz();
    toast(
      `${data.test.questions.length} ${type === 'mcq' ? 'MCQ' : 'written'} questions ready.`,
      'success',
      3500,
    );
  } catch (error) {
    elements.loading.hidden = true;
    elements.setup.hidden = false;
    elements.quiz.hidden = true;
    toast(error?.message || 'Could not create the test. Please try again.', 'error', 6500);
  } finally {
    stopRotation();
    generating = false;
  }
}

/* ---------------- init ---------------- */

function updateSetupChoices() {
  for (const button of elements.typeGroup.querySelectorAll('button')) {
    const isActive = button.dataset.type === setup.type;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }

  for (const button of elements.countGroup.querySelectorAll('button')) {
    const isActive = Number(button.dataset.value) === setup.count;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

export function initTest() {
  const form = document.getElementById('testForm');
  const setupView = document.getElementById('testSetup');
  const loadingView = document.getElementById('testLoading');
  const quizView = document.getElementById('testQuiz');
  const body = document.getElementById('testBody');
  const topic = document.getElementById('testTopic');
  const source = document.getElementById('testSource');
  const difficulty = document.getElementById('testDifficulty');
  const typeGroup = document.getElementById('testType');
  const countGroup = document.getElementById('testCount');
  const loadingText = document.getElementById('testLoadingText');

  if (
    !form || !setupView || !loadingView || !quizView || !body || !topic || !source ||
    !difficulty || !typeGroup || !countGroup || !loadingText
  ) {
    return;
  }

  elements = { form, setup: setupView, loading: loadingView, quiz: quizView, body, topic, source, difficulty, typeGroup, countGroup, loadingText };

  form.addEventListener('submit', generateTest);

  for (const button of typeGroup.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      setup.type = button.dataset.type === 'qa' ? 'qa' : 'mcq';
      updateSetupChoices();
    });
  }

  for (const button of countGroup.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      const count = Number(button.dataset.value);
      if (Number.isInteger(count)) setup.count = Math.min(10, Math.max(3, count));
      updateSetupChoices();
    });
  }

  quizView.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const option = target.closest('.option-btn');
    if (option && quiz && quiz.type === 'mcq' && !quiz.submitted) {
      const qIndex = Number(option.dataset.q);
      const optionIndex = Number(option.dataset.option);
      if (!Number.isInteger(qIndex) || !Number.isInteger(optionIndex)) return;

      quiz.answers[qIndex] = optionIndex;
      for (const sibling of option.parentElement.querySelectorAll('.option-btn')) {
        sibling.classList.toggle('selected', sibling === option);
      }
      updateMcqProgress();
      saveDraft();
      return;
    }

    const action = target.closest('[data-action]')?.dataset.action;
    if (action === 'new') {
      if (!grading) showSetup();
      return;
    }
    if (action === 'retake') {
      if (!grading && quiz) resetForRetake();
      return;
    }

    if (target.closest('#quizSubmit')) {
      if (!quiz) return;
      if (quiz.type === 'mcq') submitMcq();
      else gradeWrittenAnswers();
      return;
    }

    if (target.closest('#qaPhotoPick')) {
      const input = document.getElementById('qaPhotoInput');
      input?.click();
      return;
    }

    const remove = target.closest('[data-remove-photo]');
    if (remove && quiz) {
      const index = Number(remove.dataset.removePhoto);
      if (Number.isInteger(index)) {
        quiz.photos.splice(index, 1);
        renderQuiz({ preserveScroll: true });
      }
    }
  });

  quizView.addEventListener('input', (event) => {
    const area = event.target.closest('.qa-textarea');
    if (!area || !quiz || quiz.submitted || quiz.grading) return;

    const index = Number(area.dataset.qa);
    if (!Number.isInteger(index)) return;

    quiz.answers[index] = area.value;
    updateQaActionState();
    saveDraftSoon();
  });

  quizView.addEventListener('focusout', (event) => {
    if (event.target instanceof Element && event.target.closest('.qa-textarea')) {
      window.clearTimeout(draftTimer);
      saveDraft();
    }
  });

  quizView.addEventListener('change', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.id !== 'qaPhotoInput') return;
    if (!input.files?.length) return;

    const files = Array.from(input.files);
    input.value = '';
    addPhotos(files);
  });

  quizView.addEventListener('dragover', (event) => {
    if (event.target instanceof Element && event.target.closest('.upload-box')) {
      event.preventDefault();
    }
  });

  quizView.addEventListener('drop', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('.upload-box')) return;
    event.preventDefault();
    if (event.dataTransfer?.files?.length) addPhotos(event.dataTransfer.files);
  });

  window.addEventListener('mobkit:restore-test', (event) => {
    const detail = event.detail || {};
    const saved = detail.quiz;
    if (!saved?.questions?.length) return;

    quiz = {
      type: saved.type === 'qa' ? 'qa' : 'mcq',
      title: saved.title || 'Practice test',
      instructions: saved.instructions || '',
      questions: saved.questions,
      meta: saved.meta || {},
      answers:
        Array.isArray(saved.answers) && saved.answers.length === saved.questions.length
          ? saved.answers
          : saved.type === 'mcq'
            ? saved.questions.map(() => null)
            : saved.questions.map(() => ''),
      photos: [],
      submitted: Boolean(saved.submitted),
      grading: false,
      score: saved.score || null,
      grade: saved.grade || null,
    };
    activityId = detail.id || '';
    grading = false;
    photoBusy = false;
    stopGradingRotation?.();
    stopGradingRotation = null;

    elements.setup.hidden = true;
    elements.loading.hidden = true;
    elements.quiz.hidden = false;
    renderQuiz();
    toast('Saved test loaded. Pick up where you left off.', 'info', 3500);
  });

  updateSetupChoices();
}
