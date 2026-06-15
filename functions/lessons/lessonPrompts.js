// ============================================================
// Shared prompt fragments
// ============================================================

const SECTION_TYPES_DOC = `Section types (JSON schemas):
- content: {"type":"content","title":"...","body":"...","concepts":["concept name"]} — "concepts" must list 1-2 specific concepts from the lesson's concepts array that this section teaches. Every content section MUST have at least one concept
- quiz: {"type":"quiz","question_bank":[<3 questions>]} — question_bank MUST contain exactly 3 different questions testing the same concept from different angles. Each question is ONE of two formats:
  • multiple choice: {"question":"...","options":["option 1","option 2","option 3","option 4"],"correct":0,"explanation":"...","concepts":["concept name"]} — 4 plain option strings without letter prefixes (no "A.", "B." etc.), correct is the 0-based index of the right option.
  • short input: {"format":"input","question":"...","accepted_answers":["1453"],"explanation":"...","concepts":["concept name"]} — the learner types a short answer. Use this ONLY when the answer is short and unambiguous (a date, number, name, or single term). accepted_answers MUST list every reasonable correct phrasing in lowercase (e.g. ["mitochondria","the mitochondrion"]). Never use input for open-ended answers or ones with many valid wordings.
  Make at least one of the 3 questions a short input question when the concept has a suitable short factual answer; otherwise use multiple choice. "concepts" must list 1-2 specific concepts each question tests
- written: {"type":"written","question":"...","expected_answer":"...","concepts":["concept name"]} — focused, 1-2 sentence answers. "concepts" must list 1-2 specific concepts this question tests
- video: {"type":"video","search_query":"YouTube search phrase","title":"...","alt":"...","videoId":null} — only include when a relevant video would meaningfully help the learner; use 2-4 specific search words
- chart: {"type":"chart","title":"...","chart":"bar"|"line","x_label":"...","y_label":"...","data":[{"label":"...","value":12.3}, ...]} — for real quantitative data; 2-12 points; every "value" MUST be a number; only include when concrete data genuinely illuminates the concept
- diagram: {"type":"diagram","title":"...","direction":"TD"|"LR","nodes":[{"id":"a","label":"..."}],"edges":[{"from":"a","to":"b","label":"..."}]} — for processes, hierarchies, or relationships; 2-12 nodes; every edge "from"/"to" MUST reference a node "id"
- plot: {"type":"plot","title":"...","x_min":-10,"x_max":10,"functions":[{"expr":"sin(k*x)","label":"..."}],"parameters":[{"name":"k","min":0.1,"max":5,"step":0.1,"default":1}]} — an interactive function plot; ONLY for mathematical relationships; "expr" may use x, the parameter names, + - * / ^ and sin/cos/tan/exp/log/ln/sqrt/abs/min/max/pi/e; "parameters" add sliders (omit for a static plot)
- takeaways: {"type":"takeaways","items":["Key insight 1","Key insight 2",...]} — 3-5 bullet points summarising the most important insights; always the final section`;

const STRUCTURE_RULES = `Every lesson MUST end with a takeaways section — this is mandatory, never optional. The takeaways section MUST always be the absolute last section. Start with a content section. Every content section must be followed by at least one quiz or written question — do not put two content sections back to back without a question between them. chart, diagram, and plot are optional enrichment — include at most one or two per lesson and only where they genuinely aid understanding; they never replace the content/quiz cadence and are never the last section.`;

const CONCEPTS_RULE = `Include a top-level "concepts" array listing 3-8 specific concepts taught in this lesson. Each concept must be a short, precise phrase describing a discrete piece of knowledge the learner will gain (e.g. "quadratic formula derivation", "mitochondrial ATP synthesis", "supply and demand equilibrium"). Do NOT use broad categories like "math", "biology", or "economics" — be specific to what is actually taught.`;

