# Demo script (JOINT, finalise in Phase 4)

## 60-second video (Dev A records)

1. Landing → 3D tower orbit (5s)
2. Explorer: filter 2BR sea view → pick a unit → price + availability (15s)
3. Calculator: switch plan 60/40 → post-handover (10s)
4. Chat widget: consent → quick replies → "qualified" → book viewing (20s)
5. Dashboard: lead appears, stage + response time (10s)

## 5-minute live script

Set up two windows side by side: the **website** on the left and the **dashboard**, signed in, on the right. Also have a phone with WhatsApp whose number is verified on the Meta test app.

`pnpm e2e` (`e2e/tests/demo.spec.ts`) rehearses steps 1–4 and 6 automatically. Offline fallback: `pnpm dev` on mock adapters runs every step except the real WhatsApp message (step 5).

**Before you start (T-5 min):** open the API's `/health` to wake Render (the free tier sleeps), sign in to the dashboard, and set **Viewing as** to a salesperson.

1. **The lead arrives (1 min).**
   - Website → _Chat with us_ → name, consent → _Start chat_.
   - Answer with the quick replies: purpose, unit type, budget, timeline.
   - The buyer-profile meter fills and the bot offers _Book a viewing_.
   - Point out that replies are instant, and that the consent text is stored with the lead.
2. **Booked (30 s).** _Book a viewing_ → pick a slot → _Book viewing_. The confirmation appears in the chat.
3. **The founder's view (1 min).**
   - Dashboard overview: the lead is already there, with no reload (live feed).
   - Show the median first-response time and the funnel.
   - Show the lead's stage _Viewing booked_ and its owner (routed by language and unit type).
4. **A salesperson takes over (1 min).**
   - Open the lead: the full conversation and qualification.
   - Type a reply in Arabic → _Send_. The bot goes quiet ("A salesperson is handling this conversation"), and the reply appears in the buyer's chat on the left.
   - The buyer answers; the answer shows up on the dashboard live.
5. **WhatsApp (1 min).**
   - From the phone, message the test number: "Hi, 2 bedroom sea view, budget 2.5M".
   - An instant reply arrives with buttons, and a new _WhatsApp_ lead appears on the dashboard.
   - Reply _STOP_ to show opt-out.
6. **After the visit (30 s).**
   - _Site visits_ → mark the visit _Done_. The lead moves to _Viewed_.
   - Toggle _العربية_: the whole dashboard flips right to left.

## Demo-day checklist (plan §8)

- [ ] Fictional project, "SAMPLE DATA" label on every screen
- [ ] Runs offline on mock adapters (`pnpm dev`; `pnpm e2e` green)
- [ ] Hosted stack awake and green: `pnpm smoke` (docs/deploy.md §6)
- [ ] Consent checkbox + opt-out visible in the widget
- [ ] Human handoff button works
- [ ] Video + live script rehearsed
