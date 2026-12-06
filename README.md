# CareerLaunch AI

Upload a resume and paste a job description to get an ATS score, recruiter-style insights, an optimized resume in eight templates, a tailored cover letter, and interview prep. Everything downloads as text-based PDFs that ATS software can read.

CareerLaunch AI is free during early access. Users need an account (Supabase Auth).

## How it fits together

- **Frontend** (`/`): React 19 + Vite. Supabase handles sign-up and log-in in the browser.
- **API server** (`/server`): Express. Reads PDF/DOCX/TXT resumes and calls OpenAI. Every AI endpoint checks the user's Supabase access token and is rate-limited per user.

Resumes and job descriptions are sent to the server and OpenAI to generate results; the API server itself stores nothing. Once an application has an ATS analysis, the browser saves it to the user's account in the Supabase `applications` table (protected by row-level security, so users only see their own rows). Users can reopen or delete saved applications from **My Applications**, which is also a job tracker: each application has a status (Not applied yet, Applied, Interviewing, Offer, Not selected), date applied, job posting link and notes, and users can track jobs they found before analyzing them. The current wizard state is also kept in the browser tab (`sessionStorage`) so a refresh doesn't lose work.

## Run it locally

You need Node.js 20.19 or newer, a Supabase project, and an OpenAI API key.

1. Frontend settings: copy `.env.example` to `.env.local` and fill in your Supabase URL and publishable key.
2. Server settings: copy `server/.env.example` to `server/.env` and fill in `OPENAI_API_KEY`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (same Supabase project).
3. Database: in Supabase, open **SQL Editor → New query** and run each file in `supabase/migrations/` in order (paste, then **Run**): `20261027_create_applications.sql` creates the `applications` table for saved applications, and `20261117_add_job_tracker.sql` adds the job tracker columns (status, date applied, posting link, notes). Both are safe to run again.
4. Install and start both:

```bash
npm install
npm run dev            # http://localhost:5173

cd server
npm install
npm start              # http://localhost:5000
```

## Deploying

- Set `VITE_API_URL` on the frontend host to the server's public URL.
- Set `CLIENT_URL` on the server to the frontend's public URL (comma-separate several). Requests from other sites are blocked.
- In Supabase → Authentication → URL Configuration, set the Site URL to the frontend URL so confirmation emails link to the right place.
- Never commit `.env`, `.env.local` or `server/.env`; they are already in `.gitignore`.

## Payments

Every account gets one free application. After that, users buy a credit pack
or a 30-day pass with Stripe Checkout (one-time payments, no subscription).
An "application" is one job: the ATS analysis, optimized resume, cover letter
and interview prep. Job matches and the tracker are always free.

Payments stay off (everything free) until `ENABLE_PAYMENTS=true`. To turn them on:

1. Run `supabase/migrations/20261205_add_payments.sql` in the Supabase SQL Editor.
2. In Stripe, create three products, each with a one-time price: 3 Applications,
   10 Applications, and 30-Day Pass. Prices are read from Stripe, so change them there.
3. In Stripe, add a webhook endpoint `<server URL>/webhook` for
   `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
4. On the server, set `ENABLE_PAYMENTS=true`, `STRIPE_SECRET_KEY`,
   `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PACK3`, `STRIPE_PRICE_PACK10`,
   `STRIPE_PRICE_PASS30` and `SUPABASE_SECRET_KEY` (server only).

If any of these settings is missing, the server logs which one and keeps payments off.
Refunds are done in the Stripe dashboard; they don't remove credits automatically.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the frontend dev server |
| `npm run build` | Build the frontend into `dist/` |
| `npm run lint` | Lint the frontend and server |
| `cd server && npm start` | Start the API server |
