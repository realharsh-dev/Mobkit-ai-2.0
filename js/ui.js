// Small shared UI helpers for MobKit AI.

import { getMode, getServerHealth } from './api.js';
import { getKey, getModel } from './gemini.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function toast(message, type = 'info', duration = 4200) {
  const host = document.getElementById('toasts');
  if (!host) return;

  const node = el('div', `toast ${type}`, message);
  host.appendChild(node);

  while (host.children.length > 3) {
    host.firstElementChild?.remove();
  }

  window.setTimeout(() => {
    node.classList.add('leaving');
    window.setTimeout(() => node.remove(), 200);
  }, duration);
}

export function setStatus(state, text, title = '') {
  const pill = document.getElementById('statusPill');
  const label = document.getElementById('statusText');
  if (!pill || !label) return;
  pill.dataset.state = state;
  label.textContent = text;
  pill.title = title || text;
}

export function prettyModel(id) {
  const known = {
    'gemini-3.5-flash': 'Gemini 3.5 Flash',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
    'gemini-2.5-flash': 'Gemini 2.5 Flash',
    'gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite',
    'gemini-flash-latest': 'Gemini Flash',
    'gemini-flash-lite-latest': 'Gemini Flash Lite',
    'gemini-3.8-flash': 'Gemini 3.8 Flash',
  };
  if (known[id]) return known[id];
  return String(id || 'Gemini')
    .replace(/^gemini-/, 'Gemini ')
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export async function checkHealth() {
  const mode = await getMode();
  const guideModel = document.getElementById('guideModel');

  if (mode === 'server') {
    const data = getServerHealth();

    if (!data?.ok) {
      setStatus('offline', 'API key missing', 'Add GEMINI_API_KEY to .env and restart.');
    } else {
      setStatus('online', 'AI ready', `Connected to ${prettyModel(data.model)}`);
    }

    if (guideModel && data?.model) guideModel.textContent = prettyModel(data.model);
    return data;
  }

  if (getKey()) {
    const model = getModel();
    setStatus('online', 'AI ready', `Using your Gemini key · ${prettyModel(model)}`);
    if (guideModel) guideModel.textContent = prettyModel(model);
    return { ok: true, model, mode: 'static' };
  }

  setStatus('key', 'Add API key', 'Add your free Gemini key to start.');
  if (guideModel) guideModel.textContent = 'Your Gemini key';
  return { ok: false, model: '', mode: 'static' };
}

let lastStudyPanel = 'chat';

function syncViewTabs(activeView, activePanel = lastStudyPanel) {
  for (const tab of $$('.mobile-tab')) {
    const isActive =
      activeView === 'dashboard'
        ? tab.dataset.tab === 'dashboard'
        : tab.dataset.tab === activePanel;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  }

  for (const button of $$('.view-tab')) {
    const isActive = button.dataset.view === activeView;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-selected', String(isActive));
  }
}

export function showStudyPanel(name = 'chat') {
  const panelName = ['chat', 'notes', 'test'].includes(name) ? name : 'chat';
  lastStudyPanel = panelName;

  const workspace = document.querySelector('.workspace');
  const dashboard = document.getElementById('dashboardView');
  if (dashboard) dashboard.hidden = true;
  if (workspace) workspace.hidden = false;

  for (const panel of $$('.panel')) {
    panel.classList.toggle('active', panel.id === `panel-${panelName}`);
  }

  syncViewTabs('study', panelName);
}

export function showDashboard() {
  const workspace = document.querySelector('.workspace');
  const dashboard = document.getElementById('dashboardView');
  if (!dashboard) return;

  dashboard.hidden = false;
  if (workspace) workspace.hidden = true;

  syncViewTabs('dashboard');
  dashboard.scrollTop = 0;
  window.dispatchEvent(new CustomEvent('mobkit:dashboard-shown'));
}

export function initViews() {
  for (const tab of $$('.mobile-tab')) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      if (target === 'dashboard') showDashboard();
      else showStudyPanel(target);
    });
  }

  for (const button of $$('.view-tab')) {
    button.addEventListener('click', () => {
      if (button.dataset.view === 'dashboard') showDashboard();
      else showStudyPanel(lastStudyPanel);
    });
  }
}

export const initMobileTabs = initViews;

export function initGuideModal() {
  const modal = document.getElementById('guideModal');
  const openButton = document.getElementById('guideBtn');
  const closeButton = document.getElementById('guideClose');
  if (!modal || !openButton || !closeButton) return;

  let lastFocused = null;

  const open = () => {
    lastFocused = document.activeElement;
    modal.hidden = false;
    closeButton.focus();
  };

  const close = () => {
    modal.hidden = true;
    if (lastFocused instanceof HTMLElement) lastFocused.focus();
  };

  openButton.addEventListener('click', open);
  closeButton.addEventListener('click', close);

  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) close();
  });
}

export function autoGrow(textarea, maxHeight = 132) {
  if (!textarea) return;

  const resize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  };

  textarea.addEventListener('input', resize);
  resize();
}

export function scrollToBottom(container) {
  if (!container) return;
  window.requestAnimationFrame(() => {
    container.scrollTop = container.scrollHeight;
  });
}

export function scrollPanelToTop(container) {
  if (!container) return;
  window.requestAnimationFrame(() => {
    container.scrollTop = 0;
  });
}

export function rotateStatus(element, messages, interval = 1800) {
  if (!element) return () => {};
  let index = 0;
  element.textContent = messages[0];

  const timer = window.setInterval(() => {
    index = (index + 1) % messages.length;
    element.textContent = messages[index];
  }, interval);

  return () => window.clearInterval(timer);
}

export function formatDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('That file could not be opened.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error('That photo could not be opened. Try a JPG, PNG or WEBP photo.'));
    image.src = source;
  });
}

export async function compressImage(file, maxDimension = 1600, quality = 0.85) {
  if (!file || !String(file.type).startsWith('image/')) {
    throw new Error('Please choose a photo file.');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('That photo is larger than 20 MB. Try a smaller one.');
  }

  const source = await readFileAsDataUrl(file);
  const image = await loadImage(source);

  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  return canvas.toDataURL('image/jpeg', quality);
}
