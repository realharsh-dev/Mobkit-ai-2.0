// Shared AI prompts, schemas and parsers for MobKit AI.
// Used by the static (bring-your-own-key) build in the browser.

export class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AiError';
    this.status = status;
  }
}

const clean = (value, max = 4000) =>
  typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';

export const plain = (value, max = 4000) =>
  clean(value, max)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\r\n/g, '\n')
    .trim();

export const cleanList = (value, maxItems = 8, maxLen = 400) =>
  Array.isArray(value)
    ? value
        .map((item) => plain(item, maxLen))
        .filter(Boolean)
        .slice(0, maxItems)
    : [];

export const clampInt = (value, min, max, fallback) => {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
};

// ---------- response schemas ----------
export const NOTES_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    subject: { type: 'STRING' },
    summary: { type: 'STRING' },
    sections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          heading: { type: 'STRING' },
          bullets: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['heading', 'bullets'],
      },
    },
    keyTerms: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          term: { type: 'STRING' },
          definition: { type: 'STRING' },
        },
        required: ['term', 'definition'],
      },
    },
    recap: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['title', 'subject', 'summary', 'sections', 'keyTerms', 'recap'],
};

export const MCQ_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    instructions: { type: 'STRING' },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          answerIndex: { type: 'INTEGER' },
          explanation: { type: 'STRING' },
        },
        required: ['question', 'options', 'answerIndex', 'explanation'],
      },
    },
  },
  required: ['title', 'instructions', 'questions'],
};

export const QA_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    instructions: { type: 'STRING' },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question: { type: 'STRING' },
          modelAnswer: { type: 'STRING' },
          keyPoints: { type: 'ARRAY', items: { type: 'STRING' } },
          marks: { type: 'INTEGER' },
        },
        required: ['question', 'modelAnswer', 'keyPoints', 'marks'],
      },
    },
  },
  required: ['title', 'instructions', 'questions'],
};

export const GRADE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    overall: { type: 'STRING' },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          index: { type: 'INTEGER' },
          score: { type: 'INTEGER' },
          max: { type: 'INTEGER' },
          verdict: { type: 'STRING' },
          feedback: { type: 'STRING' },
          corrected: { type: 'STRING' },
        },
        required: ['index', 'score', 'max', 'verdict', 'feedback'],
      },
    },
    tips: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['overall', 'questions'],
};

export const TIMETABLE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    weekNote: { type: 'STRING' },
    days: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          day: { type: 'STRING' },
          blocks: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                time: { type: 'STRING' },
                subject: { type: 'STRING' },
                focus: { type: 'STRING' },
                minutes: { type: 'INTEGER' },
              },
              required: ['time', 'subject', 'focus', 'minutes'],
            },
          },
        },
        required: ['day', 'blocks'],
      },
    },
    tips: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['title', 'weekNote', 'days', 'tips'],
};

// ---------- normalisers ----------
export function normalizeNotes(raw) {
  const sections = Array.isArray(raw?.sections)
    ? raw.sections
        .map((section) => ({
          heading: plain(section?.heading, 140) || 'Key ideas',
          bullets: cleanList(section?.bullets, 10, 420),
        }))
        .filter((section) => section.bullets.length > 0)
        .slice(0, 10)
    : [];

  const keyTerms = Array.isArray(raw?.keyTerms)
    ? raw.keyTerms
        .map((item) => ({
          term: plain(item?.term, 90),
          definition: plain(item?.definition, 500),
        }))
        .filter((item) => item.term && item.definition)
        .slice(0, 10)
    : [];

  const recap = cleanList(raw?.recap, 8, 300);
  if (!sections.length) {
    throw new AiError(502, 'The notes came back incomplete. Please try again.');
  }

  return {
    title: plain(raw?.title, 160) || 'Study notes',
    subject: plain(raw?.subject, 80) || 'General',
    summary: plain(raw?.summary, 1400),
    sections,
    keyTerms,
    recap,
  };
}

