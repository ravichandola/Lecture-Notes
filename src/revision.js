import {timestamp, videoLink} from '../transcript.js';

const DAY_MS = 86_400_000;

function normalizeKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function topicKey(heading, start = 0) {
  return normalizeKey(heading || 'topic') + ':' + Math.floor(start || 0);
}

export function defaultCardState() {
  return {
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: 0,
    lastRating: null,
  };
}

export function scheduleCard(previous, rating, now = Date.now()) {
  const current = {...defaultCardState(), ...previous};
  let {intervalDays, ease, reps, lapses} = current;

  if (rating === 'again') {
    reps = 0;
    lapses += 1;
    intervalDays = 0;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
  } else if (rating === 'hard') {
    intervalDays = reps === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
    reps += 1;
    ease = Math.max(1.3, Number((ease - 0.15).toFixed(2)));
  } else if (rating === 'easy') {
    intervalDays = reps === 0 ? 4 : Math.max(4, Math.round(Math.max(1, intervalDays) * ease * 1.3));
    reps += 1;
    ease = Math.min(2.8, Number((ease + 0.1).toFixed(2)));
  } else {
    // 'good'
    intervalDays = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(Math.max(1, intervalDays) * ease);
    reps += 1;
  }

  return {
    intervalDays,
    ease,
    reps,
    lapses,
    dueAt: intervalDays === 0 ? now : now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    lastRating: rating,
  };
}

export function formatIntervalLabel(previous, rating) {
  const next = scheduleCard(previous, rating, 0);
  if (next.intervalDays <= 0) return 'Now';
  if (next.intervalDays === 1) return '1d';
  if (next.intervalDays >= 30) {
    const months = Math.round(next.intervalDays / 30);
    return months + 'mo';
  }
  return next.intervalDays + 'd';
}

export function findTopicForTimestamp(entries, targetStart) {
  let best = null;
  let bestDistance = Infinity;
  for (const entry of entries ?? []) {
    for (const topic of entry.topics ?? []) {
      const start = topic.caption?.start ?? entry.start ?? 0;
      const distance = Math.abs(start - (targetStart ?? 0));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {
          key: topicKey(topic.heading, start),
          heading: topic.heading,
          chapter: entry.chapter?.title || '',
          start,
        };
      }
    }
  }
  return best;
}

export function buildFlashcards({videoId, entries, quizResult, revision, language}) {
  const cardStates = revision?.cards ?? {};
  const weakTopics = revision?.weakTopics ?? {};
  const cards = [];
  const seenIds = new Set();

  for (const entry of entries ?? []) {
    for (const topic of entry.topics ?? []) {
      const topicStart = topic.caption?.start ?? entry.start ?? 0;
      const tKey = topicKey(topic.heading, topicStart);
      for (const item of topic.terms ?? []) {
        if (!item?.term || !item?.meaning) continue;
        const id = 'term:' + normalizeKey(item.term) + ':' + Math.floor(topicStart);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const state = cardStates[id] ? {...defaultCardState(), ...cardStates[id]} : defaultCardState();
        const weak = Boolean(weakTopics[tKey] && !weakTopics[tKey].resolved);
        cards.push({
          id,
          videoId,
          language,
          sourceType: 'term',
          front: item.term,
          back: item.meaning,
          hint: topic.example || '',
          topic: topic.heading,
          topicKey: tKey,
          chapter: entry.chapter?.title || '',
          start: topicStart,
          weak,
          state,
        });
      }
    }
  }

  if (quizResult?.graded && Array.isArray(quizResult.questions)) {
    const answers = quizResult.answers ?? [];
    quizResult.questions.forEach((question, index) => {
      const chosen = answers[index];
      if (chosen === question.correctIndex) return;
      const start = question.start ?? 0;
      const matched = findTopicForTimestamp(entries, start);
      const id = 'quiz:' + normalizeKey(question.question) + ':' + Math.floor(start);
      if (seenIds.has(id)) return;
      seenIds.add(id);
      const tKey = matched?.key ?? topicKey(question.question, start);
      const state = cardStates[id] ? {...defaultCardState(), ...cardStates[id]} : defaultCardState();
      const weak = !(weakTopics[tKey]?.resolved);
      cards.push({
        id,
        videoId,
        language,
        sourceType: 'quiz-miss',
        front: question.question,
        back: question.options?.[question.correctIndex] ?? '',
        explanation: question.explanation ?? '',
        yourAnswer: Number.isInteger(chosen) ? question.options?.[chosen] : '',
        hint: matched?.heading || '',
        topic: matched?.heading || 'Quiz review',
        topicKey: tKey,
        chapter: matched?.chapter || '',
        start,
        weak,
        state,
      });
    });
  }

  return cards;
}

