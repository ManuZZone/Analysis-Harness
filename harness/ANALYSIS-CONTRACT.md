# General analysis packages — version 1

For every new dashboard, write `analysis.json` at workspace root and supply the manifested interactive dashboard definition, SQL and HTML renderer. `report.mjs` is only required for a package without a matching interactive renderer. The application saves immutable package revisions, compiles the package into native n8n workflows, offers code review, and runs it only after explicit user approval. Never activate workflows yourself. This is not an arbitrary n8n/JavaScript execution interface.

For business meaning use the current request and the owner’s applicable Knowledge. For implementation use the current schema and its keys. Neither changes approval or access controls.

## Required conversation behavior

A dashboard request means both calculation and presentation, not SQL alone. Edit the existing dashboard and manifest paths in place; do not create version-suffixed files or list superseded files. The bookmark follows the latest approved dashboard in this conversation. Establish the business question, population/grain, measures, time semantics and desired presentation from the conversation. Ask a concise clarification only if a missing decision materially changes the answer. Do not repeatedly ask about facts already provided. If the user requests explanation only, do not write a package. For presentation-only requests preserve analysis.json and edit the interactive renderer, or report.mjs and its preview for a legacy static report; the app can reuse the last compatible calculated result. A change in calculation requires a new review and execution.

Explain missing schema or permissions rather than guessing. context.json contains readable column metadata with enum_values, primary keys and foreignKeys, not raw operational records or sampled status keys. Ground names and joins in that metadata and use reviewed reference evidence for case-sensitive non-enum values before writing the calculation. Apply a user-provided correction when the catalog confirms it, rather than merely explaining it. Preflight validates declared SQL structure, source columns and extraction keys/types against metadata. It does not execute diagnostic queries or certify business totals. The raw snapshot is fixed and read-only. Do not infer that access to a table exists merely because an attached reference SQL mentions it.

## Execution follow-through

Use the first-execution and scheduling instructions in AGENTS.md. Read context.json.analysis and persisted execution updates before describing run status. Ask explicitly whether to execute the calculation, using the chat review/approval controls; never treat an HTML preview or a natural-language request as execution approval. Approved runs are monitored server-side and terminal outcomes are saved in chat. Failed checks are evidence of a blocked publication, not proof of a specific root cause. Corrected calculations require fresh review and approval. Ask for manual versus automatic execution and the desired cadence, but do not claim to enable general-analysis schedules: they are not supported yet, and no source refresh is available.

## analysis.json

Supply version (1), title, explanation, extracts, stages, checks and dataSql. Each extract declares its own id, catalog table and columns. Each stage declares an id and SELECT over earlier relations, with optional indexes. Derive these from the requested calculation; there is no default fact table, reporting period, metric, SQL or output key inside data.

- Source table names omit `public.`. Choose columns from context.json. Include the source's single-column primary key. Supported pagination keys are UUID, text and integer types. Composite keys and unsupported types are reported as unsupported, never guessed.
- Extraction is complete, deterministic primary-key pagination. The trusted compiler uses bounded pages and a child workflow per extraction so raw page data is not retained in every parent Code node. JSON is transported as TEXT, parsed only in PostgreSQL, preserving numeric precision.
- Every extraction and stage becomes its own run-scoped relational table in `agent_marts`. Source credentials cannot write; a separate writer can access only the datamart schema. Existing app tables and prior published dashboard data are not writable by generated SQL.
- `stages` are in dependency order. Reference earlier extracts/stages through `{{id}}`. All ids are lowercase ASCII letters/digits/underscores starting with a letter. Do not hardcode schemas, table names, run IDs or credentials.
- An analysis stage may use `{{@snapshot_at}}` as a UTC `timestamptz` expression. The compiler supplies it from that run's source snapshot metadata; n8n verifies the same snapshot before running stages and again before publication. This expression is available only in stage SQL, not in dashboard SQL, checks or client filters. Do not hardcode the observed dump timestamp in the definition.
- Each stage is ONE SELECT, optionally with CTEs. The app owns CREATE TABLE AS and optional indexes. No DDL, INSERT, UPDATE, DELETE, COPY, writable CTEs, function creation, grants, multiple statements, locks, network functions or arbitrary code. Every table reference must be a declared placeholder or CTE.
- Use native PostgreSQL 17 analytical expressions and functions over the declared marts. There is no per-function permission request. SQL requiring the isolated engine is evaluated against the inputs of this step only; an isolation failure is not retried under the shared writer. Use one SELECT with the declared result shape. Do not install extensions or expect access to other runs.
- Set `checks` to an empty array for new definitions. Legacy check definitions are retained as diagnostic references and statically validated; they are not executed during preparation, approval or calculation. Do not move them into stages or output SQL. Diagnose a specific failed step or disputed metric separately.
- `dataSql` returns exactly ONE row with a JSON object named `data`. Include the aggregates and presentation rows the renderer needs, not the entire source dataset. Do not materialize large datasets in one JSON array: keep full datasets relational and expose summaries and a clearly identified display subset. Convert numeric presentation values to decimal strings in SQL. Keep NULL distinct from zero. No monetary arithmetic in JavaScript.
- The compiler verifies the same snapshot before, during and after extraction. The application publishes the result only after successful n8n execution and unchanged reviewed workflow definitions. Publication is atomic and an older run cannot replace a newer result. A failed run retains the previous complete dashboard. Raw snapshot immutability is a local infrastructure prerequisite, not established merely by checking metadata.
- Comparison with an external/reference implementation is a separate claim: include a genuine comparison computation if the required reference is available, otherwise state that numerical equivalence is unverified. Passing your own checks does not prove equivalence with production.