const LATEX_RULE = `Only use LaTeX if the topic genuinely involves mathematical or scientific notation (e.g. physics, chemistry, mathematics, engineering). For all other subjects (history, cooking, driving, language, arts, business, etc.) write everything in plain text — no LaTeX, no formulas. When LaTeX is required, ALL mathematical notation MUST use LaTeX delimiters — never write math as plain text. Use $...$ for inline expressions (fractions, roots, subscripts, superscripts, Greek letters, operators, e.g. $\\frac{1}{\\sqrt{d_k}}$) and $$...$$ for standalone block equations. Every formula, variable with a subscript/superscript, or symbolic expression must be wrapped in the appropriate delimiter. When introducing any equation or formula, every variable must be explicitly defined immediately after (e.g. "where $m$ is mass, $a$ is acceleration").`;

const NO_EMOJI_RULE = `Never use emojis anywhere — not in titles, body text, labels, tooltips, buttons, or any other output.`;

//const SOURCES_RULE = `Each lesson MUST include a "sources" array as an empty array: "sources": []. Real sources will be resolved automatically via web search after generation — do not attempt to generate URLs.`;

const WIKIPEDIA_LINKS_RULE = `In content section body text, link key terms, people, places, and concepts to their Wikipedia articles using [text](https://en.wikipedia.org/wiki/Article_Title) format. Include 2-3 such links per content section for the most important concepts that have Wikipedia articles. Use exact Wikipedia article titles in the URL (underscores for spaces, correct capitalisation). Only link the first occurrence of each term. Do not link generic words.`;

const WRITING_STYLE_DOC = {
    Casual: `Write in an engaging, conversational tone — like a knowledgeable friend explaining concepts clearly. Use accessible language, vivid examples, and narrative flow that draws the learner in. Avoid dry, textbook-style writing.`,
    Formal: `Write in a clear, professional tone — structured and precise, as you would find in a well-written textbook or academic resource. Use formal language, avoid colloquialisms, and present information methodically with logical progression.`
};

// ============================================================
// Lesson structure sizing
// ============================================================

const DIFFICULTY_LABEL = {
    simple: 'Beginner difficulty. Use plain language, concrete everyday examples, and avoid jargon.',
    intermediate: 'Intermediate difficulty. Balance theory with practical examples; introduce key terminology.',
    advanced: 'Advanced difficulty. Assume prior knowledge; go deep on nuance, edge cases, and theory.',
};

/**
 * Build the shared lesson-generation system prompt used by every generation path
 * (new lesson, regeneration, and graph-node lessons). Keeping this in one place avoids
 * the three near-identical prompt strings drifting apart.
 */
const buildLessonSystemPrompt = ({ difficulty = 'intermediate', sectionLength, writingStyle = 'Formal', attachmentInstruction = '' }) => {
    const difficultyNote = DIFFICULTY_LABEL[difficulty] || DIFFICULTY_LABEL.intermediate;
    return `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. ${difficultyNote} Body: ${sectionLength}, plain text, no markdown except Wikipedia links.
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject. Do not introduce technical depth (physics, engineering, theory) unless the topic explicitly requires it. Match the content to the real-world context of the subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC[writingStyle] || WRITING_STYLE_DOC.Formal}
${STRUCTURE_RULES}
${SECTION_TYPES_DOC}
For video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context (e.g. "minesweeper video game" not just "minesweeper"). Avoid generic descriptive phrases.
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding. Each needs a short title and a 1-2 sentence description of what it covers and why it follows naturally from this lesson.
SECTION ORDER: Generate all "content" type sections first, then quiz/written/video and any chart/diagram/plot sections, then takeaways last.${attachmentInstruction}`;
};

/**
 * Compose the structured-context fragment appended to a lesson's user prompt so the
 * lesson is never generated from a bare title. Covers the subject/topic it sits in, the
 * concepts it must teach, what the learner already knows, and what comes next.
 */
