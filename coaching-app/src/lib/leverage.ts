import { LEVERAGE } from "@/content/words";

export const QUESTION_COUNT = LEVERAGE.questions.length; // 6
export const MAX_SCORE = QUESTION_COUNT * 5; // 30

/** Six answers, each 1-5 -> whole percent (sum / 30). Throws on anything else. */
export function leveragePct(answers: number[]): number {
  if (!Array.isArray(answers) || answers.length !== QUESTION_COUNT) {
    throw new Error(`Need ${QUESTION_COUNT} answers.`);
  }
  for (const a of answers) {
    if (!Number.isInteger(a) || a < 1 || a > 5) throw new Error("Each answer must be 1 to 5.");
  }
  const sum = answers.reduce((s, a) => s + a, 0);
  return Math.round((sum / MAX_SCORE) * 100);
}
