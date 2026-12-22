# Design handoff — facade-v1 Board 3 REV 2: colour on the account card
Date: 2026-12-10 · From: Design chat (Fable) · To: the planner
Add-on to `claude/design-facade-account-card-handoff-2026-12-09.md` (A1–A31 stand). Jack asked for colour after seeing the built card: a rainbow gradient on anything that runs AI or research, and a colour per section ("Waiting on them" red, "People" blue).

Boards (same four files, redrawn, uncommitted): `specs/design/facade-v1/account-card/`. Canvas row 32. The legend on `AccountCard.dc.html` carries the colour key.

## Numbered decisions
A32. **AI buttons get a rainbow edge.** A 1 px gradient border, left to right: `#FF8A3D → #E2418A → #B692F6 → #5AA9FF → #3DD68C`. Fill stays the window ground, label stays the text ink. Applies to Draft email and Research on every layout (employer, partner, target, phone) and to Draft email on the person card. "Copy email prompt" does not get it: it runs no AI.
A33. **The orange paid dot stays** inside those buttons and still means "Uses a Claude call" (T3). Edge = AI; dot = costs a call. On this card they are the same two buttons.
A34. **Intel's section line is the same rainbow** (2 px, fading out to the right), because AI wrote what is under it. Fit and Activity keep the plain faded line.
A35. **Each Activity row has a colour:** a 3 px by 16 px square bar before the label, and the count in the same colour when the row has something in it (grey when 0 or "—"). Labels, previews and links keep their inks.
  - Signals `#B692F6` violet
  - People `#5AA9FF` blue
  - Open to-dos `#F2B544` amber
  - Waiting on them `#FF7878` red
  - Notes & touches `#B8D94A` lime
  - Client `#3DD68C` green
  - Files `#A8B2C0` slate
A36. **Make client has a green edge and green label** (the one "good" action in the row). Note, To-do, + Decision maker and More stay neutral.
A37. **Phone:** same bars and counts on the 52 px rows; same rainbow edge on the two AI buttons.

## Where this touches a ruled kit rule (K21)
- K21 says the orange gradient is Scout/AI only. A32 gives AI actions on the account card a rainbow edge instead. Scout's own gradient and verb buttons are not touched. The planner should say whether the rainbow becomes the AI mark everywhere (Today's Scout verbs, Write email) or only here.
- K21 says amber = gap and red = bad. A35 uses amber and red as section identities. The Signals count was amber ("gap") in REV 1; it is violet now. "Not set:" stays amber.
- People blue `#5AA9FF` sits near Jack's member colour `#6F8CF0`. Member colours appear only as round owner dots; section colours only as square bars.

## Not verified
- Contrast was checked by eye on a render, not measured. The bars and counts are not text-critical (labels carry the meaning), but the lime and slate counts on `#12161B` have not been run through axe.
- The States and Layouts boards were regenerated and re-rendered but only the employer and phone boards were looked at after the change.

## Questions
1. Rainbow = the AI mark everywhere, or the account card only?
2. Keep the orange dot inside a rainbow button, or does the edge replace it?
3. Do the section colours follow the sections elsewhere (Today groups, the person card, Pipeline columns)?

## Planner's rulings (Dec 10, 1:20 PM): inbox/2026-12-10-1320-facade-v1-board3-colour-rulings.txt
1 the rainbow is the AI mark everywhere (K23; Scout's own gradient unchanged); 2 keep the dot; 3 accepted except amber and the alert red — Open to-dos and Waiting on them are repicked outside the status and band hues; section colours follow the sections onto the person card and Today's work-panel tabs, not Pipeline columns; contrast 4.5:1 proven by axe before the build.
