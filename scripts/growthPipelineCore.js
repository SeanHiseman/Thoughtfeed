import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { safeJsonRepair } from '../functions/lessons/lessonUtils.js';

export const DEFAULT_AGENT = process.env.OPENCLAW_AGENT || 'main';
export const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(SCRIPT_DIR, '..');
export const WORKSPACE_ROOT = join(REPO_ROOT, '..');
export const TF_ADMIN_ROOT = join(WORKSPACE_ROOT, 'tf-admin');
export const GROWTH_ROOT = existsSync(TF_ADMIN_ROOT)
  ? join(TF_ADMIN_ROOT, 'growth')
  : join(REPO_ROOT, 'growth');
export const DEFAULT_OUT_DIR = join(GROWTH_ROOT, 'customer-discovery');
export const OUT_DIR = process.env.THOUGHTFEED_GROWTH_OUT || DEFAULT_OUT_DIR;
export const STAGE_ORDER = ['map', 'discovery', 'outreach'];

export const segments = {
  students: {
    label: 'students studying from lecture notes, PDFs, and exam syllabi',
    wedge: 'turn messy study material into interactive lesson feeds with quizzes, graph paths, tutor chat, audio, and flashcards',
    channels: ['Reddit study communities', 'student Discords', 'X search', 'TikTok/YouTube study creators', 'university societies'],
  },
  tutors: {
    label: 'independent tutors and small tutoring businesses',
    wedge: 'turn repeat explanations and source material into reusable lesson feeds for students',
    channels: ['LinkedIn', 'local tutor directories', 'Reddit tutoring communities', 'X search', 'teacher creator newsletters'],
  },
  selfLearners: {
    label: 'curious self-learners building structured paths across subjects',
    wedge: 'follow subjects and generate graph-backed learning paths instead of passively scrolling',
    channels: ['Hacker News', 'Reddit learning communities', 'X search', 'Product Hunt discussions', 'Discord learning servers'],
  },
};

function buildProductContext() {
  return `Thoughtfeed is a learning/social-feed app. Users create or follow feeds that act as subjects or profile identities, organize them into channels, publish posts, and generate AI-backed lessons and learning paths from posts, prompts, uploads, or knowledge-graph nodes.

Core user-visible promise:
- turn any subject, question, PDF, lecture, post, or curiosity into a structured learning path;
- generate structured lessons with quizzes, written questions, takeaways, media, audio, flashcards, tutor chat, widgets, XP, progress, and knowledge graphs;
- let people follow learners, subjects, channels, and curated deep feeds.

Strategic contrast:
- generic AI chat can answer questions;
- Thoughtfeed is meant to provide progression, structure, and a durable curriculum over time.

Thoughtfeed should be valuable whether the user starts from existing material or from a prompt describing what they want to learn.

Objective: get real users onto Thoughtfeed, prioritizing conversations and activation over vanity research.`;
}

function jsonContract(extraFields = '') {
  return `Return only valid JSON. No markdown fences. Use this shape:
{
  "segment": "string",
  "stage": "string",
  "summary": "short operator summary",
  "findings": [
    {
      "source": "where this came from",
      "signal": "specific observed pain, wording, or behavior",
      "evidence": "quote, URL, search query, or concrete observation",
      "confidence": "low|medium|high",
      "thoughtfeed_angle": "why Thoughtfeed could matter here"
    }
  ],
  "leads": [
    {
      "name": "person/community/company",
      "url": "URL if available",
      "type": "community|creator|student|tutor|school|other",
      "why_relevant": "specific reason",
      "suggested_next_step": "manual next action"
    }
  ],
  "experiments": [
    {
      "name": "experiment title",
      "target": "who to contact or where to post",
      "message": "draft copy, not sent",
      "activation_goal": "what action should happen inside Thoughtfeed",
      "success_metric": "measurable result"
    }
  ]${extraFields}
}`;
}

