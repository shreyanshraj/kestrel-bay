# Kestrel Bay: Monday Ordering Dashboard

A one-screen web app for Dana, VP Purchasing at Kestrel Bay Seafood (a frozen-seafood distributor). Every Monday it answers the two questions from the kickoff call:

1. **What will run out before a new order could arrive?**
2. **What am I stuck with?** (stock that's getting too old to sell, expired, dead, or paying rent at Harbor Cold Storage)

It counts only stock that can really be sold and demand that is really demand, and every number can be clicked to see why.

"Today" is fixed at **Monday, November 16, 2026** (`AS_OF_DATE`). The app never reads the computer's clock for business logic, so the numbers are the same for everyone who opens it.

**Live:** https://kestrel-bay-opal.vercel.app
**Password:** sent over email for review (the browser asks for a username too; any username works)

Notes, orders placed by phone and other inputs saved on the live site are kept in its database, so please don't use it to test anything destructive.

## Running it locally

Needs Node 20 or later and a Postgres database (local Postgres or a free Neon project).

1. `npm install`
2. Create `.env`:
   ```
   DATABASE_URL=postgres://user:pass@localhost:5432/kestrel_bay
   APP_PASSWORD=pick-anything
   AS_OF_DATE=2026-11-16
   ```
3. Put the seven BlueTide exports in `data/` with their original names (`items.csv`, `vendors.csv`, `customers.csv`, `inventory_on_hand.csv`, `sales_lines.csv`, `purchase_orders.csv`, `price_list.csv`). They aren't in git because they hold customer data.
4. `npm run db:migrate` creates the tables from the migrations in `drizzle/` (`npm run db:generate` writes a new one after a schema change).
5. `npm run load` cleans the exports and fills the source tables. It prints what it left out and why, and can be run again at any time: it never touches what Dana has entered.
6. `npm run dev`, then open http://localhost:3000.

`npm test` runs the unit and golden-number tests (in-memory Postgres, no database needed), and `npm run typecheck` checks the types.

**Deploying:** the live site is a Vercel project with a Neon Postgres database (US East). It needs the same three variables, with `DATABASE_URL` pointing at Neon's pooled connection. The data was loaded once by running `npm run db:push` and `npm run load` with `DATABASE_URL` set to Neon's direct connection.

---

## Approach

**1. Get the data right before building screens.** The BlueTide exports are messy on purpose: the same item typed three ways, two nights of stock in one file, cases mixed with pounds, transfers between buildings recorded as sales, purchase-order dates nobody updates. Walt's success test was "it has to be right", so cleaning comes first and every rule is backed by something real in the files. Each rule's effect is counted in a `load_report` table, and the app's "What we left out, and why" panel is generated from it rather than written by hand.

**2. Check the rules against the data before writing code.** Before any code, I ran the spec's own rules over the CSVs in a throwaway script. That surfaced rules that would have shown Dana wrong or contradictory advice:

- open orders counted twice (lobster tails "ran out" Nov 19 instead of about Dec 2);
- "Order today" rows with a suggested quantity of 0;
- seasonal factors that mixed pounds with cases and read last December's shrimp stock-out as zero demand.

The spec was fixed first, and the expected results in it come from that simulation.

**3. Keep the business logic pure and tested.** All of the logic lives in `lib/engine`: plain functions that take plain objects and a date, and return plain objects, with no database access. That makes every rule unit-testable, and lets the tests check fixed "golden" numbers taken from the data (for example, 16/20 shrimp: 480 cases sellable, 201 promised to customers, 279 available for new orders).

**4. Plain language for a non-technical user.** Dana's rule: "If it doesn't make sense within about a minute, I go back to Excel." So the app says "promised to customers", not "committed"; "takes about 12 weeks to arrive", not "lead time 84"; "the least you want to keep", not "safety stock". Every row has a one-sentence summary, and status is always shown in words as well as colour.

## Architecture

| Layer      | Choice                                                  | Why                                                                                                                      |
| ---------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| App        | **Next.js 16** (App Router, TypeScript strict)          | One codebase for the screen and the API; deploys to Vercel.                                                              |
| Database   | **Postgres on Neon**, **Drizzle ORM**                   | Real tables for what Dana tells the app (notes, orders placed by phone, released quality holds) so they survive reloads. |
| Styling    | **Tailwind CSS**                                        | Quick to build the mock's layout; works on a phone.                                                                      |
| Validation | **zod** on every API input: bodies, path params and query strings |                                                                                                                          |
| Tests      | **Vitest**                                              | Engine and cleaning rules are pure functions.                                                                            |
| Data load  | One-time loader `scripts/load.ts` (`tsx` + `csv-parse`) | No pipeline needed: the data is a fixed export. Re-runnable, and never touches Dana's own inputs.                        |

```
app/            screen (server component) and API route handlers
components/     UI
lib/clean/      pure cleaning helpers (pack sizes, dates, item codes)
lib/engine/     pure business logic: demand, projection, status, stuck stock, promise check,
                late shipments, Harbor moves, what changed, forecast accuracy
lib/views/      turns engine output into the plain-language rows the screen shows
lib/db/         Drizzle schema and client
scripts/        one-time loader
data/           raw CSV exports, used exactly as received (not in git: they hold customer data)
drizzle/        SQL migrations generated from lib/db/schema.ts
docs/           kickoff transcript, design mock, build spec (kept locally, not in git)
tests/          unit and golden-number tests
```

The database has two kinds of tables:

- **Source tables**, rewritten on every load: items, vendors, stock lots, sales lines, purchase-order lines, and the load report.
- **User tables**, which the loader never touches: settings, orders placed by phone, expected big orders, notes, snoozes, plans for old stock, follow-ups on late orders, released quality holds, and planned moves from Harbor.

Everything is computed on request because there are about 35 items; at larger scale, weekly demand and projections would be built at load time and stored as a snapshot.

## How the numbers are worked out

### Cleaning the data

- **Item codes**: trimmed and uppercased, so `"shr-1620 "` and `SHR-1620` are one item. Duplicate item rows are merged, keeping the most complete row.
- **Units**: each item keeps its own unit from BlueTide: cases, or pounds for salmon sides and pollock blocks. Only a lot or order line recorded in a different unit from its item is converted into the item's unit, using the case weight parsed from the pack size (`"4x2.5lb"`, `"10#"`, `"5kg"`). Example: lobster tails are sold by the case, but two lots arrived in pounds (220 lb + 160 lb = 38 cases).
- **Stock**: only the latest snapshot in the file (Nov 15) is used.
- **Lots that aren't sellable** are put in their own bucket and not counted: quality hold, damaged, expired, old "ZZ" items, and stock past the six-month line. Stock-count corrections (`ADJ-` lines) are subtracted.
- **Sales** are dated by **ship date**, not order date. Orders from the last week are mostly still open, so dating by order date would make the latest week look slow. Each line gets exactly one tag, checked in this order: open → cancelled → return/credit → free sample → transfer between buildings → one-off order → fresh → **counted**. Only counted lines are treated as demand.
- **Purchase orders**: exact duplicate lines are removed and only open lines count. Vendor dates aren't trusted, so arrival is estimated as order date + the real lead time. Late lines aren't counted as coming until Dana gives them a date.

### Stock and demand

- **Available for new orders** = sellable stock − what customers have already ordered. It is shown to Dana but not used in the projection (below), so open orders are never subtracted twice.
- **Normal weekly sales** = counted demand over the last 8 weeks.
- **Seasonal adjustment** for the holidays (Dec 1–24) and Lent (Ash Wednesday to the day before Easter, worked out from the date of Easter each year: Feb 10 – Mar 27 in 2027), worked out **per item**, in that item's own unit, from last year's sales. Weeks when an item was out of stock are skipped, because they say nothing about demand. (16/20 shrimp: 0.68× with last December's stock-out weeks counted, about 1.6× without them.) There is only one year of history, and the app says so.

### Looking ahead (at least 180 days, day by day)

- **Start**: sellable stock on hand.
- **Demand**: each week takes whichever is larger, the forecast or the orders customers have already booked. Booked orders are part of normal demand, not extra on top of it. **Expected big orders** Dana adds by hand are the exception: they are one-offs, so they are counted on top of the forecast, and suggested amounts include them.
- **Arrivals**: open purchase orders arrive on their estimated date, and orders Dana placed by phone on the date she gave. A phone order stops counting on its own once it has arrived (its date is on or before the export date) or once a new order for that item shows up in BlueTide, so the same stock is never counted twice. This happens each time the exports are loaded.
- **Six-month line**: lots leave on their six-month line date, because customers won't take them after that. The exception is an item that sells old stock first (below): its past-line stock is counted until it expires.
- **Running out**: stock never goes below zero. Forecast sales that can't be filled are lost, but booked orders that can't be filled are tracked as a shortfall, since those customers were promised.
- **Why 180 days**: it covers the longest order cycle. Vietnam takes 12 weeks, plus 8 weeks of cover, plus 2 weeks of safety stock. If Settings make a supplier slower than that, the look-ahead grows to fit, so an order-by date is never missed for lack of days.

### What Dana sees per item

| Status                              | Meaning                                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Short**                           | Runs out before a new order could arrive. Ordering can't fix it; chase the shipment, check the quality hold, tell Marco's team. "I've handled this" never hides it: a phone order only clears Short if its amount lands in time. |
| **Covered only by a late shipment** | Would be Short, except for a late order that has no date from the supplier. Suggestion: call the supplier.                 |
| **Order today / Order soon**        | Stock would drop below the safety level after a new order could arrive; order by today, or within 2 weeks.                 |
| **Sell old stock first**            | Still holding at least 2 weeks of stock that's past the six-month line, and that stock (sold before it expires) lasts until a new order is due. No reorder suggestion while it's being sold off. If it won't last, the item shows Short or Order today as usual. |
| **Covered**                         | Nothing needed.                                                                                                            |

Items with no recent sales never appear on the order list; if they hold stock, they show under "Old or slow-moving stock → Not selling".

**How much to order** = forecast sales from when the order would arrive, through how often Dana orders from that supplier (about 8 weeks for Vietnam and Chile, 5 for Alaska, 3 for Canada and Maine) plus safety stock, minus what will still be on hand, plus any promised orders that couldn't be filled. Rounded up, never negative, and an "Order today" row never shows 0.

**Returns**: each item page shows "N cases returned in the last 12 months, X% of what sold", worked out from customer credits. Items over 3% get a **High returns** flag on their row and item page, with no pop-up alerts. Today only three items cross it, and all three have stopped being sold: 61/70 shrimp (14%), tilapia (11%) and 10–12 oz pangasius (11%). No active item comes close; the highest is cooked lobster meat at 0.6%.

**Old or slow-moving stock**: lots past the six-month line, expired lots and dead items are 100% at risk. For the rest, the app sells the oldest lots first at the forecast rate, and anything still left on its six-month line date is at risk. The dollar figure shown is what Dana paid.

### Extras

Built after the main screen, as tabs and a card alongside it:

- **Late shipments**: open purchase-order lines past the supplier's date, grouped by supplier, the most urgent first (items already sold out on top). Each shows how late it is, the container number and what it means for stock. Dana can mark a line still coming (with or without a new date), cancelled or arrived, and write one follow-up email per supplier covering all of its late lines. Today that's three Bien Xanh orders.
- **Order sheet**: everything to order today or soon, grouped by supplier, with quantities Dana can change. She can copy it as plain text, open it as an email, or mark it as ordered, which counts it as coming (and can be undone). Items with a late shipment say "Don't reorder yet". Vietnam orders remind her to check whether it fills a container.
- **How accurate is this?**: pretends today is Oct 19, forecasts the next four weeks from the eight weeks before, and compares with what actually sold (Oct 19 – Nov 15), item by item and on average, in words ("forecast was 4% high").
- **What changed this week**: stock that arrived, orders placed, and orders that were due but haven't arrived, all in the last 7 days. It is worked out from the data alone, since the date is fixed and there is no earlier Monday to compare with.
- **Move from Harbor**: stock at Harbor Cold Storage that should come back to the main buildings, and by when: now (not enough to fill promised orders), this week (under 2 weeks of cover), before a holiday or Lent rush, or when there's room (part-pallets). It shows pallets freed and the rent saved. Slow stock at Harbor (the Chilean salmon) is listed under "Old or slow-moving stock" to be sold, not moved.

---

## Decisions and assumptions

**Confirmed by Dana**

- **Old stock:** stock past the six-month line (expiry − 6 months) isn't available to sell. An item still holding it shows as "Sell old stock first", with no reorder suggestion. Regular accounts take shorter dates, but you can't count on moving a pile.
- **Quality hold:** stock on quality hold is counted only once Dana marks it released in the app.
- **Late Bien Xanh orders:** they are still coming but have no date, so they're counted only once Dana enters one.
- **Returns:** returned stock doesn't go back on the shelf (it's usually a quality complaint). Returns are kept out of demand and are **not netted off sales**, because the app measures ordering demand, not revenue: the customer did take the stock. Returns are small, 98 of 40,443 cases sold (about 0.2%).
- **Booked orders:** booked customer orders, including the grocery holiday orders, are firm.
- **Units:** each item keeps its own unit (cases, or pounds for salmon sides and pollock blocks), and lots received in pounds are converted by case weight.
- **Data clean-up:** duplicate purchase-order lines are counted once, and item codes typed different ways are merged. Tilapia, 61/70 shrimp and 10–12 oz pangasius have stopped. `ADJ-` lines are count corrections and are subtracted.
- **Lead times:** Vietnam 12 weeks (84 days), Chile 6 weeks (42), Alaska 28 days, Maine 3 weeks (21), Canada 14 days. All can be edited in Settings.
- **Safety stock:** 2 weeks for imports (Vietnam, Chile) and 1 week for everyone else.
- **Harbor rent** is editable in Settings.
- **Moving stock out of Harbor** is decided by the Move from Harbor tab only; it isn't one of the plans for old or slow-moving stock, so the two can't give different advice.
- **The cruise-line order** is a one-off and is excluded from demand (the data confirms it).

**Our calls**

- An item is flagged **High returns** when more than 3% of what sold came back over the sales history (about the last 12 months). The threshold is editable in Settings.
- "Sell old stock first" applies only while past-line stock is at least 2 weeks of that item's demand and actually lasts until a new order is due.
- How often Dana orders from each supplier is taken from her purchase-order history (median days between orders), and is editable.

**Assumptions (not yet confirmed)**

- No minimum order sizes, for example full containers from Vietnam.
- 60 cases per pallet, used for Harbor rent and editable in Settings.

---

## Not building yet, and why

Walt said "Dana first", so these wait:

- **Fresh fish:** bought daily off the day boats; Dana doesn't need help with it.
- **Pricing, margins and quotes:** the price list has overlapping and missing prices and two fuel-surcharge codes, and lot cost isn't landed cost.
- **Route planning** and **email writing for sales.**
- **A Monday text message:** the date is fixed for a single demo, so there's never a "last Monday" to compare with.
- **Multi-user logins** and a data pipeline: a one-time load is enough for this data.

Known limitations:

- Only one year of sales history, so the seasonal adjustments are rough.
- Sales lost while an item is out of stock aren't carried forward.
- Customer credits have no reason code or lot number, so a return can't be traced back to a supplier shipment.

## What I'd do next with more time

In order of importance:

1. **Close the remaining security gaps** found in the final audit:
   - Refuse every request when `APP_PASSWORD` is missing. Today the check lets everything through, so a preview deployment without it would be open.
   - Accept only JSON requests from the app's own origin, so another website can't save notes or orders while Dana is signed in.
   - Add security headers so the app can't be embedded in another site's frame.
   - Return 401 rather than 500 for a garbled login, compare passwords in constant time, host the font locally, and stop sending the unused data checks (which include customer names) to the browser.
2. **Make the tests run anywhere.** The golden-number and API tests skip when the CSV exports are missing, and those aren't in git because they hold customer data. An anonymised sample would let a fresh clone or a CI server run them. Then add CI and a lint step.
3. **Improve the forecast as more history arrives.** With a second year of sales, the seasonal adjustments become much more reliable. I'd also carry forward sales lost while an item was out of stock, so a stock-out doesn't make next year's forecast too low.
4. **Ask Dana to confirm the open assumptions** (see "Decisions and assumptions"), starting with cases per pallet.
5. **Trace returns to supplier shipments** once credits carry a reason code and a lot number.
6. **Make it a weekly tool.** Load the BlueTide exports automatically, use the real date instead of a fixed Monday, and send Dana a short Monday summary of what changed.

## How I used AI tools

I used **Claude Code** (Anthropic's coding agent) throughout, in my editor. I made the decisions and checked the results; Claude Code did most of the reading, writing and testing.

- **Before building:**
  - I wrote the questions for Dana myself, then had Claude Code check them against the exports for anything I'd missed.
  - It helped me turn the kickoff call into a build spec and a plan of seven milestones.
  - I used it to pressure-test choices before committing to them: how the design would hold up with far more customers and suppliers, whether route planning and pricing belonged in this version, and how to defend Postgres on Neon.
- **Building, one milestone at a time:**
  - Claude Code wrote the code and the tests for each milestone.
  - Before starting the next one, I reviewed the result, ran the app and pushed back. Examples: how a purchase-order line in pounds converts for an item sold in cases; where default lead times come from when BlueTide gives none; the returns window (I tried 6 months and kept 12); and wording, such as replacing "free to sell" with "Available for new orders".
- **Keeping the numbers honest:**
  - Every number in the build spec is checked by a golden-number test against the real exports, so a code change can't quietly change the answers Dana relies on.
- **Final review:**
  - I asked Claude Code to audit the whole app for logic, technical, consistency and security gaps. It found 27 issues and confirmed the most serious ones with a small test script.
  - I chose which to fix before submitting: all the logic bugs (for example, an expected big order that didn't change the forecast, and a phone order with no quantity that hid a stock-out), plus the technical and consistency fixes.
  - The remaining security and testing items are listed under "What I'd do next".
