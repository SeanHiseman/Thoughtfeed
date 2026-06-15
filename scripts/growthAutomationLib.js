import { parse as parseCsv } from 'csv-parse/sync';
import { relative } from 'path';
import {
  GROWTH_ROOT,
  STAGE_ORDER,
  segments,
} from './growthPipelineCore.js';

const CONFIDENCE_RANK = {
  low: 1,
  medium: 2,
  high: 3,
};

export function normalizeList(value, fallback) {
  if (!value) return [...fallback];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getRunPlan({ requestedSegments, requestedStages, state, now, cooldownHours, force }) {
  const runAt = now.toISOString();
  const cooldownMs = cooldownHours * 60 * 60 * 1000;
  const plan = [];

  for (const segmentKey of requestedSegments) {
    for (const stageKey of requestedStages) {
      const lastRun = [...(state.runs || [])]
        .reverse()
        .find((run) => run.segmentKey === segmentKey && run.stageKey === stageKey && run.status === 'success');

      if (!force && lastRun) {
        const elapsed = now.getTime() - new Date(lastRun.runAt).getTime();
        if (elapsed < cooldownMs) {
          plan.push({
            segmentKey,
            stageKey,
            action: 'skip',
            reason: `cooldown active until ${new Date(new Date(lastRun.runAt).getTime() + cooldownMs).toISOString()}`,
          });
          continue;
        }
      }

      plan.push({
        segmentKey,
        stageKey,
        action: 'run',
        runAt,
      });
    }
  }

  return plan;
}

function dedupeByKey(items, getKey) {
  const seen = new Set();
  return items.filter((item) => {
    const key = getKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function compareConfidence(a, b) {
  return (CONFIDENCE_RANK[b.confidence] || 0) - (CONFIDENCE_RANK[a.confidence] || 0);
}

export function buildReviewQueueMarkdown({ generatedAt, segmentKey, stageResults, rootDir = GROWTH_ROOT }) {
  const findingLines = [];
  const leadLines = [];
  const experimentSections = [];
  const copySections = [];
  const actionSections = [];
  const fileLines = [];
  const summaries = [];

  for (const result of stageResults) {
    const { run, parsed } = result;
    summaries.push(`- ${run.stageKey}: ${parsed.summary || 'no summary returned'}`);
    fileLines.push(`- ${relative(rootDir, run.jsonPath)}`);

    for (const action of parsed.actions || []) {
      if (!action.url) continue;
      const head = [action.platform, action.action_type, action.confidence ? `${action.confidence} confidence` : '']
        .filter(Boolean).join(' | ');
      actionSections.push(`### [ ] ${head || 'action'}`);
      actionSections.push(`URL: ${action.url}`);
      if (action.context) actionSections.push(`Context: ${action.context}`);
      if (action.why) actionSections.push(`Why: ${action.why}`);
      if (action.draft) {
        actionSections.push('Draft:');
        actionSections.push('```');
        actionSections.push(action.draft);
        actionSections.push('```');
      }
      actionSections.push('');
    }

    const findings = [...(parsed.findings || [])].sort(compareConfidence);
    for (const finding of findings.slice(0, 5)) {
      findingLines.push(`- [${finding.confidence || 'unknown'}] ${finding.signal} (${finding.source || 'unknown source'})`);
      if (finding.evidence) {
        findingLines.push(`  Evidence: ${finding.evidence}`);
      }
      if (finding.thoughtfeed_angle) {
        findingLines.push(`  Why Thoughtfeed: ${finding.thoughtfeed_angle}`);
      }
    }

    for (const lead of parsed.leads || []) {
      const label = [lead.name, lead.type].filter(Boolean).join(' | ');
      leadLines.push(`- ${label}`);
      if (lead.url) {
        leadLines.push(`  URL: ${lead.url}`);
      }
      if (lead.why_relevant) {
        leadLines.push(`  Why now: ${lead.why_relevant}`);
      }
      if (lead.suggested_next_step) {
        leadLines.push(`  Next step: ${lead.suggested_next_step}`);
      }
    }

    for (const experiment of parsed.experiments || []) {
      experimentSections.push(`### ${experiment.name || 'Unnamed experiment'}`);
      experimentSections.push(`Target: ${experiment.target || 'n/a'}`);
      experimentSections.push(`Activation goal: ${experiment.activation_goal || 'n/a'}`);
      experimentSections.push(`Success metric: ${experiment.success_metric || 'n/a'}`);
      experimentSections.push('');
      experimentSections.push(experiment.message || 'No draft supplied.');
      experimentSections.push('');
    }

    for (const variant of parsed.copy_variants || []) {
      copySections.push(`### ${variant.channel || 'Unlabeled channel'}`);
      copySections.push(variant.copy || 'No copy supplied.');
      if (variant.risk) {
        copySections.push('');
        copySections.push(`Risk: ${variant.risk}`);
      }
      copySections.push('');
    }

    if (parsed.manual_gate) {
      copySections.push('### Manual Gate');
      copySections.push(parsed.manual_gate);
      copySections.push('');
    }
  }

  const uniqueLeadLines = dedupeByKey(leadLines, (line) => line.toLowerCase());
  const uniqueFiles = dedupeByKey(fileLines, (line) => line.toLowerCase());

  return [
    `# Growth Review Queue - ${segmentKey}`,
    '',
    `Generated: ${generatedAt}`,
    `Segment: ${segments[segmentKey]?.label || segmentKey}`,
    '',
    '## Stage Summaries',
    ...summaries,
    '',
    '## Actions To Take (specific posts/replies with urls)',
    ...(actionSections.length ? actionSections : ['No specific actions were returned.', '']),
    '## Key Findings',
    ...(findingLines.length ? findingLines : ['- No findings were returned.']),
    '',
    '## Candidate Leads',
    ...(uniqueLeadLines.length ? uniqueLeadLines : ['- No leads were returned.']),
    '',
    '## Suggested Experiments',
    ...(experimentSections.length ? experimentSections : ['No experiments were returned.', '']),
    '## Outreach Drafts',
    ...(copySections.length ? copySections : ['No outreach variants were returned.', '']),
    '## Manual Approval Checklist',
    '- Verify each finding is backed by a real source or observable behavior.',
    '- Approve only leads that map to a clear Thoughtfeed activation action.',
    '- Choose one experiment to send or post manually; do not mass-send drafts.',
    '- Log any replies or product activations in tf-admin/metrics/activation-log.csv.',
    '',
    '## Source Files',
    ...uniqueFiles,
    '',
  ].join('\n');
}

export function buildOutreachMarkdown({ generatedAt, segmentKey, stageResults, rootDir = GROWTH_ROOT }) {
  const sections = [
    `# Outreach Drafts - ${segmentKey}`,
    '',
    `Generated: ${generatedAt}`,
    '',
  ];

  for (const result of stageResults.filter((item) => item.run.stageKey === 'outreach')) {
    const { run, parsed } = result;
    sections.push(`## ${relative(rootDir, run.jsonPath)}`);
    sections.push('');

    for (const variant of parsed.copy_variants || []) {
      sections.push(`### ${variant.channel || 'Unlabeled channel'}`);
      sections.push(variant.copy || 'No copy supplied.');
      if (variant.risk) {
        sections.push('');
        sections.push(`Risk: ${variant.risk}`);
      }
      sections.push('');
    }

    const actions = (parsed.actions || []).filter((a) => a.url);
    if (actions.length) {
      sections.push('### Specific Actions (url + draft to paste)');
      sections.push('');
      for (const action of actions) {
        const head = [action.platform, action.action_type].filter(Boolean).join(' | ');
        sections.push(`- [ ] ${head || 'action'} — ${action.url}`);
        if (action.context) sections.push(`  Context: ${action.context}`);
        if (action.draft) {
          sections.push('  Draft:');
          sections.push('  ```');
          sections.push(action.draft.split('\n').map((l) => `  ${l}`).join('\n'));
          sections.push('  ```');
        }
      }
      sections.push('');
    }

    if (parsed.manual_gate) {
      sections.push('### Manual Gate');
      sections.push(parsed.manual_gate);
      sections.push('');
    }
  }

  if (sections.length === 4) {
    sections.push('No outreach stage outputs were generated.');
    sections.push('');
  }

  return sections.join('\n');
}

export function getIsoWeekId(date) {
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getWeekWindow(weekId) {
  const [yearText, weekText] = weekId.split('-W');
  const year = Number(yearText);
  const week = Number(weekText);
  const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
  const day = simple.getUTCDay() || 7;
  const weekStart = new Date(simple);
  if (day <= 4) {
    weekStart.setUTCDate(simple.getUTCDate() - day + 1);
  } else {
    weekStart.setUTCDate(simple.getUTCDate() + 8 - day);
  }
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 7);
  return { weekStart, weekEnd };
}

export function parseActivationCsv(text) {
  if (!text.trim()) return [];
  return parseCsv(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
}

export function summarizeWeek({ weekId, runs, activationRows }) {
  const runCount = runs.length;
  const uniqueLeads = dedupeByKey(
    runs.flatMap((run) => run.leads || []),
    (lead) => `${(lead.url || '').toLowerCase()}::${(lead.name || '').toLowerCase()}`
  ).filter((lead) => lead.name || lead.url);
  const experiments = dedupeByKey(
    runs.flatMap((run) => run.experiments || []),
    (experiment) => (experiment.name || experiment.target || experiment.message || 'unknown').toLowerCase()
  );
  const copyVariants = runs.reduce((count, run) => count + (run.copyVariantCount || 0), 0);

  const eventCounts = {
    replies: 0,
    signups: 0,
    lessonsGenerated: 0,
    lessonsCompleted: 0,
    quizzesCompleted: 0,
    retained7d: 0,
    sharesOrFollows: 0,
  };

  for (const row of activationRows) {
    const event = (row.activation_event || '').toLowerCase();
    if (event === 'reply') eventCounts.replies += 1;
    if (event === 'signup') eventCounts.signups += 1;
    if (event === 'lesson_generated') eventCounts.lessonsGenerated += 1;
    if (event === 'lesson_completed') eventCounts.lessonsCompleted += 1;
    if (event === 'quiz_completed') eventCounts.quizzesCompleted += 1;
    if (event === 'retained_7d') eventCounts.retained7d += 1;
    if (event === 'share_or_follow') eventCounts.sharesOrFollows += 1;
  }

  return {
    weekId,
    researchRuns: runCount,
    qualifiedLeads: uniqueLeads.length,
    outreachDrafts: copyVariants,
    suggestedExperiments: experiments.length,
    ...eventCounts,
  };
}

export function buildWeeklyReadback({ generatedAt, weekId, summary, runs, rootDir = GROWTH_ROOT }) {
  const segmentCounts = Object.entries(
    runs.reduce((acc, run) => {
      acc[run.segmentKey] = (acc[run.segmentKey] || 0) + 1;
      return acc;
    }, {})
  )
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([segmentKey, count]) => `- ${segmentKey}: ${count} stage runs`);

  const pendingFiles = dedupeByKey(
    runs.map((run) => `- ${relative(rootDir, run.reviewQueuePath || run.jsonPath)}`),
    (line) => line.toLowerCase()
  );

  return [
    `# Growth Weekly Readback - ${weekId}`,
    '',
    `Generated: ${generatedAt}`,
    '',
    '## Scoreboard',
    `- Research runs: ${summary.researchRuns}`,
    `- Qualified leads: ${summary.qualifiedLeads}`,
    `- Outreach drafts produced: ${summary.outreachDrafts}`,
    `- Suggested experiments: ${summary.suggestedExperiments}`,
    `- Replies logged: ${summary.replies}`,
    `- Signups logged: ${summary.signups}`,
    `- Lessons generated: ${summary.lessonsGenerated}`,
    `- Lessons completed: ${summary.lessonsCompleted}`,
    `- Quizzes completed: ${summary.quizzesCompleted}`,
    `- 7-day retained: ${summary.retained7d}`,
    `- Shares or follows: ${summary.sharesOrFollows}`,
    '',
    '## Segment Coverage',
    ...(segmentCounts.length ? segmentCounts : ['- No stage runs were recorded this week.']),
    '',
    '## Pending Manual Work',
    ...(pendingFiles.length ? pendingFiles : ['- No review packets were generated this week.']),
    '- Approve one outreach experiment per segment before sending anything externally.',
    '- Log every reply or activation event so the next weekly summary has real downstream data.',
    '',
  ].join('\n');
}

export function upsertWeeklyMetricsTable(markdown, weekId, summary) {
  const row = `| ${weekId} | ${summary.researchRuns} | ${summary.qualifiedLeads} |  | ${summary.replies} | ${summary.signups} | ${summary.lessonsGenerated} | ${summary.lessonsCompleted} | ${summary.quizzesCompleted} | ${summary.retained7d} | ${summary.sharesOrFollows} | automated weekly readback |`;
  const lines = markdown.trimEnd().split('\n');
  const rowIndex = lines.findIndex((line) => line.startsWith(`| ${weekId} |`));
  if (rowIndex >= 0) {
    lines[rowIndex] = row;
  } else {
    lines.push(row);
  }
  return `${lines.join('\n')}\n`;
}

export { STAGE_ORDER };
