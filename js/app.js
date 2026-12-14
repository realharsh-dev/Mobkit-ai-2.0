// MobKit AI — boot the study workspace, dashboard and PWA shell.

import { initChat } from './chat.js';
import { initDashboard } from './dashboard.js';
import { initHistory } from './history.js';
import { initKey } from './key.js';
import { initNotes } from './notes.js';
import { initProfile } from './profile.js';
import { initTest } from './quiz.js';
import { checkHealth, initGuideModal, initMobileTabs } from './ui.js';

function initPWA() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        /* Offline support is optional; the app still works online. */
      });
    });
  }

  const button = document.getElementById('installBtn');
  if (!button) return;

  if (window.matchMedia?.('(display-mode: standalone)').matches) return;

  let deferred = null;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
    button.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!deferred) return;
    button.disabled = true;
    deferred.prompt();
    try {
      await deferred.userChoice;
    } catch {
      /* The prompt can be dismissed. */
    }
    deferred = null;
    button.hidden = true;
    button.disabled = false;
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    button.hidden = true;
  });
}

function boot() {
  initMobileTabs();
  initGuideModal();
  initProfile();
  initDashboard();
  initHistory();
  initKey();
  initChat();
  initNotes();
  initTest();
  checkHealth();
  initPWA();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