export function buildMarketMapBrief(segment) {
  return `${buildProductContext()}

Task: build a market map for ${segment.label}.

Focus on places where this segment already complains about learning friction: too many notes, passive videos, weak quizzes, lack of structure, no clear progression, expensive tutors, poor revision loops, difficulty turning material into practice, or AI chat that helps in the moment but does not maintain a curriculum.

Search or reason through the listed channels: ${segment.channels.join(', ')}.

Do not send messages. Do not create accounts. Do not invent proof. Prefer specific communities, creators, search terms, and observable pains over generic TAM claims.

${jsonContract(',\n  "search_queries": ["queries worth running next"],\n  "positioning": ["specific landing-page or post angles to test"]')}
`;
}

export function buildDiscoveryBrief(segment) {
  return `${buildProductContext()}

Task: design customer discovery for ${segment.label}.

Produce questions and outreach targets that find whether people will actually try Thoughtfeed. The goal is a manual founder-led discovery batch, not automated spam.

Prioritize:
- people with a visible learning/study workflow;
- communities where asking for feedback is acceptable;
- problems Thoughtfeed can demonstrate in one session;
- activation into one concrete action: prompt a topic and generate a path, create/follow a feed, upload material, generate one lesson, complete one quiz, or share one deep feed.

${jsonContract(',\n  "interview_questions": ["non-leading customer discovery questions"],\n  "disqualifiers": ["signals this is not a good early segment"]')}
`;
}

export function buildOutreachBrief(segment) {
  return `${buildProductContext()}

Task: draft high-signal outreach for ${segment.label}.

Write copy that asks for feedback or offers either to turn one real piece of material into a Thoughtfeed lesson path or to turn one learning goal into a structured curriculum. Keep it specific, respectful, and easy to ignore. Do not imply endorsement. Do not claim results we do not have.

Create variants for:
- public community post;
- short DM;
- creator/tutor collaboration note;
- follow-up after someone replies.

${jsonContract(',\n  "copy_variants": [{"channel": "string", "copy": "string", "risk": "why this might fail or feel spammy"}],\n  "manual_gate": "what the founder must approve before sending"')}
`;
}

export const stages = {
  map: buildMarketMapBrief,
  discovery: buildDiscoveryBrief,
  outreach: buildOutreachBrief,
};

export function usage(command = 'node scripts/openclawGrowthPipeline.js') {
  const segmentList = [...Object.keys(segments), 'all'].join('|');
  const stageList = [...Object.keys(stages), 'all'].join('|');
  console.error(`Usage: ${command} --segment ${segmentList} --stage ${stageList}`);
  console.error('Optional: --agent <openclaw-agent-name>');
}

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i];
    if (!current.startsWith('--')) continue;
    const key = current.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
      continue;
    }
    args[key] = next;
    i += 1;
  }
  return args;
}

export function buildStageMessage(segmentKey, stageKey) {
  const segment = segments[segmentKey];
  const stage = stages[stageKey];
  if (!segment || !stage) {
    throw new Error(`Unknown growth stage request: ${segmentKey}/${stageKey}`);
  }
  return stage(segment);
}

export function extractJson(text, label = 'growth output') {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Growth response did not contain a JSON object');
  }
  const candidate = text.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return JSON.parse(safeJsonRepair(candidate, label));
  }
}

export function timestampForFile(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

export async function writeGrowthArtifacts({
  outDir = OUT_DIR,
  segmentKey,
  stageKey,
  message,
  raw,
  parsed,
  stamp = timestampForFile(),
}) {
  const stageDir = join(outDir, segmentKey, stageKey);
  await mkdir(stageDir, { recursive: true });
  const base = `${stamp}-${segmentKey}-${stageKey}`;
  const promptPath = join(stageDir, `${base}.prompt.txt`);
  const rawPath = join(stageDir, `${base}.raw.txt`);
  const jsonPath = join(stageDir, `${base}.json`);
  await writeFile(promptPath, message);
  await writeFile(rawPath, raw);
  await writeFile(jsonPath, `${JSON.stringify(parsed, null, 2)}\n`);
  return { base, promptPath, rawPath, jsonPath, stageDir };
}
