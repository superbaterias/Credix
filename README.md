# Credix payment links

Monorepo for a NestJS payment-link API and a React + TypeScript + Tailwind customer checkout. The existing POS creates requests through the authenticated API and reads their provider-confirmed status.

## Current integration boundary

The supplied Credix material documents the encrypted request envelope, SHA-256 password hashing, AES-256-CBC with a random 16-byte IV prefixed to ciphertext, channel `109`, currencies `188`/`840`, and reversal paths. It does not provide the authorization URL, AES key, SHA-256 output encoding, or full payment/refund operation contracts. The adapter therefore refuses to send a charge until the authorization URL, movement type, credentials, key, and confirmed hash encoding are configured. Do not use the test credentials from chat in source files.

## Start locally

1. Copy `.env.example` to the repository root as `.env` and set `DATABASE_URL`, `POS_API_KEY`, and SMTP settings. Add Credix values only after confirming them with Credix.
2. Run `docker compose up -d postgres`.
3. Install each app independently: `cd apps/api; npm install` and `cd ../web; npm install`.
4. From `apps/api`, run `npm run prisma:generate` and `npm run prisma:migrate`.
5. Start the API with `npm run start:dev` from `apps/api`, and the checkout with `npm run dev` from `apps/web` in separate terminals.

Build the containers with app-scoped contexts: `docker build -t credix-api ./apps/api` and `docker build -t credix-web ./apps/web`.

The API listens on `http://localhost:3000`; the checkout is at `http://localhost:5173`.

## POS API

Send `Authorization: Bearer <POS_API_KEY>` to staff endpoints.

- `POST /v1/payment-requests`, with `Idempotency-Key` and `{ externalReference, amountMinor, currency, customerEmail, cashUser }`, creates one pending request, emails its link, and returns its ID, status, and expiry.
- `GET /v1/payment-requests/:id` returns the current request and provider-confirmed status.
- `POST /v1/payment-requests/:id/resend` rotates the public token and retries email delivery without creating a second request.
- `POST /v1/payment-requests/:id/cancel` cancels a request that has not been approved and invalidates its public link.
- `POST /v1/payment-requests/:id/reverse` requests a documented no-card reversal for an approved consumption. Staff status includes the recent attempt and audit history. Payment, refund, and refund-reversal operations beyond consumption remain disabled until Credix supplies their request contracts.

Public endpoints are `GET /v1/public/payment/:token` and `POST /v1/public/payment/:token/charge`. Card data is sent only over TLS to the API and is never stored or logged by this application.

Credix approval codes `00`, `11`, and `85` are the only results that mark a request paid. Codes requiring issuer contact or reconciliation (`01`, `02`, `76`, `91`, `94`, `95`, `96`) are held for review; uncertain transport/provider outcomes also block another attempt until staff verification.

## Production requirements

- Use TLS end to end, a managed secret store, a managed PostgreSQL service, and a durable backup/restore policy.
- Confirm Credix authorization, payment, refund and reversal contracts, merchant movement codes, encryption key encoding, timeout behavior, and certification before enabling production traffic.
- Review PCI DSS scope with Credix/acquirer because this checkout collects card data before forwarding it to the provider.
- Put the API and web app behind an origin/proxy that serves `/v1` and the web app on the approved domains. Set `WEB_BASE_URL` and `CORS_ORIGIN` accordingly.
