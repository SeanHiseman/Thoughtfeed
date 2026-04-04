import Anthropic from '@anthropic-ai/sdk/index.mjs';
import { Posts } from '../../models/relationships.js';

const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ============================================================
// Diagram generation
// ============================================================

// Pre-built HTML scaffold — Claude fills in only the diagram-specific JS after the marker
const DIAGRAM_HTML_PREFIX = `<!DOCTYPE html><html><head><meta charset="utf-8">
<script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;background:#0f1117;overflow:hidden;font-family:system-ui,sans-serif;color:#e0e0e0;}
#tip{position:fixed;background:#1a1d2e;border:1px solid rgba(255,255,255,0.1);border-radius:8px;padding:10px 14px;max-width:280px;pointer-events:none;opacity:0;transition:opacity 0.15s;font-size:13px;color:#e0e0e0;z-index:100;line-height:1.6;box-shadow:0 4px 20px rgba(0,0,0,0.5);}
#tip strong{display:block;font-size:14px;margin-bottom:4px;color:#fff;}
#hint{position:fixed;bottom:12px;right:14px;font-size:11px;color:rgba(255,255,255,0.3);pointer-events:none;transition:opacity 1.5s;}
</style></head><body>
<div id="tip"></div><div id="hint"></div>
<script>
W=window.innerWidth;H=window.innerHeight;
C={purple:'#7c3aed',blue:'#3b82f6',green:'#10b981',amber:'#f59e0b',red:'#ef4444',cyan:'#06b6d4',pink:'#ec4899',orange:'#f97316'};
CA=Object.values(C);
svg=d3.select('body').append('svg').attr('width',W).attr('height',H);
defs=svg.append('defs');
// Arrow markers
[['arr','rgba(255,255,255,0.4)'],['arr-p','#7c3aed'],['arr-b','#3b82f6'],['arr-g','#10b981'],['arr-a','#f59e0b']].forEach(([id,col])=>{
  defs.append('marker').attr('id',id).attr('viewBox','0 -5 10 10').attr('refX',9).attr('refY',0).attr('markerWidth',6).attr('markerHeight',6).attr('orient','auto')
    .append('path').attr('d','M0,-5L10,0L0,5').attr('fill',col);
});
// Drop shadow
sf=defs.append('filter').attr('id','shadow').attr('x','-25%').attr('y','-25%').attr('width','150%').attr('height','150%');
sf.append('feDropShadow').attr('dx',0).attr('dy',3).attr('stdDeviation',5).attr('flood-color','rgba(0,0,0,0.6)');
// Tooltip
tip=d3.select('#tip');
showTip=(html,e)=>{tip.html(html).style('opacity',1);moveTip(e);};
moveTip=(e)=>{var cx=e.touches?e.touches[0].clientX:e.clientX,cy=e.touches?e.touches[0].clientY:e.clientY;tip.style('left',Math.min(cx+14,W-300)+'px').style('top',Math.min(cy+14,H-180)+'px');};
hideTip=()=>tip.style('opacity',0);
// Main group
g=svg.append('g');
</script><script>`;
const DIAGRAM_HTML_SUFFIX = `</script><script>
// Touch support: tap elements to show tooltip, tap elsewhere to dismiss
(function(){
  var _t=null;
  document.addEventListener('touchstart',function(te){
    var t=te.changedTouches[0];
    var el=document.elementFromPoint(t.clientX,t.clientY);
    if(_t&&(_t===el||_t.contains(el))){hideTip();_t=null;te.preventDefault();return;}
    if(_t){_t.dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));_t=null;}
    var cur=el;
    while(cur&&cur.nodeName!=='BODY'&&cur.nodeName!=='HTML'){
      cur.dispatchEvent(new MouseEvent('mouseenter',{bubbles:false,cancelable:true,clientX:t.clientX,clientY:t.clientY,view:window}));
      cur.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,cancelable:true,clientX:t.clientX,clientY:t.clientY,view:window}));
      if(tip.node().style.opacity==='1'){_t=cur;te.preventDefault();break;}
      cur=cur.parentElement;
    }
  },{passive:false});
  var h=document.getElementById('hint');
  if(h)h.textContent=('ontouchstart' in window)?'Tap to explore':'Hover to explore';
})();
</script></body></html>`;

const DIAGRAM_SYSTEM_PROMPT = `D3.js diagram engineer. Return ONLY JavaScript — no HTML, no script tags, no markdown.

Pre-defined: W, H (dimensions) · svg (D3 SVG selection) · g (main group — append here, not svg) · defs · C.purple/.blue/.green/.amber/.red/.cyan/.pink/.orange · CA (array) · showTip(html,event), moveTip(event), hideTip() · Markers: url(#arr) url(#arr-p) url(#arr-b) url(#arr-g) url(#arr-a) · url(#shadow)

Layouts: d3.tree/cluster (hierarchies) · forceSimulation (networks) · treemap/pack (proportions) · scaleTime (timelines) · chord (flows) · partition (sunburst) · manual (process/architecture)

Rules: Title in g at top · tooltips on every node/edge via showTip/hideTip · use C/CA colours · url(#shadow) on primary nodes · fit viewport via g.attr('transform',...) · no emojis · include every spec element`;

