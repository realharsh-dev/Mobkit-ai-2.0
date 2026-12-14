// Doubt chat column with streamed replies and saved recents.

import { streamChat } from './api.js';
import { renderMarkdown } from './markdown.js';
import { addActivity, getProfile, uid } from './store.js';
import { $, autoGrow, escapeHtml, scrollToBottom, toast } from './ui.js';

const STORAGE_KEY = 'mobkit.chat.v1';
const SESSION_KEY = 'mobkit.chat.session.v1';
const MAX_MESSAGES = 60;

const STARTER_PROMPTS = [
  {
    label: 'Explain photosynthesis',
    prompt: 'Explain photosynthesis in simple words, with a quick example.',
  },
  {
    label: 'Solve 2x + 5 = 17',
    prompt: 'Help me solve 2x + 5 = 17 step by step. Explain each step.',
  },
  {
    label: 'Quiz me on WW2',
    prompt: 'Ask me three quick questions about the causes of World War II, one at a time.',
  },
  {
    label: 'How do I revise better?',
    prompt: 'Give me a simple, realistic revision plan for a test in three days.',
  },
];

let messages = [];
let sending = false;
let lastError = '';
let elements = null;
let sessionId = '';

function readSessionId() {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function writeSessionId(value) {
  try {
    if (value) localStorage.setItem(SESSION_KEY, value);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

function startSession() {
  sessionId = uid('chat');
  writeSessionId(sessionId);
  return sessionId;
}

function loadMessages() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(stored)) return [];
    return stored
      .filter(
        (message) =>
          message &&
          (message.role === 'user' || message.role === 'assistant') &&
          typeof message.text === 'string' &&
          message.text.trim() &&
          !message.error,
      )
      .slice(-MAX_MESSAGES);
  } catch {
    return [];
  }
}

function saveMessages() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_MESSAGES)));
  } catch {
    /* Local storage can be full or blocked; the chat still works in memory. */
  }
}

function recordChatHistory(preview = '') {
  if (!messages.some((message) => message.role === 'user')) return;

  const firstUser = messages.find((message) => message.role === 'user');
  const lastReply =
    preview ||
    [...messages].reverse().find((message) => message.role === 'assistant')?.text ||
    '';

  addActivity({
    id: `chat:${sessionId}`,
    type: 'chat',
    title: String(firstUser?.text || 'Doubt chat').slice(0, 90),
    subtitle: 'Doubt chat',
    preview: String(lastReply).slice(0, 160),
    data: {
      sessionId,
      messages: messages.slice(-14),
    },
  });
}

function buildAvatar() {
  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  const logo = document.createElement('img');
  logo.src = 'logo.svg';
  logo.alt = '';
  avatar.appendChild(logo);
  return avatar;
}

function buildMessage(message) {
  const wrapper = document.createElement('div');
  wrapper.className = `msg ${message.role === 'assistant' ? 'ai' : 'user'}`;

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  if (message.role === 'assistant') {
    bubble.innerHTML = renderMarkdown(message.text);
  } else {
    bubble.textContent = message.text;
  }

  if (message.role === 'assistant') {
    wrapper.append(buildAvatar(), bubble);
  } else {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.textContent = 'You';
    avatar.setAttribute('aria-hidden', 'true');
    wrapper.append(avatar, bubble);
  }

  return wrapper;
}

function buildStreamBubble() {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg ai';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble streaming';
  bubble.innerHTML = '<span class="stream-placeholder">MobKit AI is answering…</span>';

  wrapper.append(buildAvatar(), bubble);
  return { wrapper, bubble };
}

function buildTyping() {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg ai';
  wrapper.setAttribute('aria-label', 'MobKit AI is thinking');

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML =
    '<div class="msg-typing" aria-hidden="true"><i></i><i></i><i></i></div>';

  wrapper.append(buildAvatar(), bubble);
  return wrapper;
}

