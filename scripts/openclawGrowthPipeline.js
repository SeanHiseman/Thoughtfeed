import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { spawn } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const DEFAULT_AGENT = process.env.OPENCLAW_AGENT || 'main';
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TF_ADMIN_ROOT = join(REPO_ROOT, '..', 'tf-admin');
const DEFAULT_OUT_DIR = existsSync(TF_ADMIN_ROOT)
  ? join(TF_ADMIN_ROOT, 'growth', 'customer-discovery')
  : join(process.cwd(), 'growth', 'customer-discovery');
const OUT_DIR = process.env.THOUGHTFEED_GROWTH_OUT || DEFAULT_OUT_DIR;

const segments = {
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

const stages = {
  map: buildMarketMapBrief,
  discovery: buildDiscoveryBrief,
  outreach: buildOutreachBrief,
};

function usage() {
  const segmentList = Object.keys(segments).join('|');
  const stageList = Object.keys(stages).join('|');
  console.error(`Usage: node scripts/openclawGrowthPipeline.js --segment ${segmentList} --stage ${stageList}`);
  console.error('Optional: --agent <openclaw-agent-name>');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    args[key] = argv[i + 1];
    i += 1;
  }
  return args;
}

function buildProductContext() {
  return `Thoughtfeed is a learning/social-feed app. Users create or follow feeds that act as subjects or profile identities, organize them into channels, publish posts, and generate AI-backed lessons from posts, prompts, uploads, or knowledge-graph nodes.

Core user-visible promise:
- turn any subject, PDF, lecture, post, or curiosity into a scrollable learning feed;
- generate structured lessons with quizzes, written questions, takeaways, media, audio, flashcards, tutor chat, widgets, XP, progress, and knowledge graphs;
- let people follow learners, subjects, channels, and curated deep feeds.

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

function buildMarketMapBrief(segment) {
  return `${buildProductContext()}

Task: build a market map for ${segment.label}.

Focus on places where this segment already complains about learning friction: too many notes, passive videos, weak quizzes, lack of structure, expensive tutors, poor revision loops, or difficulty turning material into practice.

Search or reason through the listed channels: ${segment.channels.join(', ')}.

Do not send messages. Do not create accounts. Do not invent proof. Prefer specific communities, creators, search terms, and observable pains over generic TAM claims.

${jsonContract(',\n  "search_queries": ["queries worth running next"],\n  "positioning": ["specific landing-page or post angles to test"]')}
`;
}

function buildDiscoveryBrief(segment) {
  return `${buildProductContext()}

Task: design customer discovery for ${segment.label}.

Produce questions and outreach targets that find whether people will actually try Thoughtfeed. The goal is a manual founder-led discovery batch, not automated spam.

Prioritize:
- people with a visible learning/study workflow;
- communities where asking for feedback is acceptable;
- problems Thoughtfeed can demonstrate in one session;
- activation into one concrete action: create/follow a feed, upload material, generate one lesson, complete one quiz, or share one deep feed.

${jsonContract(',\n  "interview_questions": ["non-leading customer discovery questions"],\n  "disqualifiers": ["signals this is not a good early segment"]')}
`;
}

function buildOutreachBrief(segment) {
  return `${buildProductContext()}

Task: draft high-signal outreach for ${segment.label}.

Write copy that asks for feedback or offers to turn one real piece of material into a Thoughtfeed lesson path. Keep it specific, respectful, and easy to ignore. Do not imply endorsement. Do not claim results we do not have.

Create variants for:
- public community post;
- short DM;
- creator/tutor collaboration note;
- follow-up after someone replies.

${jsonContract(',\n  "copy_variants": [{"channel": "string", "copy": "string", "risk": "why this might fail or feel spammy"}],\n  "manual_gate": "what the founder must approve before sending"')}
`;
}

async function runOpenClaw({ agent, message }) {
  return new Promise((resolve, reject) => {
    const proc = spawn('openclaw', [
      'agent',
      '--local',
      '--agent',
      agent,
      '--message',
      message,
    ], {
      env: process.env,
      shell: process.platform === 'win32',
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `openclaw exited with code ${code}`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('OpenClaw response did not contain a JSON object');
  }
  return JSON.parse(text.slice(start, end + 1));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const segmentKey = args.segment;
  const stageKey = args.stage;
  const agent = args.agent || DEFAULT_AGENT;

  if (!segments[segmentKey] || !stages[stageKey]) {
    usage();
    process.exitCode = 1;
    return;
  }

  const segment = segments[segmentKey];
  const message = stages[stageKey](segment);
  const raw = await runOpenClaw({ agent, message });
  const parsed = extractJson(raw);

  await mkdir(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `${stamp}-${segmentKey}-${stageKey}`;
  await writeFile(join(OUT_DIR, `${base}.prompt.txt`), message);
  await writeFile(join(OUT_DIR, `${base}.raw.txt`), raw);
  await writeFile(join(OUT_DIR, `${base}.json`), `${JSON.stringify(parsed, null, 2)}\n`);

  console.log(`Wrote ${join(OUT_DIR, `${base}.json`)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
