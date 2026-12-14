// Short notes column + browser-readable preview.

import { api } from './api.js';
import { downloadNotesPdf } from './pdf.js';
import { addActivity, classToLevel, getProfile } from './store.js';
import {
  $,
  copyText,
  el,
  formatDate,
  rotateStatus,
  scrollPanelToTop,
  toast,
} from './ui.js';

const STORAGE_KEY = 'mobkit.notes.v1';

const LOADING_MESSAGES = [
  'Reading your lesson…',
  'Picking out the key ideas…',
  'Structuring your notes…',
  'Adding the finishing touches…',
];

let state = { notes: null, meta: null };
let detail = 'compact';
let generating = false;
let elements = null;

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (stored?.notes?.title && Array.isArray(stored.notes.sections) && stored.notes.sections.length) {
      state = stored;
    }
  } catch {
    state = { notes: null, meta: null };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage limits */
  }
}

function docHeading(number, title) {
  const head = el('div', 'doc-section-head');
  head.append(el('span', 'doc-section-num', number), el('h3', '', title));
  return head;
}

function renderResult() {
  if (!elements || !state.notes) return;

  const notes = state.notes;
  const meta = state.meta || {};
  const doc = elements.doc;
  doc.innerHTML = '';

  doc.append(el('div', 'doc-eyebrow', `Short notes · ${meta.level || 'High school'}`));
  doc.append(el('h2', 'doc-title', notes.title));

  const metaRow = el('div', 'doc-meta');
  metaRow.append(el('span', 'doc-pill', notes.subject || 'General'));
  if (meta.generatedAt) metaRow.append(el('span', 'doc-date', formatDate(meta.generatedAt)));
  metaRow.append(el('span', 'doc-date', meta.detail === 'detailed' ? 'Detailed' : 'Compact'));
  doc.append(metaRow);

  if (notes.summary) doc.append(el('p', 'doc-summary', notes.summary));

  (notes.sections || []).forEach((section, index) => {
    const block = el('section', 'doc-section');
    block.append(docHeading(String(index + 1).padStart(2, '0'), section.heading));

    const list = el('ul', 'doc-bullets');
    for (const bullet of section.bullets || []) list.append(el('li', '', bullet));
    block.append(list);
    doc.append(block);
  });

  if (notes.keyTerms?.length) {
    const block = el('section', 'doc-section');
    block.append(docHeading('Aa', 'Key terms'));

    const terms = el('div', 'doc-terms');
    for (const item of notes.keyTerms) {
      const row = el('div', 'doc-term');
      row.append(el('div', 'doc-term-name', item.term), el('div', 'doc-term-def', item.definition));
      terms.append(row);
    }
    block.append(terms);
    doc.append(block);
  }

  if (notes.recap?.length) {
    const recap = el('div', 'doc-recap');
    recap.append(el('div', 'doc-recap-title', 'Quick recap'));

    const list = el('ul');
    for (const item of notes.recap) list.append(el('li', '', item));
    recap.append(list);
    doc.append(recap);
  }

  const brand = el('div', 'doc-brand');
  const logo = document.createElement('img');
  logo.src = 'logo.svg';
  logo.alt = '';

  const brandText = el('div', 'doc-brand-text');
  brandText.append(el('strong', '', 'Made with MobKit AI'), el('span', '', 'Clear notes, better revision'));

  brand.append(logo, brandText);
  if (meta.generatedAt) brand.append(el('span', 'doc-brand-date', formatDate(meta.generatedAt)));
  doc.append(brand);
}

function showSetup() {
  elements.result.hidden = true;
  elements.loading.hidden = true;
  elements.setup.hidden = false;
  scrollPanelToTop(elements.body);
}

function showResult({ scroll = true } = {}) {
  renderResult();
  elements.setup.hidden = true;
  elements.loading.hidden = true;
  elements.result.hidden = false;
  if (scroll) scrollPanelToTop(elements.body);
}

