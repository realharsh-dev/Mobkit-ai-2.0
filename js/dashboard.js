// Study dashboard: academic stats, daily quota, AI timetable, goals and recents.

import { api } from './api.js';
import { renderRecents } from './history.js';
import {
  addGoal,
  dayKey,
  getActivities,
  getDailyGoal,
  getGoals,
  getProfile,
  getQuota,
  getTimetable,
  removeGoal,
  saveTimetable,
  toggleGoal,
} from './store.js';
import { escapeHtml, showStudyPanel, toast } from './ui.js';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIMETABLE_LOADING = [
  'Looking at your subjects and goals…',
  'Balancing study blocks across the week…',
  'Adding revision and rest time…',
  'Writing your weekly plan…',
];

let elements = null;
let generating = false;
let recentFilter = 'all';
let stopRotation = null;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still studying';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function firstName(profile) {
  return String(profile?.name || '').trim().split(/\s+/)[0] || 'student';
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function averageScore(tests) {
  const scores = tests
    .map((test) => Number(test.data?.percent))
    .filter((score) => Number.isFinite(score));
  if (!scores.length) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function streakDays(activities) {
  const days = new Set(activities.map((entry) => dayKey(entry.updatedAt)).filter(Boolean));
  let streak = 0;
  const cursor = new Date();

  // A streak can start today or yesterday, so the first empty day only ends it
  // once we have already counted at least one study day.
  for (let index = 0; index < 365; index += 1) {
    const key = dayKey(cursor);
    if (days.has(key)) {
      streak += 1;
    } else if (streak > 0) {
      break;
    } else if (index > 0) {
      break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

function weekData(activities, quota) {
  const today = dayKey();
  const counts = new Map();
  const days = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    const key = dayKey(date);
    days.push({
      key,
      label: DAY_LABELS[date.getDay()],
      date,
      count: 0,
    });
    counts.set(key, days[days.length - 1]);
  }

  for (const entry of activities) {
    const key = dayKey(entry.updatedAt);
    const bucket = counts.get(key);
    if (bucket) bucket.count += 1;
  }

  const todayBucket = counts.get(today);
  if (todayBucket) todayBucket.count = Math.max(todayBucket.count, quota.count);

  return days;
}

function statCard(label, value, hint, tone = '') {
  return `
    <article class="stat-card ${tone}">
      <span class="stat-label">${escapeHtml(label)}</span>
      <strong class="stat-value">${escapeHtml(String(value))}</strong>
      <span class="stat-hint">${escapeHtml(hint)}</span>
    </article>`;
}

function renderStats(activities, tests, notes, chats) {
  if (!elements?.stats) return;

  const avg = averageScore(tests);
  const streak = streakDays(activities);
  const quota = getQuota();
  const goal = getDailyGoal();
  const quotaHint = `${quota.count} of ${goal} AI actions used today`;

  elements.stats.innerHTML = [
    statCard('Study streak', `${streak} day${streak === 1 ? '' : 's'}`, streak ? 'Keep it alive today' : 'Study today to start', 'indigo'),
    statCard('Tests completed', String(tests.length), avg === null ? 'No scores yet' : `${avg}% average score`, 'amber'),
    statCard('Short notes', String(notes.length), 'Revision PDFs made', 'mint'),
    statCard('Doubt sessions', String(chats.length), 'AI tutor conversations', 'violet'),
    statCard('Daily AI quota', `${quota.count}/${goal}`, quotaHint, quota.count >= goal ? 'rose' : ''),
  ].join('');
}

function renderQuota() {
  if (!elements?.quotaRing) return;

  const quota = getQuota();
  const goal = Math.max(1, getDailyGoal());
  const percent = Math.min(100, Math.round((quota.count / goal) * 100));
  const left = Math.max(0, goal - quota.count);

  elements.quotaRing.style.setProperty('--p', String(percent));
  elements.quotaRing.classList.toggle('is-full', left === 0);
  if (elements.quotaCount) elements.quotaCount.textContent = String(quota.count);
  if (elements.quotaGoal) elements.quotaGoal.textContent = `/${goal}`;
  if (elements.quotaText) {
    elements.quotaText.textContent = left
      ? `${left} AI action${left === 1 ? '' : 's'} left today`
      : 'Daily goal reached. Great work.';
  }
  if (elements.quotaFill) elements.quotaFill.style.width = `${percent}%`;
}

function renderWeek(activities) {
  if (!elements?.weekChart) return;

  const days = weekData(activities, getQuota());
  const max = Math.max(1, ...days.map((day) => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);

  if (elements.weekTotal) {
    elements.weekTotal.textContent = `${total} action${total === 1 ? '' : 's'} this week`;
  }

  elements.weekChart.innerHTML = days
    .map((day) => {
      const height = Math.max(6, Math.round((day.count / max) * 100));
      const isToday = day.key === dayKey();
      return `
        <div class="week-col ${isToday ? 'is-today' : ''}" title="${escapeHtml(day.label)} · ${plural(day.count, 'action')}">
          <span class="week-value">${day.count || ''}</span>
          <div class="week-track"><span style="height:${height}%"></span></div>
          <span class="week-day">${escapeHtml(day.label)}</span>
        </div>`;
    })
    .join('');
}

function renderFocus(tests, goals) {
  if (!elements?.focus) return;

  const ideas = [];
  const openGoals = goals.filter((goal) => !goal.done);

  if (!tests.length) {
    ideas.push({
      title: 'Find your starting point',
      text: 'Take a quick 5-question test on this week’s topic. Your score will show what to revise first.',
      action: 'test',
      label: 'Take a test',
    });
  } else {
    const weakest = [...tests].sort(
      (a, b) => Number(a.data?.percent || 0) - Number(b.data?.percent || 0),
    )[0];
    const percent = Number(weakest.data?.percent);
    if (Number.isFinite(percent) && percent < 80) {
      ideas.push({
        title: `Revisit ${weakest.title}`,
        text: `Your last score there was ${percent}%. Generate short notes, then retake the test to lock it in.`,
        action: 'notes',
        label: 'Make notes',
      });
    }
  }

  if (openGoals.length) {
    ideas.push({
      title: 'Your next goal',
      text: openGoals[0].text,
      action: 'chat',
      label: 'Ask MobKit',
    });
  }

  if (!ideas.length) {
    ideas.push({
      title: 'You are on track',
      text: 'Scores look strong. Keep the streak going with one short revision session today.',
      action: 'chat',
      label: 'Quick revision',
    });
  }

  elements.focus.innerHTML = ideas
    .slice(0, 2)
    .map(
      (idea) => `
        <div class="focus-item">
          <div class="focus-copy">
            <strong>${escapeHtml(idea.title)}</strong>
            <p>${escapeHtml(idea.text)}</p>
          </div>
          <button type="button" class="ghost-sm" data-focus="${idea.action}">${escapeHtml(idea.label)}</button>
        </div>`,
    )
    .join('');

  for (const button of elements.focus.querySelectorAll('[data-focus]')) {
    button.addEventListener('click', () => {
      const target = button.dataset.focus;
      showStudyPanel(target === 'test' || target === 'notes' ? target : 'chat');
    });
  }
}

function renderGoals() {
  if (!elements?.goalList) return;

  const goals = getGoals();

  if (!goals.length) {
    elements.goalList.innerHTML = `
      <li class="goal-empty">
        Add a target like “Finish algebra revision” or “Score 80% in science”. The AI timetable uses these goals.
      </li>`;
    return;
  }

  elements.goalList.innerHTML = goals
    .map(
      (goal) => `
        <li class="goal-item ${goal.done ? 'is-done' : ''}" data-goal-id="${escapeHtml(goal.id)}">
          <button type="button" class="goal-check" data-goal-toggle="${escapeHtml(goal.id)}" aria-label="${goal.done ? 'Mark as not done' : 'Mark as done'}" aria-pressed="${goal.done}">
            ${goal.done ? '✓' : ''}
          </button>
          <span class="goal-text">${escapeHtml(goal.text)}</span>
          <button type="button" class="goal-remove" data-goal-remove="${escapeHtml(goal.id)}" aria-label="Remove goal" title="Remove goal">×</button>
        </li>`,
    )
    .join('');
}

function timetableBlock(block) {
  return `
    <div class="tt-block">
      <span class="tt-time">${escapeHtml(block.time)}</span>
      <strong>${escapeHtml(block.subject)}</strong>
      <span class="tt-focus">${escapeHtml(block.focus)}</span>
      <span class="tt-mins">${escapeHtml(String(block.minutes))} min</span>
    </div>`;
}

function renderTimetable() {
  if (!elements?.timetable) return;

  const stored = getTimetable();
  if (elements.timetableHours && stored?.meta?.hoursPerDay) {
    elements.timetableHours.value = String(stored.meta.hoursPerDay);
  }

  if (!stored?.timetable?.days?.length) {
    elements.timetable.innerHTML = `
      <div class="timetable-empty">
        <span class="timetable-empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="5" width="18" height="16" rx="2"></rect>
            <path d="M8 3v4M16 3v4M3 11h18"></path>
            <path d="M8 15h3M8 18h6"></path>
          </svg>
        </span>
        <strong>No timetable yet</strong>
        <p>MobKit AI can build a realistic 7-day plan around your subjects, goals and test scores.</p>
        <button type="button" class="btn-primary btn-mini" id="dashTimetableInline">Generate my timetable</button>
      </div>`;
    return;
  }

  const { timetable, meta } = stored;
  const updated = meta?.generatedAt
    ? new Date(meta.generatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : '';

  elements.timetable.innerHTML = `
    <div class="timetable-summary">
      <div>
        <strong>${escapeHtml(timetable.title)}</strong>
        <p>${escapeHtml(timetable.weekNote || 'A balanced week of focused study blocks.')}</p>
      </div>
      <span class="tt-stamp">${updated ? `Updated ${escapeHtml(updated)}` : 'AI plan'}</span>
    </div>
    <div class="timetable-days">
      ${timetable.days
        .map(
          (day) => `
            <div class="tt-day">
              <span class="tt-day-name">${escapeHtml(day.day)}</span>
              <div class="tt-day-blocks">
                ${day.blocks.length ? day.blocks.map(timetableBlock).join('') : '<span class="tt-rest">Rest / light revision</span>'}
              </div>
            </div>`,
        )
        .join('')}
    </div>
    ${
      timetable.tips?.length
        ? `<ul class="tt-tips">${timetable.tips
            .map((tip) => `<li>${escapeHtml(tip)}</li>`)
            .join('')}</ul>`
        : ''
    }`;
}

function recentPerformance(tests) {
  if (!tests.length) return 'No test results yet.';

  const lines = tests
    .slice(0, 6)
    .map((test) => `${test.title}: ${test.data?.percent ?? '—'}%`)
    .join('; ');
  const avg = averageScore(tests);
  return `${lines}${avg === null ? '' : `. Overall average: ${avg}%`}`;
}

async function generateTimetable() {
  if (generating) return;

  const profile = getProfile();
  if (!profile) {
    toast('Set up your study profile first.', 'info');
    return;
  }

  const goals = getGoals().filter((goal) => !goal.done).map((goal) => goal.text);
  const tests = getActivities().filter(
    (entry) => entry.type === 'test' && entry.status === 'completed',
  );
  const hoursPerDay = Number(elements.timetableHours?.value) || 2;

  generating = true;
  if (elements.timetableGenerate) elements.timetableGenerate.disabled = true;
  if (elements.timetable) {
    elements.timetable.innerHTML = `
      <div class="timetable-loading">
        <div class="loader-orb loader-small"><img src="logo.svg" alt=""><span class="orbit-dot"></span></div>
        <strong>Building your week…</strong>
        <p id="dashTimetableLoading">Looking at your subjects and goals…</p>
      </div>`;
    stopRotation = setIntervalish();
  }

  try {
    const data = await api(
      '/api/timetable',
      {
        studentClass: profile.studentClass,
        subjects: profile.subjects?.length ? profile.subjects : ['Maths', 'Science', 'English'],
        goals,
        recentPerformance: recentPerformance(tests),
        hoursPerDay,
      },
      { timeout: 180_000 },
    );

    if (!data?.timetable?.days?.length) {
      throw new Error('The AI sent back an incomplete timetable. Please try again.');
    }

    saveTimetable(data.timetable, {
      ...data.meta,
      hoursPerDay,
      model: data.model || '',
    });
    toast('Your weekly timetable is ready.', 'success', 4000);
  } catch (error) {
    toast(error?.message || 'Could not build the timetable. Please try again.', 'error', 6000);
    renderTimetable();
  } finally {
    generating = false;
    if (elements.timetableGenerate) elements.timetableGenerate.disabled = false;
    stopRotation?.();
    stopRotation = null;
  }
}

function setIntervalish() {
  const host = document.getElementById('dashTimetableLoading');
  if (!host) return () => {};
  let index = 0;
  const timer = window.setInterval(() => {
    index = (index + 1) % TIMETABLE_LOADING.length;
    host.textContent = TIMETABLE_LOADING[index];
  }, 1900);
  return () => window.clearInterval(timer);
}

function renderRecentsSection(activities) {
  if (!elements?.recents) return;

  renderRecents(elements.recents, { filter: recentFilter, limit: 8 });

  for (const button of elements.filters?.querySelectorAll('[data-filter]') || []) {
    const isActive = button.dataset.filter === recentFilter;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }

  const count = activities.filter(
    (entry) => recentFilter === 'all' || entry.type === recentFilter,
  ).length;
  if (elements.recentsCount) {
    elements.recentsCount.textContent = count ? `${count} saved` : '';
  }
}

export function renderDashboard() {
  if (!elements) return;

  const profile = getProfile();
  const activities = getActivities();
  const tests = activities.filter(
    (entry) => entry.type === 'test' && entry.status === 'completed',
  );
  const notes = activities.filter((entry) => entry.type === 'notes');
  const chats = activities.filter((entry) => entry.type === 'chat');
  const goals = getGoals();

  if (elements.date) {
    elements.date.textContent = new Date().toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }
  if (elements.name) elements.name.textContent = firstName(profile);
  if (elements.classPill) {
    elements.classPill.textContent = profile?.studentClass || 'Class 10';
  }

  renderStats(activities, tests, notes, chats);
  renderQuota();
  renderWeek(activities);
  renderFocus(tests, goals);
  renderGoals();
  renderTimetable();
  renderRecentsSection(activities);
}

function initDashboardElements() {
  const dashboard = document.getElementById('dashboardView');
  if (!dashboard) return false;

  elements = {
    dashboard,
    date: document.getElementById('dashDate'),
    name: document.getElementById('dashName'),
    classPill: document.getElementById('dashClassPill'),
    stats: document.getElementById('dashStats'),
    quotaRing: document.getElementById('dashQuotaRing'),
    quotaCount: document.getElementById('dashQuotaCount'),
    quotaGoal: document.getElementById('dashQuotaGoal'),
    quotaText: document.getElementById('dashQuotaText'),
    quotaFill: document.getElementById('dashQuotaFill'),
    weekChart: document.getElementById('dashWeekChart'),
    weekTotal: document.getElementById('dashWeekTotal'),
    focus: document.getElementById('dashFocus'),
    goalForm: document.getElementById('dashGoalForm'),
    goalInput: document.getElementById('dashGoalInput'),
    goalList: document.getElementById('dashGoalList'),
    timetable: document.getElementById('dashTimetable'),
    timetableGenerate: document.getElementById('dashTimetableGenerate'),
    timetableHours: document.getElementById('dashTimetableHours'),
    filters: document.getElementById('dashFilters'),
    recents: document.getElementById('dashRecents'),
    recentsCount: document.getElementById('dashRecentsCount'),
  };

  return true;
}

export function initDashboard() {
  if (!initDashboardElements()) return;

  elements.goalForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = elements.goalInput.value.trim();
    if (!value) {
      elements.goalInput.focus();
      return;
    }
    const goal = addGoal(value);
    if (!goal) {
      toast('That goal is already on your list.', 'info');
      return;
    }
    elements.goalInput.value = '';
    toast('Goal added. The next timetable will use it.', 'success', 3500);
  });

  elements.goalList?.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const toggle = target.closest('[data-goal-toggle]');
    if (toggle) {
      toggleGoal(toggle.dataset.goalToggle);
      return;
    }

    const remove = target.closest('[data-goal-remove]');
    if (remove) removeGoal(remove.dataset.goalRemove);
  });

  elements.filters?.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-filter]') : null;
    if (!button) return;
    recentFilter = ['chat', 'notes', 'test'].includes(button.dataset.filter)
      ? button.dataset.filter
      : 'all';
    renderRecentsSection(getActivities());
  });

  elements.timetableGenerate?.addEventListener('click', generateTimetable);

  elements.timetable?.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('#dashTimetableInline')) {
      generateTimetable();
    }
  });

  for (const button of document.querySelectorAll('[data-dash-go]')) {
    button.addEventListener('click', () => {
      const target = button.dataset.dashGo;
      showStudyPanel(['chat', 'notes', 'test'].includes(target) ? target : 'chat');
    });
  }

  window.addEventListener('mobkit:dashboard-shown', renderDashboard);
  window.addEventListener('mobkit:history-changed', renderDashboard);
  window.addEventListener('mobkit:quota-changed', renderDashboard);
  window.addEventListener('mobkit:goals-changed', renderDashboard);
  window.addEventListener('mobkit:timetable-changed', renderDashboard);
  window.addEventListener('mobkit:profile-changed', renderDashboard);

  renderDashboard();
}