export function isCardDue(card, now = Date.now()) {
  const dueAt = card?.state?.dueAt ?? 0;
  return dueAt <= now;
}

export function sortReviewDeck(cards, now = Date.now()) {
  return [...cards].sort((a, b) => {
    const aDue = isCardDue(a, now) ? 0 : 1;
    const bDue = isCardDue(b, now) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (a.weak !== b.weak) return a.weak ? -1 : 1;
    if (a.sourceType !== b.sourceType) return a.sourceType === 'quiz-miss' ? -1 : 1;
    return (a.state.dueAt ?? 0) - (b.state.dueAt ?? 0);
  });
}

export function recordQuizWeakTopics(existingWeak, entries, quizResult, now = Date.now()) {
  const next = {...(existingWeak ?? {})};
  if (!quizResult?.graded || !Array.isArray(quizResult.questions)) return next;
  const answers = quizResult.answers ?? [];
  quizResult.questions.forEach((question, index) => {
    if (answers[index] === question.correctIndex) return;
    const start = question.start ?? 0;
    const matched = findTopicForTimestamp(entries, start);
    const key = matched?.key ?? topicKey(question.question, start);
    const previous = next[key];
    next[key] = {
      key,
      topic: matched?.heading || question.question.slice(0, 70),
      chapter: matched?.chapter || '',
      start: matched?.start ?? start,
      quizMisses: (previous?.quizMisses ?? 0) + 1,
      reviewMisses: previous?.reviewMisses ?? 0,
      lastMissedAt: now,
      resolved: false,
    };
  });
  return next;
}

export function updateWeakTopicOnReview(existingWeak, card, rating, now = Date.now()) {
  const next = {...(existingWeak ?? {})};
  const key = card.topicKey;
  if (!key) return next;
  const previous = next[key];
  if (rating === 'again') {
    next[key] = {
      key,
      topic: card.topic || previous?.topic || 'Review topic',
      chapter: card.chapter || previous?.chapter || '',
      start: card.start ?? previous?.start ?? 0,
      quizMisses: previous?.quizMisses ?? (card.sourceType === 'quiz-miss' ? 1 : 0),
      reviewMisses: (previous?.reviewMisses ?? 0) + 1,
      lastMissedAt: now,
      resolved: false,
    };
  } else if (rating === 'easy' && previous && !previous.resolved) {
    next[key] = {...previous, resolved: true};
  }
  return next;
}

export function listWeakTopics(revision) {
  const weakMap = revision?.weakTopics ?? {};
  return Object.values(weakMap)
    .filter(item => item && !item.resolved && ((item.quizMisses ?? 0) + (item.reviewMisses ?? 0)) > 0)
    .sort((a, b) => {
      const scoreA = (a.quizMisses ?? 0) * 2 + (a.reviewMisses ?? 0);
      const scoreB = (b.quizMisses ?? 0) * 2 + (b.reviewMisses ?? 0);
      return scoreB - scoreA || (b.lastMissedAt ?? 0) - (a.lastMissedAt ?? 0);
    });
}

function escapeAnkiHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
    .replace(/\r?\n/g, '<br>')
    .replace(/\t/g, ' ');
}

