# Internationalization (i18n) Strategy — Railway Ticket Booking System

## Status
- **Document type:** i18n/l10n architecture and audit
- **Date:** 2026-12-17
- **Code/UI reviewed:** None available in workspace (documentation-only repository)
- **Implementation status:** Not implemented
- **Approval:** Awaiting approval

## Scope
Define a scalable i18n architecture for the planned Railway Ticket Booking System (Next.js frontend, Express API, MongoDB Atlas, Vercel) with initial support for **English (`en`)** and **Bengali (`bn`)**.

## Current-state audit (verified)
- No frontend/backend source code exists in this workspace.
- No translation files, locale routing, formatting utilities, or language switcher exist.
- User-facing strings cannot be audited for hardcoding because no UI code exists.
- Requirement for future work: **no hardcoded user-facing strings** in UI components.

## 1) Scalable translation architecture

### Recommended approach (Next.js App Router)
- Use **`next-intl`** (or equivalent mature Next.js i18n library) with App Router support.
- Locale routing strategy: prefix routes (`/en/...`, `/bn/...`) with default locale fallback (`en`).
- Message storage: JSON namespaced catalogs per locale, e.g.:
  - `messages/en/common.json`
  - `messages/en/booking.json`
  - `messages/bn/common.json`
  - `messages/bn/booking.json`
- Namespace by domain: `common`, `auth`, `search`, `seat`, `booking`, `payment`, `ticket`, `admin`, `errors`.
- Server components: load messages server-side via i18n request config.
- Client components: pass only required namespaces/messages.

### Key rules
- No hardcoded user-facing strings in components; use translation keys.
- Keys are semantic (`booking.confirmTitle`), not English text.
- Interpolation for dynamic values (`{seat}`, `{count}`, `{date}`) — never string concatenation.
- ICU/plural support for counts (`1 seat`, `2 seats`, Bengali plural rules).
- Keep brand names/product codes untranslated where required (configurable allowlist).

## 2) Locale support

| Locale | Language | Direction | Status |
|---|---|---|---|
| `en` | English | LTR | Initial required |
| `bn` | Bengali (Bangla) | LTR | Initial required |
| future (e.g. `ar`, `ur`) | TBD | RTL (possible) | Future-ready design |

### Language detection/selection
- Priority: URL locale > saved user preference > browser `Accept-Language` > default `en`.
- Provide visible language switcher in header/footer and on mobile nav.
- Persist preference in cookie/profile (only after consent/app design decision).

## 3) Dates, times, numbers, currency

Use `Intl` APIs / library wrappers (no manual formatting):

- **Dates/times:** `Intl.DateTimeFormat(locale, options)`; store timestamps in UTC/ISO in DB/API; render in user's selected locale and relevant timezone.
- **Relative times:** `Intl.RelativeTimeFormat` for "departs in 20 min".
- **Numbers:** `Intl.NumberFormat`.
- **Currency:** `Intl.NumberFormat(locale, { style: 'currency', currency })`.

### Currency policy (decision required)
- Initial recommendation: **single base currency** (e.g., BDT for Bangladesh rail context) with locale-aware formatting.
- Multi-currency pricing/conversion is a separate P2 product decision (see roadmap) due to FX/rounding/reconciliation risk.
- Do not hardcode currency symbols in strings; use currency code config.

## 4) Station names and multilingual content

This is a key domain requirement.

### Data model recommendation
- Store stable station IDs/codes (language-independent).
- Store localized display fields:
  - `name: { en: "Dhaka", bn: "ঢাকা" }` (or translation table keyed by station ID)
  - optional aliases/search keywords per locale.
- Search should support locale-specific names and transliteration aliases (future).
- API returns locale-neutral IDs plus localized fields or locale-resolved labels based on `Accept-Language`/query param.
- Tickets/emails should render station names in the user's selected locale; include code for disambiguation where useful.

### Admin/content workflow
- Admin UI for managing translations of stations/routes/notifications.
- Fallback: if Bengali translation missing, show English with missing-translation log/flag (never blank).

## 5) Avoiding hardcoded user-facing strings

### Enforcement
- ESLint rule/custom lint check to flag JSX string literals (with allowlist for tests/non-UI).
- Code review checklist: no hardcoded labels/placeholders/errors/toasts.
- Translation key coverage test (all locales contain required keys).
- CI fails on missing keys for supported locales (`en`, `bn`).

### Scope of "user-facing"
- UI labels, buttons, headings, placeholders, helper text
- Validation/error/success messages
- Email/SMS/notification templates
- Ticket/receipt text
- Accessibility labels (`aria-label`, alt text) except truly non-user-facing IDs

## 6) RTL support (future-ready)

Even though `en` and `bn` are LTR, design for RTL now:
- Use CSS logical properties (`margin-inline-start`, `padding-inline`, `inset-inline`) instead of left/right.
- Avoid directional icons assumptions; flip where meaningful.
- Set `<html lang={locale} dir={dir}>`.
- Keep layout components direction-aware (breadcrumbs, arrows, progress steps, seat map labels).
- Test with a pseudo-RTL locale (e.g., `ar` test messages) before adding RTL language.

## 7) Backend/API considerations
- Accept locale via `Accept-Language` header or explicit locale field (validated).
- Return machine-readable error codes; UI maps codes to localized messages.
- Localize server-generated messages (emails/SMS/tickets) using same message catalogs/templates.
- Validate locale input against allowlist.
- Keep logs in English/structured codes; do not localize logs.

## 8) Testing strategy
- Unit tests for formatting helpers (date/time/currency/number) for `en` and `bn`.
- Snapshot/visual tests for long Bengali strings (expansion/truncation).
- E2E smoke in both locales for critical flows (search, seat select, booking, ticket).
- Missing-key CI check.
- Pseudo-localization for overflow detection.

## Implementation plan (priorities)

| Priority | Work item | Details | Acceptance criteria |
|---|---|---|---|
| P0 | i18n foundation | next-intl setup, locale routing (`en`,`bn`), message loader, `<html lang/dir>` | App renders in both locales; locale switch works. |
| P0 | Message catalog + no-hardcode rule | Namespaced JSON catalogs, lint/check for hardcoded strings, missing-key CI | No hardcoded UI strings; CI fails on missing keys. |
| P0 | Formatting utilities | Date/time/number/currency helpers using Intl; timezone policy | Dates/currency render correctly for `en` and `bn`. |
| P1 | Domain content localization | Station names multilingual model/API/UI, localized booking/ticket labels | Station names display correctly in selected locale with fallback. |
| P1 | Localized validation/errors/notifications | Error-code mapping, email/SMS templates per locale | User-visible errors/notifications localized; logs remain structured English. |
| P1 | RTL-ready styling | Logical CSS properties, direction-aware components | Pseudo-RTL test passes without layout breakage. |
| P2 | Translation workflow tooling | Extraction, translator handoff, review/QA process | New keys tracked; translation status visible. |
| P2 | Additional locales | Add locale config + catalogs + QA | New locale added without refactor. |

## Unresolved decisions (need approval)
1. Initial market/currency: BDT-only, INR-only, or configurable base currency?
2. Default locale and locale-detection policy (URL-first confirmed?).
3. Source of truth for Bengali station names/transliterations.
4. Should user profile store preferred language (requires auth/data model decision)?
5. Timezone display rule: station/local timezone vs user timezone vs fixed business timezone.
6. Who owns translation copy review (product/content/native speaker)?
7. Will admin panel be multilingual at launch or English-only internally?
8. Are SMS/email providers/templates required at MVP launch?

*No code modified. Awaiting approval.*