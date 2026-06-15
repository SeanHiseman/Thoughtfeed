import { existsSync } from 'fs';
import { mkdir, readFile, writeFile, appendFile, readdir, rename, unlink } from 'fs/promises';
import { spawn } from 'child_process';
import { join } from 'path';
import { pathToFileURL } from 'url';
import {
  GROWTH_ROOT,
  OUT_DIR,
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

const CODEX_HOME = join(process.env.USERPROFILE || process.env.HOME || '.', '.codex');
const CODEX_AUTH_FILE = join(CODEX_HOME, 'auth.json');
const CODEX_CONFIG_FILE = join(CODEX_HOME, 'config.toml');
const DEFAULT_CODEX_MODEL = process.env.THOUGHTFEED_CODEX_MODEL || 'gpt-5.4';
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
const RUNTIME = 'codex';

function usage() {
  const segmentList = Object.keys(segments).join(',');
  const stageList = Object.keys(stages).join(',');
  console.error('Usage: node scripts/codexGrowthAutomation.js <cycle|weekly|log-activation>');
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

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const proc = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    if (options.stdin != null) {
      proc.stdin.write(options.stdin);
      proc.stdin.end();
    }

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

export function parseCodexExecEvents(output) {
  const events = [];
  for (const line of output.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) {
      continue;
    }
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && parsed.type) {
        events.push(parsed);
      }
    } catch {
      // Ignore non-JSON progress lines.
    }
  }
  return events;
}

