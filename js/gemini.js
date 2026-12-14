// Bring-your-own-key Gemini client for the static build.
// The key is stored only in this browser and sent only to Google.

import {
  AiError,
  GRADE_SCHEMA,
  GRADE_SYSTEM,
  MCQ_SCHEMA,
  NOTES_SCHEMA,
  NOTES_SYSTEM,
  QA_SCHEMA,
  QUIZ_MCQ_SYSTEM,
  QUIZ_QA_SYSTEM,
  TIMETABLE_SCHEMA,
  TIMETABLE_SYSTEM,
  chatSystem,
  clampInt,
  cleanList,
  gradePrompt,
  normalizeNotes,
  normalizeQuiz,
  normalizeTimetable,
  notesPrompt,
  parseImages,
  parseJsonResponse,
  plain,
  quizPrompt,
  timetablePrompt,
} from './ai-core.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const KEY_STORAGE = 'mobkit.geminiKey.v1';
const MODEL_STORAGE = 'mobkit.geminiModel.v1';
const MODELS_STORAGE = 'mobkit.geminiModels.v1';

export const DEFAULT_MODEL = 'gemini-3.5-flash';
export const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
];

const PREFERRED_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.8-flash',
];

const EXCLUDED_MODEL = /(embedding|imagen|veo|tts|native-audio|audio|live|image|aqa)/i;

function readStorage(name) {
  try {
    return localStorage.getItem(name) || '';
  } catch {
    return '';
  }
}

function writeStorage(name, value) {
  try {
    if (value) localStorage.setItem(name, value);
    else localStorage.removeItem(name);
  } catch {
    /* Storage can be blocked; the key still works for this page load. */
  }
}

export function getKey() {
  return readStorage(KEY_STORAGE);
}

export function saveKey(key) {
  writeStorage(KEY_STORAGE, String(key || '').trim());
}

export function clearKey() {
  writeStorage(KEY_STORAGE, '');
  writeStorage(MODEL_STORAGE, '');
  writeStorage(MODELS_STORAGE, '');
}

export function getModel() {
  return readStorage(MODEL_STORAGE) || DEFAULT_MODEL;
}

export function saveModel(model) {
  writeStorage(MODEL_STORAGE, String(model || '').trim());
}

export function maskKey(key = getKey()) {
  const value = String(key || '');
  if (!value) return '';
  if (value.length <= 10) return '••••';
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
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

function defaultModelOptions() {
  return [
    { id: DEFAULT_MODEL, label: 'Gemini 3.5 Flash' },
    { id: DEFAULT_FALLBACK_MODEL, label: 'Gemini 3.5 Flash Lite' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  ];
}

function readModelIds() {
  try {
    const list = JSON.parse(readStorage(MODELS_STORAGE) || '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveModelIds(models) {
  const ids = (models || []).map((model) => model.id).filter(Boolean).slice(0, 20);
  writeStorage(MODELS_STORAGE, ids.length ? JSON.stringify(ids) : '');
}

function fallbackChain(primary) {
  const available = readModelIds();
  const lite = available.find((id) => id.includes('lite') && id !== primary);
  const candidates = [
    ...(lite ? [lite] : []),
    ...FALLBACK_CHAIN,
    ...available,
    DEFAULT_MODEL,
  ].filter((id, index, list) => id && id !== primary && list.indexOf(id) === index);

  return candidates.slice(0, 4);
}

function friendlyMessage(status, context = 'request') {
  if (status === 0) {
    return 'Could not reach Gemini. Check your internet connection, then try again.';
  }
  if (status === 400 || status === 401 || status === 403) {
    return context === 'validate'
      ? 'That key was rejected. Check it in Google AI Studio and paste it again.'
      : 'Gemini rejected the request. Check your key in the key settings and try again.';
  }
  if (status === 404) {
    return context === 'validate'
      ? "This key can't use that Gemini model."
      : "That model isn't available for your key. Choose another model in the key settings.";
  }
  if (status === 413) return 'That upload is too large. Try fewer or smaller photos.';
  if (status === 422) return 'The AI blocked that request. Try rephrasing it.';
  if (status === 429) {
    return 'Your free Gemini limit is reached. Wait a minute and try again, or use a different key.';
  }
  if (status >= 500) return 'Gemini is busy right now. Please try again in a moment.';
  return 'The AI request failed. Please try again.';
}

async function geminiFetch(url, { method = 'GET', body, key, timeout = 120_000, context = 'request' } = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        'x-goog-api-key': key,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AiError(504, 'Gemini took too long to respond. Please try again.');
    }
    throw new AiError(0, friendlyMessage(0, context));
  } finally {
    window.clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const upstream = data?.error?.message || `HTTP ${response.status}`;
    console.warn(`[gemini] ${response.status}: ${upstream}`);
    throw new AiError(response.status, friendlyMessage(response.status, context));
  }

  return data;
}

function extractText(data, { allowEmpty = false } = {}) {
  const candidate = data.candidates?.[0];
  const text =
    candidate?.content?.parts
      ?.filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text)
      .join('')
      .trim() || '';

  if (!text) {
    if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'BLOCKLIST') {
      throw new AiError(422, 'The AI blocked that request. Try rephrasing it.');
    }
    if (candidate?.finishReason === 'MAX_TOKENS') {
      throw new AiError(502, 'The AI ran out of room. Try a shorter request.');
    }
    if (allowEmpty) return '';
    throw new AiError(502, 'The AI returned an empty response. Please try again.');
  }

  return text;
}

