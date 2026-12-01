# Compliance sheet (JOINT, Dev B drafts in Phase 5)

> Check with a UAE lawyer before connecting real buyer data or WhatsApp messaging to a live client launch.

| Topic | Demo behaviour | Before real launch |
|---|---|---|
| Hosting / data residency | Vercel (Singapore functions) + Render (Singapore) + Supabase (Seoul); sample data only. Row-level security on every table blocks Supabase's public Data API | Confirm UAE residency needs (UAE-region hosting if required) |
| Consent records | `Lead.consent` stores `given`, timestamp and exact text; API rejects leads without consent | Legal review of consent text (en/ar) |
| Opt-out | `STOP` / `إيقاف` (and variants) sets `optedOut`, cancels pending follow-ups; only the confirmation is sent | WhatsApp opt-in policy, template approval |
| WhatsApp-initiated leads | A buyer who messages first gets a lead with consent text "Buyer started the conversation on WhatsApp (inbound message)"; replies only, follow-ups stop on STOP | Confirm this basis for follow-ups with counsel; capture explicit marketing consent before promotional messages |
| Follow-ups | Max 3 reminders, never in quiet hours (22:00-08:00 Dubai), stop on any reply; outside WhatsApp's 24h window only approved templates | Approve `follow_up_1..3` templates (en + ar) in WhatsApp Manager |
| LLM processing | Off by default (`LLM_PROVIDER=mock`). With OpenAI, only the buyer's message text (max 1000 chars) is sent, no name/phone | DPA with the LLM vendor; disclose in the privacy notice |
| Human handoff | `POST /conversations/:id/handoff`, button in widget; agents take over from the dashboard, and their WhatsApp replies are only sent inside the 24h window and never after opt-out | Staffed response SLA |
| Dashboard access | Team password (`DASHBOARD_PASSWORD`) + server-side `STAFF_API_TOKEN` on every lead-data endpoint (required in production) | Per-user accounts, roles and an access log |
| Internal notes | Sales-only notes on a lead (`lead_notes`), never shown to the buyer | Include in data-subject access / deletion requests |
| Sample data | Fictional project, labelled on every screen | n/a |
