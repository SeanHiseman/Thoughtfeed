import { existsSync } from 'fs';
import { mkdir, readFile, writeFile, appendFile } from 'fs/promises';
import { spawn } from 'child_process';
import { join } from 'path';
import {
  GROWTH_ROOT,
  OUT_DIR,
  REPO_ROOT,
  TF_ADMIN_ROOT,
  WORKSPACE_ROOT,
  buildStageMessage,
  extractJson,
  parseArgs,
  segments,
  stages,
  timestampForFile,
  writeGrowthArtifacts,
} from './growthPipelineCore.js';
import {
  STAGE_ORDER,
  buildOutreachMarkdown,
  buildReviewQueueMarkdown,
  buildWeeklyReadback,
  getIsoWeekId,
  getRunPlan,
  getWeekWindow,
  normalizeList,
  parseActivationCsv,
  summarizeWeek,
  upsertWeeklyMetricsTable,
} from './growthAutomationLib.js';

const DEFAULT_HERMES_EXE = 'C:\\Users\\seanh\\AppData\\Local\\hermes\\hermes-agent\\venv\\Scripts\\hermes.exe';
const AUTOMATION_ROOT = join(GROWTH_ROOT, 'automation');
const REVIEW_QUEUE_DIR = join(GROWTH_ROOT, 'review-queue');
const OUTREACH_DIR = join(GROWTH_ROOT, 'outreach-drafts');
const WEEKLY_DIR = join(GROWTH_ROOT, 'weekly-readbacks');
const STATE_FILE = join(AUTOMATION_ROOT, 'state.json');
const METRICS_DIR = existsSync(TF_ADMIN_ROOT) ? join(TF_ADMIN_ROOT, 'metrics') : join(GROWTH_ROOT, 'metrics');
const ACTIVATION_LOG = join(METRICS_DIR, 'activation-log.csv');
const WEEKLY_METRICS = join(METRICS_DIR, 'weekly-metrics.md');
const DEFAULT_RUNTIME = process.env.THOUGHTFEED_GROWTH_RUNTIME
  || (existsSync(process.env.THOUGHTFEED_HERMES_EXE || DEFAULT_HERMES_EXE) ? 'hermes' : 'openclaw');

