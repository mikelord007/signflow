# Screen context and text resolution

## What leaves the device

Choosing a source is local. On Windows, inspect and trim the text, especially OCR output. Remove credentials, unrelated lines and private details. When you approve a lookup, SignFlow sends the accepted English reading and approved excerpts to the configured broker for processing by OpenAI. Wait for preview, inspect the protected words and choose whether to edit, keep the original or insert. A lookup has no permission to write to a field, run a command or send a message.

The broker receives text, ordered temporary IDs and group numbers. The text model receives no screenshot, window title metadata, target snapshot, local IDs, client ID, access code, provider key or video. Credential detection catches common formats but cannot recognize every secret in plain text. Only approve excerpts you are willing to share. The OpenAI Responses request uses GPT-5.4 with storage disabled. Provider retention policies still apply. SignFlow's usage ledgers store counts and rate-limit data, with no transcript or excerpt. The Windows broker is an anonymous public endpoint. Its client and Origin checks cannot authenticate a signed-in user.

## Owner setup for Windows

Context is disabled on the broker until the owner enables it. The existing installation can keep its live IRIS and Flow Dive settings. No paid calls are needed to check configuration.

1. Review the existing project budget, account permissions and spending controls. Anyone who finds the Worker can use its shared allowance. A request count cannot guarantee a dollar amount.
2. Extract the current private owner kit on Windows. For the existing SignFlow Worker, use [Connect Flow Dive](shared-signing.md#connect-flow-dive) first if its protected OpenAI project and lifetime allowance are missing.
3. Open **Connect Context.cmd** with the same owner account. It verifies the Worker, budget settings and ledger before requesting a positive lifetime limit for context. Type **DEPLOY** only if you authorize updating that Worker. The utility reuses the existing project key and adds only `SIGNFLOW_CONTEXT_LIMIT`. A successful status check verifies configuration. It does not start a provider session.
4. Each attempt to call OpenAI for context consumes both one context request and one request from the existing shared OpenAI allowance (`FLOW_DIVE_LIMIT`). Failed and canceled requests count. Changes to either ceiling retain previous usage. Context and Flow Dive share rate limits of eight attempts per minute per client, 20 per network and 60 globally. Neither operation consumes an IRIS session.
5. To suspend context alone, remove the context limit in the Worker's secret settings and apply that update. Keep the existing Durable Object and ledger intact. For a different owner-controlled Worker, use its own deployment process with the same bindings and secret names. The Windows owner update utility is pinned to the existing SignFlow Worker.

## Connected web setup

The no-install practice page works offline. A connected build uses the HTTPS `SIGNFLOW_ORIGIN`, allowed origin checks and the existing web access code. Configure the web broker privately with `OPENAI_FLOW_DIVE_KEY`, `SIGNFLOW_PROVIDER_CAP_CONFIRMED=yes` and finite positive `SIGNFLOW_CONTEXT_LIMIT` and/or `SIGNFLOW_JUDGE_CONTEXT_LIMIT` values. A missing or zero allowance disables that access pool. The web broker has its own SQLite counters with one active lookup and three attempts per minute per pool. Its allowance is **additional** to any Windows allocation. Account for both in the project budget. Keep provider credentials on the server. The access code authenticates the broker request and is excluded from the model input.

## Validation and limits

The shared resolver freezes the approved quote, reading order, take and revision. The model returns a decision, intent, candidate IDs, exact source ranges represented by quote plus occurrence, and ordered substitutions. The application locates each range in the frozen source, checks order and assembles the preview locally. Only a restricted referring phrase can be replaced. The remainder of the reading stays verbatim, including a refusal, condition or question. A comparison remains a prompt. A lookup cannot produce action instructions for Flow Dive.

The resolver accepts up to 768 UTF-16 units of transcript, 12 excerpts of up to 1,200 units each and 2,400 units total across excerpts. The broker limits bodies to 12,288 bytes and output to 1,800 tokens. Provider requests time out at 14 seconds, with a separate 18-second review deadline. Cancellation discards late responses. A call already accepted upstream can still be billed.

Ordinal references use display order. Temporal checks support ISO dates, English month names and weekdays in an explicitly shared week. Weekdays without a clear shared week, ties, uncertain Sunday boundaries, conflicting groups and unsupported expressions can require clarification or manual editing. The model can omit an option or misunderstand the source. Check every preview against its quote. The application checks exact ranges and common detail boundaries but cannot prove the semantic completeness of an arbitrary passage.

## Verification from the source checkout

Run the deterministic suite with Node 22.19 or newer.

```sh
node --experimental-strip-types --test tests/context.test.mjs tests/api.test.mjs tests/interpret.test.mjs tests/owner-update.test.mjs
npm --prefix apps/signing ci --ignore-scripts
npm --prefix apps/signing test
```

These tests use scripted plans and intercepted service calls. The Worker runtime test builds locally and sends all upstream requests to a fixture. No test above measures language accuracy.

Only after the owner authorizes **up to eight billable attempts** and confirms the spending cap, run the following locally outside CI. The target is the packaged public origin in `apps/desktop/signing-origin.txt`. Verify it first. A smaller limit from 1 to 8 runs a prefix of the cases.

```sh
node --experimental-strip-types tests/context-live.mjs --owner-approved --max-calls=8
```

The diagnostic checks status first and stops on the first unavailable response. It uses synthetic held-out English and approved excerpts with no camera, IRIS or insertion. It prints only case IDs, expected decision category, end-to-end lookup latency in milliseconds and counts for exact resolutions, safe clarifications, wrong resolutions, literal fallbacks and unavailable calls. A clarification is counted separately even on a resolvable case. Exact scoring may count harmless formatting differences as wrong. No live score is established by shipping this script.