async function generateWithModel(key, model, args) {
  const body = { contents: args.contents };
  if (args.system) body.systemInstruction = { parts: [{ text: args.system }] };

  const generationConfig = {
    temperature: args.temperature ?? 0.6,
    maxOutputTokens: args.maxOutputTokens ?? 8192,
  };
  if (args.schema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = args.schema;
  }
  body.generationConfig = generationConfig;

  const data = await geminiFetch(
    `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
    { method: 'POST', body, key, timeout: 60_000 },
  );

  return { text: extractText(data), model };
}

async function generateWithFallback(key, args, primary) {
  const model = primary || getModel();
  const candidates = [model, ...fallbackChain(model)];
  let lastError;

  for (const candidate of candidates) {
    try {
      return await generateWithModel(key, candidate, args);
    } catch (error) {
      lastError = error;
      const retryable =
        error instanceof AiError && [404, 429, 500, 502, 503, 504].includes(error.status);
      if (!retryable) throw error;
      console.warn(`[gemini] ${candidate} failed (${error.status}); trying the next model`);
    }
  }

  throw lastError || new AiError(502, 'Gemini is busy right now. Please try again.');
}

async function generateJson(key, args, primary) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await generateWithFallback(
        key,
        {
          ...args,
          temperature: Math.min(1, (args.temperature ?? 0.6) + attempt * 0.1),
        },
        primary,
      );
      return { ...result, data: parseJsonResponse(result.text) };
    } catch (error) {
      lastError = error;
      // If every model is out of free-tier quota, retrying the same chain
      // immediately cannot help — show the friendly quota message instead.
      if (error?.status === 429) throw error;
      if (error?.status && ![500, 502, 503, 504].includes(error.status)) throw error;
      if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
  }
  throw lastError || new AiError(502, 'The AI could not finish that. Please try again.');
}

// ---------- key validation ----------

export async function listModels(key) {
  let data;
  try {
    data = await geminiFetch(`${API_BASE}/models?pageSize=200`, {
      key,
      timeout: 25_000,
      context: 'validate',
    });
  } catch (error) {
    // Older API surfaces may reject pageSize.
    if (error.status === 400) {
      data = await geminiFetch(`${API_BASE}/models`, {
        key,
        timeout: 25_000,
        context: 'validate',
      });
    } else {
      throw error;
    }
  }

  const seen = new Set();
  const models = [];

  for (const item of Array.isArray(data.models) ? data.models : []) {
    if (!item?.supportedGenerationMethods?.includes('generateContent')) continue;

    const id = String(item.name || '').replace(/^models\//, '');
    if (!id.startsWith('gemini-') || EXCLUDED_MODEL.test(id) || seen.has(id)) continue;

    seen.add(id);
    models.push({ id, label: item.displayName || prettyModel(id) });
  }

  const rank = (id) => {
    const preferred = PREFERRED_MODELS.indexOf(id);
    if (preferred >= 0) return preferred;
    if (id.includes('flash')) return 10;
    if (id.includes('pro')) return 20;
    return 30;
  };

  models.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  return models.slice(0, 16);
}

async function probeKey(key) {
  const candidates = [...new Set([getModel(), DEFAULT_MODEL, DEFAULT_FALLBACK_MODEL])];
  let lastError = null;

  for (const model of candidates) {
    try {
      await generateWithModel(key, model, {
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
        temperature: 0,
        maxOutputTokens: 4,
      });
      return { model, warning: '' };
    } catch (error) {
      lastError = error;
      if (error.status === 429) {
        return {
          model,
          warning: 'Key saved, but Gemini is rate-limited right now. Try again in a minute.',
        };
      }
      if (error.status === 404 || error.status === 400) continue;
      throw error;
    }
  }

  throw lastError || new AiError(404, "This key doesn't have a usable Gemini text model.");
}

export async function validateKey(key) {
  try {
    const models = await listModels(key);
    if (!models.length) {
      throw new AiError(404, 'That key has no Gemini text models available.');
    }

    saveModelIds(models);
    const saved = getModel();
    const model = models.some((item) => item.id === saved) ? saved : models[0].id;
    return { models, model, warning: '' };
  } catch (error) {
    if (error.status === 429) {
      return {
        models: defaultModelOptions(),
        model: getModel() || DEFAULT_MODEL,
        warning: 'Key saved, but Gemini is rate-limited right now. Try again in a minute.',
      };
    }
    if (error.status === 400 || error.status === 401 || error.status === 403) {
      throw new AiError(
        401,
        'That key was rejected. Check it in Google AI Studio and paste it again.',
      );
    }

    // Some networks block the models list with CORS. Prove the key with a tiny request.
    if (!error.status || [404, 405, 500, 502, 503, 504].includes(error.status)) {
      const probe = await probeKey(key);
      const models = defaultModelOptions();
      saveModelIds(models);
      return { models, model: probe.model, warning: probe.warning };
    }

    throw error;
  }
}

// ---------- static API handlers ----------

function requireKey() {
  const key = getKey();
  if (!key) {
    window.dispatchEvent(new CustomEvent('mobkit:key-required'));
    throw new AiError(401, 'Add your Gemini key to start using AI.');
  }
  return key;
}

const cleanText = (value, max = 8000) =>
  typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';

function buildChatContents(messages) {
  const incoming = Array.isArray(messages) ? messages.slice(-24) : [];
  const contents = [];

  for (const message of incoming) {
    const role = message?.role === 'assistant' ? 'model' : 'user';
    const text = cleanText(message?.text);
    if (!text) continue;
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += `\n\n${text}`;
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  while (contents[0]?.role === 'model') contents.shift();

  if (!contents.length || contents[contents.length - 1].role !== 'user') {
    throw new AiError(400, 'Ask a question to get started.');
  }

  return contents;
}

export async function staticChat(input) {
  const key = requireKey();
  const contents = buildChatContents(input?.messages);

  const result = await generateWithFallback(key, {
    system: chatSystem(input?.studentClass),
    contents,
    temperature: 0.65,
    maxOutputTokens: 3072,
  });

  return { reply: result.text, model: result.model };
}

function streamTextFrom(data) {
  const candidate = data?.candidates?.[0];
  return (
    candidate?.content?.parts
      ?.filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text)
      .join('') || ''
  );
}

async function generateStream(key, model, args, onChunk) {
  const body = { contents: args.contents };
  if (args.system) body.systemInstruction = { parts: [{ text: args.system }] };

  body.generationConfig = {
    temperature: args.temperature ?? 0.6,
    maxOutputTokens: args.maxOutputTokens ?? 3072,
  };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 90_000);

  let response;
  try {
    response = await fetch(
      `${API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      },
    );
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AiError(504, 'Gemini took too long to respond. Please try again.');
    }
    throw new AiError(0, friendlyMessage(0));
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const upstream = data?.error?.message || `HTTP ${response.status}`;
    console.warn(`[gemini] stream ${response.status}: ${upstream}`);
    throw new AiError(response.status, friendlyMessage(response.status));
  }

  if (!response.body) {
    throw new AiError(0, 'This browser could not stream the reply. Please try again.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  const handleLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;

    let json;
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }

    const text = streamTextFrom(json);
    if (text) {
      full += text;
      onChunk(text);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        handleLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
      }
    }

    if (buffer.trim()) handleLine(buffer);

    if (!full.trim()) {
      throw new AiError(502, 'The AI returned an empty response. Please try again.');
    }

    return { text: full, model };
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AiError(504, 'Gemini took too long to respond. Please try again.');
    }
    throw error;
  }
}

