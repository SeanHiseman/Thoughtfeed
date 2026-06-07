import {
  buildReviewQueueMarkdown,
  getRunPlan,
  summarizeWeek,
  upsertWeeklyMetricsTable,
} from '../../scripts/growthAutomationLib.js';

describe('growth automation helpers', () => {
  test('getRunPlan skips recent successful runs inside cooldown', () => {
    const now = new Date('2026-06-07T12:00:00.000Z');
    const plan = getRunPlan({
      requestedSegments: ['students'],
      requestedStages: ['map', 'discovery'],
      state: {
        runs: [
          {
            segmentKey: 'students',
            stageKey: 'map',
            status: 'success',
            runAt: '2026-06-07T04:30:00.000Z',
          },
        ],
      },
      now,
      cooldownHours: 24,
      force: false,
    });

    expect(plan).toEqual([
      expect.objectContaining({
        segmentKey: 'students',
        stageKey: 'map',
        action: 'skip',
      }),
      expect.objectContaining({
        segmentKey: 'students',
        stageKey: 'discovery',
        action: 'run',
      }),
    ]);
  });

  test('buildReviewQueueMarkdown includes findings, leads, and manual checklist', () => {
    const markdown = buildReviewQueueMarkdown({
      generatedAt: '2026-06-07T12:00:00.000Z',
      segmentKey: 'students',
      stageResults: [
        {
          run: {
            stageKey: 'map',
            jsonPath: 'C:\\repo\\tf-admin\\growth\\customer-discovery\\run.json',
          },
          parsed: {
            summary: 'students complain about passive revision',
            findings: [
              {
                confidence: 'high',
                signal: 'lecture notes do not become practice',
                source: 'Reddit',
                evidence: 'reddit thread',
                thoughtfeed_angle: 'turn notes into quizzes',
              },
            ],
            leads: [
              {
                name: 'Exam Study Hub',
                type: 'community',
                why_relevant: 'high concentration of students',
                suggested_next_step: 'review community rules',
              },
            ],
            experiments: [
              {
                name: 'PDF to lesson offer',
                target: 'student subreddit',
                activation_goal: 'generate one lesson',
                success_metric: 'one lesson completion',
                message: 'Send one PDF and I will turn it into a lesson path.',
              },
            ],
          },
        },
      ],
      rootDir: 'C:\\repo\\tf-admin\\growth',
    });

    expect(markdown).toContain('# Growth Review Queue - students');
    expect(markdown).toContain('lecture notes do not become practice');
    expect(markdown).toContain('Exam Study Hub');
    expect(markdown).toContain('Manual Approval Checklist');
  });

  test('summarizeWeek counts activations and unique leads', () => {
    const summary = summarizeWeek({
      weekId: '2026-W23',
      runs: [
        {
          leads: [
            { name: 'Lead A', url: 'https://a.example' },
            { name: 'Lead A', url: 'https://a.example' },
          ],
          experiments: [{ name: 'Experiment A' }],
          copyVariantCount: 2,
        },
        {
          leads: [{ name: 'Lead B', url: 'https://b.example' }],
          experiments: [{ name: 'Experiment B' }],
          copyVariantCount: 1,
        },
      ],
      activationRows: [
        { activation_event: 'reply' },
        { activation_event: 'signup' },
        { activation_event: 'lesson_generated' },
        { activation_event: 'lesson_completed' },
        { activation_event: 'quiz_completed' },
        { activation_event: 'retained_7d' },
        { activation_event: 'share_or_follow' },
      ],
    });

    expect(summary).toEqual(expect.objectContaining({
      researchRuns: 2,
      qualifiedLeads: 2,
      outreachDrafts: 3,
      suggestedExperiments: 2,
      replies: 1,
      signups: 1,
      lessonsGenerated: 1,
      lessonsCompleted: 1,
      quizzesCompleted: 1,
      retained7d: 1,
      sharesOrFollows: 1,
    }));
  });

  test('upsertWeeklyMetricsTable replaces an existing row', () => {
    const markdown = `# Weekly Metrics

| Week | Research runs | Qualified leads | Manual sends/posts | Replies | Signups | Lessons generated | Lessons completed | Quizzes completed | 7-day retained | Shares/follows | Decision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 2026-W23 | 1 | 1 |  | 0 | 0 | 0 | 0 | 0 | 0 | 0 | old |
`;

    const updated = upsertWeeklyMetricsTable(markdown, '2026-W23', {
      researchRuns: 4,
      qualifiedLeads: 7,
      replies: 2,
      signups: 1,
      lessonsGenerated: 3,
      lessonsCompleted: 2,
      quizzesCompleted: 2,
      retained7d: 1,
      sharesOrFollows: 5,
    });

    expect(updated).toContain('| 2026-W23 | 4 | 7 |  | 2 | 1 | 3 | 2 | 2 | 1 | 5 | automated weekly readback |');
    expect(updated).not.toContain('| 2026-W23 | 1 | 1 |');
  });
});