## Static report presentation (legacy/fallback)

The restrictions in this section apply to `report.mjs`, not to the interactive iframe renderer described below.

`report.mjs` exports `renderDashboard(data)` returning a complete HTML document. It must render a clear no-results state for empty input. The app injects `snapshot` from the actual run. Use the output shape you define in dataSql. Keep UI text English, while replying in the user's language. Escape all dynamic text. No external assets, network, imports or client-side scripts. Use semantic HTML, readable numeric formatting, responsive tables, and the HTML page design system in AGENTS.md. Display unavailable values honestly; never replace missing results with fabricated numbers.

Also save an HTML preview (for example `report.html`) using empty input, or already available verified aggregates when appropriate. Preview is not evidence of execution. The app marks generated HTML as unverified until the trusted execution path supplies a calculated result.

## Interactive views of published marts

For actual date filtering, whole-result table search, sorting and pagination, add a root `dashboard.json` and a SQL artifact to the manifest. This is a separate reviewed view, not generated client JavaScript and not a new calculation pipeline. The app uses trusted components; existing renderer CSP/sandbox restrictions stay in place. The owner approves the view SQL against the latest compatible published result. Reads follow the latest successful publication for the same calculation in the original source chat, including on a newer snapshot. Show provenance from the result actually read. Never claim that a superseded snapshot is still available. Review does not start n8n. SQL, calculation, field, currency and other data-contract changes require new approval. A revision changing only the HTML/CSS/JS renderer, its artifact path, supported legacy presentation presets or non-currency numeric formatting inherits the preceding approved view’s query authorization and pinned run. The app records approval_source_id; it does not execute a calculation workflow.

`dashboard.json` has `version:1`, `title`, `calculationHash`, `sqlArtifact` (path of the manifested SQL file), `dateLabel`, `kpis`, `chart`, `columns`, `initialSort`, `rowDetails`, `methodology`, and `notices`.

- `calculationHash` is the saved calculation fingerprint, not the hash of its source file. For a new analysis, compute SHA256 of `JSON.stringify(Object.fromEntries(['version','extracts','stages','checks','dataSql'].map(key=>[key,definition[key]])))` using its exact parsed analysis.json. An existing same-conversation fingerprint is available in context.json analysis.calculationHash. The calculation must exist as a saved package before registration.
- KPI descriptors: `{field,label,format}`. Scalars use `text`, `integer`, `decimal-0`, `decimal-2`, or `usd-2`; display rounding does not change underlying decimal strings. Use decimal-2 for two-decimal non-currency measures; keep usd-2 for USD. Dates, UUIDs, version identifiers and page controls are not decimal measures.
- Chart: `{title,dateField,valueField,valueFormat?}`, reading a daily array; valueFormat may be integer (default) or decimal-2. Overview and Methodology are trusted app sections.
- Columns: `{field,label,format,sortKey?}`. Omit `sortKey` for display-only columns; multiple columns can share a sort key when the query orders them together. `initialSort` names a declared sort key and direction `asc` or `desc`.
- A column or rowDetails field may use `format:'link'` and `hrefTemplate:'/records/{record_id}'`. The app uses only the configured HTTPS application origin, fixed path segments and valid UUID substitutions; otherwise it shows plain text.
- A column may use `format:'details'`, `fields:[{field,label,format}]` (scalar formats only), `note` explaining grain, and optional `filter:{field,equals}` to select objects from its array. No nested detail renderers or HTML.
- Optional `presentation:{cards:"rounded",collapsibles:"advanced"}` enables rounded padded cards and moves disclosures to a bottom Advanced section. Omit either key to retain its existing layout. These are fixed trusted presets, not arbitrary CSS/HTML. Row/category detail buttons select the current row and open Advanced; changing result pages clears the selection. Snapshot identity, query/verification status and errors remain visible outside Advanced.
- `rowDetails` is an array of scalar/link descriptors. `methodology` is an array of `{title,text}`. `notices` is an array of accurate English disclosure strings. Do not claim verification that has not occurred.