function buildError() {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg ai error';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = `<p><strong>That didn't go through.</strong> ${escapeHtml(lastError)}</p>`;

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'retry-btn';
  retry.textContent = 'Try again';
  retry.addEventListener('click', () => {
    lastError = '';
    requestReply();
  });

  bubble.appendChild(retry);
  wrapper.append(buildAvatar(), bubble);
  return wrapper;
}

function buildWelcome() {
  const wrapper = document.createElement('div');
  wrapper.className = 'chat-welcome';

  const profile = getProfile();
  const hello = profile?.name
    ? `Hey ${profile.name.split(/\s+/)[0]}, I'm MobKit AI.`
    : "Hey, I'm MobKit AI.";

  wrapper.innerHTML = `
    <div class="welcome-orb"><img src="logo.svg" alt=""></div>
    <h3>${escapeHtml(hello)}</h3>
    <p>Stuck on something? Ask me anything — I'll break it down step by step.</p>
    <div class="chat-chips">
      ${STARTER_PROMPTS.map(
        (item) =>
          `<button type="button" class="chat-chip" data-prompt="${escapeHtml(item.prompt)}">${escapeHtml(item.label)}</button>`,
      ).join('')}
    </div>
    <div class="welcome-foot">Powered by Gemini · can make mistakes, so double-check the facts</div>
  `;

  for (const button of wrapper.querySelectorAll('[data-prompt]')) {
    button.addEventListener('click', () => sendText(button.dataset.prompt || ''));
  }

  return wrapper;
}

function render() {
  if (!elements) return;

  elements.body.innerHTML = '';

  if (!messages.length) {
    elements.body.appendChild(buildWelcome());
  } else {
    for (const message of messages) {
      elements.body.appendChild(buildMessage(message));
    }
  }

  if (sending) elements.body.appendChild(buildTyping());
  if (lastError && !sending) elements.body.appendChild(buildError());

  scrollToBottom(elements.body);
  updateComposer();
}

function updateComposer() {
  if (!elements) return;
  elements.send.disabled = sending;
  elements.form.setAttribute('aria-busy', String(sending));
}

async function requestReply() {
  if (sending) return;

  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
  if (!lastUserMessage) return;

  sending = true;
  lastError = '';
  render();

  // Replace the typing dots with a live bubble as soon as the stream starts.
  const typing = elements.body.querySelector('.msg-typing');
  typing?.closest('.msg')?.remove();

  const stream = buildStreamBubble();
  elements.body.appendChild(stream.wrapper);
  scrollToBottom(elements.body);

  let streamed = '';

  const onChunk = (chunk) => {
    if (!chunk) return;
    streamed += chunk;
    stream.bubble.innerHTML = renderMarkdown(streamed);
    scrollToBottom(elements.body);
  };

  try {
    const history = messages
      .filter((message) => !message.error)
      .slice(-24)
      .map(({ role, text }) => ({ role, text }));

    const profile = getProfile();
    const data = await streamChat(
      {
        messages: history,
        studentClass: profile?.studentClass || '',
      },
      onChunk,
    );

    const reply = (streamed || data?.reply || '').trim();
    if (!reply) throw new Error('The AI returned an empty reply. Please try again.');

    messages.push({ role: 'assistant', text: reply });
    saveMessages();
    recordChatHistory(reply);
  } catch (error) {
    lastError = error?.message || 'Something went wrong. Please try again.';
    stream.wrapper.remove();
  } finally {
    sending = false;
    render();
  }
}

function sendText(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text || sending) return;

  if (!sessionId) startSession();

  messages.push({ role: 'user', text });
  lastError = '';
  saveMessages();

  if (elements?.input) {
    elements.input.value = '';
    elements.input.style.height = 'auto';
  }

  render();
  requestReply();
}

function resetChat() {
  if (sending) return;
  if (!messages.length && !lastError) return;
  if (!window.confirm('Clear this conversation? Your recents stay saved.')) return;

  messages = [];
  lastError = '';
  startSession();

  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }

  render();
  elements.input.focus();
  toast('Chat cleared. Your earlier chats are still in Recents.', 'success');
}

export function initChat() {
  const form = document.getElementById('chatForm');
  const input = document.getElementById('chatInput');
  const body = document.getElementById('chatMessages');
  const send = document.getElementById('chatSend');
  const reset = document.getElementById('chatReset');

  if (!form || !input || !body || !send || !reset) return;

  elements = { form, input, body, send };

  sessionId = readSessionId();
  if (!sessionId) startSession();

  messages = loadMessages();
  autoGrow(input, 116);
  render();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendText(input.value);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  reset.addEventListener('click', resetChat);

  window.addEventListener('mobkit:restore-chat', (event) => {
    const detail = event.detail || {};
    const restored = Array.isArray(detail.messages)
      ? detail.messages
          .filter(
            (message) =>
              message &&
              (message.role === 'user' || message.role === 'assistant') &&
              typeof message.text === 'string' &&
              message.text.trim(),
          )
          .slice(-MAX_MESSAGES)
      : [];

    if (!restored.length) return;

    messages = restored;
    sessionId = detail.sessionId || startSession();
    writeSessionId(sessionId);
    lastError = '';
    sending = false;

    saveMessages();
    render();
    elements.input.focus();
    toast('Earlier chat loaded. Ask a follow-up anytime.', 'info', 3500);
  });
}
