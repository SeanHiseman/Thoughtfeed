# Agentic Growth Pipeline

This pipeline uses OpenClaw for judgment-heavy research and founder-reviewed customer discovery. It does not automate unsolicited messaging. The objective is to get real users onto Thoughtfeed by finding painful learning workflows, turning those into concrete experiments, and routing people into one activation action.

## Objective

Get target users to try one concrete Thoughtfeed workflow:

- follow or create a feed;
- upload material and generate a lesson;
- complete a quiz or written question;
- use tutor chat on a lesson;
- share or follow a deep feed / knowledge graph path.

## Positioning

Use this default wedge until evidence says otherwise:

> Thoughtfeed turns any subject, PDF, lecture, post, or curiosity into a scrollable learning feed with lessons, quizzes, tutor chat, audio, flashcards, progress, and knowledge graphs.

Avoid broad "online university" language in discovery. It sounds too abstract. Discovery should start from a specific painful moment: "I have material and need to understand or revise it."

## Segments

Start with three segments because they map directly to existing product strengths:

| Segment | Pain to verify | Product proof |
| --- | --- | --- |
| Students | Notes, PDFs, lectures, and exams do not become practice by themselves | Upload material -> generated lesson -> quiz -> progress |
| Tutors | Repeated explanations and worksheets do not scale | Reusable feed/channel lesson paths for students |
| Self-learners | Passive scrolling and videos lack structure | Follow subjects -> graph path -> lesson feed |

## Pipeline Shape

Use deterministic code for orchestration and storage. Use OpenClaw only for research synthesis, lead qualification, and copy drafting.

```text
segment input
  -> market map agent
  -> founder review
  -> customer discovery agent
  -> founder review
  -> outreach copy agent
  -> manual send / post
  -> activation tracking
  -> weekly readback
```

## Runner

The local runner is `scripts/openclawGrowthPipeline.js`.

Examples:

```bash
node scripts/openclawGrowthPipeline.js --segment students --stage map
node scripts/openclawGrowthPipeline.js --segment students --stage discovery
node scripts/openclawGrowthPipeline.js --segment students --stage outreach
```

Other segments:

```bash
node scripts/openclawGrowthPipeline.js --segment tutors --stage map
node scripts/openclawGrowthPipeline.js --segment selfLearners --stage map
```

Use a specific OpenClaw agent:

```bash
node scripts/openclawGrowthPipeline.js --segment students --stage map --agent main
```

Outputs are written to:

```text
../tf-admin/growth/customer-discovery/
```

If `../tf-admin` does not exist, the runner falls back to `growth/customer-discovery/` inside this repo. You can override either default with `THOUGHTFEED_GROWTH_OUT`.

Each run writes:

- `*.prompt.txt`: the exact OpenClaw brief;
- `*.raw.txt`: the raw OpenClaw response;
- `*.json`: parsed structured output.

## Output Contract

Every agent stage must return valid JSON with:

- `summary`: operator readout;
- `findings`: observed pains and evidence;
- `leads`: communities, creators, students, tutors, or institutions worth manual review;
- `experiments`: specific user acquisition experiments;
- stage-specific fields such as search queries, interview questions, or copy variants.

Do not trust output blindly. Treat it as a queue for review, not as truth.

## Founder Review Gates

Review before moving from one stage to the next:

1. Evidence exists: the finding points to a concrete source, quote, search query, or observable community behavior.
2. Pain matches Thoughtfeed: the problem can be addressed by feeds, uploads, generated lessons, quizzes, tutor chat, graph paths, or progress.
3. Activation is clear: the proposed next step maps to one in-app action.
4. Copy is permission-aware: no mass DM, no fake personalization, no invented endorsement.

## Recommended First Experiments

### Students

Offer to turn one real PDF, lecture note, or syllabus into a Thoughtfeed lesson path. Success is not a reply; success is the user opening the lesson and completing one quiz.

### Tutors

Offer to convert one repeated tutoring topic into a reusable feed/channel with lessons and practice. Success is one tutor sharing it with one student.

### Self-learners

Post a public "learn X from zero" deep feed and ask people what topic should be generated next. Success is follows, lesson completions, or shares.

## Metrics

Track weekly:

- research runs completed;
- qualified leads found;
- manual messages/posts sent;
- replies;
- signups;
- first lesson generated;
- first lesson completed;
- quiz completion;
- retained users after 7 days;
- shares or follows.

The pipeline is working only if it produces activated users, not just research artifacts.

## Next Implementation Hooks

Once the manual loop works, add app-level tracking:

- UTM fields on join links;
- `source`, `campaign`, and `segment` on signup/session;
- activation events for lesson generation, quiz completion, tutor chat use, feed follow, and deep-feed share;
- an internal admin view or export for weekly readback.

Only automate outreach after reply quality and channel norms are proven manually.
