// Recent study activity: renders the Recents list and reopens saved work.

import { getActivities } from './store.js';
import { showStudyPanel, toast } from './ui.js';

const ICONS = {
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.9 8.9 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5Z"></path></svg>',
  notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"></path><path d="M14 2v6h6"></path><path d="M8 13h8M8 17h5"></path></svg>',
  test: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><path d="m9 14 2 2 4-4"></path></svg>',
  study: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"></path></svg>',
};

const TYPE_LABELS = {
  chat: 'Doubt chat',
  notes: 'Short notes',
  test: 'Test',
  study: 'Study',
};

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  if (diffDays === 0) return `Today, ${time}`;
  if (diffDays === 1) return `Yesterday, ${time}`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function badgeFor(entry) {
  if (entry.type === 'test') {
    if (entry.status === 'completed') {
      const percent = Number(entry.data?.percent);
      return Number.isFinite(percent) ? `${percent}%` : 'Done';
    }
    return 'In progress';
  }
  return TYPE_LABELS[entry.type] || 'Study';
}

function openActivity(entry) {
  if (entry.type === 'chat') {
    const messages = entry.data?.messages;
    if (!Array.isArray(messages) || !messages.length) {
      toast('That chat has no saved messages.', 'info');
      return;
    }
    showStudyPanel('chat');
    window.dispatchEvent(
      new CustomEvent('mobkit:restore-chat', {
        detail: { messages, sessionId: entry.data?.sessionId || '' },
      }),
    );
    return;
  }

  if (entry.type === 'notes') {
    const notes = entry.data?.notes;
    if (!notes?.sections?.length) {
      toast('Those notes could not be reopened.', 'info');
      return;
    }
    showStudyPanel('notes');
    window.dispatchEvent(
      new CustomEvent('mobkit:restore-notes', {
        detail: { notes, meta: entry.data?.meta || {} },
      }),
    );
    return;
  }

  if (entry.type === 'test') {
    const quiz = entry.data?.quiz;
    if (!quiz?.questions?.length) {
      toast('That test could not be reopened.', 'info');
      return;
    }
    showStudyPanel('test');
    window.dispatchEvent(
      new CustomEvent('mobkit:restore-test', {
        detail: { quiz, id: entry.id },
      }),
    );
    return;
  }

  toast('Open Study to continue.', 'info');
}

function buildItem(entry) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = `recent-item recent-${entry.type}`;
  item.dataset.activityId = entry.id;

  const icon = document.createElement('span');
  icon.className = 'recent-icon';
  icon.innerHTML = ICONS[entry.type] || ICONS.study;

  const copy = document.createElement('span');
  copy.className = 'recent-copy';

  const title = document.createElement('strong');
  title.textContent = entry.title;

  const meta = document.createElement('span');
  meta.className = 'recent-meta';
  const typeLabel = document.createElement('span');
  typeLabel.className = 'recent-type';
  typeLabel.textContent = TYPE_LABELS[entry.type] || 'Study';
  const when = document.createElement('span');
  when.textContent = formatWhen(entry.updatedAt);
  meta.append(typeLabel, when);

  copy.append(title, meta);

  if (entry.preview) {
    const preview = document.createElement('span');
    preview.className = 'recent-preview';
    preview.textContent = entry.preview;
    copy.append(preview);
  }

  const side = document.createElement('span');
  side.className = 'recent-side';

  const badge = document.createElement('span');
  badge.className = `recent-badge ${entry.type}`;
  badge.textContent = badgeFor(entry);
  side.append(badge);

  const arrow = document.createElement('span');
  arrow.className = 'recent-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"></path></svg>';
  side.append(arrow);

  item.append(icon, copy, side);
  item.addEventListener('click', () => openActivity(entry));
  return item;
}

export function renderRecents(container, { filter = 'all', limit = 10 } = {}) {
  if (!container) return;

  const all = getActivities();
  const entries = all
    .filter((entry) => filter === 'all' || entry.type === filter)
    .slice(0, limit);

  container.innerHTML = '';

  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'recents-empty';
    empty.innerHTML = `
      <span class="recents-empty-icon">${ICONS.study}</span>
      <strong>No recent study yet</strong>
      <p>Ask a doubt, make notes, or take a test — everything you study shows up here so you can pick it up again.</p>
    `;
    container.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    container.appendChild(buildItem(entry));
  }
}

export function initHistory() {
  // Recents are rendered by the dashboard; nothing else to boot.
}
