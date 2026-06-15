import {
  parseCodexExecEvents,
  summarizeCodexRun,
} from '../../scripts/codexGrowthAutomation.js';

describe('codex growth automation helpers', () => {
  test('parseCodexExecEvents keeps only JSONL event objects', () => {
    const events = parseCodexExecEvents([
      '{"type":"thread.started","thread_id":"thread_123"}',
      'not json',
      '{"type":"turn.completed","usage":{"input_tokens":10,"cached_input_tokens":4,"output_tokens":3,"reasoning_output_tokens":2}}',
    ].join('\n'));

    expect(events).toEqual([
      { type: 'thread.started', thread_id: 'thread_123' },
      {
        type: 'turn.completed',
        usage: {
          input_tokens: 10,
          cached_input_tokens: 4,
          output_tokens: 3,
          reasoning_output_tokens: 2,
        },
      },
    ]);
  });

  test('summarizeCodexRun maps subscription-backed usage into the existing breakdown shape', () => {
    const summary = summarizeCodexRun({
      started_at: '2026-06-13T12:00:00.000Z',
      ended_at: '2026-06-13T12:01:00.000Z',
      input_tokens: 100,
      output_tokens: 50,
      cache_read_tokens: 25,
      cache_write_tokens: 0,
      reasoning_tokens: 10,
      message_count: 2,
      tool_call_count: '',
    }, {
      message: 'prompt text',
      raw: '{"ok":true}',
    });

    expect(summary).toEqual(expect.objectContaining({
      sessionStartedAt: '2026-06-13T12:00:00.000Z',
      sessionEndedAt: '2026-06-13T12:01:00.000Z',
      messageCount: 2,
      userMessageCount: 1,
      assistantMessageCount: 1,
      promptChars: 11,
      rawResponseChars: 11,
      inputPct: 54.05,
      outputPct: 27.03,
      reasoningPct: 5.41,
      cacheReadPct: 13.51,
      dominantCostDriver: 'prompting',
    }));
    expect(summary.webSearchCalls).toBe('');
    expect(summary.toolMessageCount).toBe(0);
  });
});
