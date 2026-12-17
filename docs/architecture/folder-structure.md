# Folder Structure — Railway Ticket Booking System

## Status
- **Version:** 1.0 (proposal)
- **Date:** 2026-12-17
- **Style:** simple modular monolith in a single repo

## 1) Top-level layout

```text
railway-ticket-system/
├── apps/
│   ├── web/                  # Next.js + TypeScript + Tailwind (frontend)
│   └── api/                  # Express.js + TypeScript (serverless API)
├── packages/
│   └── shared/               # Shared types, Zod schemas, constants
├── docs/                     # PRD, architecture, DB, audit, ops docs
├── .github/
│   └── workflows/            # CI (lint/typecheck/test/build)
├── package.json              # workspace root scripts (optional)
├── pnpm-workspace.yaml       # or npm/yarn workspaces (tooling decision)
├── tsconfig.base.json
├── .env.example
└── README.md
```

## 2) `apps/web` (Next.js)

```text
apps/web/
├── src/
│   ├── app/                  # App Router pages/layouts
│   │   ├── (public)/         # login/register/search
│   │   ├── (passenger)/      # bookings, tickets, profile
│   │   ├── (admin)/          # admin dashboard/modules
│   │   ├── (super-admin)/    # admin-user/role/settings/reports
│   │   └── layout.tsx
│   ├── components/           # UI components
│   ├── features/             # feature-level UI hooks/components
│   ├── lib/                  # API client, auth helpers, formatters
│   ├── styles/
│   └── middleware.ts         # route protection UX (non-authoritative)
├── public/
├── tailwind.config.ts
├── next.config.ts
├── package.json
└── tsconfig.json
```

## 3) `apps/api` (Express modular monolith)

```text
apps/api/
├── api/
│   └── [...path].ts          # Vercel serverless entry (exports handler)
├── src/
│   ├── app.ts                # Express app setup (middlewares/routes)
│   ├── server.ts             # local dev only (not used on Vercel)
│   ├── config/
│   │   ├── env.ts            # Zod-validated env
│   │   └── db.ts             # MongoDB/Mongoose connection (cached)
│   ├── middlewares/
│   │   ├── auth.ts
│   │   ├── rbac.ts
│   │   ├── validate.ts
│   │   ├── error-handler.ts
│   │   └── request-id.ts
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── auth.routes.ts
│   │   │   ├── auth.controller.ts
│   │   │   ├── auth.service.ts
│   │   │   ├── auth.schema.ts
│   │   │   └── auth.model.ts
│   │   ├── users/
│   │   ├── stations/
│   │   ├── trains/
│   │   ├── routes/
│   │   ├── schedules/
│   │   ├── search/
│   │   ├── bookings/
│   │   ├── payments/
│   │   └── tickets/
│   ├── lib/
│   │   ├── logger.ts
│   │   ├── errors.ts
│   │   ├── idempotency.ts
│   │   └── async-handler.ts
│   └── utils/
├── vercel.json               # function routing/config (if needed)
├── package.json
└── tsconfig.json
```

### Module pattern (each backend module)
```text
module/
├── *.routes.ts      # Express routes
├── *.controller.ts  # HTTP mapping
├── *.service.ts     # business logic/transactions
├── *.schema.ts      # Zod request/response validation
├── *.model.ts       # Mongoose schema/model (where applicable)
└── *.types.ts       # local types (if needed)
```

## 4) `packages/shared`

```text
packages/shared/
├── src/
│   ├── constants/
│   │   ├── roles.ts          # passenger/admin/super_admin
│   │   └── status.ts         # booking/payment/ticket statuses
│   ├── schemas/              # Zod schemas/DTOs safe for web+api
│   │   ├── auth.ts
│   │   ├── booking.ts
│   │   └── common.ts
│   ├── types/
│   └── index.ts
├── package.json
└── tsconfig.json
```

## 5) Folder rules
- No microservices; API is one modular monolith.
- `apps/web` never accesses MongoDB directly.
- `apps/api` owns all DB access and security enforcement.
- `packages/shared` contains no secrets and no server-only logic.
- Keep module names aligned to business domains.