function usage() {
  const segmentList = Object.keys(segments).join(',');
  const stageList = Object.keys(stages).join(',');
  console.error('Usage: node scripts/hermesGrowthAutomation.js <cycle|weekly|log-activation>');
  console.error(`  cycle: --segments ${segmentList} --stages ${stageList} [--runtime hermes|openclaw] [--dry-run] [--force]`);
  console.error('  weekly: [--week 2026-W23]');
  console.error('  log-activation: --segment students --source reddit --campaign pdf-to-lesson --user alice --event lesson_completed [--notes "..."]');
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

function buildHermesMessage(segmentKey, stageKey) {
  const message = buildStageMessage(segmentKey, stageKey);
  return `${message}

Local context you may inspect before answering:
- tf-admin/POSITIONING.md
- tf-admin/STRATEGY.md
- tf-admin/openclaw/agents/thoughtfeed-growth.md
- tf-agent/skills/research-ops/SKILL.md
- tf-agent/skills/lead-intelligence/SKILL.md

Return valid JSON only.`;
}

async function runHermesStage({ segmentKey, stageKey }) {
  const hermesExe = process.env.THOUGHTFEED_HERMES_EXE || DEFAULT_HERMES_EXE;
  if (!existsSync(hermesExe)) {
    throw new Error(`Hermes executable not found at ${hermesExe}. Set THOUGHTFEED_HERMES_EXE first.`);
  }

  const skillOverride = process.env.THOUGHTFEED_GROWTH_HERMES_SKILLS;
  const args = ['--oneshot', buildHermesMessage(segmentKey, stageKey)];
  if (skillOverride) {
    args.push('--skills', skillOverride);
  }

  const raw = await runCommand(hermesExe, args, {
    cwd: WORKSPACE_ROOT,
  });
  return {
    message: buildHermesMessage(segmentKey, stageKey),
    raw,
  };
}

async function runOpenClawStage({ segmentKey, stageKey }) {
  const message = buildStageMessage(segmentKey, stageKey);
  const raw = await runCommand('openclaw', [
    'agent',
    '--local',
    '--agent',
    process.env.OPENCLAW_AGENT || 'main',
    '--message',
    message,
  ], {
    cwd: REPO_ROOT,
  });
  return { message, raw };
}

async function ensureFiles() {
  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(AUTOMATION_ROOT, { recursive: true });
  await mkdir(REVIEW_QUEUE_DIR, { recursive: true });
  await mkdir(OUTREACH_DIR, { recursive: true });
  await mkdir(WEEKLY_DIR, { recursive: true });
  await mkdir(METRICS_DIR, { recursive: true });

  if (!existsSync(STATE_FILE)) {
    await writeFile(STATE_FILE, `${JSON.stringify({ version: 1, runs: [], notifications: [] }, null, 2)}\n`);
  }
  if (!existsSync(ACTIVATION_LOG)) {
    await writeFile(ACTIVATION_LOG, 'date,segment,source,campaign,user_or_lead,activation_event,notes\n');
  }
  if (!existsSync(WEEKLY_METRICS)) {
    await writeFile(
      WEEKLY_METRICS,
      '# Weekly Metrics\n\n| Week | Research runs | Qualified leads | Manual sends/posts | Replies | Signups | Lessons generated | Lessons completed | Quizzes completed | 7-day retained | Shares/follows | Decision |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |\n'
    );
  }
}

async function readState() {
  const raw = await readFile(STATE_FILE, 'utf8');
  return JSON.parse(raw);
}

async function writeState(state) {
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

function buildNotificationText({ runCount, reviewFiles, weeklyFile }) {
  const lines = [
    `Thoughtfeed growth automation completed ${runCount} stage runs.`,
  ];
  if (reviewFiles.length) {
    lines.push('Review packets:');
    for (const file of reviewFiles) {
      lines.push(`- ${file}`);
    }
  }
  if (weeklyFile) {
    lines.push(`Weekly readback: ${weeklyFile}`);
  }
  return lines.join('\n');
}

async function maybeNotify({ runCount, reviewFiles, weeklyFile, dryRun }) {
  const target = process.env.THOUGHTFEED_GROWTH_NOTIFY_TARGET;
  if (!target) return;
  if (dryRun) {
    console.log(`[dry-run] Would send Hermes notification to ${target}`);
    return;
  }
  const hermesExe = process.env.THOUGHTFEED_HERMES_EXE || DEFAULT_HERMES_EXE;
  await runCommand(hermesExe, [
    'send',
    '--to',
    target,
    buildNotificationText({ runCount, reviewFiles, weeklyFile }),
  ], {
    cwd: WORKSPACE_ROOT,
  });
}

async function runCycle(args) {
  await ensureFiles();
  const dryRun = Boolean(args['dry-run']);
  const force = Boolean(args.force);
  const runtime = args.runtime || DEFAULT_RUNTIME;
  const cooldownHours = Number(args['cooldown-hours'] || process.env.THOUGHTFEED_GROWTH_COOLDOWN_HOURS || 24);
  const requestedSegments = normalizeList(args.segments || process.env.THOUGHTFEED_GROWTH_SEGMENTS, Object.keys(segments));
  const requestedStages = normalizeList(args.stages || process.env.THOUGHTFEED_GROWTH_STAGES, STAGE_ORDER);
  const now = new Date();

  const state = await readState();
  const plan = getRunPlan({
    requestedSegments,
    requestedStages,
    state,
    now,
    cooldownHours,
    force,
  });

  const completedRuns = [];
  const generatedReviewFiles = [];
  const generatedOutreachFiles = [];

  for (const item of plan) {
    if (item.action === 'skip') {
      console.log(`Skipping ${item.segmentKey}/${item.stageKey}: ${item.reason}`);
      continue;
    }

    console.log(`${dryRun ? '[dry-run] ' : ''}Running ${runtime} for ${item.segmentKey}/${item.stageKey}`);
    if (dryRun) {
      continue;
    }

    const runner = runtime === 'hermes' ? runHermesStage : runOpenClawStage;
    const { message, raw } = await runner(item);
    const parsed = extractJson(raw, `${item.segmentKey}-${item.stageKey}-${runtime}`);
    const files = await writeGrowthArtifacts({
      segmentKey: item.segmentKey,
      stageKey: item.stageKey,
      message,
      raw,
      parsed,
      stamp: timestampForFile(now),
    });

    const runRecord = {
      id: files.base,
      runAt: now.toISOString(),
      runtime,
      segmentKey: item.segmentKey,
      stageKey: item.stageKey,
      status: 'success',
      jsonPath: files.jsonPath,
      promptPath: files.promptPath,
      rawPath: files.rawPath,
      findingCount: (parsed.findings || []).length,
      leadCount: (parsed.leads || []).length,
      experimentCount: (parsed.experiments || []).length,
      copyVariantCount: (parsed.copy_variants || []).length,
      leads: parsed.leads || [],
      experiments: parsed.experiments || [],
      summary: parsed.summary || '',
    };

    completedRuns.push({ run: runRecord, parsed });
    state.runs.push(runRecord);
  }

  if (!dryRun && completedRuns.length) {
    const grouped = completedRuns.reduce((acc, item) => {
      acc[item.run.segmentKey] = acc[item.run.segmentKey] || [];
      acc[item.run.segmentKey].push(item);
      return acc;
    }, {});

    for (const [segmentKey, stageResults] of Object.entries(grouped)) {
      const queueFile = join(REVIEW_QUEUE_DIR, `${timestampForFile(now)}-${segmentKey}.md`);
      const queueText = buildReviewQueueMarkdown({
        generatedAt: now.toISOString(),
        segmentKey,
        stageResults,
      });
      await writeFile(queueFile, queueText);
      generatedReviewFiles.push(queueFile);
      for (const result of stageResults) {
        result.run.reviewQueuePath = queueFile;
      }

      if (stageResults.some((item) => item.run.stageKey === 'outreach')) {
        const outreachFile = join(OUTREACH_DIR, `${timestampForFile(now)}-${segmentKey}.md`);
        const outreachText = buildOutreachMarkdown({
          generatedAt: now.toISOString(),
          segmentKey,
          stageResults,
        });
        await writeFile(outreachFile, outreachText);
        generatedOutreachFiles.push(outreachFile);
      }
    }

    await writeState(state);
  }

  await maybeNotify({
    runCount: completedRuns.length,
    reviewFiles: generatedReviewFiles,
    dryRun,
  });

  if (dryRun) {
    console.log(`Planned ${plan.filter((item) => item.action === 'run').length} stage runs.`);
  } else {
    console.log(`Completed ${completedRuns.length} stage runs.`);
    for (const file of generatedReviewFiles) {
      console.log(`Review queue: ${file}`);
    }
    for (const file of generatedOutreachFiles) {
      console.log(`Outreach drafts: ${file}`);
    }
  }
}

async function runWeekly(args) {
  await ensureFiles();
  const weekId = args.week || getIsoWeekId(new Date());
  const { weekStart, weekEnd } = getWeekWindow(weekId);
  const state = await readState();
  const runs = (state.runs || []).filter((run) => {
    const date = new Date(run.runAt);
    return date >= weekStart && date < weekEnd && run.status === 'success';
  });

  const activationRows = parseActivationCsv(await readFile(ACTIVATION_LOG, 'utf8')).filter((row) => {
    const date = new Date(row.date);
    return date >= weekStart && date < weekEnd;
  });

  const summary = summarizeWeek({ weekId, runs, activationRows });
  const readback = buildWeeklyReadback({
    generatedAt: new Date().toISOString(),
    weekId,
    summary,
    runs,
  });
  const weeklyFile = join(WEEKLY_DIR, `${weekId}.md`);
  await writeFile(weeklyFile, readback);

  const metricsText = await readFile(WEEKLY_METRICS, 'utf8');
  await writeFile(WEEKLY_METRICS, upsertWeeklyMetricsTable(metricsText, weekId, summary));

  await maybeNotify({
    runCount: runs.length,
    reviewFiles: [],
    weeklyFile,
    dryRun: false,
  });

  console.log(`Wrote ${weeklyFile}`);
}

async function logActivation(args) {
  await ensureFiles();
  const required = ['segment', 'source', 'campaign', 'user', 'event'];
  const missing = required.filter((field) => !args[field]);
  if (missing.length) {
    throw new Error(`Missing required activation fields: ${missing.join(', ')}`);
  }
  const row = [
    new Date().toISOString(),
    args.segment,
    args.source,
    args.campaign,
    args.user,
    args.event,
    (args.notes || '').replace(/\r?\n/g, ' ').replace(/,/g, ';'),
  ].join(',');
  await appendFile(ACTIVATION_LOG, `${row}\n`);
  console.log(`Appended activation to ${ACTIVATION_LOG}`);
}

async function main() {
  const [command = 'cycle', ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (!['cycle', 'weekly', 'log-activation'].includes(command)) {
    usage();
    process.exitCode = 1;
    return;
  }

  if (command === 'cycle') {
    await runCycle(args);
    return;
  }
  if (command === 'weekly') {
    await runWeekly(args);
    return;
  }
  await logActivation(args);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