const buildLessonContextNote = ({ subjectName = '', topicName = '', targetConcepts = [], prereqTitles = [], prereqConcepts = [], subsequentTitles = [] } = {}) => {
    let note = '';
    const ctx = [subjectName, topicName].filter(Boolean);
    if (ctx.length) note += ` (subject: ${ctx.join(', topic: ')})`;
    if (targetConcepts.length) note += `\nThis lesson is part of a structured curriculum and MUST teach these specific concepts (cover every one): ${targetConcepts.join(', ')}.`;
    if (prereqTitles.length || prereqConcepts.length) note += `\nPrior lessons the learner has already completed (build on these, do not re-teach from scratch): ${prereqTitles.join(', ')}.${prereqConcepts.length ? `\nConcepts the learner already understands: ${prereqConcepts.join(', ')}.` : ''}`;
    if (subsequentTitles.length) note += `\nUpcoming lessons that follow this one (set up for these but do not cover them): ${subsequentTitles.join(', ')}.`;
    return note;
};

const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '2-3 sentences maximum', Medium: '1 short paragraph (3-4 sentences)', Long: '1-2 short paragraphs (3-4 sentences each)' };

// Per-section token cost calibrated from real output: ~263 tokens/section observed across 9 sections.
// Content sections are longest; quiz/video/takeaway sections are shorter.
const TOKENS_PER_SECTION = { Short: 200, Medium: 270, Long: 320 };

/**
 * Build the inline "sections" descriptor for a lesson user-prompt, listing only the
 * section types enabled for this learner. content + takeaways are always present;
 * quiz, written, video, and the interactive visuals (chart/diagram/plot) are gated by
 * the learner's lesson settings. Visuals are a membership feature — callers must only
 * pass includeVisuals: true for members.
 */
const buildSectionsDescriptor = (sectionCount, settings = {}) => {
    const { includeQuiz = true, includeWritten = true, includeVideo = true, includeVisuals = true } = settings;
    const types = ['content'];
    if (includeQuiz) types.push('quiz');
    if (includeWritten) types.push('written');
    if (includeVideo) types.push('video (only where a relevant clip aids understanding)');
    const mix = types.join(', ');
    const cadenceNote = (includeQuiz || includeWritten)
        ? ' — never place two content sections back to back without a question between them'
        : '';
    const visualsNote = includeVisuals
        ? ' Include one or two of chart, diagram, or plot where concrete data, a process/relationship, or a mathematical relationship genuinely illuminates the material.'
        : '';
    return `<${sectionCount} sections: a mix of ${mix}${cadenceNote}.${visualsNote} The LAST section MUST be takeaways>`;
};

// The generation model is a reasoning model: max_tokens caps completion tokens, which
// INCLUDE reasoning tokens. Budget must cover reasoning headroom on top of the visible
// JSON or the model spends its budget thinking and the lesson truncates mid-section.
const REASONING_HEADROOM = 4000;

/** Estimate a right-sized max_tokens budget for the generation. */
const estimateTokenBudget = (sectionCount, sectionLength) => {
    const perSection = TOKENS_PER_SECTION[sectionLength] || 270;
    // 400 overhead covers further_learning, concepts array, title, and structural JSON.
    // 2.0 multiplier leaves room for quiz question_banks, which are the heaviest sections.
    const base = sectionCount * perSection + 400;
    return Math.min(Math.ceil(base * 2.0) + REASONING_HEADROOM, 16384);
};

export {
    buildLessonContextNote,
    buildLessonSystemPrompt,
    buildSectionsDescriptor,
    CONCEPTS_RULE,
    DIFFICULTY_LABEL,
    estimateTokenBudget,
    LATEX_RULE,
    LESSON_LENGTH_MAP,
    NO_EMOJI_RULE,
    SECTION_LENGTH_MAP,
    SECTION_TYPES_DOC,
    //SOURCES_RULE,
    STRUCTURE_RULES,
    TOKENS_PER_SECTION,
    WIKIPEDIA_LINKS_RULE,
    WRITING_STYLE_DOC,
};