function sanitizeTag(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildAnkiCards({
  videoId, lectureTitle = '', entries = [], quizResult, interviewResult, revision, language,
  quizStyle = 'basic', includeQuiz = true, includeInterview = true,
}) {
  const cardStates = revision?.cards ?? {};
  const weakTopics = revision?.weakTopics ?? {};
  const termCards = buildFlashcards({videoId, entries, quizResult: undefined, revision, language})
    .map(card => ({...card, lectureTitle}));

  const cards = [...termCards];
  const seen = new Set(termCards.map(card => card.id));

  if (includeQuiz && Array.isArray(quizResult?.questions)) {
    const answers = quizResult.answers ?? [];
    quizResult.questions.forEach((question, index) => {
      const start = question.start ?? 0;
      const matched = findTopicForTimestamp(entries, start);
      const chosen = answers[index];
      const missed = Boolean(quizResult.graded && chosen !== question.correctIndex);
      const id = 'anki-quiz:' + normalizeKey(question.question) + ':' + Math.floor(start);
      if (seen.has(id)) return;
      seen.add(id);
      const tKey = matched?.key ?? topicKey(question.question, start);
      const correctOption = question.options?.[question.correctIndex] ?? '';
      const optionLines = (question.options ?? [])
        .map((option, optionIdx) => String.fromCharCode(65 + optionIdx) + ') ' + option)
        .join('\n');
      const front = quizStyle === 'cloze'
        ? question.question + '\n\nAnswer: {{c1::' + correctOption + '}}'
        : question.question + (optionLines ? '\n\n' + optionLines : '');
      const back = quizStyle === 'cloze'
        ? (question.explanation || correctOption)
        : correctOption;
      cards.push({
        id,
        videoId,
        lectureTitle,
        language,
        sourceType: missed ? 'quiz-miss' : 'quiz',
        front,
        back,
        explanation: quizStyle === 'cloze' ? '' : (question.explanation ?? ''),
        topic: matched?.heading || 'Quiz',
        topicKey: tKey,
        chapter: matched?.chapter || '',
        start,
        weak: missed || Boolean(weakTopics[tKey] && !weakTopics[tKey].resolved),
        state: cardStates[id] ?? defaultCardState(),
      });
    });
  }

  if (includeInterview && Array.isArray(interviewResult?.questions)) {
    interviewResult.questions.forEach(item => {
      const start = item.start ?? 0;
      const matched = findTopicForTimestamp(entries, start);
      const id = 'anki-interview:' + normalizeKey(item.question) + ':' + Math.floor(start);
      if (seen.has(id)) return;
      seen.add(id);
      const tKey = matched?.key ?? topicKey(item.question, start);
      cards.push({
        id,
        videoId,
        lectureTitle,
        language,
        sourceType: 'interview',
        front: item.question,
        back: item.answer,
        topic: matched?.heading || 'Interview',
        topicKey: tKey,
        chapter: matched?.chapter || '',
        start,
        weak: Boolean(weakTopics[tKey] && !weakTopics[tKey].resolved),
        state: defaultCardState(),
      });
    });
  }

  return cards;
}

export function exportAnkiTsv(cards, lectureTitle = '') {
  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:4',
  ];
  for (const card of cards) {
    const frontPrefix = card.sourceType === 'quiz-miss'
      ? '<small>[Quiz Review]</small><br>'
      : card.sourceType === 'interview'
        ? '<small>[Interview]</small><br>'
        : card.sourceType === 'quiz'
          ? '<small>[Quiz]</small><br>'
          : '';
    const front = frontPrefix + escapeAnkiHtml(card.front);
    const backParts = [escapeAnkiHtml(card.back)];
    if (card.explanation) backParts.push('<br><br>' + escapeAnkiHtml(card.explanation));
    if (card.hint) backParts.push('<br><br><i>Example/Context: ' + escapeAnkiHtml(card.hint) + '</i>');
    if (card.videoId) {
      const url = videoLink(card.videoId, card.start ?? 0);
      backParts.push('<br><br><a href="' + url + '">Watch at ' + timestamp(card.start ?? 0) + '</a>');
    }
    const sourceLabel = card.sourceType === 'quiz-miss'
      ? 'Quiz miss'
      : card.sourceType === 'quiz'
        ? 'Quiz'
        : card.sourceType === 'interview'
          ? 'Interview'
          : 'Term';
    const source = [
      sourceLabel,
      lectureTitle || card.lectureTitle || '',
      card.chapter || '',
      card.topic || '',
    ].filter(Boolean).map(value => String(value).replace(/[\t\r\n]+/g, ' ')).join(' · ');

    const tags = [
      'lecture-notes',
      card.language,
      card.sourceType,
      card.weak ? 'weak-topic' : '',
      lectureTitle || card.lectureTitle ? 'lecture-' + sanitizeTag(lectureTitle || card.lectureTitle).slice(0, 28) : '',
      card.chapter ? 'chapter-' + sanitizeTag(card.chapter).slice(0, 24) : '',
      card.videoId ? 'yt-' + sanitizeTag(card.videoId) : '',
    ].filter(Boolean).join(' ');

    lines.push([front, backParts.join(''), source, tags].join('\t'));
  }
  return lines.join('\n');
}
