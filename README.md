# Don't Post This

An AI safety check that fires the instant you click "Post" on Twitter, LinkedIn, Reddit, or anything else with a text box. If what you typed could get you fired, sued, or dragged, you get a one-screen warning and a rewritten safer version before it goes out.

**Install:** https://chromewebstore.google.com/detail/dhncjhcicflegidpbdaijjfccjaepkkd
**Privacy policy:** https://rihards-putans.github.io/dont-post-this-privacy/

## Why this exists

Everyone's had the moment. You draft something heated, your finger hovers over Post, and a small voice says "maybe don't." The extension replaces the voice with a three-second AI second opinion — what's the risk, what does it look like to the worst possible reader, and here's the same point said more safely. All before the click lands.

## What's interesting technically

- **Hijack the submit click, not the page.** The content script installs a global capture-phase `click` listener, detects real submit buttons (text + aria-label + data-testid + role match), intercepts with `stopImmediatePropagation` + `preventDefault`, runs the check, then re-fires the original click via `bypassNextClick` if the user chooses to post anyway. No MutationObserver lag, no wrapper injection — works on sites with custom React button components.
- **Smart "social context" detection.** Not every button labeled "Submit" is a social post. Hard negatives: password / credit-card / search / login / signup / checkout contexts. Hard positives: compose / tweet / status / reply / comment containers, or anything inside a `contenteditable`. Input density check: forms with >3 fields are assumed to be non-social (sign-up form false-positive guard).
- **Text gathering with four fallbacks.** (1) nearest `<form>` contents, (2) nearest dialog/editor container, (3) current `activeElement`, (4) largest visible editable element on the page. Handles bare textareas, React rich editors, contenteditable divs, multi-field compose boxes.
- **"Screenshot test" prompt framing.** Instead of abstract policy-speak ("contains inappropriate content"), the backend prompt asks: *what happens if the worst possible person sees a screenshot of this?* The model returns one plain-English sentence per post. Same question a friend would ask — which is exactly how a risk warning should feel.
- **Schema-locked Haiku output.** Backend forces the model into an exact JSON structure: `should_warn`, `risk_level` (`none`/`low`/`medium`/`high`), `headline`, `screenshot_test`, `suggested_rewrite`. Parser strips any fenced code blocks before `json.loads` as defensive cleanup.
- **Two-layer rate limit.** Per-IP hourly cap (20) + global daily cap (1000) using in-memory counters. Fine for single-instance Railway — trades precision for zero infrastructure. `X-Forwarded-For` parsed for the proxy.
- **Zero data retention.** Nothing logged, nothing stored, nothing tracked. The privacy page says it plainly: text goes over HTTPS to the backend, backend forwards to Anthropic, response comes back, done.

## Stack

JavaScript (vanilla, no bundler) · Chrome Extension Manifest V3 · Python · Flask · Flask-CORS · Anthropic SDK (Haiku 4.5) · Gunicorn · Railway · GitHub Pages (for the privacy policy page)

## Architecture

```
extension/   Chrome Manifest V3 — intercepts submit clicks, runs the check, shows the overlay
backend/     Flask + Haiku — the "should I warn you?" analyser
privacy/     Snapshot of the privacy policy page (live copy served from the dont-post-this-privacy repo via Pages)
```

| File | Purpose |
|------|---------|
| `extension/manifest.json` | MV3 — single content script, all URLs, all frames, `run_at: document_idle` |
| `extension/content.js` | The whole extension. Submit detection, text gathering, overlay UI, API call, post-anyway flow |
| `extension/ui.css` | Overlay and toast styles |
| `backend/app.py` | Flask: `/analyze`, rate limiter, Haiku call, JSON parse |
| `backend/Procfile` | `gunicorn app:app --bind 0.0.0.0:$PORT` for Railway |
| `privacy/index.html` | Privacy policy page (self-contained HTML) |

## Environment variables (backend)

| Var | Purpose |
|-----|---------|
| `ANTHROPIC_API_KEY` | Required. Claude API key |
| `DPT_API_TOKEN` | Required. Shared secret the extension must send in `X-DPT-Token` header |
| `MAX_REQUESTS_PER_HOUR` | Optional. Default 20 |
| `MAX_REQUESTS_PER_DAY` | Optional. Default 1000 |

## A note on client-side auth

The extension sends a hardcoded `X-DPT-Token` header. This is a shared secret in client-side code — meaning it's extractable by anyone willing to unzip the published extension. That's a known weakness of client-side shared secrets; the token's real purpose is to rate-limit casual direct-POST abuse of the backend, not to stop a determined actor from getting a free Haiku call. A production next step would be Chrome Identity API + short-lived signed tokens per user. For a v4 solo project the shared secret is a deliberate "good enough" trade-off.

## Status

Live on the Chrome Web Store. Backend on Railway. Shipped early March 2026. v4.1.0.