async function generateStreamWithFallback(key, args, primary, onChunk) {
  const model = primary || getModel();
  const candidates = [model, ...fallbackChain(model)];
  let received = false;
  let lastError;
  const wrapped = (chunk) => {
    received = true;
    onChunk(chunk);
  };

  for (const candidate of candidates) {
    try {
      return await generateStream(key, candidate, args, wrapped);
    } catch (error) {
      lastError = error;
      const retryable =
        error instanceof AiError && [404, 429, 500, 502, 503, 504].includes(error.status);
      if (!retryable || received) throw error;
      console.warn(`[gemini] stream ${candidate} failed (${error.status}); trying the next model`);
    }
  }

  throw lastError || new AiError(502, 'Gemini is busy right now. Please try again.');
}

export async function staticChatStream(input, onChunk) {
  const key = requireKey();
  const contents = buildChatContents(input?.messages);

  const result = await generateStreamWithFallback(
    key,
    {
      system: chatSystem(input?.studentClass),
      contents,
      temperature: 0.65,
      maxOutputTokens: 3072,
    },
    null,
    onChunk,
  );

  return { reply: result.text, model: result.model };
}

export async function staticNotes(input) {
  const key = requireKey();
  const topic = plain(input?.topic, 300);
  if (!topic) throw new AiError(400, 'Add a topic for your notes.');

  const description = cleanText(input?.description, 14000);
  const studentClass = plain(input?.studentClass, 40);
  const level = ['Middle school', 'High school', 'College', 'Competitive exam'].includes(
    input?.level,
  )
    ? input.level
    : 'High school';
  const detail = input?.detail === 'detailed' ? 'detailed' : 'compact';

  const { data, model } = await generateJson(key, {
    system: NOTES_SYSTEM,
    contents: [
      {
        role: 'user',
        parts: [{ text: notesPrompt({ topic, description, level, detail, studentClass }) }],
      },
    ],
    schema: NOTES_SCHEMA,
    temperature: 0.45,
    maxOutputTokens: 8192,
  });

  return { notes: normalizeNotes(data), model, level, detail };
}