async function readCodexCliPathFromConfig() {
  if (!existsSync(CODEX_CONFIG_FILE)) {
    return null;
  }
  const config = await readFile(CODEX_CONFIG_FILE, 'utf8');
  const match = config.match(/^CODEX_CLI_PATH\s*=\s*['"](.+?)['"]$/m);
  return match ? match[1] : null;
}

async function resolveCodexCli() {
  const configuredPath = process.env.THOUGHTFEED_CODEX_CLI
    || process.env.CODEX_CLI_PATH
    || await readCodexCliPathFromConfig();
  if (!configuredPath) {
    throw new Error(
      `Could not resolve Codex CLI. Set THOUGHTFEED_CODEX_CLI or CODEX_CLI_PATH, or ensure ${CODEX_CONFIG_FILE} contains CODEX_CLI_PATH.`
    );
  }
  if (!existsSync(configuredPath)) {
    throw new Error(`Codex CLI not found at ${configuredPath}.`);
  }
  return configuredPath;
}

function percent(numerator, denominator) {
  if (!denominator) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

async function ensureSubscriptionBackedCodexAuth() {
  if (process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is set in the environment. Refusing to run because this pipeline must use ChatGPT/Codex subscription auth only.');
  }
  if (!existsSync(CODEX_AUTH_FILE)) {
    throw new Error(`Codex auth file not found at ${CODEX_AUTH_FILE}. Run \`codex login\` with your ChatGPT account first.`);
  }
  const raw = await readFile(CODEX_AUTH_FILE, 'utf8');
  const auth = JSON.parse(raw);
  if (auth?.auth_mode !== 'chatgpt') {
    throw new Error(`Codex auth mode is ${auth?.auth_mode || 'unknown'}. Re-run \`codex login\` with your ChatGPT account to avoid API billing.`);
  }
  if (auth?.OPENAI_API_KEY) {
    throw new Error('Codex auth.json contains an OPENAI_API_KEY. Remove API-key auth before running this pipeline.');
  }
}

export function summarizeCodexRun(session, { message, raw }) {
  const inputTokens = session?.input_tokens ?? 0;
  const outputTokens = session?.output_tokens ?? 0;
  const cacheReadTokens = session?.cache_read_tokens ?? 0;
  const cacheWriteTokens = session?.cache_write_tokens ?? 0;
  const reasoningTokens = session?.reasoning_tokens ?? 0;
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens + reasoningTokens;
  const promptChars = message.length;
  const rawResponseChars = raw.length;

  let dominantCostDriver = 'mixed';
  if (cacheReadTokens >= Math.max(inputTokens, outputTokens, reasoningTokens)) {
    dominantCostDriver = 'context_replay';
  } else if (reasoningTokens >= Math.max(inputTokens, outputTokens)) {
    dominantCostDriver = 'reasoning';
  } else if (outputTokens >= Math.max(inputTokens, reasoningTokens)) {
    dominantCostDriver = 'model_output';
  } else if (promptChars >= rawResponseChars) {
    dominantCostDriver = 'prompting';
  }

  return {
    sessionStartedAt: session?.started_at || '',
    sessionEndedAt: session?.ended_at || '',
    messageCount: session?.message_count ?? 2,
    toolCallCount: session?.tool_call_count ?? '',
    userMessageCount: 1,
    assistantMessageCount: 1,
    toolMessageCount: 0,
    otherMessageCount: 0,
    promptChars,
    rawResponseChars,
    systemPromptChars: '',
    userInputChars: promptChars,
    assistantOutputChars: rawResponseChars,
    toolOutputChars: 0,
    avgToolOutputChars: 0,
    maxToolOutputChars: 0,
    readFileCalls: '',
    readFileChars: '',
    webSearchCalls: '',
    webSearchChars: '',
    webExtractCalls: '',
    webExtractChars: '',
    browserNavigateCalls: '',
    browserNavigateChars: '',
    terminalCalls: '',
    terminalChars: '',
    todoCalls: '',
    todoChars: '',
    webToolCalls: '',
    webToolChars: '',
    otherToolCalls: '',
    otherToolChars: '',
    otherToolNames: '',
    cacheReadPct: percent(cacheReadTokens, totalTokens),
    cacheWritePct: percent(cacheWriteTokens, totalTokens),
    inputPct: percent(inputTokens, totalTokens),
    outputPct: percent(outputTokens, totalTokens),
    reasoningPct: percent(reasoningTokens, totalTokens),
    topToolByChars: '',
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

function buildCodexMessage(segmentKey, stageKey) {
  const message = buildStageMessage(segmentKey, stageKey);
  return `${message}

Execution requirements:
- Use Codex native web search for internet research when needed.
- Do not use Hermes, Firecrawl, external scraping services, or API-key-backed tools.
- You may inspect local repository files for context.

Local context you may inspect before answering:
- tf-admin/POSITIONING.md
- tf-admin/STRATEGY.md
- tf-admin/openclaw/agents/thoughtfeed-growth.md
- tf-agent/skills/research-ops/SKILL.md
- tf-agent/skills/lead-intelligence/SKILL.md

Return valid JSON only.`;
}

async function runCodexStage({ segmentKey, stageKey }) {
  await ensureSubscriptionBackedCodexAuth();
  const codexCli = await resolveCodexCli();
  const message = buildCodexMessage(segmentKey, stageKey);
  const outputPath = join(
    AUTOMATION_ROOT,
    `${timestampForFile(new Date())}-${segmentKey}-${stageKey}.codex-last-message.txt`
  );
  const startedAt = new Date().toISOString();
  const stdout = await runCommand(codexCli, [
    '--search',
    'exec',
    '--ignore-user-config',
    '--ignore-rules',
    '--sandbox',
    'read-only',
    '--skip-git-repo-check',
    '--json',
    '-C',
    WORKSPACE_ROOT,
    '-m',
    DEFAULT_CODEX_MODEL,
    '-o',
    outputPath,
    '-',
  ], {
    cwd: WORKSPACE_ROOT,
    stdin: message,
    heartbeatLabel: `codex ${segmentKey}/${stageKey}`,
  });
  const endedAt = new Date().toISOString();
  const events = parseCodexExecEvents(stdout);
  const thread = events.find((event) => event.type === 'thread.started');
  const turn = [...events].reverse().find((event) => event.type === 'turn.completed');
  const item = [...events].reverse().find((event) => event.type === 'item.completed' && event.item?.type === 'agent_message');
  let raw = item?.item?.text || '';
  if (existsSync(outputPath)) {
    raw = (await readFile(outputPath, 'utf8')).trim();
    await unlink(outputPath);
  }
  return {
    message,
    raw,
    session: {
      id: thread?.thread_id || null,
      model: DEFAULT_CODEX_MODEL,
      started_at: startedAt,
      ended_at: endedAt,
      input_tokens: turn?.usage?.input_tokens ?? 0,
      output_tokens: turn?.usage?.output_tokens ?? 0,
      cache_read_tokens: turn?.usage?.cached_input_tokens ?? 0,
      cache_write_tokens: 0,
      reasoning_tokens: turn?.usage?.reasoning_output_tokens ?? 0,
      estimated_cost_usd: '',
      actual_cost_usd: '',
      cost_status: 'included_in_chatgpt',
      billing_mode: 'chatgpt_subscription',
      api_call_count: 1,
      message_count: 2,
      tool_call_count: '',
    },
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
    console.log(`[dry-run] Would write Codex runtime notification summary for ${target}`);
    return;
  }
  const notificationFile = join(AUTOMATION_ROOT, `${timestampForFile(new Date())}-notification.txt`);
  await writeFile(notificationFile, `${buildNotificationText({ runCount, reviewFiles, weeklyFile })}\n`);
  console.log(`Notification target ${target} is configured, but Hermes delivery is disabled under the Codex runtime. Wrote summary to ${notificationFile}.`);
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
    console.log(`${dryRun ? '[dry-run] ' : ''}${stagePrefix}Running codex for ${item.segmentKey}/${item.stageKey}`);
    if (dryRun) {
      continue;
    }

    const stageStartedAt = Date.now();
    const { message, raw, session } = await runCodexStage(item);
    const parsed = extractJson(raw, `${item.segmentKey}-${item.stageKey}-codex`);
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
      actionCount: (parsed.actions || []).length,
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
      costBreakdown: session ? summarizeCodexRun(session, { message, raw }) : null,
      leads: parsed.leads || [],
      experiments: parsed.experiments || [],
      actions: parsed.actions || [],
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
      `(${runRecord.findingCount} findings, ${runRecord.leadCount} leads, ${runRecord.actionCount} actions, ${runRecord.experimentCount} experiments` +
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

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
