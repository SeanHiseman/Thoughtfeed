// ============================================================
// Shared prompt fragments
// ============================================================

const SECTION_TYPES_DOC = `Section types (JSON schemas):
- content: {"type":"content","title":"...","body":"...","concepts":["concept name"]} — "concepts" must list 1-2 specific concepts from the lesson's concepts array that this section teaches. Every content section MUST have at least one concept
- quiz: {"type":"quiz","question_bank":[{"question":"...","options":["option text 1","option text 2","option text 3","option text 4"],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]}]} — question_bank MUST contain exactly 4 different questions testing the same concept from different angles. Options: 4 plain strings without letter prefixes (no "A.", "B." etc.), correct is 0-based index. "concepts" must list 1-2 specific concepts this question tests
- written: {"type":"written","question":"...","expected_answer":"...","concepts":["concept name"]} — focused, 1-3 sentence answers. "concepts" must list 1-2 specific concepts this question tests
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

const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '2-3 sentences maximum', Medium: '1 short paragraph (3-4 sentences)', Long: '1-2 short paragraphs (3-4 sentences each)' };

// Per-section token cost calibrated from real output: ~263 tokens/section observed across 9 sections.
// Content sections are longest; quiz/video/takeaway sections are shorter.
const TOKENS_PER_SECTION = { Short: 200, Medium: 270, Long: 320 };

/** Estimate a right-sized max_tokens budget for the generation. */
const estimateTokenBudget = (sectionCount, sectionLength) => {
    const perSection = TOKENS_PER_SECTION[sectionLength] || 270;
    // 400 overhead covers further_learning, concepts array, title, and structural JSON
    const base = sectionCount * perSection + 400;
    return Math.min(Math.ceil(base * 1.5), 16384);
};

export {
    CONCEPTS_RULE,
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