export async function staticQuiz(input) {
  const key = requireKey();
  const topic = plain(input?.topic, 300);
  if (!topic) throw new AiError(400, 'Add a topic for your test.');

  const type = input?.type === 'qa' ? 'qa' : 'mcq';
  const count = clampInt(input?.count, 3, 10, 5);
  const marks = clampInt(input?.marks, 1, 20, 5);
  const difficulty = ['Easy', 'Medium', 'Hard'].includes(input?.difficulty)
    ? input.difficulty
    : 'Medium';
  const level = ['Middle school', 'High school', 'College', 'Competitive exam'].includes(
    input?.level,
  )
    ? input.level
    : 'High school';
  const description = cleanText(input?.description, 14000);
  const studentClass = plain(input?.studentClass, 40);

  const { data, model } = await generateJson(key, {
    system: type === 'qa' ? QUIZ_QA_SYSTEM : QUIZ_MCQ_SYSTEM,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: quizPrompt({
              topic,
              description,
              level,
              difficulty,
              count,
              type,
              marks,
              studentClass,
            }),
          },
        ],
      },
    ],
    schema: type === 'qa' ? QA_SCHEMA : MCQ_SCHEMA,
    temperature: 0.8,
    maxOutputTokens: 8192,
  });

  return {
    test: normalizeQuiz(data, type),
    type,
    model,
    meta: { topic, level, difficulty, count, marks },
  };
}

