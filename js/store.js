// Local-first data store: study profile, activity history, daily usage,
// timetable and improvement goals. Everything stays in this browser.

const KEYS = {
  profile: 'mobkit.profile.v1',
  history: 'mobkit.history.v1',
  quota: 'mobkit.quota.v1',
  timetable: 'mobkit.timetable.v1',
  goals: 'mobkit.goals.v1',
};

export const CLASS_OPTIONS = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
  'College',
];

export const SUBJECT_SUGGESTIONS = [
  'Maths',
  'Science',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'History',
  'Geography',
  'Computer Science',
  'Economics',
  'Accountancy',
  'Business Studies',
];

const MAX_HISTORY = 40;
const MAX_TITLE = 120;
const MAX_TEXT = 300;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function emit(name, detail) {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    /* Events are a convenience; storage still works. */
  }
}

function text(value, max = MAX_TEXT) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

export function uid(prefix = 'id') {
  try {
    if (window.crypto?.randomUUID) return `${prefix}_${window.crypto.randomUUID()}`;
  } catch {
    /* fall through */
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function classToLevel(studentClass) {
  const value = String(studentClass || '');
  if (/^Class [678]$/.test(value)) return 'Middle school';
  if (/^Class (9|10|11|12)$/.test(value)) return 'High school';
  if (value === 'College') return 'College';
  return 'High school';
}

function normalizeSubjects(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const seen = new Set();
  const subjects = [];

  for (const item of list) {
    const subject = text(item, 40);
    const key = subject.toLowerCase();
    if (!subject || seen.has(key)) continue;
    seen.add(key);
    subjects.push(subject);
    if (subjects.length >= 12) break;
  }

  return subjects;
}

function normalizeProfile(raw = {}) {
  const studentClass = CLASS_OPTIONS.includes(raw.studentClass)
    ? raw.studentClass
    : 'Class 10';
  const goal = Number.parseInt(raw.dailyGoal, 10);
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString();

  return {
    name: text(raw.name, 60),
    studentClass,
    level: classToLevel(studentClass),
    subjects: normalizeSubjects(raw.subjects),
    dailyGoal: Number.isFinite(goal) ? Math.min(200, Math.max(5, goal)) : 30,
    createdAt,
    updatedAt: new Date().toISOString(),
  };
}

export function getProfile() {
  const stored = readJson(KEYS.profile, null);
  if (!stored || typeof stored !== 'object') return null;
  return normalizeProfile(stored);
}

export function hasProfile() {
  return Boolean(getProfile());
}

export function saveProfile(patch = {}) {
  const current = getProfile() || {};
  const profile = normalizeProfile({ ...current, ...patch });
  if (!current.createdAt) profile.createdAt = new Date().toISOString();
  writeJson(KEYS.profile, profile);
  emit('mobkit:profile-changed', profile);
  return profile;
}

export function getDailyGoal() {
  return getProfile()?.dailyGoal || 30;
}

export function dayKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getQuota() {
  const today = dayKey();
  const stored = readJson(KEYS.quota, null);

  if (!stored || stored.date !== today || !Number.isFinite(Number(stored.count))) {
    return { date: today, count: 0 };
  }

  return { date: today, count: Math.max(0, Number(stored.count)) };
}

export function trackAiAction(amount = 1) {
  const quota = getQuota();
  quota.count += Math.max(1, Number(amount) || 1);
  writeJson(KEYS.quota, quota);
  emit('mobkit:quota-changed', quota);
  return quota;
}

function normalizeActivity(raw) {
  return {
    id: text(raw?.id, 120) || uid('act'),
    type: ['chat', 'notes', 'test', 'timetable'].includes(raw?.type) ? raw.type : 'study',
    title: text(raw?.title, MAX_TITLE) || 'Study activity',
    subtitle: text(raw?.subtitle, MAX_TITLE),
    preview: text(raw?.preview, 220),
    status: text(raw?.status, 30) || 'done',
    data: raw?.data && typeof raw.data === 'object' ? raw.data : null,
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function getActivities() {
  const stored = readJson(KEYS.history, []);
  if (!Array.isArray(stored)) return [];

  return stored
    .filter((item) => item && typeof item === 'object' && item.id)
    .map((item) => ({
      ...item,
      id: text(item.id, 120),
      type: ['chat', 'notes', 'test', 'timetable'].includes(item.type) ? item.type : 'study',
      title: text(item.title, MAX_TITLE) || 'Study activity',
      subtitle: text(item.subtitle, MAX_TITLE),
      preview: text(item.preview, 220),
      status: text(item.status, 30) || 'done',
      createdAt: item.createdAt || item.updatedAt || new Date().toISOString(),
      updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
    }))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function getActivity(id) {
  return getActivities().find((item) => item.id === id) || null;
}

export function addActivity(entry) {
  const list = getActivities();
  const item = normalizeActivity(entry);
  const index = list.findIndex((existing) => existing.id === item.id);

  if (index >= 0) {
    item.createdAt = list[index].createdAt || item.createdAt;
    list[index] = item;
  } else {
    list.unshift(item);
  }

  writeJson(KEYS.history, list.slice(0, MAX_HISTORY));
  emit('mobkit:history-changed', item);
  return item;
}

export function updateActivity(id, patch = {}) {
  const list = getActivities();
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) return addActivity({ ...patch, id });

  const merged = normalizeActivity({
    ...list[index],
    ...patch,
    id,
    createdAt: list[index].createdAt,
    data: patch.data !== undefined ? patch.data : list[index].data,
  });

  list[index] = merged;
  writeJson(KEYS.history, list.slice(0, MAX_HISTORY));
  emit('mobkit:history-changed', merged);
  return merged;
}

export function clearActivities() {
  writeJson(KEYS.history, []);
  emit('mobkit:history-changed', null);
}

export function getTimetable() {
  const stored = readJson(KEYS.timetable, null);
  if (!stored?.timetable || !Array.isArray(stored.timetable.days)) return null;
  return stored;
}

export function saveTimetable(timetable, meta = {}) {
  const stored = {
    timetable,
    meta: {
      ...meta,
      generatedAt: meta.generatedAt || new Date().toISOString(),
    },
  };
  writeJson(KEYS.timetable, stored);
  emit('mobkit:timetable-changed', stored);
  return stored;
}

export function getGoals() {
  const stored = readJson(KEYS.goals, []);
  if (!Array.isArray(stored)) return [];

  return stored
    .filter((goal) => goal && typeof goal === 'object')
    .map((goal) => ({
      id: text(goal.id, 80) || uid('goal'),
      text: text(goal.text, 180),
      done: Boolean(goal.done),
      createdAt: goal.createdAt || new Date().toISOString(),
    }))
    .filter((goal) => goal.text);
}

export function saveGoals(goals) {
  const clean = (Array.isArray(goals) ? goals : [])
    .map((goal) => ({
      id: text(goal?.id, 80) || uid('goal'),
      text: text(goal?.text, 180),
      done: Boolean(goal?.done),
      createdAt: goal?.createdAt || new Date().toISOString(),
    }))
    .filter((goal) => goal.text)
    .slice(0, 30);

  writeJson(KEYS.goals, clean);
  emit('mobkit:goals-changed', clean);
  return clean;
}

export function addGoal(goalText) {
  const value = text(goalText, 180);
  if (!value) return null;

  const goals = getGoals();
  if (goals.some((goal) => goal.text.toLowerCase() === value.toLowerCase())) return null;

  const goal = {
    id: uid('goal'),
    text: value,
    done: false,
    createdAt: new Date().toISOString(),
  };

  saveGoals([goal, ...goals]);
  return goal;
}

export function toggleGoal(id) {
  const goals = getGoals().map((goal) =>
    goal.id === id ? { ...goal, done: !goal.done } : goal,
  );
  saveGoals(goals);
}

export function removeGoal(id) {
  saveGoals(getGoals().filter((goal) => goal.id !== id));
}