//Not currently in use
const INTERACTIVE_SYSTEM_PROMPT = `You are an expert front-end developer building educational interactive mini-apps. You will receive a lesson title and a description of what to build. Generate a single, complete, self-contained HTML page that will be rendered inside an iframe.

CRITICAL — your output MUST be working, bug-free code. Every button, slider, drag interaction, and visual must function correctly on first load with zero user interaction required. The page must never appear blank or empty — something meaningful must be visible and drawn the instant it loads.

Rules:
- Return ONLY the raw HTML — no markdown fences, no explanation, no extra text. The response must start with <!DOCTYPE html> and end with </html>.
- All CSS and JS must be inline (no external libraries, no CDN imports).
- Design: dark background (#0f1117), light text (#e0e0e0), subtle borders (#2a2a3a), accent colors (#5cb832 green, #6a9eff blue, #f4a261 orange). Polished UI: border-radius 8px+, subtle box-shadows, smooth transitions.
- COMPACT LAYOUT: body margin 0, body padding 8px 10px. Font-size 12px base, labels 11px, headings 13px max. Gap/spacing between elements: 6-8px. Input heights: 26-28px. Keep the total rendered page height under 420px — every pixel of whitespace costs the user scroll.
- Use system-ui, sans-serif font throughout.
- Place ALL JavaScript in a single <script> tag at the end of <body>. Do NOT wrap in DOMContentLoaded — execute directly, as the DOM is already parsed by the time end-of-body scripts run.
- Never use emojis anywhere — not in labels, buttons, text, or any output.
- Query elements by ID (document.getElementById). Give every interactive element a unique id.
- CANVAS RULES: Set canvas width/height attributes explicitly (e.g. width="600" height="400"). Also set matching CSS width/height. Always call draw() or render() immediately after setup to show the initial state — never leave a canvas blank on load. If you use requestAnimationFrame, start the loop immediately.
- SVG RULES: Set explicit width/height on the SVG element. Populate all SVG content in JS, not HTML, so it reflects initial state correctly.
- For drag interactions: use pointer events (pointerdown/pointermove/pointerup) and touch-action: none.
- For sliders/inputs: use the 'input' event for real-time feedback. Show current value next to every slider.
- Whenever state changes, immediately redraw/update the display — never leave it out of sync.
- The interactive must show a rich, complete initial state: meaningful data plotted, shapes drawn, labels visible — not an empty frame waiting for input.
- Include a brief instruction line so the user knows what to do, but the visual must already be interesting before they touch anything.
- Implement all formulas and algorithms accurately. If the description specifies data values or equations, use them exactly.
- A focused interactive that works perfectly beats an ambitious one that breaks. Prioritise correctness and visual clarity.`;

