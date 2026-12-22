# ACES Leads — Private Lead Generation & Pipeline

Dedicated internal lead-generation and pipeline platform for the **ACES Intelligence** (`acesintelligence.xyz`) ecosystem — designed to answer three daily questions:

1. **Which companies should we contact?**
2. **Who owns each opportunity?**
3. **What needs to happen next?**

Built with **Next.js (App Router + TypeScript)**, **Vanilla CSS** matching `acesintelligence.xyz`, **Supabase PostgreSQL + Auth**, and **Google Gemini AI**.

---

## Included Features

### Launch Capabilities
- **Private Access & Roles**: Invite-only accounts + automatic access for `@acesintelligence.xyz` domain emails using **Google Sign-In** or individual **Supabase Auth** accounts (deprecated shared password login via `ACES_TEAM_PASSWORD` is disabled by default in production unless `ACES_ALLOW_SHARED_TEAM_PASSWORD=1`). Enforces `admin`, `manager`, and `member` permissions.
- **Prospect Sourcing & Batch CSV Import**: Add companies manually, drag-and-drop **ACES Master Pipeline CSV** files (`ID, Company, Vertical, Priority, HQ, Recent_Funding, Funding_Date, Key_Contacts_Or_Titles, Website, Annotation_Need, Recommended_Pilot_Offer, Wave`) with automatic semicolon contact splitting, service-fit inference, round-robin owner assignment, Wave-staggered opportunities, and duplicate domain/contact detection, or paste any website/RFP URL into the **AI Web Scraper**.
- **Company & Contact Records**: Unified company profile drawer with priority (`P0`/`P1`/`P2`), funding round, outreach wave, decision-makers, channels (Email, LinkedIn, WhatsApp, Call, Vendor Portal), account owner, and a **Latest Interaction coordination banner** so teammates never double-pitch.
- **Qualification & ACES Service Fit**: Tag prospects for `Annotation & Data Collection`, `Model Evaluation`, `Business Systems`, and `AI Agents`, plus structured Buying Signal, Proposed Pitch / Pilot Offer, and Fit Tier.
- **Opportunity Pipeline**: 7 stages (`New → Qualified → Contacted → In discussion → Proposal or pilot → Won / Lost`), Kanban board + table views, multiple opportunities per company, owner & dated next-action enforcement.
- **Outreach History + Gemini Email Generator**: Shared timeline across Email, LinkedIn, WhatsApp, Call, Vendor Application, and Meetings with reply tracking, agreed outcomes, and **Gemini AI** personalized pitch drafting (auto-syncing all available Gemini models directly from your API key).
- **Daily Follow-Up Queue (`My Work`)**: Overdue actions, due today, missing next steps, new assignments, upcoming follow-ups, and lead snoozing/pausing until a chosen date.
- **Management Dashboard**: Funnel KPIs (prospects added, contacted, replies, meetings, pilots, wins) filterable by date, owner, source, and service line, plus **Pipeline Hygiene Alerts** for missing next steps or stale stages.

### Next-Phase Capabilities (Included)
- **Prospect Discovery Alerts**: Save signal keyword searches, run Gemini discovery scans, and qualify/assign matches from the review queue.
- **Outreach Templates & Conversion Reporting**: Editable pitch library with merge variables (`{{company_name}}`, `{{contact_name}}`, `{{buying_signal}}`, `{{sender_name}}`) plus template & source reply/win reporting.

---

## Setup & Deployment (Vercel + Supabase + Gemini)

### 1. Local Development
```bash
cp .env.example .env.local
npm install
npm run dev
```
Without Supabase credentials configured yet, ACES Leads starts in **Local Preview Storage** mode (`.data/acesleads-db.json` pre-seeded with realistic ACES leads). Set a local-only `ACES_TEAM_PASSWORD` in `.env.local` if testing password login locally, or configure Supabase Auth / Google OAuth.

### 2. Connect Supabase (Production Backend)
1. Create a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in Supabase and run [`supabase/schema.sql`](./supabase/schema.sql) (or if upgrading an existing database, run [`supabase/migrations/002_pipeline_batch_fields.sql`](./supabase/migrations/002_pipeline_batch_fields.sql) and [`supabase/migrations/003_social_scraping_apis.sql`](./supabase/migrations/003_social_scraping_apis.sql)).
3. Copy your project credentials into `.env.local` (or Vercel Environment Variables):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. *(Optional)* Enable **Google Sign-In**:
   - In Supabase Dashboard → **Authentication → Providers → Google**, enable Google OAuth.
   - Add `https://leads.acesintelligence.xyz/auth/callback` (and `http://localhost:3000/auth/callback`) to **Redirect URLs**.

### 3. Configure Gemini AI & Free-First Instagram/Facebook Scraping APIs
All keys can be saved either in **Team & Settings** (Admin) or via Vercel Environment Variables:
- **Gemini API Key (`GEMINI_API_KEY`)**: Auto-syncs all available Gemini models for your key and powers outreach generation, website qualification, AND **free Google Search Grounding** for public Instagram/Facebook pages.
- **Official Meta Graph API (`META_ACCESS_TOKEN` + `META_IG_BUSINESS_ID`) — 100% Free**: Enables official Instagram Business Discovery & Facebook Page lookups.
- **Apify API Token (`APIFY_API_TOKEN`) — Free $5/mo tier**: Runs `apify/instagram-profile-scraper` and `apify/facebook-pages-scraper` to pull bios, public emails, phones, websites, and recent posts.
- **Firecrawl API Key (`FIRECRAWL_API_KEY`) — Free 500 credits**: Fallback for JS-heavy company sites and public pages.
- **Zero-Key Bio / About Paste — Always Free**: Paste public IG/FB Bio or About text directly in the scraper modal for instant email, WhatsApp, and website extraction.

### 4. Deploy to Vercel & Custom Domain
1. Import `J2wa/acesleads` in Vercel.
2. Add the environment variables from `.env.example` (including a strong random `SESSION_SECRET`).
3. Attach your subdomain (e.g. `leads.acesintelligence.xyz`) in Vercel Project → **Domains**.
