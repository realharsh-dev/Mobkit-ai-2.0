// Study profile: name, class, subjects and daily AI action goal.

import {
  CLASS_OPTIONS,
  SUBJECT_SUGGESTIONS,
  classToLevel,
  getProfile,
  saveProfile,
} from './store.js';
import { toast } from './ui.js';

let elements = null;
let firstRun = false;

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'S';
  return parts
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function updateChrome(profile) {
  const avatar = document.getElementById('profileAvatar');
  const label = document.getElementById('profileLabel');
  const button = document.getElementById('profileBtn');

  if (avatar) avatar.textContent = initials(profile?.name);
  if (label) label.textContent = profile?.name?.split(/\s+/)[0] || 'Profile';
  if (button) {
    button.title = profile?.name ? `${profile.name} · ${profile.studentClass}` : 'Set up your study profile';
  }
}

function fillClassOptions() {
  if (!elements?.studentClass || elements.studentClass.options.length) return;

  for (const option of CLASS_OPTIONS) {
    const node = document.createElement('option');
    node.value = option;
    node.textContent = option;
    elements.studentClass.appendChild(node);
  }
}

function showError(message) {
  if (!elements?.error) return;
  elements.error.textContent = message;
  elements.error.hidden = !message;
}

function syncCopy(profile) {
  if (!elements) return;

  const editing = Boolean(profile);
  firstRun = !editing;

  elements.title.textContent = editing ? 'Study profile' : 'Welcome to MobKit AI';
  elements.intro.textContent = editing
    ? 'Keep your class and subjects current so the dashboard and AI answers stay useful.'
    : 'Tell MobKit a little about your studies. This shapes your dashboard, timetable, notes and tests.';
  elements.save.textContent = editing ? 'Save profile' : 'Start studying';
  elements.skip.textContent = editing ? 'Cancel' : 'Skip for now';
}

function fillForm(profile) {
  if (!elements) return;

  elements.name.value = profile?.name || '';
  elements.studentClass.value = profile?.studentClass || 'Class 10';
  elements.subjects.value = (profile?.subjects || []).join(', ');
  elements.goal.value = String(profile?.dailyGoal || 30);
  showError('');
}

export function openProfileModal() {
  if (!elements?.modal) return;

  const profile = getProfile();
  fillClassOptions();
  fillForm(profile);
  syncCopy(profile);

  elements.modal.hidden = false;
  window.setTimeout(() => elements.name.focus(), 40);
}

function closeModal() {
  if (!elements?.modal || elements.modal.hidden) return;
  elements.modal.hidden = true;
  showError('');
  window.dispatchEvent(new CustomEvent('mobkit:profile-closed'));
}

function finish(profile) {
  updateChrome(profile);
  closeModal();
  window.dispatchEvent(new CustomEvent('mobkit:profile-saved', { detail: profile }));
}

function handleSubmit(event) {
  event.preventDefault();
  if (!elements) return;

  const name = elements.name.value.trim();
  const studentClass = elements.studentClass.value;
  const subjects = elements.subjects.value
    .split(',')
    .map((subject) => subject.trim())
    .filter(Boolean);
  const goal = Number.parseInt(elements.goal.value, 10);

  if (!CLASS_OPTIONS.includes(studentClass)) {
    showError('Choose your class first.');
    return;
  }
  if (!Number.isFinite(goal) || goal < 5 || goal > 200) {
    showError('Set a daily goal between 5 and 200 AI actions.');
    return;
  }

  const profile = saveProfile({ name, studentClass, subjects, dailyGoal: goal });
  updateChrome(profile);
  toast(
    name ? `Profile saved. Welcome, ${name.split(/\s+/)[0]}.` : 'Profile saved. Your dashboard is ready.',
    'success',
    3500,
  );
  finish(profile);
}

function skip() {
  if (firstRun) {
    const profile = saveProfile({ studentClass: 'Class 10', subjects: [], dailyGoal: 30 });
    updateChrome(profile);
    toast('You can add your class and subjects anytime from Dashboard or Profile.', 'info', 5000);
    finish(profile);
  } else {
    closeModal();
  }
}

export function initProfile() {
  const modal = document.getElementById('profileModal');
  const form = document.getElementById('profileForm');
  const name = document.getElementById('profileName');
  const studentClass = document.getElementById('profileClass');
  const subjects = document.getElementById('profileSubjects');
  const goal = document.getElementById('profileGoal');
  const error = document.getElementById('profileError');
  const save = document.getElementById('profileSave');
  const skipButton = document.getElementById('profileSkip');
  const close = document.getElementById('profileClose');
  const title = document.getElementById('profileTitle');
  const intro = document.getElementById('profileIntro');

  if (
    !modal || !form || !name || !studentClass || !subjects || !goal || !error ||
    !save || !skipButton || !close || !title || !intro
  ) {
    return;
  }

  elements = {
    modal, form, name, studentClass, subjects, goal, error, save,
    skip: skipButton, close, title, intro,
  };

  fillClassOptions();

  const datalist = document.getElementById('profileSubjectList');
  if (datalist && !datalist.children.length) {
    for (const subject of SUBJECT_SUGGESTIONS) {
      const option = document.createElement('option');
      option.value = subject;
      datalist.appendChild(option);
    }
  }

  form.addEventListener('submit', handleSubmit);
  skipButton.addEventListener('click', skip);
  close.addEventListener('click', skip);

  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) closeModal();
  });

  document.getElementById('profileBtn')?.addEventListener('click', openProfileModal);
  document.getElementById('dashEditProfile')?.addEventListener('click', openProfileModal);

  window.addEventListener('mobkit:profile-changed', (event) => {
    updateChrome(event.detail || getProfile());
  });

  const profile = getProfile();
  updateChrome(profile);

  if (!profile) {
    window.setTimeout(() => {
      const lastFocused = document.activeElement;
      openProfileModal();
      if (lastFocused instanceof HTMLElement) lastFocused.blur();
    }, 350);
  }
}
