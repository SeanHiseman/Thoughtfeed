import { existsSync } from 'fs';
import { mkdir, readFile, writeFile, appendFile, readdir, rename } from 'fs/promises';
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
const ARCHIVE_DIR = join(GROWTH_ROOT, 'archive');
const STATE_FILE = join(AUTOMATION_ROOT, 'state.json');
const METRICS_DIR = existsSync(TF_ADMIN_ROOT) ? join(TF_ADMIN_ROOT, 'metrics') : join(GROWTH_ROOT, 'metrics');
const ACTIVATION_LOG = join(METRICS_DIR, 'activation-log.csv');
const COST_LOG = join(METRICS_DIR, 'growth-cost-log.csv');
const COST_BREAKDOWN_LOG = join(METRICS_DIR, 'growth-cost-breakdown.csv');
const WEEKLY_METRICS = join(METRICS_DIR, 'weekly-metrics.md');
const RUNTIME = 'hermes';
const TRACKED_TOOL_NAMES = ['read_file', 'web_search', 'web_extract', 'browser_navigate', 'terminal', 'todo'];

function usage() {
  const segmentList = Object.keys(segments).join(',');
  const stageList = Object.keys(stages).join(',');
  console.error('Usage: node scripts/hermesGrowthAutomation.js <cycle|weekly|log-activation>');
  console.error(`  cycle: --segments ${segmentList} --stages ${stageList} [--dry-run] [--force]`);
  console.error('  weekly: [--week 2026-W23]');
  console.error('  log-activation: --segment students --source reddit --campaign pdf-to-lesson --user alice --event lesson_completed [--notes "..."]');
}

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function parseSessionIdsFromList(output) {
  const ids = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/(\d{8}_\d{6}_[A-Za-z0-9]+)\s*$/);
    if (match) {
      ids.push(match[1]);
    }
  }
  return ids;
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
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
    const heartbeatMs = Number(options.heartbeatMs || 30000);
    const heartbeatLabel = options.heartbeatLabel;
    const heartbeat = heartbeatLabel
      ? setInterval(() => {
          console.log(`[progress] ${heartbeatLabel} still running after ${formatElapsed(Date.now() - startedAt)}`);
        }, heartbeatMs)
      : null;
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (heartbeat) {
        clearInterval(heartbeat);
      }
      if (code !== 0) {
        reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

async function listHermesSessionIds(hermesExe) {
  const output = await runCommand(hermesExe, ['sessions', 'list'], {
    cwd: WORKSPACE_ROOT,
  });
  return parseSessionIdsFromList(output);
}

async function exportHermesSession(hermesExe, sessionId) {
  const output = await runCommand(hermesExe, ['sessions', 'export', '-', '--session-id', sessionId], {
    cwd: WORKSPACE_ROOT,
  });
  const [firstLine] = output.split(/\r?\n/).filter(Boolean);
  return firstLine ? JSON.parse(firstLine) : null;
}

async function findNewHermesSession(hermesExe, beforeIds) {
  const afterIds = await listHermesSessionIds(hermesExe);
  const newId = afterIds.find((id) => !beforeIds.includes(id));
  if (!newId) {
    return null;
  }
  return exportHermesSession(hermesExe, newId);
}

function safeJsonLength(value) {
  if (typeof value === 'string') {
    return value.length;
  }
  try {
    return JSON.stringify(value ?? '').length;
  } catch {
    return 0;
  }
}

function percent(numerator, denominator) {
  if (!denominator) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

function summarizeHermesSession(session, { message, raw }) {
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  const toolStats = new Map();
  let userMessageCount = 0;
  let assistantMessageCount = 0;
  let toolMessageCount = 0;
  let otherMessageCount = 0;
  let toolOutputChars = 0;
  let assistantOutputChars = 0;
  let userInputChars = 0;
  let maxToolOutputChars = 0;

  for (const item of messages) {
    const contentChars = safeJsonLength(item?.content);
    if (item?.role === 'user') {
      userMessageCount += 1;
      userInputChars += contentChars;
      continue;
    }
    if (item?.role === 'assistant') {
      assistantMessageCount += 1;
      assistantOutputChars += contentChars;
      continue;
    }
    if (item?.role !== 'tool') {
      otherMessageCount += 1;
      continue;
    }

    toolMessageCount += 1;
    toolOutputChars += contentChars;
    maxToolOutputChars = Math.max(maxToolOutputChars, contentChars);
    const toolName = item.tool_name || 'unknown';
    const current = toolStats.get(toolName) || { count: 0, chars: 0 };
    current.count += 1;
    current.chars += contentChars;
    toolStats.set(toolName, current);
  }

  const inputTokens = session?.input_tokens ?? 0;
  const outputTokens = session?.output_tokens ?? 0;
  const cacheReadTokens = session?.cache_read_tokens ?? 0;
  const cacheWriteTokens = session?.cache_write_tokens ?? 0;
  const reasoningTokens = session?.reasoning_tokens ?? 0;
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens + reasoningTokens;
  const readFile = toolStats.get('read_file') || { count: 0, chars: 0 };
  const webSearch = toolStats.get('web_search') || { count: 0, chars: 0 };
  const webExtract = toolStats.get('web_extract') || { count: 0, chars: 0 };
  const browserNavigate = toolStats.get('browser_navigate') || { count: 0, chars: 0 };
  const terminal = toolStats.get('terminal') || { count: 0, chars: 0 };
  const todo = toolStats.get('todo') || { count: 0, chars: 0 };
  const webToolCalls = webSearch.count + webExtract.count + browserNavigate.count;
  const webToolChars = webSearch.chars + webExtract.chars + browserNavigate.chars;
  const otherToolNames = [...toolStats.keys()].filter((name) => !TRACKED_TOOL_NAMES.includes(name));
  const otherToolCalls = otherToolNames.reduce((sum, name) => sum + (toolStats.get(name)?.count || 0), 0);
  const otherToolChars = otherToolNames.reduce((sum, name) => sum + (toolStats.get(name)?.chars || 0), 0);
  const topToolByChars = [...toolStats.entries()]
    .sort((a, b) => b[1].chars - a[1].chars)[0]?.[0] || '';

  let dominantCostDriver = 'mixed';
  if (cacheReadTokens >= Math.max(inputTokens, outputTokens, reasoningTokens)) {
    dominantCostDriver = 'context_replay';
  } else if (webToolChars >= Math.max(readFile.chars, assistantOutputChars, toolOutputChars / 2)) {
    dominantCostDriver = 'web_retrieval';
  } else if (readFile.chars >= Math.max(webToolChars, assistantOutputChars)) {
    dominantCostDriver = 'local_context_reads';
  } else if (assistantOutputChars >= Math.max(webToolChars, readFile.chars)) {
    dominantCostDriver = 'model_output';
  }

  return {
    sessionStartedAt: session?.started_at || '',
    sessionEndedAt: session?.ended_at || '',
    messageCount: session?.message_count ?? messages.length,
    toolCallCount: session?.tool_call_count ?? toolMessageCount,
    userMessageCount,
    assistantMessageCount,
    toolMessageCount,
    otherMessageCount,
    promptChars: message.length,
    rawResponseChars: raw.length,
    systemPromptChars: safeJsonLength(session?.system_prompt),
    userInputChars,
    assistantOutputChars,
    toolOutputChars,
    avgToolOutputChars: toolMessageCount ? Math.round(toolOutputChars / toolMessageCount) : 0,
    maxToolOutputChars,
    readFileCalls: readFile.count,
    readFileChars: readFile.chars,
    webSearchCalls: webSearch.count,
    webSearchChars: webSearch.chars,
    webExtractCalls: webExtract.count,
    webExtractChars: webExtract.chars,
    browserNavigateCalls: browserNavigate.count,
    browserNavigateChars: browserNavigate.chars,
    terminalCalls: terminal.count,
    terminalChars: terminal.chars,
    todoCalls: todo.count,
    todoChars: todo.chars,
    webToolCalls,
    webToolChars,
    otherToolCalls,
    otherToolChars,
    otherToolNames: otherToolNames.join('|'),
    cacheReadPct: percent(cacheReadTokens, totalTokens),
    cacheWritePct: percent(cacheWriteTokens, totalTokens),
    inputPct: percent(inputTokens, totalTokens),
    outputPct: percent(outputTokens, totalTokens),
    reasoningPct: percent(reasoningTokens, totalTokens),
    topToolByChars,
    dominantCostDriver,
  };
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

async function appendCostLogRow(runRecord) {
  const usage = runRecord.usage || {};
  const row = [
    runRecord.runAt,
    runRecord.id,
    runRecord.sessionId || '',
    runRecord.segmentKey,
    runRecord.stageKey,
    runRecord.runtime,
    usage.model || '',
    usage.inputTokens ?? '',
    usage.outputTokens ?? '',
    usage.cacheReadTokens ?? '',
    usage.cacheWriteTokens ?? '',
    usage.reasoningTokens ?? '',
    usage.totalTokens ?? '',
    usage.estimatedCostUsd ?? '',
    usage.actualCostUsd ?? '',
    usage.costStatus || '',
    usage.billingMode || '',
    usage.apiCallCount ?? '',
    runRecord.durationMs ?? '',
  ].join(',');
  await appendFile(COST_LOG, `${row}\n`);
}

async function appendCostBreakdownLogRow(runRecord) {
  const usage = runRecord.usage || {};
  const details = runRecord.costBreakdown || {};
  const row = [
    runRecord.runAt,
    runRecord.id,
    runRecord.sessionId || '',
    runRecord.segmentKey,
    runRecord.stageKey,
    runRecord.runtime,
    usage.model || '',
    usage.inputTokens ?? '',
    usage.outputTokens ?? '',
    usage.cacheReadTokens ?? '',
    usage.cacheWriteTokens ?? '',
    usage.reasoningTokens ?? '',
    usage.totalTokens ?? '',
    details.cacheReadPct ?? '',
    details.cacheWritePct ?? '',
    details.inputPct ?? '',
    details.outputPct ?? '',
    details.reasoningPct ?? '',
    details.dominantCostDriver || '',
    details.topToolByChars || '',
    details.messageCount ?? '',
    details.toolCallCount ?? '',
    details.userMessageCount ?? '',
    details.assistantMessageCount ?? '',
    details.toolMessageCount ?? '',
    details.promptChars ?? '',
    details.rawResponseChars ?? '',
    details.systemPromptChars ?? '',
    details.userInputChars ?? '',
    details.assistantOutputChars ?? '',
    details.toolOutputChars ?? '',
    details.avgToolOutputChars ?? '',
    details.maxToolOutputChars ?? '',
    details.readFileCalls ?? '',
    details.readFileChars ?? '',
    details.webSearchCalls ?? '',
    details.webSearchChars ?? '',
    details.webExtractCalls ?? '',
    details.webExtractChars ?? '',
    details.browserNavigateCalls ?? '',
    details.browserNavigateChars ?? '',
    details.terminalCalls ?? '',
    details.terminalChars ?? '',
    details.todoCalls ?? '',
    details.todoChars ?? '',
    details.webToolCalls ?? '',
    details.webToolChars ?? '',
    details.otherToolCalls ?? '',
    details.otherToolChars ?? '',
    details.otherToolNames || '',
    usage.estimatedCostUsd ?? '',
    usage.actualCostUsd ?? '',
    usage.costStatus || '',
    usage.billingMode || '',
    usage.apiCallCount ?? '',
    details.sessionStartedAt || '',
    details.sessionEndedAt || '',
    runRecord.durationMs ?? '',
  ].map(csvCell).join(',');
  await appendFile(COST_BREAKDOWN_LOG, `${row}\n`);
}

async function moveDirectoryContents(sourceDir, destinationDir) {
  if (!existsSync(sourceDir)) {
    return false;
  }
  const entries = await readdir(sourceDir, { withFileTypes: true });
  if (!entries.length) {
    return false;
  }

  await mkdir(destinationDir, { recursive: true });
  for (const entry of entries) {
    const fromPath = join(sourceDir, entry.name);
    const toPath = join(destinationDir, entry.name);
    await rename(fromPath, toPath);
  }
  return true;
}

async function archiveGrowthOutputs({
  stamp,
  includeCustomerDiscovery = false,
  includeReviewQueue = false,
  includeOutreachDrafts = false,
  includeWeekly = false,
}) {
  const archiveRoot = join(ARCHIVE_DIR, stamp);
  const moved = [];

  if (includeCustomerDiscovery && await moveDirectoryContents(OUT_DIR, join(archiveRoot, 'customer-discovery'))) {
    moved.push('customer-discovery');
  }
  if (includeReviewQueue && await moveDirectoryContents(REVIEW_QUEUE_DIR, join(archiveRoot, 'review-queue'))) {
    moved.push('review-queue');
  }
  if (includeOutreachDrafts && await moveDirectoryContents(OUTREACH_DIR, join(archiveRoot, 'outreach-drafts'))) {
    moved.push('outreach-drafts');
  }
  if (includeWeekly && await moveDirectoryContents(WEEKLY_DIR, join(archiveRoot, 'weekly-readbacks'))) {
    moved.push('weekly-readbacks');
  }

  return moved.length ? { archiveRoot, moved } : null;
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

  const beforeSessionIds = await listHermesSessionIds(hermesExe);
  const skillOverride = process.env.THOUGHTFEED_GROWTH_HERMES_SKILLS;
  const args = ['--oneshot', buildHermesMessage(segmentKey, stageKey)];
  if (skillOverride) {
    args.push('--skills', skillOverride);
  }

  const raw = await runCommand(hermesExe, args, {
    cwd: WORKSPACE_ROOT,
    heartbeatLabel: `hermes ${segmentKey}/${stageKey}`,
  });
  const session = await findNewHermesSession(hermesExe, beforeSessionIds);
  return {
    message: buildHermesMessage(segmentKey, stageKey),
    raw,
    session,
  };
}



async function ensureFiles() {
  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(AUTOMATION_ROOT, { recursive: true });
  await mkdir(REVIEW_QUEUE_DIR, { recursive: true });
  await mkdir(OUTREACH_DIR, { recursive: true });
  await mkdir(WEEKLY_DIR, { recursive: true });
  await mkdir(ARCHIVE_DIR, { recursive: true });
  await mkdir(METRICS_DIR, { recursive: true });

  if (!existsSync(STATE_FILE)) {
    await writeFile(STATE_FILE, `${JSON.stringify({ version: 1, runs: [], notifications: [] }, null, 2)}\n`);
  }
  if (!existsSync(ACTIVATION_LOG)) {
    await writeFile(ACTIVATION_LOG, 'date,segment,source,campaign,user_or_lead,activation_event,notes\n');
  }
  if (!existsSync(COST_LOG)) {
    await writeFile(
      COST_LOG,
      'date,run_id,session_id,segment,stage,runtime,model,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,reasoning_tokens,total_tokens,estimated_cost_usd,actual_cost_usd,cost_status,billing_mode,api_call_count,duration_ms\n'
    );
  }
  if (!existsSync(COST_BREAKDOWN_LOG)) {
    await writeFile(
      COST_BREAKDOWN_LOG,
      'date,run_id,session_id,segment,stage,runtime,model,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,reasoning_tokens,total_tokens,cache_read_pct,cache_write_pct,input_pct,output_pct,reasoning_pct,dominant_cost_driver,top_tool_by_chars,message_count,tool_call_count,user_message_count,assistant_message_count,tool_message_count,prompt_chars,raw_response_chars,system_prompt_chars,user_input_chars,assistant_output_chars,tool_output_chars,avg_tool_output_chars,max_tool_output_chars,read_file_calls,read_file_chars,web_search_calls,web_search_chars,web_extract_calls,web_extract_chars,browser_navigate_calls,browser_navigate_chars,terminal_calls,terminal_chars,todo_calls,todo_chars,web_tool_calls,web_tool_chars,other_tool_calls,other_tool_chars,other_tool_names,estimated_cost_usd,actual_cost_usd,cost_status,billing_mode,api_call_count,session_started_at,session_ended_at,duration_ms\n'
    );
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
  const runnablePlan = plan.filter((item) => item.action === 'run');
  let completedCount = 0;
  let announcedCount = 0;
  let archiveInfo = null;

  if (!dryRun && runnablePlan.length) {
    archiveInfo = await archiveGrowthOutputs({
      stamp: timestampForFile(now),
      includeCustomerDiscovery: true,
      includeReviewQueue: true,
      includeOutreachDrafts: true,
    });
    if (archiveInfo) {
      console.log(`Archived prior outputs to ${archiveInfo.archiveRoot} (${archiveInfo.moved.join(', ')})`);
    }
  }

  for (const item of plan) {
    if (item.action === 'skip') {
      console.log(`Skipping ${item.segmentKey}/${item.stageKey}: ${item.reason}`);
      continue;
    }

    announcedCount += 1;
    const stagePrefix = runnablePlan.length
      ? `[${announcedCount}/${runnablePlan.length}] `
      : '';
    console.log(`${dryRun ? '[dry-run] ' : ''}${stagePrefix}Running hermes for ${item.segmentKey}/${item.stageKey}`);
    if (dryRun) {
      continue;
    }

    const stageStartedAt = Date.now();
    const { message, raw, session } = await runHermesStage(item);
    const parsed = extractJson(raw, `${item.segmentKey}-${item.stageKey}-hermes`);
    const durationMs = Date.now() - stageStartedAt;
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
      runtime: RUNTIME,
      segmentKey: item.segmentKey,
      stageKey: item.stageKey,
      status: 'success',
      durationMs,
      jsonPath: files.jsonPath,
      promptPath: files.promptPath,
      rawPath: files.rawPath,
      findingCount: (parsed.findings || []).length,
      leadCount: (parsed.leads || []).length,
      experimentCount: (parsed.experiments || []).length,
      copyVariantCount: (parsed.copy_variants || []).length,
      sessionId: session?.id || null,
      usage: session ? {
        model: session.model || null,
        inputTokens: session.input_tokens ?? 0,
        outputTokens: session.output_tokens ?? 0,
        cacheReadTokens: session.cache_read_tokens ?? 0,
        cacheWriteTokens: session.cache_write_tokens ?? 0,
        reasoningTokens: session.reasoning_tokens ?? 0,
        totalTokens:
          (session.input_tokens ?? 0)
          + (session.output_tokens ?? 0)
          + (session.cache_read_tokens ?? 0)
          + (session.cache_write_tokens ?? 0)
          + (session.reasoning_tokens ?? 0),
        estimatedCostUsd: session.estimated_cost_usd ?? 0,
        actualCostUsd: session.actual_cost_usd ?? '',
        costStatus: session.cost_status || '',
        billingMode: session.billing_mode || '',
        apiCallCount: session.api_call_count ?? 0,
      } : null,
      costBreakdown: session ? summarizeHermesSession(session, { message, raw }) : null,
      leads: parsed.leads || [],
      experiments: parsed.experiments || [],
      summary: parsed.summary || '',
    };

    completedRuns.push({ run: runRecord, parsed });
    state.runs.push(runRecord);
    if (runRecord.usage) {
      await appendCostLogRow(runRecord);
      await appendCostBreakdownLogRow(runRecord);
    }
    completedCount += 1;
    console.log(
      `[${completedCount}/${runnablePlan.length}] Finished ${item.segmentKey}/${item.stageKey} in ${formatElapsed(durationMs)} ` +
      `(${runRecord.findingCount} findings, ${runRecord.leadCount} leads, ${runRecord.experimentCount} experiments` +
      `${runRecord.usage ? `, ${runRecord.usage.totalTokens} tokens, cost status: ${runRecord.usage.costStatus || 'unknown'}` : ''})`
    );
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
  const archiveInfo = await archiveGrowthOutputs({
    stamp: timestampForFile(new Date()),
    includeWeekly: true,
  });
  if (archiveInfo && archiveInfo.moved.includes('weekly-readbacks')) {
    console.log(`Archived prior weekly readbacks to ${archiveInfo.archiveRoot}`);
  }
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
