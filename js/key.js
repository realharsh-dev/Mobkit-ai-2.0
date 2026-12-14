// Gemini key onboarding and connection status.

import { getMode, getServerHealth } from './api.js';
import {
  clearKey,
  getKey,
  getModel,
  listModels,
  maskKey,
  prettyModel,
  saveKey,
  saveModel,
  validateKey,
  DEFAULT_MODEL,
} from './gemini.js';
import { hasProfile } from './store.js';
import { setStatus, toast } from './ui.js';

let elements = null;
let lastFocused = null;

function showError(message) {
  if (!elements?.error) return;
  elements.error.textContent = message;
  elements.error.hidden = !message;
}

function currentModelLabel() {
  return prettyModel(getModel() || DEFAULT_MODEL);
}

function updateGuide() {
  if (!elements) return;

  const key = getKey();
  const row = document.getElementById('guideKeyRow');
  const text = document.getElementById('guideKeyText');
  const button = document.getElementById('guideKeyBtn');
  const guideModel = document.getElementById('guideModel');

  if (elements.mode === 'server') {
    if (row) row.hidden = true;
    return;
  }

  if (row) row.hidden = false;
  if (text) {
    text.textContent = key ? `Saved on this device · ${maskKey(key)}` : 'No key added yet';
  }
  if (button) button.textContent = key ? 'Manage key' : 'Add key';
  if (guideModel) guideModel.textContent = key ? currentModelLabel() : 'Your Gemini key';
}

function syncStatus() {
  if (!elements) return;

  if (elements.mode === 'server') return;

  if (getKey()) {
    setStatus(
      'online',
      'AI ready',
      `Using your Gemini key · ${currentModelLabel()}`,
    );
  } else {
    setStatus('key', 'Add API key', 'Add your free Gemini key to start.');
  }
}

function fillModels(models, selected) {
  if (!elements?.model) return;

  const options = models?.length
    ? models
    : [
        { id: DEFAULT_MODEL, label: 'Gemini 3.5 Flash' },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
      ];

  elements.model.innerHTML = '';

  for (const model of options) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.label || prettyModel(model.id);
    elements.model.appendChild(option);
  }

  const wanted = selected || getModel();
  if (wanted && !options.some((model) => model.id === wanted)) {
    const option = document.createElement('option');
    option.value = wanted;
    option.textContent = prettyModel(wanted);
    elements.model.appendChild(option);
  }
  if (wanted) elements.model.value = wanted;
}

async function refreshModels() {
  const key = getKey();
  if (!key || !elements?.modelRow) return;

  elements.modelRow.hidden = false;
  elements.model.innerHTML = '<option>Checking your key…</option>';
  elements.model.disabled = true;

  try {
    const models = await listModels(key);
    fillModels(models, getModel());
  } catch {
    fillModels(null, getModel());
  } finally {
    elements.model.disabled = false;
  }
}

function syncModalCopy() {
  if (!elements) return;

  const key = getKey();
  elements.title.textContent = key ? 'Gemini settings' : 'Connect Gemini';
  elements.current.hidden = !key;
  if (elements.steps) elements.steps.hidden = Boolean(key);
  if (elements.note) elements.note.hidden = Boolean(key);

  if (key) {
    elements.currentValue.textContent = maskKey(key);
    elements.currentModel.textContent = currentModelLabel();
  }

  elements.input.placeholder = key
    ? 'Paste a new key to replace the saved one'
    : 'Paste your AI Studio key (starts with AIza…)';
  elements.save.textContent = key ? 'Save changes' : 'Save key';
  elements.remove.hidden = !key;
  showError('');
}

function closeModal() {
  if (!elements?.modal || elements.modal.hidden) return;

  elements.modal.hidden = true;
  elements.input.value = '';
  elements.input.type = 'password';
  elements.show.textContent = 'Show';

  if (!getKey()) syncStatus();

  if (lastFocused instanceof HTMLElement) lastFocused.focus();
}

async function openModal() {
  if (!elements?.modal) return;

  const mode = await getMode();
  elements.mode = mode;

  if (mode === 'server') {
    const health = getServerHealth();
    toast(
      `Using the local server key${health?.model ? ` · ${prettyModel(health.model)}` : ''}.`,
      'info',
    );
    return;
  }

  const guide = document.getElementById('guideModal');
  if (guide) guide.hidden = true;

  lastFocused = document.activeElement;
  syncModalCopy();
  elements.modal.hidden = false;
  elements.input.focus();

  if (getKey()) refreshModels();
  else {
    elements.modelRow.hidden = true;
    fillModels(null, DEFAULT_MODEL);
  }
}

