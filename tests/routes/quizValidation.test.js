import { checkInputAnswer, isValidQuestion, normalizeAnswer, shuffleOptions, validateLessonSections } from '../../functions/lessons/quizValidation.js';

const validQuestion = () => ({
    question: 'What is 2 + 2?',
    options: ['3', '4', '5', '6'],
    correct: 1,
    explanation: 'Basic arithmetic.',
    concepts: ['addition'],
});

describe('isValidQuestion', () => {
    test('accepts a well-formed question', () => {
        expect(isValidQuestion(validQuestion())).toBe(true);
    });

    test('rejects when there are not exactly 4 options', () => {
        expect(isValidQuestion({ ...validQuestion(), options: ['a', 'b', 'c'] })).toBe(false);
    });

    test('rejects duplicate options', () => {
        expect(isValidQuestion({ ...validQuestion(), options: ['4', '4', '5', '6'] })).toBe(false);
    });

    test('rejects an out-of-range or non-integer correct index', () => {
        expect(isValidQuestion({ ...validQuestion(), correct: 4 })).toBe(false);
        expect(isValidQuestion({ ...validQuestion(), correct: 1.5 })).toBe(false);
    });

    test('rejects an empty question or empty option', () => {
        expect(isValidQuestion({ ...validQuestion(), question: '  ' })).toBe(false);
        expect(isValidQuestion({ ...validQuestion(), options: ['4', '', '5', '6'] })).toBe(false);
    });
});

describe('shuffleOptions', () => {
    test('preserves the correct answer text after remapping the index', () => {
        const options = ['a', 'b', 'c', 'd'];
        for (let i = 0; i < 50; i++) {
            const { options: shuffled, correct } = shuffleOptions(options, 2);
            expect(shuffled).toHaveLength(4);
            expect([...shuffled].sort()).toEqual(['a', 'b', 'c', 'd']);
            expect(shuffled[correct]).toBe('c');
        }
    });
});

describe('validateLessonSections', () => {
    test('drops malformed questions but keeps valid ones (shuffled, answer preserved)', () => {
        const sections = [
            {
                type: 'quiz',
                question_bank: [
                    validQuestion(),
                    { ...validQuestion(), options: ['x', 'x', 'y', 'z'] }, // invalid: duplicate
                ],
            },
        ];
        const out = validateLessonSections(sections);
        expect(out).toHaveLength(1);
        expect(out[0].question_bank).toHaveLength(1);
        const q = out[0].question_bank[0];
        expect(q.options[q.correct]).toBe('4');
    });

    test('drops a quiz section when no questions survive', () => {
        const sections = [
            { type: 'quiz', question_bank: [{ question: 'bad', options: ['a'], correct: 0 }] },
            { type: 'takeaways', items: ['done'] },
        ];
        const out = validateLessonSections(sections);
        expect(out).toHaveLength(1);
        expect(out[0].type).toBe('takeaways');
    });

    test('passes content sections through untouched', () => {
        const sections = [{ type: 'content', title: 'Intro', body: 'text', concepts: ['x'] }];
        expect(validateLessonSections(sections)).toEqual(sections);
    });

    test('returns non-array input unchanged', () => {
        expect(validateLessonSections(null)).toBeNull();
    });

    test('keeps a valid input question untouched (no options to shuffle)', () => {
        const input = { format: 'input', question: 'When did Constantinople fall?', accepted_answers: ['1453'], explanation: '...', concepts: ['fall of constantinople'] };
        const out = validateLessonSections([{ type: 'quiz', question_bank: [input] }]);
        expect(out[0].question_bank).toEqual([input]);
    });

    test('drops an input question with no accepted answers', () => {
        const out = validateLessonSections([{ type: 'quiz', question_bank: [{ format: 'input', question: 'q', accepted_answers: [], explanation: 'x' }] }]);
        expect(out).toHaveLength(0);
    });
});

describe('isValidQuestion (input format)', () => {
    const validInput = () => ({ format: 'input', question: 'When did Constantinople fall?', accepted_answers: ['1453', '1453 ad'], explanation: '...' });

    test('accepts a well-formed input question', () => {
        expect(isValidQuestion(validInput())).toBe(true);
    });

    test('rejects empty or non-string accepted_answers', () => {
        expect(isValidQuestion({ ...validInput(), accepted_answers: [] })).toBe(false);
        expect(isValidQuestion({ ...validInput(), accepted_answers: ['ok', ''] })).toBe(false);
        expect(isValidQuestion({ ...validInput(), accepted_answers: 'nope' })).toBe(false);
    });
});

describe('checkInputAnswer', () => {
    test('matches after normalization (case, spacing, punctuation, leading article)', () => {
        expect(checkInputAnswer(' 1453 ', ['1453'])).toBe(true);
        expect(checkInputAnswer('The Mitochondrion', ['mitochondrion'])).toBe(true);
        expect(checkInputAnswer('mitochondria!', ['mitochondria'])).toBe(true);
        expect(checkInputAnswer('a Nucleus', ['nucleus'])).toBe(true);
    });

    test('rejects non-matching or empty answers', () => {
        expect(checkInputAnswer('1454', ['1453'])).toBe(false);
        expect(checkInputAnswer('', ['1453'])).toBe(false);
        expect(checkInputAnswer('1453', [])).toBe(false);
    });

    test('normalizeAnswer strips punctuation, articles, and collapses spaces', () => {
        expect(normalizeAnswer('  The   Roman   Empire! ')).toBe('roman empire');
    });
});