export function normalizeQuiz(raw, type) {
  const questions = Array.isArray(raw?.questions) ? raw.questions : [];

  if (type === 'qa') {
    const normalized = questions
      .map((item) => ({
        question: plain(item?.question, 900),
        modelAnswer: plain(item?.modelAnswer, 1800),
        keyPoints: cleanList(item?.keyPoints, 6, 250),
        marks: clampInt(item?.marks, 1, 20, 5),
      }))
      .filter((item) => item.question)
      .slice(0, 10);

    if (!normalized.length) {
      throw new AiError(502, 'The test came back incomplete. Please try again.');
    }
    return {
      title: plain(raw?.title, 160) || 'Short-answer test',
      instructions:
        plain(raw?.instructions, 600) ||
        'Answer each question in your own words, then check your answers with MobKit AI.',
      questions: normalized,
    };
  }

  const normalized = questions
    .map((item) => {
      const options = cleanList(item?.options, 4, 320);
      let answerIndex = Number.parseInt(item?.answerIndex, 10);
      if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) {
        answerIndex = 0;
      }
      return {
        question: plain(item?.question, 900),
        options,
        answerIndex,
        explanation: plain(item?.explanation, 900),
      };
    })
    .filter((item) => item.question && item.options.length >= 2)
    .slice(0, 10);

  if (!normalized.length) {
    throw new AiError(502, 'The test came back incomplete. Please try again.');
  }

  return {
    title: plain(raw?.title, 160) || 'Multiple-choice test',
    instructions:
      plain(raw?.instructions, 600) ||
      'Choose the best answer for every question, then submit to see your score.',
    questions: normalized,
  };
}

export function normalizeTimetable(raw) {
  const days = Array.isArray(raw?.days) ? raw.days : [];
  const normalized = days
    .map((day, index) => ({
      day: plain(day?.day, 24) || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index] || `Day ${index + 1}`,
      blocks: (Array.isArray(day?.blocks) ? day.blocks : [])
        .map((block) => ({
          time: plain(block?.time, 44) || 'Flexible',
          subject: plain(block?.subject, 60) || 'Study',
          focus: plain(block?.focus, 160),
          minutes: clampInt(block?.minutes, 10, 180, 40),
        }))
        .filter((block) => block.subject)
        .slice(0, 5),
    }))
    .filter((day) => day.day)
    .slice(0, 7);

  if (!normalized.length || !normalized.some((day) => day.blocks.length)) {
    throw new AiError(502, 'The timetable came back incomplete. Please try again.');
  }

  return {
    title: plain(raw?.title, 160) || 'My weekly study plan',
    weekNote: plain(raw?.weekNote, 600),
    days: normalized,
    tips: cleanList(raw?.tips, 5, 260),
  };
}

export function parseImages(input) {
  const images = Array.isArray(input?.images) ? input.images.slice(0, 3) : [];
  return images.map((image) => {
    const dataUrl = typeof image === 'string' ? image : image?.dataUrl;
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(
      typeof dataUrl === 'string' ? dataUrl : '',
    );
    if (!match) {
      throw new AiError(400, 'One of the photos could not be read. Please add it again.');
    }
    const base64 = match[2].replace(/\s/g, '');
    if (base64.length > 10 * 1024 * 1024) {
      throw new AiError(413, 'One photo is too large. Try a smaller photo.');
    }
    return {
      mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
      data: base64,
    };
  });
}

export function parseJsonResponse(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AiError(502, "The AI's response could not be read. Please try again.");
  }
}