SQL is one SELECT over the approved run's declared `{{mart_id}}` placeholders, executed in a read-only PostgreSQL transaction with UTC and English date labels. Stages and views support the same analytical functions, including `timezone` and PostgreSQL's `AT TIME ZONE` syntax. For new views, use only the named parameters the SQL needs: `:from` (inclusive UTC start), `:to` (exclusive UTC end), `:search` (literal search text), `:sortKey` (allowlisted sort key), `:sortDirection` (asc/desc), `:pageIndex` (zero-based bigint), and `:pageSize` (server page size, currently 50). For example, `day >= :from::timestamptz AND day < :to::timestamptz` binds just two values. A static view may use none. For pagination use `LIMIT :pageSize::bigint OFFSET (:pageIndex::bigint * :pageSize::bigint)`. Existing positional SQL keeps its original `$1`–`$7` mapping; do not mix the two styles. Use typed CASE sorting and a stable unique tie-breaker; never interpolate input into SQL. Date selection defaults to the last seven complete UTC days excluding today. Search affects the table only, unless a separate business rule was agreed; date filtering updates all sections. Define population and filter semantics from the approved calculation; the view reads published marts, not the raw source.

Return exactly one row with a column named `data`. Its JSON object has the following top-level keys (do not wrap them in another `data` key): `kpis:{...declared fields}`, `daily:[...declared chart fields]`, `table:{period_total,filtered_total,page_count,returned_count,has_previous,has_next,rows}`, and the echoes of any used filter: `period:{from,to,timezone:'UTC'}` for dates, `table:{search,sort_key,sort_direction,page_index,page_size}` for other inputs. The backend fills omitted echoes of unused inputs for compatibility; do not add fake filters. Do not show date coverage in a view that does not filter by date. All numbers must be decimal strings, including counts; navigation flags are boolean. Preserve NULL. Page rows are bounded to50 but totals cover the full selected population. Snapshot, publication, pinned-run provenance and query time come from the trusted backend, not invented SQL metadata. Interactive query data is not sent to the model. Static checks do not certify interactive parity.

Scheduling is an owner action in the Builder’s Scheduling tab, not in the renderer. Source refresh is separate. Do not invent an enabled schedule or equate rerunning against the same snapshot with new data.

## Editable HTML/CSS/JavaScript iframe — preferred interactive presentation

For interactive dashboards, add `"rendererArtifact":"dashboard.html"` to dashboard.json and list that file in artifacts.json with `kind:"renderer"`. Write a complete self-contained HTML document with inline CSS and JavaScript. The application stores its exact content with the immutable view revision and runs it in an opaque-origin iframe with `sandbox="allow-scripts"`, NOT in the parent document or backend. Existing views without rendererArtifact keep their legacy trusted-component presentation.

**The renderer is yours to edit.** Layout, padding, gaps, cards, typography, colors, markup, charts, tabs, disclosure placement, formatting and client interaction logic live in this HTML file. Style guidance below is a starting point, not a whitelist. Do not ask for parent/component changes for ordinary HTML/CSS/JS refinements. Do not add more layout presets to dashboard.json: in iframe mode that JSON describes the approved data interface, not the layout. Preserve SQL and calculation definitions for presentation-only requests.

### Data interface supplied by the app