function setDetail(value) {
  detail = value === 'detailed' ? 'detailed' : 'compact';
  if (!elements) return;

  for (const button of elements.detailGroup.querySelectorAll('button')) {
    const isActive = button.dataset.value === detail;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

function notesToText() {
  const notes = state.notes;
  if (!notes) return '';

  const meta = state.meta || {};
  const lines = [notes.title, `${notes.subject || 'General'}  |  ${meta.level || 'High school'}`];
  if (meta.generatedAt) lines.push(formatDate(meta.generatedAt));
  lines.push('');

  if (notes.summary) lines.push('SUMMARY', notes.summary, '');

  (notes.sections || []).forEach((section, index) => {
    lines.push(`${index + 1}. ${section.heading}`);
    for (const bullet of section.bullets || []) lines.push(`- ${bullet}`);
    lines.push('');
  });

  if (notes.keyTerms?.length) {
    lines.push('KEY TERMS');
    for (const item of notes.keyTerms) lines.push(`${item.term}: ${item.definition}`);
    lines.push('');
  }

  if (notes.recap?.length) {
    lines.push('QUICK RECAP');
    for (const item of notes.recap) lines.push(`- ${item}`);
    lines.push('');
  }

  lines.push('Made with MobKit AI');
  return lines.join('\n');
}

async function generateNotes(event) {
  event.preventDefault();
  if (generating) return;

  const topic = elements.topic.value.trim();
  if (!topic) {
    toast('Add a topic for your notes.', 'error');
    elements.topic.focus();
    return;
  }

  generating = true;
  const profile = getProfile();
  const request = {
    topic,
    description: elements.source.value.trim(),
    level: elements.level.value,
    detail,
    studentClass: profile?.studentClass || '',
  };

  elements.setup.hidden = true;
  elements.result.hidden = true;
  elements.loading.hidden = false;
  scrollPanelToTop(elements.body);

  const stopRotation = rotateStatus(elements.loadingText, LOADING_MESSAGES);

  try {
    const data = await api('/api/notes', request, { timeout: 240_000 });
    if (!data?.notes?.sections?.length) {
      throw new Error('The AI sent back incomplete notes. Please try again.');
    }

    state = {
      notes: data.notes,
      meta: {
        topic,
        level: data.level || request.level,
        studentClass: profile?.studentClass || '',
        detail: data.detail || detail,
        generatedAt: new Date().toISOString(),
        model: data.model || '',
      },
    };

    addActivity({
      type: 'notes',
      title: data.notes.title,
      subtitle: `${data.notes.subject || 'General'} · ${topic}`,
      preview: data.notes.summary || `${data.notes.sections.length} sections of revision notes`,
      status: 'completed',
      data: { notes: data.notes, meta: state.meta },
    });

    saveState();
    showResult();
    toast('Your notes are ready. Download the PDF when you are.', 'success', 5000);
  } catch (error) {
    elements.loading.hidden = true;
    elements.setup.hidden = false;
    elements.result.hidden = true;
    toast(error?.message || 'Could not create the notes. Please try again.', 'error', 6500);
  } finally {
    stopRotation();
    generating = false;
  }
}

async function downloadPdf() {
  if (!state.notes || !elements?.download) return;

  const button = elements.download;
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = 'Building PDF…';

  try {
    await downloadNotesPdf(state.notes, state.meta || {});
    toast('PDF downloaded. Check your Downloads folder.', 'success', 5000);
  } catch (error) {
    console.error(error);
    toast(error?.message || 'Could not build the PDF. Please try again.', 'error', 6500);
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

async function copyNotes() {
  if (!state.notes) return;
  const ok = await copyText(notesToText());
  toast(ok ? 'Notes copied as text.' : 'Could not copy the notes.', ok ? 'success' : 'error');
}

export function initNotes() {
  const form = document.getElementById('notesForm');
  const setup = document.getElementById('notesSetup');
  const result = document.getElementById('notesResult');
  const loading = document.getElementById('notesLoading');
  const body = document.getElementById('notesBody');
  const doc = document.getElementById('notesDoc');
  const topic = document.getElementById('notesTopic');
  const source = document.getElementById('notesSource');
  const level = document.getElementById('notesLevel');
  const detailGroup = document.getElementById('notesDetail');
  const loadingText = document.getElementById('notesLoadingText');
  const back = document.getElementById('notesBack');
  const download = document.getElementById('notesDownload');
  const copy = document.getElementById('notesCopy');

  if (
    !form || !setup || !result || !loading || !body || !doc || !topic || !source || !level ||
    !detailGroup || !loadingText || !back || !download || !copy
  ) {
    return;
  }

  elements = {
    form, setup, result, loading, body, doc, topic, source, level,
    detailGroup, loadingText, back, download, copy,
  };

  loadState();

  const profile = getProfile();
  if (!state.notes && profile) {
    const preferred = classToLevel(profile.studentClass);
    const match = Array.from(level.options).find((option) => option.value === preferred);
    if (match) level.value = preferred;
  }

  if (state.notes) {
    if (state.meta?.topic) topic.value = state.meta.topic;
    if (state.meta?.level) {
      const match = Array.from(level.options).find((option) => option.value === state.meta.level);
      if (match) level.value = state.meta.level;
    }
    if (state.meta?.detail) setDetail(state.meta.detail);
    showResult({ scroll: false });
  } else {
    setDetail('compact');
  }

  for (const button of detailGroup.querySelectorAll('button')) {
    button.addEventListener('click', () => setDetail(button.dataset.value));
  }

  for (const chip of document.querySelectorAll('[data-notes-example]')) {
    chip.addEventListener('click', () => {
      topic.value = chip.dataset.notesExample || '';
      topic.dispatchEvent(new Event('input'));
      if (!source.value.trim()) source.focus();
      toast('Topic added. Add your lesson text, or generate right away.', 'info', 3200);
    });
  }

  form.addEventListener('submit', generateNotes);
  back.addEventListener('click', showSetup);
  download.addEventListener('click', downloadPdf);
  copy.addEventListener('click', copyNotes);

  window.addEventListener('mobkit:restore-notes', (event) => {
    const detail = event.detail || {};
    if (!detail.notes?.sections?.length) return;

    state = { notes: detail.notes, meta: detail.meta || {} };
    saveState();

    if (state.meta?.topic) topic.value = state.meta.topic;
    if (state.meta?.level) {
      const match = Array.from(level.options).find((option) => option.value === state.meta.level);
      if (match) level.value = state.meta.level;
    }
    if (state.meta?.detail) setDetail(state.meta.detail);

    showResult();
    toast('Saved notes loaded. You can download the PDF again.', 'info', 3500);
  });
}
