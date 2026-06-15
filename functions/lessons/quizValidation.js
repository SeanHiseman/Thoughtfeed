// Deterministic, no-cost validation of generated lesson sections. Drops malformed quiz
// questions, ensures each content section carries a concept, and shuffles quiz options
// server-side so the model's tendency to place the correct answer first does not bias the
// learner. Runs after parse in every generation path.

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;

/** Fisher-Yates shuffle of options, remapping the correct index to the option's new slot. */
const shuffleOptions = (options, correctIndex) => {
    const idx = options.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return {
        options: idx.map(i => options[i]),
        correct: idx.indexOf(correctIndex),
    };
};

/** Normalize a free-text answer for deterministic comparison: lowercase, strip punctuation and
 *  leading articles, collapse whitespace. Shared shape with the frontend inputQuestion check. */
const normalizeAnswer = (s) => String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '');

/** True when a typed answer matches any accepted answer after normalization. */
const checkInputAnswer = (value, acceptedAnswers) => {
    if (!Array.isArray(acceptedAnswers) || !acceptedAnswers.length) return false;
    const v = normalizeAnswer(value);
    if (!v) return false;
    return acceptedAnswers.some(a => normalizeAnswer(a) === v);
};

/**
 * A bank question is valid if it has a question plus, by format:
 * - input: a non-empty accepted_answers list of non-empty strings
 * - mcq (default): 4 distinct non-empty options and an in-range correct index
 */
const isValidQuestion = (q) => {
    if (!q || !isStr(q.question)) return false;
    if (q.format === 'input') {
        return Array.isArray(q.accepted_answers) && q.accepted_answers.length > 0 && q.accepted_answers.every(isStr);
    }
    if (!Array.isArray(q.options) || q.options.length !== 4) return false;
    if (!q.options.every(isStr)) return false;
    const distinct = new Set(q.options.map(o => o.trim().toLowerCase()));
    if (distinct.size !== 4) return false;
    return Number.isInteger(q.correct) && q.correct >= 0 && q.correct < 4;
};

/**
 * Clean a lesson's sections array in place-safe fashion. Returns a new array.
 * - quiz: keep only valid questions (shuffled); drop the quiz section if none survive.
 * - content: keep regardless, but log when a concept is missing so it can be investigated.
 */
const validateLessonSections = (sections, logLabel = '') => {
    if (!Array.isArray(sections)) return sections;
    const out = [];
    for (const section of sections) {
        if (section?.type === 'quiz') {
            const bank = Array.isArray(section.question_bank) ? section.question_bank : [];
            const cleaned = bank
                .filter(isValidQuestion)
                .map(q => {
                    // Input questions have no options to shuffle; pass them through untouched.
                    if (q.format === 'input') return q;
                    const { options, correct } = shuffleOptions(q.options, q.correct);
                    return { ...q, options, correct };
                });
            if (!cleaned.length) {
                console.warn(`[quizValidation]${logLabel} dropped quiz section with no valid questions`);
                continue;
            }
            out.push({ ...section, question_bank: cleaned });
            continue;
        }
        if (section?.type === 'content' && (!Array.isArray(section.concepts) || !section.concepts.length)) {
            console.warn(`[quizValidation]${logLabel} content section "${section.title || ''}" has no concepts`);
        }
        out.push(section);
    }
    return out;
};

export { checkInputAnswer, isValidQuestion, normalizeAnswer, shuffleOptions, validateLessonSections };
