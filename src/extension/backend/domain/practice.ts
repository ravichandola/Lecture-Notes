interface ScoredQuestion {
  correctIndex: number;
}

export function getQuizProgress(questions: readonly ScoredQuestion[], answers: readonly (number | null | undefined)[]) {
  let answered = 0;
  let score = 0;
  for (const [index, {correctIndex}] of questions.entries()) {
    const answer = answers[index];
    if (!Number.isInteger(answer)) continue;
    answered += 1;
    if (answer === correctIndex) score += 1;
  }
  return {answered, score, percent: questions.length ? Math.round((score / questions.length) * 100) : 0};
}
