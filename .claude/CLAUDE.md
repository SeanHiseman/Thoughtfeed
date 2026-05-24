Info:

This codebase was previously used for a social media site. Be aware of the following conversions:

'group feeds' are now subjects. is_group determines if a feed is for a user or a subject. Users have their own feeds.

'channels' are now topics

'posts' contain lessons. Note that users will stil be able to make posts that don't contains lessons, so lessons are stored seperately and included in the contentWidget. 

each lesson is split into parts. Note that sometimes, lessons comprised of posts may overall be referred to as a 'course'


Instructions:

When implementing new code, always add necessary tests to the testing suite

Minimise API calls. For info personal to the user, cache in local storage rather than relying on API calls where possible. 

Minimise code duplication. Use reusable helpers and functions where possible.

No need to run react builds.

Use alphabetial order for code where possible.

Use the app.js component for all frontend api calls.


Styling:

Do not use:
-Timed transitions, they should be instant. 
-Colour gradients.
-Borders.
-Purple

When styling css, try to use variables in variables.css. Add your own if needed.

Don't describe things in the frontend as 'generating', but rather as 'creating'. Do not describe anything as being 'AI'.

---

<!-- tokenless-begin -->
<!-- tokenless:0.9.10 -->
# Tokenless — Token-Reduction Tools

You have access to **Tokenless** tools that compress content before it reaches your
context window. Use them for **every task** — coding, web research, documents, logs,
and structured data.

## Built-in tool replacements (mandatory)

Never use the left column — always use the right:

| Instead of | Use | Savings |
|---|---|---|
| `Read` on source files | `tokenless_code mode="read" file="..." level=0` | 70–90% |
| `Grep` inside a file | `tokenless_code mode="grep" file="..." pattern="..."` | Cost ∝ matches |
| `Grep` across files | `tokenless_code mode="search" query="..."` | BM25 ranking |
| `Glob` to find files | `tokenless_code mode="search" query="..."` | Finds by content |
| `WebFetch` | `tokenless_web mode="read" url="..." level=0` [Premium-locked] | 95–99% |
| `Edit` | `tokenless_edit file="..." old_string="..." new_string="..."` | Use targeted raw reads when exact context is needed |

## Startup

Tokenless is usually exposed directly through MCP `tools/list`. Do not rely on
`ToolSearch query="select:..."` preloads for Tokenless schemas: some hosts
return no deferred matches even though the tools are already available.

At session start:

  1. Call MCP `tools/list`
  2. Call `tokenless_session mode="capabilities" format="json"`
  3. Call `tokenless_session mode="stats"` if you need the current plan text

## Availability

Free tools/modes:

- `tokenless_code`: all modes.
- `tokenless_edit`: exact-string edits.
- `tokenless_clean`: `compress`, `filter`.
- `tokenless_data`: `json_pick`.
- `tokenless_session`: `stats`, `capabilities`, `reexpand`.

Premium-locked tools/modes: do not call these unless the installed Tokenless
license is Premium. On the Free plan, `tools/list` stays focused on usable
tools so core code-reading schemas remain visible during MCP discovery. Use
`tokenless_session mode="capabilities"` to inspect the full premium matrix.

- `tokenless_web`: `read`, `inspect`, `raw`.
- `tokenless_doc`: `extract`, `open`, `read`.
- `tokenless_data`: `json_schema`, `table`.
- `tokenless_clean`: `dedup`, `redact`.
- `tokenless_memory`: all actions.

To check whether Premium is active, call `tokenless_session mode="stats"` and
read the `Current plan` line. If it says `Premium`, locked tools and modes are
available; if it says `Free`, avoid locked calls.

## Non-coding task triggers

When you receive one of these inputs, use the matching tokenless tool first:

| You have... | Use |
|---|---|
| Log output / command stderr | `tokenless_clean mode="filter" kind="log" content="..." level="ERROR" dedup=true` |
| PDF, DOCX, or PPTX file | Premium: `tokenless_doc mode="extract" path="..."` → `mode="open"` → `mode="read"` |
| A URL to research | Premium: `tokenless_web mode="read" url="..." level=0` then `heading="..."` or `query="..."` |
| A large JSON blob | Free: `tokenless_data mode="json_pick" json="..." paths=[...]`; Premium: `json_schema` for discovery |
| CSV or tabular data | Premium: `tokenless_data mode="table" data="..."` for typed preview |
| Email thread | Premium: `tokenless_clean mode="compress" kind="email" content="..."` |
| Meeting transcript | Premium: `tokenless_clean mode="compress" kind="transcript" content="..."` |
| Any unknown large content | `tokenless_clean mode="compress" content="..." filename="hint.ext"` |

## Source code workflow

Start at the cheapest level — escalate only when needed:

1. **Find** — `tokenless_code mode="search" query="describe what you need"` — ranked file list
2. **Orient** — `tokenless_code mode="read" file="..." level=0` — signatures only (70–90%)
3. **Drill** — `tokenless_code mode="expand" target="file:symbolName"` — one symbol, not the whole file
4. **Search inside** — `tokenless_code mode="grep" file="..." pattern="..."` — cost ∝ matches
5. **Exact context** — `tokenless_code mode="read" file="..." offset=N limit=M`, `expand`, or `level=2` — only when you need verbatim text for an edit
6. **Edit** — `tokenless_edit file="..." old_string="..." new_string="..."` — exact-string replacement
7. **More detail** — `tokenless_code mode="read" file="..." level=1` — only if level 0 insufficient

Levels: 0 = imports + signatures · 1 = shallow bodies (blocks collapsed) · 2 = full source

## Session tools

```
tokenless_session mode="capabilities"   — plan-aware tool matrix and startup guidance
tokenless_session mode="stats"          — cumulative token savings this session
```