export async function staticTimetable(input) {
  const key = requireKey();
  const studentClass = plain(input?.studentClass, 40) || 'High school';
  const subjects = Array.isArray(input?.subjects)
    ? input.subjects.slice(0, 12).map((subject) => plain(subject, 40)).filter(Boolean)
    : [];
  const goals = Array.isArray(input?.goals)
    ? input.goals.slice(0, 8).map((goal) => plain(goal, 180)).filter(Boolean)
    : [];
  const recentPerformance = cleanText(input?.recentPerformance, 900);
  const hoursPerDay = clampInt(input?.hoursPerDay, 1, 6, 2);

  const { data, model } = await generateJson(key, {
    system: TIMETABLE_SYSTEM,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: timetablePrompt({
              studentClass,
              subjects,
              goals,
              recentPerformance,
              hoursPerDay,
            }),
          },
        ],
      },
    ],
    schema: TIMETABLE_SCHEMA,
    temperature: 0.55,
    maxOutputTokens: 4096,
  });

  return {
    timetable: normalizeTimetable(data),
    model,
    meta: { studentClass, subjects, goals, hoursPerDay },
  };
}

export async function staticGrade(input) {
  const key = requireKey();
  const questions = Array.isArray(input?.questions)
    ? input.questions.slice(0, 10).map((question) => ({
        question: plain(question?.question, 900),
        modelAnswer: plain(question?.modelAnswer, 1800),
        keyPoints: cleanList(question?.keyPoints, 6, 250),
        marks: clampInt(question?.marks, 1, 20, 5),
      }))
    : [];

  if (!questions.length || questions.some((question) => !question.question)) {
    throw new AiError(400, 'The test questions are missing. Generate the test again.');
  }

  const answers = questions.map((_, index) => cleanText(input?.answers?.[index], 4000));
  const images = parseImages(input);

  if (!images.length && !answers.some(Boolean)) {
    throw new AiError(400, 'Add a typed answer or a photo of your answers first.');
  }

  const parts = [
    {
      text: gradePrompt({
        topic: plain(input?.topic, 300),
        questions,
        answers,
        imageCount: images.length,
      }),
    },
    ...images.map((image) => ({
      inlineData: { mimeType: image.mimeType, data: image.data },
    })),
  ];

  const { data, model } = await generateJson(key, {
    system: GRADE_SYSTEM,
    contents: [{ role: 'user', parts }],
    schema: GRADE_SCHEMA,
    temperature: 0.2,
    maxOutputTokens: 8192,
  });

  const byIndex = new Map();
  for (const result of Array.isArray(data?.questions) ? data.questions : []) {
    const index = clampInt(result?.index, 1, questions.length, 0);
    if (!index || byIndex.has(index)) continue;
    const max = questions[index - 1].marks;
    byIndex.set(index, {
      index,
      score: clampInt(result?.score, 0, max, 0),
      max,
      verdict: plain(result?.verdict, 60) || 'Graded',
      feedback: plain(result?.feedback, 900) || 'No feedback returned for this question.',
      corrected: plain(result?.corrected, 1200),
    });
  }

  if (!byIndex.size) {
    throw new AiError(502, 'The AI did not return grades. Please try again.');
  }

  return {
    grade: {
      overall: plain(data?.overall, 1200) || "Here's how your answers look.",
      questions: questions.map(
        (question, index) =>
          byIndex.get(index + 1) || {
            index: index + 1,
            score: 0,
            max: question.marks,
            verdict: 'Not graded',
            feedback: 'The AI did not return feedback for this question. Try grading again.',
            corrected: '',
          },
      ),
      tips: cleanList(data?.tips, 4, 300),
    },
    model,
  };
}
