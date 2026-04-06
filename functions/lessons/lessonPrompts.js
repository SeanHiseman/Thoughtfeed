// ============================================================
// Shared prompt fragments
// ============================================================

const SECTION_TYPES_DOC = `Section types (JSON schemas):
- content: {"type":"content","title":"...","body":"...","concepts":["concept name"]} — "concepts" must list 1-2 specific concepts from the lesson's concepts array that this section teaches. Every content section MUST have at least one concept
- quiz: {"type":"quiz","question_bank":[{"question":"...","options":["option text 1","option text 2","option text 3","option text 4"],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]}]} — question_bank MUST contain exactly 6 different questions testing the same concept from different angles. Each question must have 4 options without letter prefixes (no "A.", "B." etc.), correct is the 0-based index. "concepts" must list 1-2 specific concepts from the lesson's concepts array that this question tests
- written: {"type":"written","question":"...","expected_answer":"...","concepts":["concept name"]} — focused, 1-3 sentence answers. "concepts" must list 1-2 specific concepts from the lesson's concepts array that this question tests
- chart: {"type":"chart","chart_type":"bar|line|pie","title":"...","caption":"1-2 sentence explanation of what this chart shows and why it matters in the context of the lesson.","data":[5+ objects with real data],"xKey":"name","dataKeys":["value"],"xLabel":"X axis label","yLabel":"Y axis label","source":"Source name","sourceUrl":"https://..."} — ONLY use charts to convey numerical data from a real external source (a published study, dataset, or report). Do NOT create charts for illustrative, hypothetical, or made-up data. DATA INTEGRITY: identify the specific real dataset or report first, then transcribe actual values directly from it — fabricating numbers and attaching a matching source is not acceptable; use multiple dataKeys for multi-series charts when comparing across groups adds insight; always include xLabel and yLabel for bar/line; source and sourceUrl are MANDATORY.
- diagram: {"type":"diagram","title":"...","caption":"1-2 sentence explanation of what this diagram shows and why it matters in the context of the lesson.","description":"Detailed visual spec — state: (1) the best D3 layout for this content (tree/cluster, force graph, treemap/pack, timeline, sankey, chord, sunburst, process flow, architecture, or hybrid), (2) every node/element with its exact name and a 1–2 sentence tooltip description explaining what it is or does, (3) all connections/relationships with direction and labels, (4) any quantities, dates, proportions, or annotations to include, (5) suggested colour groupings if elements fall into distinct categories","html":null} — the description must be specific enough to reconstruct every element accurately; html will be filled in automatically
- interactive: {"type":"interactive","title":"...","description":"Precise build spec — state exactly: (1) what is visible on load with concrete initial values/data, (2) what the user can interact with and how it changes the display, (3) any formulas or algorithms to implement accurately","html":null} — max 1 per lesson/part, only for technical/quantitative topics where hands-on exploration adds real value
- image: {"type":"image","title":"...","search_query":"2-4 word search term","source_hint":"wikimedia|nasa|met","alt":"...","caption":"1-2 sentence description of what this image shows and why it is relevant to the lesson","url":null} — source_hint: "nasa" for space/astronomy/Earth-observation imagery, "met" for fine art/antiquities/historical artefacts, "wikimedia" for everything else; search_query must be 2-4 words using the most identifying nouns for the subject. ONLY use image sections when a specific, well-known photograph/artwork/map exists for the exact subject — NOT for broad topics. Prefer diagrams over images in most cases
- video: {"type":"video","search_query":"YouTube search phrase","title":"...","alt":"...","videoId":null}
- takeaways: {"type":"takeaways","items":["Key insight 1","Key insight 2",...]} — 3-5 bullet points summarising the most important insights; always place as the final section of each lesson/part`;

const VISUAL_MIX_DOC = `Each lesson or part SHOULD include at least one visual section where it genuinely adds value — do not default to all-content sections. Diagrams are the preferred visual type — include ONE diagram in most lessons unless the topic is purely abstract or narrative with nothing worth visualising. Only add an image section when a very specific, well-known photograph or artwork exists that directly illustrates the exact topic (e.g. "Mona Lisa" for a lesson about that painting, a famous historical photo). Do NOT add image sections for broad topics (e.g. "Roman Empire", "photosynthesis") — use a diagram instead, as fetched images will be generic and irrelevant. Add a video when a demonstration would meaningfully help the learner. Add a chart when real comparative or trend data exists — prefer multi-series charts. Add at most ONE interactive across the entire lesson — only for technical/quantitative concepts. Never add a visual just to fill space. Vary section order. Start with content or a visual, never a question. An interactive must never be the first section.`;

const STRUCTURE_RULES = `Vary structure — avoid rigid patterns. Mix content, visuals, and questions in unique order. The first section of a lesson or part must never be a diagram or interactive — these take time to generate and must not appear first. Any other section type (content, image, video, chart, quiz, written) may appear first. Include at most ONE interactive and at most ONE diagram across the entire lesson. For most lessons, include exactly one diagram — skip only when no structural, relational, or sequential element exists in the content. Every lesson and every part of a course MUST end with a takeaways section — this is mandatory, never optional. The takeaways section MUST always be the absolute last section — no quiz, written, or any other section may appear after it.`;

