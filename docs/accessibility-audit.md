# Accessibility Audit — Railway Ticket Booking System

## Status
- **Audit type:** Accessibility audit (documentation/planned-workflow review)
- **Date:** 2026-12-17
- **Standard target:** WCAG 2.2 AA
- **Code/UI reviewed:** None available in workspace (documentation-only repository)
- **Result:** **Not compliant (not verifiable/implemented)**

## Scope and evidence
Verified workspace contains docs only (`README.md`, `docs/*`, `tests/performance/*` templates). No Next.js frontend, components, styles, forms, or seat-selection UI exist to test.

This audit defines WCAG 2.2 AA targets and identifies accessibility requirements/gaps for the planned workflows: registration/login, train search, seat availability/selection, booking/cancellation, payment status, digital ticket/QR verification, and admin operations.

## WCAG 2.2 AA targets (must meet at implementation)

| Area | WCAG 2.2 AA target | Current status | Gap / required action |
|---|---|---|---|
| Keyboard access | 2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11/12/13 (focus) | Not verifiable | All flows must be fully keyboard operable; visible focus; no traps. |
| Screen reader support | 1.3.1, 4.1.2, 4.1.3 status messages | Not verifiable | Semantic structure, accessible names, live regions for dynamic updates. |
| Semantic HTML/ARIA | 1.3.1, 4.1.2 | Not verifiable | Use native elements first; ARIA only when necessary. |
| Forms/validation | 1.3.1, 1.3.5, 3.3.1, 3.3.2, 3.3.3, 3.3.4 | Not verifiable | Labels, instructions, errors, suggestions, confirm before critical submit. |
| Contrast/focus indicators | 1.4.3, 1.4.11, 2.4.7, 2.4.13 | Not verifiable | Text/controls meet contrast; focus indicator clearly visible. |
| Responsive/reflow/zoom | 1.4.4, 1.4.10, 1.4.12 | Not verifiable | Works at 320px/400% zoom/no horizontal scroll for content flows. |
| Pointer/drag alternatives | 2.5.1, 2.5.7, 2.5.8 target size | Not verifiable | Seat selection must not require drag; targets >=24px (prefer 44px). |
| Timing/session | 2.2.1, 2.2.6 | Not verifiable | Seat holds/timeouts need warnings and extension where possible. |
| Auth/cognitive | 3.3.7, 3.3.8 (AA) | Not verifiable | No cognitive function tests; accessible login/recovery/MFA. |
| Help consistency | 3.2.6 | Not verifiable | Help/support placement consistent across pages. |

## Workflow-specific audit (planned)

### 1. Registration and login
- **Risks:** unlabeled inputs, inaccessible error summaries, password rules unclear, CAPTCHA barriers.
- **Requirements:** explicit `<label>`s, autocomplete attributes, inline + summary errors, password show/hide button with accessible name, no puzzle-only CAPTCHA.

### 2. Train search
- **Risks:** date/station pickers inaccessible by keyboard/screen reader.
- **Requirements:** native inputs or accessible combobox/date picker; announce result count (`aria-live="polite"`); table/list semantics for results.

### 3. Seat availability and seat selection (critical)
- **Risks:** seat map conveyed by color only; mouse-only drag; tiny targets; no state announcement.
- **Requirements:**
  - Represent seats as focusable `<button>` elements (or equivalent) with names like "Seat 12A, Window, Available, Lower berth, ₹1200".
  - Do not rely on color alone; include text/icon/state labels.
  - Support keyboard (Tab/Arrow as appropriate, Enter/Space select).
  - Expose state via `aria-pressed`/`aria-label`/`aria-disabled`.
  - Provide non-map list/table alternative for seat selection.
  - Announce selection changes and price/availability updates via live region.
  - Minimum target size 24x24 CSS px; prefer 44x44.

### 4. Booking and cancellation
- **Risks:** multi-step flow loses focus; destructive actions without confirmation.
- **Requirements:** step indicator with accessible current state, focus management on route/step change, confirmation dialog for cancellation, clear success/failure status messages.

### 5. Payment status
- **Risks:** payment errors only visual; timeout confusion.
- **Requirements:** accessible status alerts, retry guidance, no sensitive data exposed, clear pending/success/failure states.

### 6. Digital ticket and QR verification
- **Risks:** QR-only ticket validation inaccessible.
- **Requirements:** provide ticket number/text alternative alongside QR; verification result announced with text/status; print-friendly ticket view.

### 7. Admin operations
- **Risks:** dense tables/forms without semantics.
- **Requirements:** table headers/scope, sortable column announcements, form validation, bulk-action confirmations, permission errors accessible.

## Responsive layout requirements
- Breakpoints tested at 320px, 375px, 768px, 1024px, 1280px.
- No loss of content/function at 400% zoom or 320px width (except data tables where 2D scrolling is necessary).
- Touch targets >=24px; spacing prevents accidental activation.
- Sticky/fixed UI must not obscure focused content.

## Testing plan (when UI exists)
- Automated: axe-core/Playwright axe, eslint-plugin-jsx-a11y, Lighthouse accessibility.
- Manual keyboard: Tab/Shift+Tab/Enter/Space/Escape/Arrow through all critical flows.
- Screen reader smoke: VoiceOver (macOS/iOS), NVDA (Windows) on booking flow.
- Visual: contrast checks, 200%/400% zoom, reduced-motion, dark/light (if supported).
- Include accessibility checks in CI for critical pages/components.

## Implementation plan (priorities)

| Priority | Item | Why | Acceptance criteria |
|---|---|---|---|
| P0 | Accessible design system foundations | Prevents systemic defects | Semantic components, focus styles, color tokens with AA contrast, form error pattern. |
| P0 | Keyboard + screen reader booking flow | Core user task | Search->select seat->book->confirmation completable by keyboard and SR. |
| P0 | Accessible seat-selection component | Highest domain-specific risk | Buttons/list alternative, state announced, no color-only meaning. |
| P1 | Forms/auth accessibility | Account access and recovery | Labels, autocomplete, errors, no cognitive barrier. |
| P1 | Admin tables/forms accessibility | Operational usability | Proper table semantics, action confirmations, status messages. |
| P1 | CI automated a11y checks | Regression prevention | axe/lint checks gate PRs. |
| P2 | Enhanced UX (skip links, reduced motion, shortcuts docs) | Polish | Skip link, motion preferences, help content. |

## Unresolved decisions (need approval)
1. Which frontend UI stack/component library will be used with Next.js (affects accessible primitives)?
2. Will seat selection be map-first, list-first, or both (both recommended)?
3. What is the seat-hold timeout and extension behavior (WCAG timing implications)?
4. Is CAPTCHA required for auth/booking? If yes, which accessible provider?
5. Which languages/locales launch first beyond English/Bengali (affects content length/RTL planning)?
6. Is ticket QR verification required to work offline/PWA mode? 
7. What level of accessibility compliance evidence is required (internal checklist vs third-party audit)?

*No code modified. Awaiting approval.*