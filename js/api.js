// API gateway: uses the local Node server when present, otherwise Gemini directly
// with the visitor's own key (static hosting).

import {
  staticChat,
  staticChatStream,
  staticGrade,
  staticNotes,
  staticQuiz,
  staticTimetable,
} from './gemini.js';
import { trackAiAction } from './store.js';

let modePromise = null;
let serverHealth = null;

async function detectMode() {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch('api/health', {
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.ok) {
      const type = response.headers.get('content-type') || '';
      if (type.includes('application/json')) {
        const data = await response.json();
        serverHealth = data;
        return 'server';
      }
    }
  } catch {
    /* No local server — this is the static, browser-key build. */
  } finally {
    window.clearTimeout(timer);
  }

  return 'static';
}

export function getMode() {
  if (!modePromise) modePromise = detectMode();
  return modePromise;
}

export function getServerHealth() {
  return serverHealth;
}

function serverEndpoint(path) {
  const endpoint = String(path || '')
    .replace(/^\/+/, '')
    .replace(/^api\//, '');
  return `api/${endpoint}`;
}

const STATIC_HANDLERS = {
  chat: staticChat,
  notes: staticNotes,
  quiz: staticQuiz,
  grade: staticGrade,
  timetable: staticTimetable,
};

export async function api(path, payload, { timeout = 180_000 } = {}) {
  const mode = await getMode();
  const endpoint = serverEndpoint(path).replace(/^api\//, '');

  if (mode === 'static') {
    const handler = STATIC_HANDLERS[endpoint];
    if (!handler) throw new Error('That action is not available in the browser version.');

    const result = await handler(payload);
    trackAiAction();
    return result;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(serverEndpoint(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data?.error || `The request failed (${response.status}).`);
    }

    trackAiAction();
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('The AI took too long to respond. Please try again.');
    }
    if (error instanceof TypeError) {
      throw new Error('Could not reach the MobKit server. Refresh the page and try again.');
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

// Streams chat tokens in static mode. The local server mode falls back to a
// normal request and delivers the reply in one chunk.
export async function streamChat(payload, onChunk) {
  const mode = await getMode();

  if (mode === 'static') {
    const result = await staticChatStream(payload, onChunk);
    trackAiAction();
    return result;
  }

  const data = await api('/api/chat', payload, { timeout: 120_000 });
  if (typeof data?.reply === 'string') onChunk(data.reply);
  return data;
}