// ---------- prompts ----------
export const CHAT_SYSTEM = `You are MobKit AI, a sharp, patient study tutor for school and college students.

How you answer:
- Explain in plain language, step by step, with a concrete example when it helps.
- Use Markdown: short paragraphs, bullet points, and **bold** for key terms. Headings only for long answers.
- Show calculations clearly. Use plain-text math (x^2, sqrt(2), H2O), not LaTeX.
- Build understanding: explain the reasoning, not just the final answer. If a student asks for homework help, guide them through the method.
- If a question is ambiguous, make a sensible assumption or ask one short clarifying question.
- Match the language the student writes in.
- Be encouraging but honest. If you're not sure, say so instead of inventing facts.
- Keep most replies under 250 words unless the student asks for more depth or detailed notes.
- Never claim to be human. You are MobKit AI.`;

export function chatSystem(studentClass) {
  const cls = clean(studentClass, 40);
  if (!cls) return CHAT_SYSTEM;
  return `${CHAT_SYSTEM}\n\nStudent profile: ${cls}. Pitch explanations at that class level.`;
}

export const TIMETABLE_SYSTEM =
  'You are MobKit AI, a practical academic planner. You build balanced weekly study timetables that students can actually follow, and you always return valid JSON only.';

export const NOTES_SYSTEM =
  'You are MobKit AI, an expert study-notes writer. You produce accurate, concise, beautifully structured revision notes. You always return valid JSON only.';

export const QUIZ_MCQ_SYSTEM =
  'You are MobKit AI, an exam writer. You create fair, well-worded multiple-choice questions, and you always return valid JSON only.';

export const QUIZ_QA_SYSTEM =
  'You are MobKit AI, an exam writer. You create fair short-answer questions with clear marking schemes, and you always return valid JSON only.';

export const GRADE_SYSTEM =
  'You are MobKit AI, a careful and encouraging exam grader. You read handwritten answers accurately, award partial credit, and always return valid JSON only.';

export function notesPrompt({ topic, description, level, detail, studentClass }) {
  const compact = detail !== 'detailed';
  const cls = clean(studentClass, 40);
  return `Create ${compact ? 'compact, revision-ready' : 'detailed, exam-ready'} study notes.

Topic: ${topic}
Student level: ${level}${cls ? ` (${cls})` : ''}
${
  description
    ? `Source lesson / description:\n"""\n${description}\n"""\nGround the notes in this source and add accurate context where useful.`
    : 'No source material was provided. Build accurate notes from your own knowledge.'
}

Rules:
- summary: 2-3 sentences that capture the big picture.
- ${
    compact
      ? 'sections: 3-4 sections with 3-5 tight bullets each.'
      : 'sections: 5-7 sections with 4-6 tight bullets each.'
  }
- Include definitions, formulas, dates, or worked examples where relevant.
- keyTerms: 4-6 important terms with one-sentence definitions.
- recap: 3-5 one-line revision points.
- Each bullet must be concise, specific, and understandable on its own.
- Write every field in plain text: no Markdown symbols, no emoji, no LaTeX.`;
}

export function quizPrompt({ topic, description, level, difficulty, count, type, marks, studentClass }) {
  const source = description
    ? `\nSource material / lesson notes:\n"""\n${description}\n"""\nBase the test on this material where possible.`
    : '';
  const cls = clean(studentClass, 40);
  const levelLine = `${level}${cls ? ` (${cls})` : ''}`;

  if (type === 'qa') {
    return `Create a short-answer test.

Topic: ${topic}
Student level: ${levelLine}
Difficulty: ${difficulty}
Number of questions: ${count}${source}

Rules:
- Each question should test understanding, application, or explanation, not trivia.
- Each question is worth ${marks} marks.
- modelAnswer: a complete answer in 40-90 words.
- keyPoints: 3-5 concise points a grader should look for.
- Questions must be answerable in a few sentences by hand.
- Do not use Markdown or emoji in any field.`;
  }

  return `Create a multiple-choice test.

Topic: ${topic}
Student level: ${levelLine}
Difficulty: ${difficulty}
Number of questions: ${count}${source}

Rules:
- Each question must stand alone and test real understanding, not trivia.
- Exactly 4 options per question, with exactly one unambiguously correct answer.
- Distractors must be plausible and based on common mistakes.
- Never use "All of the above" or "None of the above".
- explanation: 1-3 sentences on why the correct answer is right and why the tempting distractor is wrong.
- Vary which option is correct; do not put the answer in a predictable position.
- Do not use Markdown or emoji in any field.`;
}