function setBusy(busy) {
  if (!elements) return;

  elements.input.disabled = busy;
  elements.show.disabled = busy;
  if (elements.paste) elements.paste.disabled = busy;
  elements.model.disabled = busy;
  elements.save.disabled = busy;
  elements.remove.disabled = busy;
  if (busy) elements.save.textContent = 'Checking key…';
  else elements.save.textContent = getKey() ? 'Save changes' : 'Save key';
}

async function handleSave(event) {
  event.preventDefault();
  if (!elements) return;

  const existing = getKey();
  const typed = elements.input.value.trim();
  const key = typed || existing;

  if (!key) {
    showError('Paste your Gemini API key first.');
    elements.input.focus();
    return;
  }

  showError('');
  setBusy(true);

  try {
    const result = await validateKey(key);
    let selected = elements.model.value;

    if (!result.models.some((model) => model.id === selected)) {
      selected = result.model;
    }
    if (!selected) selected = result.model || DEFAULT_MODEL;

    saveKey(key);
    saveModel(selected);
    elements.input.value = '';
    elements.mode = 'static';

    updateGuide();
    syncStatus();

    const guideModel = document.getElementById('guideModel');
    if (guideModel) guideModel.textContent = prettyModel(selected);

    elements.currentValue.textContent = maskKey(key);
    elements.currentModel.textContent = prettyModel(selected);

    toast(
      result.warning || 'Gemini key saved. You are ready to study.',
      result.warning ? 'info' : 'success',
      result.warning ? 6500 : 4000,
    );
    closeModal();
  } catch (error) {
    showError(error?.message || 'That key could not be checked. Try again.');
    elements.input.focus();
  } finally {
    setBusy(false);
  }
}

function handleRemove() {
  if (!getKey()) return;
  if (!window.confirm('Remove the saved Gemini key from this browser?')) return;

  clearKey();
  elements.input.value = '';
  updateGuide();
  syncStatus();

  const guideModel = document.getElementById('guideModel');
  if (guideModel) guideModel.textContent = 'Your Gemini key';

  closeModal();
  toast('Gemini key removed from this browser.', 'info');
}

export function initKey() {
  const modal = document.getElementById('keyModal');
  const form = document.getElementById('keyForm');
  const input = document.getElementById('keyInput');
  const show = document.getElementById('keyShow');
  const paste = document.getElementById('keyPaste');
  const steps = modal?.querySelector('.key-steps');
  const note = modal?.querySelector('.key-note');
  const model = document.getElementById('keyModel');
  const modelRow = document.getElementById('keyModelRow');
  const save = document.getElementById('keySave');
  const remove = document.getElementById('keyRemove');
  const close = document.getElementById('keyClose');
  const title = document.getElementById('keyTitle');
  const current = document.getElementById('keyCurrent');
  const currentValue = document.getElementById('keyCurrentValue');
  const currentModel = document.getElementById('keyCurrentModel');
  const error = document.getElementById('keyError');

  if (
    !modal || !form || !input || !show || !model || !modelRow || !save ||
    !remove || !close || !title || !current || !currentValue || !currentModel || !error
  ) {
    return;
  }

  elements = {
    modal, form, input, show, paste, steps, note, model, modelRow, save, remove,
    close, title, current, currentValue, currentModel, error,
    mode: 'static',
  };

  form.addEventListener('submit', handleSave);
  close.addEventListener('click', closeModal);
  remove.addEventListener('click', handleRemove);

  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) closeModal();
  });

  show.addEventListener('click', () => {
    const visible = input.type === 'text';
    input.type = visible ? 'password' : 'text';
    show.textContent = visible ? 'Show' : 'Hide';
    input.focus();
  });

  paste?.addEventListener('click', async () => {
    showError('');
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        showError('Your clipboard is empty. Copy the key from AI Studio first.');
        return;
      }
      input.value = text;
      input.type = 'text';
      show.textContent = 'Hide';
      input.focus();
      toast('Key pasted. Save it to connect Gemini.', 'info', 3000);
    } catch {
      showError('Clipboard access was blocked. Click the key field and paste with Ctrl+V.');
      input.focus();
    }
  });

  document.getElementById('statusPill')?.addEventListener('click', openModal);
  document.getElementById('guideKeyBtn')?.addEventListener('click', openModal);

  window.addEventListener('mobkit:key-required', openModal);

  getMode().then((mode) => {
    elements.mode = mode;
    updateGuide();

    if (mode !== 'static') return;
    if (getKey()) {
      syncStatus();
      return;
    }

    const promptForKey = () => {
      window.setTimeout(() => {
        if (!getKey() && elements.modal.hidden) openModal();
      }, 500);
    };

    if (hasProfile()) {
      promptForKey();
    } else {
      // Let the study profile finish first, then ask for the key.
      window.addEventListener('mobkit:profile-closed', promptForKey, { once: true });
    }
  });
}