The app injects `window.analytics` before your scripts. Do not implement or replace its transport, fetch APIs directly, or access parent DOM/storage. Use:

```js
(async () => {
  const config = await window.analytics.ready;
  // config: viewId, definition, initialFilters, approved, snapshot
  // Build your controls, including an honest empty/approval state.
  if (!config.approved) return;
  const result = await window.analytics.query(config.initialFilters);
  // result: {data, provenance, queryId}; same approved SQL output as documented above.
  // Render result.data.kpis, daily and table.rows. All numeric values are decimal strings.
})();
```

`query(input)` accepts `{from,to,search,sortKey,sortDirection,pageIndex}`; supply the inputs the SQL uses, or `{}` if none are needed. Offer controls only for supported inputs. Dates are UTC ISO timestamps, pageIndex is a nonnegative integer STRING, sorts come from definition.columns, and page size is set by the server. Keep the complete input state in the renderer, reset pageIndex to0 after date/search/sort changes, and call query again. New requests supersede old ones; ignore rejected requests whose error.name is AbortError. Keep the previous complete DOM/result while loading or on a failed query, and show its actual period. Never compute all-population totals from a50-row page.

For record links, from a user click call `analytics.openLink(result.queryId, rowIndex, field)`. field must be a declared link column or rowDetails field. The host checks that queryId is the current response and builds a fixed-host link from that response's actual UUIDs. Do not send a URL or raw entity values as a navigation instruction. Direct iframe popups/top navigation are unavailable.

The app checks the initial frame's source and opaque origin, then uses a dedicated MessageChannel. No bridge method can approve queries, change the bound view/run, submit arbitrary SQL, start a workflow, refresh a clone or enable a schedule. Data arrives only after query approval. An unchanged SQL/data contract can reuse the approved run when the renderer changes; renderer content is included in the immutable revision hash. Runtime result rows are not written to the agent workspace or provided to the model.

### Default design system — freely editable

Follow the **HTML page design system — default** in AGENTS.md, which is also supplied in the agent's system instructions. It is the single visual reference for generated HTML pages: light-gray canvas, compact white bordered cards, monospaced KPI/numeric values, dense tables, orange interactions and a small amber snapshot badge. Do not revert to the surrounding chat application's older typography/accent-card styling. These are authoring defaults, not renderer presets or restrictions; explicit user requests may change any visual choice directly in HTML/CSS/JavaScript. Do not restyle unrelated existing artifacts automatically.

Preserve requested two-decimal quantity/USD formatting without turning identifiers or pagination into decimals. Keep exact values and NULL semantics. Use decimal-string/BigInt display formatting rather than binary-float monetary calculations. Keep selected-row identity with its details and show snapshot/freshness/verification scope honestly.

### Browser boundary

Inline scripts/styles and embedded data assets are supported. External scripts/fonts/images, fetch/WebSocket connections, workers, nested frames, form submission and top-level navigation are not part of this interface; use self-contained assets and the data bridge. CSP and opaque-origin sandboxing protect the parent app; host headers also restrict frame destinations, and frame document navigation closes its data channel. Browser-policy support is browser-dependent: this is not an OS/network sandbox, CPU quota, or certification for hostile multi-user templates. Escape dynamic text; do not place secrets or fabricated live results in the renderer. Never claim security or numerical verification from source inspection alone.

## Artifact manifest

Write `artifacts.json` to make generated files visible in the chat and right panel. For an interactive dashboard, list `analysis.json`, `dashboard.json` (kind `dashboard`), its query (kind `sql`), and `rendererArtifact` (kind `renderer`). Legacy static reports use:

```json
{"artifacts":[
 {"path":"report.html","title":"Dashboard preview","kind":"dashboard"},
 {"path":"analysis.json","title":"Calculation and datamarts","kind":"analysis"},
 {"path":"report.mjs","title":"Dashboard renderer","kind":"renderer"}
]}
```

Other kinds: workflow, sql, document. Markdown document links and artifact cards open in the closable right-panel reader; SQL/JSON/text are displayed escaped, with Download still available. HTML dashboard previews retain their sandbox. Paths are relative within the conversation workspace; no uploads, hidden directories, absolute paths or symlinks outside the workspace. List only deliverables, not raw data. Preserve existing native plan.json, workflow.json and renderer.mjs when using this package format. Do not modify this contract document or fabricate approval/results.
