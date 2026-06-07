import { spawn } from 'child_process';
import {
  DEFAULT_AGENT,
  buildStageMessage,
  extractJson,
  parseArgs,
  segments,
  stages,
  usage,
  writeGrowthArtifacts,
} from './growthPipelineCore.js';

function runOpenClaw({ agent, message }) {
  return new Promise((resolve, reject) => {
    const proc = spawn('openclaw', [
      'agent',
      '--local',
      '--agent',
      agent,
      '--message',
      message,
    ], {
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
        reject(new Error(stderr.trim() || `openclaw exited with code ${code}`));
        return;
      }
      resolve(stdout.trim());
    });
  });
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

  const message = buildStageMessage(segmentKey, stageKey);
  const raw = await runOpenClaw({ agent, message });
  const parsed = extractJson(raw, `${segmentKey}-${stageKey}`);
  const files = await writeGrowthArtifacts({
    segmentKey,
    stageKey,
    message,
    raw,
    parsed,
  });

  console.log(`Wrote ${files.jsonPath}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