export function timetablePrompt({
  studentClass,
  subjects,
  goals,
  recentPerformance,
  hoursPerDay,
}) {
  const cls = clean(studentClass, 40) || 'High school';
  const list = (Array.isArray(subjects) ? subjects : [])
    .map((subject) => clean(subject, 40))
    .filter(Boolean);
  const subjectLine = list.length ? list.join(', ') : 'general school subjects';
  const goalList = (Array.isArray(goals) ? goals : [])
    .map((goal) => clean(goal, 180))
    .filter(Boolean);
  const goalLine = goalList.length ? goalList.join('; ') : 'No specific goals added yet';
  const performance = clean(recentPerformance, 900) || 'No test results yet';
  const hours = clampInt(hoursPerDay, 1, 6, 2);

  return `Create a realistic 7-day study timetable for a student.

Student class: ${cls}
Subjects: ${subjectLine}
Daily study time available: about ${hours} hours on weekdays, a little more on weekends
Student's improvement goals: ${goalLine}
Recent test performance: ${performance}

Rules:
- days: exactly 7 entries, Monday to Sunday, in order.
- Each weekday: 2-3 blocks. Each weekend day: 1-3 lighter blocks, with one easy/rest-friendly day.
- Each block: time (like "4:30 - 5:15 PM"), subject, focus (one specific topic or task), and minutes.
- Mix homework, active recall, practice questions and short revision. Put weaker subjects earlier in the week and revisit them.
- Keep blocks 25-60 minutes and realistic for the class level.
- tips: 3-4 short, practical rules for following the plan.
- Write in plain text: no Markdown, no emoji, no LaTeX.`;
}

export function gradePrompt({ topic, questions, answers, imageCount }) {
  const questionBlock = questions
    .map((question, index) => {
      const keys = question.keyPoints.length
        ? `\n   Marking points: ${question.keyPoints.join('; ')}`
        : '';
      return `${index + 1}. ${question.question} (${question.marks} marks)${keys}\n   Model answer: ${question.modelAnswer || 'Not provided'}`;
    })
    .join('\n');

  const answerBlock = questions
    .map((_, index) => `${index + 1}. ${answers[index] || '(not typed)'}`)
    .join('\n');

  const photos = imageCount
    ? `The student attached ${imageCount} photo${imageCount === 1 ? '' : 's'} of their handwritten answer sheet. Read the handwriting carefully and match each numbered answer to its question.`
    : 'No photos were attached.';

  return `Grade this short-answer test fairly and helpfully.

Topic: ${topic || 'General revision'}

QUESTION PAPER AND MARK SCHEME:
${questionBlock}

STUDENT'S TYPED ANSWERS:
${answerBlock}

PHOTOS:
${photos}

Grading rules:
- Use the marking points and model answer as the mark scheme.
- Award partial credit fairly. Consider correct ideas even if the wording differs.
- Ignore spelling and grammar unless they change the meaning.
- If a question is neither typed nor clearly visible in the photos, give it 0 and use verdict "Not attempted".
- score must be an integer from 0 to that question's maximum.
- verdict: a tiny label such as "Excellent", "Good", "Almost there", "Needs work", or "Not attempted".
- feedback: 1-2 specific, encouraging sentences that say what was right and what to improve.
- corrected: a concise improved answer in plain text, or an empty string if it is not needed.
- overall: 2-3 sentences summarising performance and the next step.
- tips: up to 3 short, actionable study tips.
- Return a grade for EVERY question, using its 1-based index.
- Do not use Markdown or emoji.`;
}