const WRITING_STYLE_DOC = {
    Casual: `Write in an engaging, conversational tone — like a knowledgeable friend explaining concepts clearly. Use accessible language, vivid examples, and narrative flow that draws the learner in. Avoid dry, textbook-style writing.`,
    Formal: `Write in a clear, professional tone — structured and precise, as you would find in a well-written textbook or academic resource. Use formal language, avoid colloquialisms, and present information methodically with logical progression.`
};

const SOURCES_RULE = `Each lesson/part MUST include a "sources" array as an empty array: "sources": []. Real sources will be resolved automatically via web search after generation — do not attempt to generate URLs.`;

const NO_EMOJI_RULE = `Never use emojis anywhere — not in titles, body text, labels, tooltips, buttons, or any other output.`;

const LATEX_RULE = `Only use LaTeX if the topic genuinely involves mathematical or scientific notation (e.g. physics, chemistry, mathematics, engineering). For all other subjects (history, cooking, driving, language, arts, business, etc.) write everything in plain text — no LaTeX, no formulas. When LaTeX is required, ALL mathematical notation MUST use LaTeX delimiters — never write math as plain text. Use $...$ for inline expressions (fractions, roots, subscripts, superscripts, Greek letters, operators, e.g. $\\frac{1}{\\sqrt{d_k}}$) and $$...$$ for standalone block equations. Every formula, variable with a subscript/superscript, or symbolic expression must be wrapped in the appropriate delimiter. When introducing any equation or formula, every variable must be explicitly defined immediately after (e.g. "where $m$ is mass, $a$ is acceleration").`;

const WIKIPEDIA_LINKS_RULE = `In content section body text, link key terms, people, places, and concepts to their Wikipedia articles using [text](https://en.wikipedia.org/wiki/Article_Title) format. Include 3-6 such links per content section for the most important concepts that have Wikipedia articles. Use exact Wikipedia article titles in the URL (underscores for spaces, correct capitalisation). Only link the first occurrence of each term. Do not link generic words.`;

const CONCEPTS_RULE = `Include a top-level "concepts" array listing 3-8 specific concepts taught in this lesson. Each concept must be a short, precise phrase describing a discrete piece of knowledge the learner will gain (e.g. "quadratic formula derivation", "mitochondrial ATP synthesis", "supply and demand equilibrium"). Do NOT use broad categories like "math", "biology", or "economics" — be specific to what is actually taught.`;

const sectionSchemaExamples = () => `{ "type": "content", "title": "...", "body": "..." }, { "type": "image", "title": "...", "search_query": "...", "source_hint": "wikimedia|nasa|met", "alt": "...", "url": null, "caption": null }, { "type": "video", "search_query": "...", "title": "...", "alt": "...", "videoId": null }, { "type": "quiz", "question_bank": [{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["..."]}] }`;

// ============================================================
// Lesson structure sizing
// ============================================================

const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '2-3 sentences maximum', Medium: '1 short paragraph (3-4 sentences)', Long: '1-2 short paragraphs (3-4 sentences each)' };
const COURSE_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };

// Per-section token cost covers: content body text + quiz bank (6 questions × ~75 tokens = ~450) + amortised visual overhead
// Content body: ~300-850 tokens depending on detail
const TOKENS_PER_SECTION = { Short: 720, Medium: 1000, Long: 1380 };

/** Estimate a right-sized max_tokens budget for the generation. */
const estimateTokenBudget = (sectionCount, sectionLength, partCount) => {
    const perSection = TOKENS_PER_SECTION[sectionLength] || 650;
    if (partCount > 0) {
        // Course: (sections × cost) per part × parts + final test questions + overhead
        const finalTestTokens = (partCount + 2) * 450; // quiz bank = 6 questions × ~75 tokens each
        const base = (sectionCount * perSection * partCount) + finalTestTokens + 1000;
        return Math.min(Math.ceil(base * 1.5), 65536);
    }
    // Single lesson — use 2× headroom since it's a single JSON blob that must parse cleanly
    const base = sectionCount * perSection + 600;
    return Math.min(Math.ceil(base * 2.0), 32768);
};

export {
    CONCEPTS_RULE,
    COURSE_LENGTH_MAP,
    estimateTokenBudget,
    LATEX_RULE,
    LESSON_LENGTH_MAP,
    NO_EMOJI_RULE,
    SECTION_LENGTH_MAP,
    SECTION_TYPES_DOC,
    sectionSchemaExamples,
    SOURCES_RULE,
    STRUCTURE_RULES,
    TOKENS_PER_SECTION,
    VISUAL_MIX_DOC,
    WIKIPEDIA_LINKS_RULE,
    WRITING_STYLE_DOC,
};
