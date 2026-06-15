import { buildLessonContextNote, buildLessonSystemPrompt, buildSectionsDescriptor, DIFFICULTY_LABEL, estimateTokenBudget } from '../../functions/lessons/lessonPrompts.js';

describe('buildSectionsDescriptor', () => {
    test('includes every enabled section type and always content + takeaways', () => {
        const out = buildSectionsDescriptor(5, { includeQuiz: true, includeWritten: true, includeVideo: true, includeVisuals: true });
        expect(out).toContain('5 sections');
        expect(out).toContain('content');
        expect(out).toContain('quiz');
        expect(out).toContain('written');
        expect(out).toContain('video');
        expect(out).toContain('chart, diagram, or plot');
        expect(out).toContain('takeaways');
    });

    test('omits the section types that are disabled', () => {
        const out = buildSectionsDescriptor(5, { includeQuiz: false, includeWritten: false, includeVideo: false, includeVisuals: false });
        expect(out).toContain('content');
        expect(out).toContain('takeaways');
        expect(out).not.toContain('quiz');
        expect(out).not.toContain('written');
        expect(out).not.toMatch(/\bvideo\b/);
        expect(out).not.toContain('chart, diagram, or plot');
    });

    test('defaults to all types enabled when no settings are passed', () => {
        const out = buildSectionsDescriptor(3);
        expect(out).toContain('3 sections');
        expect(out).toContain('quiz');
        expect(out).toContain('written');
        expect(out).toContain('video');
        expect(out).toContain('chart, diagram, or plot');
    });
});

describe('estimateTokenBudget', () => {
    test('leaves reasoning headroom and never exceeds the model cap', () => {
        const medium = estimateTokenBudget(5, 'Medium');
        // (5*270 + 400) * 2 + 4000 = 7500
        expect(medium).toBe(7500);
        expect(estimateTokenBudget(100, 'Long')).toBe(16384);
    });

    test('falls back to the medium per-section cost for unknown lengths', () => {
        expect(estimateTokenBudget(5, 'Unknown')).toBe(estimateTokenBudget(5, 'Medium'));
    });
});

describe('buildLessonSystemPrompt', () => {
    test('injects the requested difficulty label and section length', () => {
        const out = buildLessonSystemPrompt({ difficulty: 'simple', sectionLength: '2-3 sentences' });
        expect(out).toContain(DIFFICULTY_LABEL.simple);
        expect(out).toContain('2-3 sentences');
        expect(out).toContain('takeaways last');
    });

    test('defaults to intermediate for an unknown difficulty and appends attachment instruction', () => {
        const out = buildLessonSystemPrompt({ difficulty: 'nonsense', sectionLength: 'x', attachmentInstruction: 'USE THIS PDF' });
        expect(out).toContain(DIFFICULTY_LABEL.intermediate);
        expect(out).toContain('USE THIS PDF');
    });
});

describe('buildLessonContextNote', () => {
    test('returns an empty string with no context', () => {
        expect(buildLessonContextNote()).toBe('');
        expect(buildLessonContextNote({})).toBe('');
    });

    test('composes subject and topic', () => {
        expect(buildLessonContextNote({ subjectName: 'French', topicName: 'Numbers' }))
            .toBe(' (subject: French, topic: Numbers)');
        expect(buildLessonContextNote({ subjectName: 'French' })).toBe(' (subject: French)');
    });

    test('emits a mandatory directive for target concepts', () => {
        const out = buildLessonContextNote({ targetConcepts: ['counting to twenty', 'gender of nouns'] });
        expect(out).toContain('MUST teach these specific concepts');
        expect(out).toContain('counting to twenty');
        expect(out).toContain('gender of nouns');
    });

    test('describes prerequisites (with their concepts) and follow-on lessons', () => {
        const out = buildLessonContextNote({
            prereqTitles: ['Intro'],
            prereqConcepts: ['alphabet'],
            subsequentTitles: ['Advanced'],
        });
        expect(out).toContain('already completed');
        expect(out).toContain('Intro');
        expect(out).toContain('already understands');
        expect(out).toContain('alphabet');
        expect(out).toContain('Upcoming lessons');
        expect(out).toContain('Advanced');
    });
});