/** Generate HTML diagram for a single diagram section via Claude. Returns html string or null. */
const generateSingleDiagramHtml = async (section, lessonTitle) => {
    const userPrompt = `Lesson: "${lessonTitle || 'Untitled'}"\nDiagram title: ${section.title}\nSpec: ${section.description || section.title}`;
    console.log(`[diagram] Generating "${section.title}" via Claude...`);
    const start = Date.now();
    const msg = await claude.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 4000,
        system: DIAGRAM_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }]
    });
    const rawText = msg.content[0]?.text?.trim();
    console.log(`[diagram] Done in ${((Date.now() - start) / 1000).toFixed(1)}s — stop=${msg.stop_reason}, length=${rawText?.length || 0}, tokens in=${msg.usage?.input_tokens} out=${msg.usage?.output_tokens}`);
    if (!rawText) return null;
    const code = rawText.replace(/^```(?:javascript|js)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return DIAGRAM_HTML_PREFIX + code + DIAGRAM_HTML_SUFFIX;
};

/** Generate HTML for a single interactive section via Claude. Returns the html string or null. */
const generateSingleInteractiveHtml = async (section, lessonTitle) => {
    const userPrompt = `Lesson: "${lessonTitle || 'Untitled'}"\n\nBuild this interactive: ${section.title}\n\n${section.description}\n\nREMINDER: The page must show a rich, fully-rendered initial state the instant it loads — never a blank canvas or empty frame.`;
    console.log(`[interactive] Generating "${section.title}" via Claude...`);
    const start = Date.now();
    const msg = await claude.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 16000,
        messages: [{ role: 'user', content: userPrompt }],
        system: INTERACTIVE_SYSTEM_PROMPT
    });
    const rawText = msg.content[0]?.text?.trim();
    console.log(`[interactive] Done in ${((Date.now() - start) / 1000).toFixed(1)}s — stop=${msg.stop_reason}, length=${rawText?.length || 0}, tokens in=${msg.usage?.input_tokens} out=${msg.usage?.output_tokens}`);
    if (!rawText) return null;
    if (rawText.startsWith('<!DOCTYPE') || rawText.startsWith('<html')) return rawText;
    const match = rawText.match(/```html?\s*([\s\S]*?)```/);
    if (match) return match[1].trim();
    return rawText;
};

/** After lesson is saved, generate HTML for all diagram sections in the background and save each result to the DB. */
const generateDiagramSectionsBackground = (postId, lessonTitle) => {
    (async () => {
        try {
            const post = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
            if (!post?.lesson_content?._diagram_pending) return;
            const lc = post.lesson_content;
            const tasks = [];
            if (lc.sections) {
                lc.sections.forEach((s, i) => { if (s.type === 'diagram' && !s.html && !s.url) tasks.push({ loc: 'sections', index: i, section: s }); });
            }
            if (lc.parts) {
                for (const key of Object.keys(lc.parts)) {
                    (lc.parts[key]?.sections || []).forEach((s, i) => { if (s.type === 'diagram' && !s.html && !s.url) tasks.push({ loc: 'parts', partKey: key, index: i, section: s }); });
                }
            }
            for (const task of tasks) {
                try {
                    const html = await generateSingleDiagramHtml(task.section, lessonTitle);
                    if (!html) continue;
                    const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                    if (!cur) continue;
                    const content = { ...cur.lesson_content };
                    if (task.loc === 'sections') {
                        content.sections = content.sections.map((s, i) => i === task.index ? { ...s, html } : s);
                    } else {
                        content.parts = { ...content.parts, [task.partKey]: { ...content.parts[task.partKey], sections: content.parts[task.partKey].sections.map((s, i) => i === task.index ? { ...s, html } : s) } };
                    }
                    await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                    console.log(`[diagram] Saved HTML for "${task.section.title}" (post ${postId})`);
                } catch (err) {
                    console.error(`[diagram] Failed for "${task.section.title}":`, err.message);
                }
            }
        } catch (err) {
            console.error(`[diagram] Background task failed for post ${postId}:`, err.message);
        } finally {
            try {
                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (cur?.lesson_content) {
                    const content = { ...cur.lesson_content };
                    delete content._diagram_pending;
                    await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                }
            } catch {}
        }
    })();
};

/** After lesson is saved, generate HTML for all interactive sections in the background and save each result to the DB. */
const generateInteractiveSectionsBackground = (postId, lessonTitle) => {
    (async () => {
        try {
            const post = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
            if (!post?.lesson_content?._interactive_pending) return;
            // Collect all interactive sections that need HTML
            const lc = post.lesson_content;
            const tasks = [];
            if (lc.sections) {
                lc.sections.forEach((s, i) => { if (s.type === 'interactive' && !s.html) tasks.push({ loc: 'sections', index: i, section: s }); });
            }
            if (lc.parts) {
                for (const key of Object.keys(lc.parts)) {
                    (lc.parts[key]?.sections || []).forEach((s, i) => { if (s.type === 'interactive' && !s.html) tasks.push({ loc: 'parts', partKey: key, index: i, section: s }); });
                }
            }
            for (const task of tasks) {
                try {
                    const html = await generateSingleInteractiveHtml(task.section, lessonTitle);
                    if (!html) continue;
                    // Re-read, patch, write — avoids stale overwrites
                    const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                    if (!cur) continue;
                    const content = { ...cur.lesson_content };
                    if (task.loc === 'sections') {
                        content.sections = content.sections.map((s, i) => i === task.index ? { ...s, html } : s);
                    } else {
                        content.parts = { ...content.parts, [task.partKey]: { ...content.parts[task.partKey], sections: content.parts[task.partKey].sections.map((s, i) => i === task.index ? { ...s, html } : s) } };
                    }
                    await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                    console.log(`[interactive] Saved HTML for "${task.section.title}" (post ${postId})`);
                } catch (err) {
                    console.error(`[interactive] Failed for "${task.section.title}":`, err.message);
                }
            }
        } catch (err) {
            console.error(`[interactive] Background task failed for post ${postId}:`, err.message);
        } finally {
            // Always clear the pending flag
            try {
                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (cur?.lesson_content) {
                    const content = { ...cur.lesson_content };
                    delete content._interactive_pending;
                    await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                }
            } catch {}
        }
    })();
};

export {
    DIAGRAM_HTML_PREFIX,
    DIAGRAM_HTML_SUFFIX,
    DIAGRAM_SYSTEM_PROMPT,
    generateDiagramSectionsBackground,
    generateInteractiveSectionsBackground,
    generateSingleDiagramHtml,
    generateSingleInteractiveHtml,
    INTERACTIVE_SYSTEM_PROMPT,
};
