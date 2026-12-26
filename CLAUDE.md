# Birthed: working instructions

Read this before doing anything in this repository. It is the handoff document for a fresh session.

---

## 1. What Birthed is, in five lines

An iOS app about birthdays. The core object is the **calendar day**, not the user. A day page shows who was born on that date, what happened on it, and what rewards are available to people born on it. The user's own day adds a countdown, a checklist of what they must do to qualify for birthday rewards, and on the day itself, a plan. Identity content is free and is the front door. Reward qualification is paid and is the retention engine.

**The one sentence that decides arguments:** Famous Birthdays tells you who was born today, Freebird tells you what is free, Birthed is the only one that knows the day is yours.

---

## 2. Read these, in this order

1. `docs/specs/PRD.md` sections 5, 10, 11 for what the product is and, more importantly, what it refuses to be. Section 4.4 if you want to know why the direction is what it is.
2. `docs/specs/SRS.md` for numbered requirements. Every feature traces to an `FR-nnn`. Cite them in commit messages.
3. `docs/specs/SDS.md` sections 5, 6, 7 before writing a single line of date or qualification code. These three sections contain the entire correctness risk of the product.
4. `docs/research/reward-terms.md` section B if you touch the reward schema. It is 30 real rule categories pulled from real brand terms, and it is why the schema looks the way it does.

Do not re-derive product decisions. They are made. Section 5 below lists them.

---

## 3. The stack

### iOS application

| Piece | Choice | Note |
|---|---|---|
| Language | Swift 6 | Strict concurrency on |
| Interface | SwiftUI | `@Observable`, not `ObservableObject` |
| Minimum target | iOS 17.0 | Buys Observation, SwiftData, current WeatherKit |
| Local storage | SwiftData | Cache only. Never in the Domain layer |
| Backend client | `supabase-swift` via Swift Package Manager | Official Supabase package. Slice 1 reads the REST interface with `URLSession` instead, because it has no accounts and no realtime, so the package would add a dependency and buy nothing. It arrives in slice 2 with the anonymous account, and replaces one file |
| Payments | StoreKit 2 | One annual auto-renewing subscription. No receipt server |
| Weather | WeatherKit | Included with the developer program. Degrees Fahrenheit only |
| Maps | MapKit, `MKLocalSearch` | Nearest branch only. **It does not return store hours**, see section 6 |
| Notifications | `UNUserNotificationCenter`, local only | No push infrastructure in version 1.0 |

### Backend

| Piece | Choice | Note |
|---|---|---|
| Database | Supabase Postgres | Schema in `docs/specs/SDS.md` section 6 |
| Auth | Supabase anonymous sign-in, plus Sign in with Apple later | Silent, no sign-in screen ever |
| Authorization | Row level security | Policies in `docs/specs/SDS.md` section 6.6 |
| Light scheduled jobs | Supabase Edge Functions, Deno and TypeScript | Short tasks only |
| Migrations | Supabase CLI, checked into `supabase/migrations/` | Never edit the database by hand |

### Pipeline worker

| Piece | Choice | Note |
|---|---|---|
| Runtime | Node 22 and TypeScript | |
| Container | Docker | |
| Hosting | Render, as a scheduled Cron Job | Nightly |
| Page fetching | plain request first, Playwright with headless Chromium on failure | |
| Extraction | Anthropic API | Must return verbatim quotations, see section 6 |

**Why there is a separate worker instead of only Edge Functions.** Two of the fourteen brands in our own research, Firehouse Subs and Texas Roadhouse, have terms pages that only exist after JavaScript runs. Reading them needs a headless browser, which needs hundreds of megabytes of Chromium and a long-lived process. Edge Functions cannot host that. Everything else stays in Supabase.

### Deliberately not used

Redis. A message queue. A separate application server. Firebase. CloudKit. Any paid places or business-hours data service. Third party analytics. Advertising software development kits. If you find yourself reaching for one of these, the answer is almost certainly no.

---

## 4. Repository layout

The Xcode project already exists. Create the rest as you go.

```
Birthed.xcodeproj
Birthed/
  App/                  BirthedApp.swift, root TabView
  Domain/               PURE SWIFT. Imports Foundation and nothing else.
    BirthdayCalendar.swift
    QualificationEngine.swift
    DayPlanBuilder.swift
    CycleCalculator.swift
    Models/             plain structs, no @Model, no Codable-to-database
  Data/
    Supabase/           client, generated types, sync coordinator
    Persistence/        SwiftData @Model types, cache policies
    Mapping/            persistence and network types into Domain values
  Features/
    DayPage/  MyDay/  Catalog/  DayPlan/  Settings/
  Resources/            bundled seed content, assets
BirthedTests/
  DomainTests/          the tests that actually matter
supabase/
  migrations/
  functions/
worker/
  Dockerfile
  src/
docs/
  research/
  specs/            PRD.md  SRS.md  SDS.md
notes/              local only, gitignored: session briefs and drafts
CLAUDE.md
```

**The Domain folder is load-bearing.** Nothing in it may import SwiftUI, SwiftData, MapKit, WeatherKit, or a networking library. If a type in Domain needs data, it takes it as a parameter. This is what makes exhaustive testing possible without a simulator.

**Running the domain tests.** `Package.swift` at the repository root points a Swift package target at `Birthed/Domain` and a test target at `BirthedTests/DomainTests`, so the tests run from a terminal with no Xcode target and no package linked into the app:

```
swift test
```

The app compiles the same files through the synchronised folder in the Xcode project. Two build systems, one set of sources, on purpose: the domain carries nearly all of the correctness risk and it needs a feedback loop measured in seconds. If a domain file ever imports a framework, `swift test` is what fails first.

---

## 5. Decided. Do not relitigate

### Direction change, September 5, 2026

**Identity is the product now, not the front door to a rewards business.**
Growth first, revenue later. Three pieces of our own research pointed the same
way and were being ignored: Famous Birthdays' traffic behaves like search
rather than habit, at 2.91 pages and 78 seconds a visit; the proven money in
birthdays is other people's birthdays, where hip holds 270 times the entire
freebie category's ratings; and a subscription aimed at people who organise
their year around free things is the hardest sale available.

What this changes:

- **The 150 brand catalog is cut.** The schema and the qualification engine are
  built and tested and stay in the repository, unused, because they cost
  nothing to keep and re-deriving them would cost weeks. No catalog build-out.
- **No paywall.** Slice 7 is off. Everything is free until there is a reason to
  charge for something.
- **Distribution is the work.** Date pages on birthed.app for search, short
  form video for reach. They compound: video points at pages, pages keep
  working after the video stops, and one script fills both from the same data.
- **Today, Mine, People.** `FR-015` named Today, Mine and Me. Me was a settings
  form, and a tab is a place you go while settings is a thing you do once and
  leave, so it is a cog in the toolbar. People took the slot, because other
  people's birthdays are the only mechanic in this category that produces a
  recurring reason to open the app: yours comes round once a year, somebody
  you know has one most weeks. It also reverses the deferral of friends to
  version 1.5 in `docs/specs/PRD.md` section 12, deliberately.
- **No second button to make the first one work.** A row showing a value with a
  "Change" button under it is two controls doing one control's job. The row is
  the control, text is edited in place and saved as you type, and a screen
  whose every state is valid has nothing to confirm and nothing to cancel.
- **The day page being good is now the entire product.** Whoever appears at the
  top of September 4 is not a tuning detail any more. It is the thing.

The reward specifications in `docs/specs/PRD.md` sections 10.3 to 10.6, `docs/specs/SRS.md` sections
6 and 7, and `docs/specs/SDS.md` sections 6.3 and 7 are accurate and unbuilt. Treat them
as a shelf, not a plan.

- **Name** is Birthed. Domain is birthed.app. Bundle identifier `app.birthed.ios`.
- **Identity content is the front door, rewards are the retention engine.** Not the other way round.
- **No user-to-user contact of any kind** in version 1.0. No messaging, matching, rooms, feeds, following, or wishes. `docs/specs/PRD.md` section 4.4 has the evidence, which is three shipped competitors with two combined ratings.
- **Silent anonymous account** on first launch. No sign-in wall in front of anything, ever.
- **50 or more brands at the Verified tier is the gate to ship.** The catalog grows toward 150 or more after launch, published from the server with no application release, per `FR-138` and `FR-052a`. The three-tier confidence model, Verified, Reported and Unconfirmed, is unchanged. Unconfirmed offers ship, clearly marked, with qualification tracking switched off.
- **Full day plan** with weather and routing is in version 1.0.
- **Identity content from Wikidata**, not Wikipedia article text, for licensing reasons in `docs/specs/SDS.md` section 8.1. **Credit both anyway.**
- **No celebrity photographs** in version 1.0. Names, years and descriptions only.
- **App Store category:** Lifestyle primary. Finance was the primary in the rewards era and is wrong now; the secondary is still set to Finance in App Store Connect and should become Entertainment, which is where this audience browses and where Famous Birthdays sits. Reference is the alternative, less crowded and easier to chart in.
- **The profile is stored in `UserDefaults`, not SwiftData.** It is five scalars, not a cache, and `docs/specs/SDS.md` section 4 reserves SwiftData for the catalog and the day pages. The session token is in the keychain, because it is a bearer credential.
- **`twin_count` is deliberately callable by the anonymous role.** Supabase's security advisor flags every `security definer` function that anonymous clients can execute, and it is right to. This one is intentional: it is the only way `FR-026` can return a count without exposing anybody's row, the privacy floor from `NFR-033` is applied inside it, and its search path is pinned. Do not "fix" the warning by revoking execute, or the twin count stops working.
- **Free tier:** all identity content, the birthday morning notification (`FR-073`), one summary notification 45 days out (`FR-072`), and the day plan during the user's first birthday window only (`FR-141b`). **Paid tier:** qualification tracking, the per offer deadline ladder (`FR-071`), the day plan in every later cycle, and the catalog beyond a curated free 15.

### The number one song, decided September 5, 2026

- **A chart week is the first issue dated on or after the birth date, and no more than six days after it.** Billboard's issue date is not the week it measured: the tracking week ends more than a week before the date printed on the cover, and the convention has changed several times since 1958. There is no rule here that is true in every sense, so the app picks the simple one, shows the issue date next to the song, and lets the reader check it. `ChartWeek.covers` enforces the six days, and it is not decoration: the server is asked for the first chart on or after a date and always answers, so without it a 1943 birthday gets the January 1959 chart presented as fact.
- **1958 is not imported.** The Hot 100 began with the issue dated August 4, 1958, but that year's Wikipedia page redirects to a combined article carrying several different charts, and guessing which table is the Hot 100 could file the Best Sellers number one under the wrong name. A 1958 birthday shows no song. Absent beats wrong.
- **Chart facts are parsed from Wikipedia's rendered HTML, not its wikitext.** Sixty years of year lists were written by hundreds of people using different templates in different decades, and the rendered HTML is what all of those expand to. The reader in `worker/src/html.ts` fills in rowspans, which is not optional: the tables write a song once and span it down its whole run.
- **Which record was number one on a given date is a fact and cannot be owned.** The compiled list is Wikipedia's, under Creative Commons Attribution ShareAlike, and every row carries the page it came from. Birthed is not affiliated with Billboard, Penske Media or Wikipedia.

### Reminders, decided September 5, 2026

- **`FR-072` loses its offers.** It asked for a notification 45 days out "summarizing how many offers need action", and the catalog is cut. The 45 day run up survives as a plain countdown, because six weeks is still about when somebody starts making plans, but it counts nothing.
- **A notification type the `SRS` does not have: other people's birthdays.** Everybody in the People tab gets one on the day and one three days before. This is the retention loop for the product the pivot actually chose, and the research the pivot came from said so: the money in birthdays is other people's birthdays. Three days is chosen to be long enough to order something and have it arrive.
- **The fire time is date components with no time zone.** That is `FR-074` and `FR-075` satisfied by never converting to an instant: components without a zone are resolved by the device at fire time, so eight in the morning survives a flight and a daylight saving change. A test asserts the time zone is absent, because adding one back would look like a fix.
- **The plan is trimmed to 64, soonest first, and the user's own birthday is never trimmed.** iOS keeps 64 pending requests and silently drops the rest. A crowded People tab must not push somebody's own birthday off their own phone.
- **The notification centre is called through its completion handler methods, not its async ones.** `UNNotificationSettings` and `UNNotificationRequest` are not `Sendable`, and this target builds with `MainActor` default isolation, so awaiting them hands a non-`Sendable` object across an actor boundary. Resuming a continuation with only the enum, or only the count, is the fix. Do not "simplify" these back to `await`.
- **The user's own switch is stored separately from the system permission.** Revoking permission in the iOS Settings app must not be silently re-enabled the next time the app opens.

### What the app tells the user about their data, decided September 5, 2026

- **The birthday, the birth year and the region are all sent to the Birthed account.** `AccountService.pushProfile` writes all three into `profiles`. Onboarding used to say the year "is never sent to anyone else", which was false. Copy anywhere in the product may say that nothing shared out of the app carries the year, which `ShareCardView` enforces, and that the device's location is never used or sent, which is true. It may not say or imply that these values stay on the phone.

### The fact finder, decided September 6, 2026

- **Facts about a specific day are found by a model that searches, not by a
  curated list of fact types.** A curated list caps out at whatever the curator
  thought of. Run on demand as a Supabase Edge Function, cached per date, per
  date and year, and per region, with likes deciding the order for everybody
  who shares the exact birthday.
- **The research and the formatting are two separate calls and must stay
  separate.** Asked for facts and for a JSON array in one prompt, the model
  stops searching and answers from memory, with page addresses that look real
  and are not. The first call researches with search on and writes prose, the
  second reshapes those notes with no search and is told to copy addresses
  rather than correct them.
- **The model is `gemini-3.7-flash` because it is the one that searches.**
  Given the identical research prompt, 3.7 ran six targeted searches, 3.6 ran
  one, and 3.8 ran none. Being a generation newer is worth less than reaching
  for the tool. Grounded search is a paid feature on every model; the free
  tier returns 429 for all of them.
- **A run that reports no searches is discarded, not stored.** The list of
  queries Google reports back is the only evidence the tool was used, because
  a model that answered from memory will not say so.
- **A cited page has to answer before its fact is shown.** `verified` is what
  the read policy exposes and an address that does not resolve does not get
  it. The quotation is stored on every row so a stricter check that reads the
  page can be added later without a migration.
- **The historical events stage is cut and the television show stays.** The
  `historical_events` table has been empty since slice 1 and the fact finder
  covers events on the day better, with a source on each. Most watched
  television show by season is built as its own lookup like the number one
  song, because it is keyed to a year and a chart rather than to a day, which
  is the one shape a search for a single date does not reliably return.

### The birthday message, decided September 6, 2026

- **Tapping a birthday notification opens a composer with a message already
  in it, and the app never sends it.** The user edits and sends through
  Messages or the share sheet. No network call, no model at runtime, no
  recipient stored. The privacy page's claim that the people list stays on
  the phone depends on this and it is not negotiable.
- **It is four decisions, not a template with slots.** What to call them,
  which register the note puts them in, whether the age is safe to say, and
  one plain closing line. The note is classified and never quoted. The
  design, the reasons and the hundred messages it was judged on are in
  `docs/birthday-messages.md`, and the hundred are pinned in
  `BirthdayMessageTests`. The acceptance bar is five embarrassing messages in
  a hundred; it scored two, both the same known limit, a two word name whose
  first word is not the given name. If a change makes the count go up, the
  fix is the generator, not more templates.
- **Facts about the date stay out of the message.** They are about the
  calendar, not the person, and they live on the server.
- **A public figure gets a line about them, not to them.** "Beyoncé turns 45
  today." Somebody who has died is stated and wished nothing.
- **The message uses contractions where the app's own copy does not.** It is
  the user's text to a friend, and "hope it is a good one" is a sentence
  nobody types.

### The Today tab, decided September 6, 2026

- **Today is a feed of everything about the date, ranked by the reader's
  age, not a list of names.** Found facts, events from Wikipedia's date
  article, people born, the number one song and film in every year, mixed so
  the kinds take turns, each row carrying the reader's age that year: "You
  were 7." `DayFeed` in the domain decides the order and is tested. The
  specification is `docs/today-in-your-years.md`.
- **No model runs for this tab.** Songs and films are `chart_weeks`, people
  are `notable_people`, and events are Wikipedia's own date articles, imported
  once by the worker into the `historical_events` table that was cut for
  being empty. The shared date facts appear at the year they carry and
  nothing on this tab may start a search.
- **The order is arithmetic.** The wheel opens on the year the reader was
  most likely to remember, by an age band, because likes cannot steer
  anything at this size and the research document says so.

### The order of the found facts, decided September 6, 2026

- **Likes do not count until a fact has five of them.** The first row is set
  large, so it collected the likes, so it stayed first. Below five likes the
  facts are dealt by a seeded shuffle in `FactOrder`, and the seed changes on
  every load and every change of date, never on a poll, so the list is stable
  while it is on screen and different the next time. Pulling down on Mine
  deals again.
- **A date is searched again once a week, when opened, told what it already
  found.** `REFRESH_AFTER_MS` in the Edge Function. It never takes the last
  five hundred searches of the month, and another look that fails leaves the
  date done rather than failed, so it cannot retry itself into the budget.
  A date nobody opens is never searched twice. A date opened weekly costs
  about seventy cents a month.
- **The Today feed is dealt on every load too.** `DayFeed.build` takes a salt;
  the rank never moves, the order inside a rank and kind does. Fresh on every
  pull costs nothing, because the pool under it is a hundred rows a date
  from tables. The model is the top up, not the feed.
- **What could be paid for, later, not now.** "Look again now" on a date
  outside the weekly window, the regional facts, and looks past a monthly
  allowance. All three are things the budget table already meters, so a
  paid tier is a per user allowance in front of a meter that exists. Not
  built, and not before there are users to charge.

### The world when you arrived, decided September 6, 2026

- **"You are 15 years older than Fortnite" comes from a table, not a model.**
  `WorldThen` in the domain holds a handful of dated timelines this audience
  knows by heart (Fortnite seasons, Minecraft versions, iPhones,
  PlayStations, Pokémon generations) and a list of arrivals (ChatGPT,
  Instagram, YouTube and so on), and answers what was current on a birth
  date or how much older the reader is. No network, no cost, never varies.
  It is the sentence the fact finder was asked for and produced six times in
  2,751 facts.
- **Every timeline stops at `knownThrough`.** A birth after that gets no line.
  Extending a timeline means adding rows and moving the date, and the dates
  are checked against the page linked on each timeline, not remembered.
- **The dates in the first version were written from memory** and are to be
  checked against their pages before TestFlight. Absent beats wrong, and a
  wrong version number is the kind of wrong this audience notices first.

### Two verdicts reversed, September 6, 2026

- **The Today tab stays a tab.** `docs/first-five-minutes.md` had it becoming a
  screen reached from a person, and that verdict was made about a screen that
  was ten names. The feed replaced that screen hours later and the verdict was
  never revisited. An outside review of the built screen called it the
  strongest surface in the product. The risk the verdict named, not wanting to
  browse other dates on your own birthday, is already handled by `FR-033`. If
  people open Today and never add a person, it comes back.
- **The suggested public figures stay on the empty People tab.** Half the
  reason for cutting them, that they spend the sixty four notification slots,
  is already solved in `NotificationPlanner`, which puts people you know ahead
  of people you follow whatever the dates. An empty People tab with only an
  instruction on it is where this app dies.
- **The order of work is settled and is not features.** Prove the reminder loop
  on a real device, verify what was written from memory, instrument four
  numbers, finish build order items 1 to 4, then TestFlight. Arrived at twice
  independently. The famous people search waits behind all of it.

### The one permission, decided September 6, 2026

- **Notification permission is asked from a row under the first person on the
  People list, not from the switch in Settings.** The row reads "Remind me the
  morning of and three days before", it is switched on when it appears, and
  the system prompt comes when the user leaves the screen with it still on.
  This rewrites `FR-070`, which put the prompt behind a Settings switch. A
  permission asked from a switch nobody visits is a permission never granted,
  and the reminder is the whole loop. The reasoning is
  `docs/first-five-minutes.md`.
- **Under the first person, never above the list.** A row above the list is a
  banner asking for notifications, which is the one thing the last two minutes
  of that document say must not happen.
- **Turning the row off is an answer.** It is written down and the row does not
  come back; Settings is then the only place reminders live. Nothing is asked
  of iOS in that case, because we have already been told.

### The site's own security policy, decided September 6, 2026

- **`/add` is the one page that may run a script and reach the project, and it
  says so per path.** The site sends `default-src 'none'`, which covers scripts
  and network calls, so from the day `/add` gained a script the browser dropped
  it and drew an empty page, in every browser, with nothing on screen to say
  why. `securityFor` in `web/src/serve.ts` widens the policy for that path
  alone, to `script-src 'unsafe-inline'` and a `connect-src` of the Supabase
  project, and a test in `web/test/serve.test.ts` asserts no other path gets
  either. A header that contradicts the page is invisible from the file on
  disk, which is why the test reads the header rather than the page.

### How Birthed measures, decided September 6, 2026

- **There is no analytics kit in this app and there is not going to be one.**
  The live privacy page says Birthed contains no advertising and no third party
  code that reports on you, on a page that opens by saying it was written from
  what the app does rather than from a template. Dropping in PostHog or
  anything like it would make that false on the day it ships. The handoff note
  planned exactly that and also said the privacy promises must not be quietly
  softened, and nobody had put those two sentences next to each other. If a
  future session reaches for an analytics service, this is the entry that says
  no.
- **The four numbers ride on the profile row the app already writes.** One
  request, no event stream, no device identifier beyond the random account
  token already in the keychain, no session, no screen names, no timestamps.
  `Tally` in the data layer holds the two that must survive a launch and says
  at length what is deliberately not counted.
- **The first of the four was already free.** `birth_year` is on `profiles`, so
  how many people entered a year is a count of rows where it is not null. It
  needed no code and no column.
- **A count is not a list.** `people_added_count` is the length of the People
  list and carries no name, date or note, so the promise that the list stays on
  the phone survives it whole. That is the line this design walks and it is
  worth checking any future number against it.
- **Deliveries are counted from the schedule, not from Notification Centre.**
  Asking iOS what is sitting in Notification Centre undercounts every time
  somebody swipes their notifications away, and the people most likely to do
  that are the people most likely to have acted on one.
- **Messages sent undercounts on purpose and the number must be read knowing
  it.** Only the iOS Messages composer reports back, so a share sheet send and
  a friend texted from their own thread are both invisible. Messages sent for
  every reminder delivered is a floor, not a rate. A low floor is a reason to
  measure better before it is a reason to conclude nothing happened.
- **The privacy page is edited in the same commit as the code, never after.**
  That is the whole discipline here, and it is why the "What Birthed never
  does" bullet now says what is true rather than what used to be.
- **What this cannot do.** Current totals are not events. No funnel, no cohort,
  no retention curve, and no question that nobody thought to ask in advance.
  That is the trade, it is the right one for four numbers, and wanting more
  later is a decision to reopen with the privacy page open beside it.

### The pivot, decided October 14, 2026

Nathan's decision. Birthed stays, the bees stay, the domain stays. The
birthday question comes off the front door and the hive engine points at
one subject: a model, a paper, a company, born on a date, sealed. Every day
the board fills with the day's news from the feeds and from members, members
spend three buzzes on what will still matter in ten years, and at midnight
Pacific the day seals for good. The sealed board is posted the next morning
with the count of people who voted, and the word "agreed" is not used until
the voter floor on the About page is met. The plan is nine slices, each
committed on its own, never pushed by the session; the slices are recorded
here as they land.

- **Slice 0, October 14, 2026: the model is gone.** The two editor calls
  came out of `worker/src/wall/tick.ts`, and the seven Edge Functions that
  called a model (`find-facts`, `rate-facts`, `rate-stories`,
  `find-culture`, `scan-day`, `draft-line`, `hive-find`) came out of the
  repository with `_shared/editor.ts`, `_shared/story-editor.ts`,
  `worker/src/facts-editor.ts`, `worker/src/stories-editor.ts` and
  `worker/src/spend.ts`. `measure-reach` stays: it reads Wikipedia view
  counts and holds no model key. The unbuzzed board orders by priority and
  arrival again, as it did before September 22. Still to do by hand on the
  Supabase dashboard: delete the seven deployed functions and the
  `GEMINI_API_KEY` secret, because a function that is deleted from the
  repository is still deployed. The curation panel's remaining model
  buttons (scan a day, draft a line, find culture) now fail with a 404 and
  come off with the rest of the birthday panel in slice 6. The iOS Mine
  tab's fact finder fails the same way; the app comes down in slice 6.

- **Slice 1, October 14, 2026: one story, one tile, every outlet under it.**
  `foldNews` in `worker/src/wall/news.ts`. A feed item that agrees with a
  news story already on the date (two shared uncommon words, the rule the
  feed has used in public since September 22, copied byte for byte into
  `worker/src/wall/agree.ts` and held to `web/src/agree.ts` by a test) is
  filed as a `wall_sources` row on that story and never as a story of its
  own. Among new items that agree with each other, the shortest headline is
  the row and the rest are its sources. The board, the feed, the live hive,
  the receipt and the sealed record all see one story with every outlet
  under it, and the checker's tier turns reported on its own once two
  owners' pages verify. No allocator change and no schema change. What it
  does not do: merge two rows already written (a row that exists is not
  renamed, and a story somebody buzzed keeps its headline), and it cannot
  tell two different stories about the same company on the same day apart
  when they share two uncommon words. The second is the known risk for a
  day of AI news, where "openai" and "model" are two uncommon words, and the
  answer is the stop list in `agree.ts` grown against real headlines in
  slice 4, with the editor's merge and unmerge in slice 8 as the backstop.
  Not run against the live feeds; the next tick is the test, and the line
  to look for is "folded under a story already filed".

### The hero art, October 18, 2026

- **The brand art lives in two places.** `web/static/hero/` holds the
  web-weight versions (1920 and 1280 wide, WebP and JPEG), served at
  `/hero/<name>` because everything under `web/static` is copied to the
  site root on build. `design/hero/` holds the full size PNGs, the three
  App Store Connect sizes (5244 by 2950, 3840 by 2560, 1920 by 1280), the
  SVG sources and the Python that generates and titles them; its README
  says how to regenerate.
- **Two pictures, one story each.** The cake moment (beeswax candle,
  honey cake, one bee) and the bees on honeycomb (text space on the
  right). Honey palette, amber and deep brown; the wordmark is the only
  pink, per the September 22 rule. Fraunces for the wordmark and tagline
  "Every date has a hive."
- **Where the site uses them: two small pieces, not the pictures.** Nathan
  asked for the art to be subtle, not pasted in. `design/hero/parts.py`
  cuts the bee and the candle out of the same drawing code into
  `web/static/hero/bee.svg` and `candle.svg`. The bee is the mascot
  (`beeSvg` in `mascot.ts` now draws it as a picture) and flies off the end
  of the About headline; the candle waits on the blank board of a date with
  no hive yet. No background picture anywhere. The web-weight JPEG and WebP
  copies came out of `web/static/hero`; the full pictures stay in
  `design/hero`. `og-home.png`, the share picture for the About page and
  every date with no board, is the titled cake at 1200 by 630.
- **Deploys stopped taking six minutes for nothing.** `og-ci.ts` used to
  fingerprint og.ts and everything it imports, and share.ts imports
  render.ts and wall.ts, so every date page change downloaded Chromium and
  shot all 732 share pictures. It now fingerprints og.ts, share.ts, the
  HTML the cards draw for fixed sample dates (`cardSample`), and the
  inlined covers and faces. A change that reaches a card still regenerates;
  one that does not, skips.

### The pivot paused, and the strip, October 18, 2026

Nathan's directive. The October 14 slices that point the hive at
artificial intelligence news are paused after slice 1; the site stays
general. Slices 0 and 1 stand. The next job is to strip the date page to
the game: the board, your buzzes, the crown and the seal countdown. The
song prompt, the archive, the comb, the birthday box and the suggestion box
come off the page and are not baked for search either. Then a first drama
set. `docs/strip-to-the-hive.md` holds the plan, the live numbers it was
judged on and the recommended set.

- **The strip, built October 18, 2026, the same day, on Nathan's go.** The
  date page is the site bar, the date, the hive with its seal countdown, the
  one line of how to play, your buzzes left, the board, the crown, and the
  ways on (Pick between two, the full screen hive, How the hive works,
  Everything you have buzzed). Nothing else is rendered or baked: no
  museum, no song prompt, no comb, no birthday box, no suggestion box, no
  structured data and no script. `renderDayPage(date, wall, pictures)` is
  the whole signature now.
- **Pick between two is the only way off the board.** Unbuzzed, the board
  is the day's news; the worker still files about 390 history and people
  stories a date, and `pickList` draws from all of them. Do not stop the
  history seeder or Pick runs dry on a slow news day.
- **The routes that went:** the song search, pick and undo, the suggestion
  search, pick and undo, `/find` and `/year`. Each now answers a post with
  a 303 to the date it named (`RETIRED_POSTS` in `serve.ts`), and `/year`
  clears the old `by` cookie, which nothing reads any more. `/<date>/comb/`
  redirects to the date. `/cover/<track>.jpg` stays, for the songs on
  sealed hives. `/<date>/yours.png` is always the shared square.
- **The bar is Today, Random and About.** Every date came off, because
  most dates have no hive yet, and `/calendar/` still answers. Random came
  off for the same reason and came back the same day, landing only on a
  sealed hive; see the scoreboard entry below.
- **A date with no board carries noindex** and the site's own share card
  (`og-home.png`); a date with a board is indexed and shares its square.
- **The build reads the walls, the stored pictures and the chart weeks,
  and nothing else.** No people, facts, events, culture rows, lead lines,
  selections or sealed memory. Faces and covers are worked out from the
  tiles' own subjects (`boardPictures` in `build.ts`), and only the ones a
  board draws are copied into the deploy instead of all 176 megabytes of
  `static/faces` and `static/covers`. A person or number one tile placed
  after a deploy draws its colour until the next one.
- **The stylesheet lost about 53 kilobytes of source** for the removed
  modules; a date page with eight tiles is about 72 kilobytes baked.
- **`og.ts` still reads people and facts** for the wide share card the
  full screen hive page names, and still renders 732 pictures. It no
  longer renders the readers' own per birth year pictures. Trimming it to
  squares for hived dates is the next build saving and changes the
  expected set `og-ci.ts` caches against.
- **Not run against the live project.** Tested on fixtures, 378 web tests,
  and looked at in Chromium at 390 and 1280 pixels wide with the live board
  of October 18 copied in. The first Buzz button sits 373 pixels down on a
  phone. A data change still needs a manual deploy after this pushes.

### The scoreboard, October 18, 2026

Nathan's calls, the same day as the strip: make the header a game, cut the
grey text at the bottom, bring the dice back, and say how stories reach the
hive.

- **The date page's header is a scoreboard** (`scoreboard` in
  `web/src/wall.ts`): live or sealed, the seal clock, your buzzes as pips,
  the crown and the title fight, and the goal. A sealed hive shows who won
  the crown and the final count. The date page still runs no script.
- **The seal clock ticks with CSS alone.** `tickStyle` writes three
  registered integers and animations started part way through, so it
  begins where the clock stood when the section was drawn and stops on
  nought. The live section is cached for twenty seconds, so the clock can
  be that far behind and never ahead. It needs `@property`, which every
  current browser has.
- **The title fight is arithmetic on the buzz rows**: the closest
  challenger and one more than the gap, because a tie never moves the
  crown (`titleFight`, the same counts the crown replays).
- **Under the board** the crown's history folds into one line
  (`crownLog`); the full screen hive keeps `crownBlock` and its ids,
  which its script writes into.
- **Random lands only on a sealed hive.** The build writes `sealed.json`,
  every date with a board and when it seals; `/random/` picks among those
  whose seal has passed, and lands on today before any has.
- **The footer is two short lines.** The cookie line and the credit are
  unchanged in substance. The rule in the comment on `FOOT` still holds:
  anything new kept about a reader goes in that line in the same commit.
- **About explains how a story gets on the hive**, and Support answers it
  and the title fight. Nothing on the site says news lands "as it
  breaks" any more: the tick is hourly.

- **A big tile with no picture is a poster**, six modules or more each
  way: a kicker, a warm ground, the kind's mark large and faint, and type
  up to `POSTER_FIT_MAX`. No generated pictures, ever: a made up image on a
  real news story reads as a photograph of what happened.
- **The question is "what mattered today", not "in ten years".** Nathan's
  call: the ten year framing read as solemn. The goal line, Pick between
  two, About, Support, the descriptions and the share cards all changed.
  The iOS app's `HiveCopy` was not touched and still says the old line.

- **The unbuzzed stories weigh three buzzes between them** (`UNBUZZED_WEIGHT`
  and `pieWeights` in `worker/src/wall/allocator.ts`, copied into
  `web/src/hive-allocator.ts`). One buzz used to take most of the board and
  leave the rest at two by two. Now the first buzz makes its tile the
  biggest without erasing the others, and the crowd takes the board as
  buzzes pile up. It changes the September 11 rule that a tile is purely
  its share of the buzzes; the order is untouched, one buzz still beats
  every score.
- **The day's news is ordered by coverage, not arrival**
  (`worker/src/wall/coverage.ts`, read into the scores in `scoresFor`). A
  word in headlines from two or more outlets is a topic, weighed by
  outlets times headlines; a story is scored by its biggest topic, newer
  wins among equals, and one tile a topic. Found the day the riots in
  France ran under seven headlines from three newsrooms and none reached
  the board, because the first eight items after midnight held it all day.
  Needs the worker redeployed; the next hourly tick re-cuts the open
  boards. Named limits: one word can tie two different stories, and a name
  in every story counts as coverage.
- **Surprise me** (`/<date>/surprise/`, `pickSurprise`): a random story from
  the date, preferring one off the board, from the live hive on an open
  date and from the baked receipts otherwise. Every receipt offers another.

### Two outages, October 29, 2026

Nathan's report, the same day: the wall cron failing every hour since
11 AM Pacific, and October 18 and 19 still saying "Open" ten days after
they sealed. Found from the Supabase logs, which say the same thing the
Render log does, and fixed in two commits.

- **The tick died on one read, and the worker had not changed.** Every
  hourly run from 18:01 UTC answered 500 on
  `wall_sources?select=url_key,story:wall_stories!inner(wall_date)&story.wall_date=eq.2026-10-29`,
  which is "canceling statement due to statement timeout" in the Postgres
  log. `EXPLAIN ANALYZE` on the live project: 9.16 seconds against the
  8 second timeout, because the planner walked all 44,591 `wall_sources`
  rows and, for each one, scanned the date's stories through
  `wall_stories_by_date` and threw 644 of 649 away, eight million buffer
  hits. October 29 had the most stories of any date so far, which is what
  tipped a query that had been slowing for weeks over the line with no
  deploy. `news.ts` now reads the sources by the story ids it already has,
  a hundred at a time, through `wall_sources_by_story`, the way
  `hindsight.ts` always did. Do not join `wall_sources` to `wall_stories`
  on the date through the automatic interface; the planner has no index
  that serves it.
- **Nothing on the tick was ever a poison feed item, and the database is
  not read-only.** Buzzes kept landing all afternoon. The database is
  631 megabytes, which is over the 500 megabyte free tier allowance, and
  that is a separate conversation to have before it becomes an outage of
  its own.
- **A sealed date is drawn from `closes_at` at request time.** Until now
  `liveWall` read the project only for the three open dates and served
  every other date exactly as built. The last deploy was October 19 at
  19:07 UTC, while October 18 and 19 were both still open (a date closes
  at midnight Eastern ending the day after), so their pages were baked
  saying "Open" and nothing ever drew them again. `newestPastWallDate` in
  `serve.ts` names a closed date's newest past hive, it is read once an
  hour instead of every twenty seconds because it cannot change, and a
  past date with nothing filed is still the page as built. The baked
  `noindex` and share card on a date that had no board at build time
  stand until the next deploy; this fix changes `web/**`, so the push
  that carries it is that deploy.
- **A full screen hive that was never baked is drawn on request.**
  `build.ts` writes `/<date>/hive/` only for dates with a wall row at build
  time, so October 21 onward had no file and answered 404 while live. The
  server now renders `renderHivePage` from the same read and swaps the live
  section in, and a date with no hive is still a 404.
- **A tap on a sealed date is refused before the database is asked.**
  `/boost` answers "closed" from `openWallDates`; the database's own check
  on `closes_at` still stands behind it.
- **Still build time, named:** `sealed.json`, which Random draws from, is
  written at build and will not know a hive sealed after the deploy until
  the next one.

### How unc are you, December 21, 2026

A game at `/unc/`, one static file, `web/static/unc/index.html`.

- **The game is the front page and the hive is frozen, the same night.** `/`
  answers with the game (`serve.ts`), and `/unc/` still works. The worker
  files nothing new (`FILING` in `worker/src/wall/tick.ts`) and no date opens
  after December 22, 2026 (`LAST_HIVE` in `web/src/wall.ts`); `/today/` stops
  at December 21, the last board with news on it. The tick keeps running
  because it redraws the hives already open until they seal. Sealed days are
  untouched. Bringing the hive back is those two constants and the words on
  About, Support and `promise`.
- **The verdict is due December 28, 2026.** If people send scores back or
  replay without being asked, the game is the product. If twenty people have
  seen it and nobody does, Birthed is shelved. No new features before then.
- **One bee.** Play is the first link in the bar, a strip on every date page
  opens the game (`UNC_DOOR` in `render.ts`), and the game's header has a
  small link to the hive. The game's bee is the site's bee now
  (`/hero/bee.webp`). The bar was Today, Random and About before. The strip is
  the one place on the hive's pages that is purple, because it is the game's
  stage seen through a window.

- **The start screen has one box and one button.** The clock is not optional,
  Jason's call, and endless is offered only after the daily.
- **A second game on trial at `/guess/`: the bee guesses your age.** Jason's
  idea, the same night. Seven taps, a belief over every age from 8 to 80, and
  the question that settles the most asked next. A pass changes nothing and
  costs no tap. Told it is wrong and which way, it asks three more and guesses
  again, once. The result names the answers that gave the reader away. The years on each answer are estimates by hand, not measured.
  Nothing is saved or sent. Linked from nowhere until it is compared with the
  front page.
- **The daily seven is the product; endless is practice.** The same seven
  cards for everyone, one try, new at midnight by the reader's own calendar.
  A card from the reader's own birth year has no answer, so the next one in
  line replaces it. Adding a card to the deck reshuffles every later day.
- **The page cannot send anything.** Its policy has no `connect-src`, so the
  birth year stays in the browser and there is no play count. Adding one
  changes the policy and the privacy page in the same commit.
- **A dare is a score after the `#`** (`#daily=29`, `#endless=42`), which a
  browser never sends to the server.
- **Art is made elsewhere, code here.** The originals are in `design/unc`.

### A day for somebody's birthday, December 25, 2026

Jason's call, on Annie's idea: a blank calendar that shades in as a group chat
answers. `/plan/` makes one, `/plan/<code>/` is the link. `web/src/plan.ts`
and `supabase/migrations/20261225000000_plans.sql`.

- **Built during the freeze above, on Jason's say, so it is linked from
  nowhere** and cannot colour the December 28 verdict on the game.
- **It narrows "no user-to-user contact".** People in one group see a count of
  free days. There is still no message, profile, feed or following.
- **Nobody is shown whose days are whose, the maker included.** `plan_read`
  never returns it. The maker sees the names of who has answered.
- **Shade is out of the people expected, not the people who have answered**,
  so an answer only ever deepens a day.
- **Days only, no hours, three weeks around the date.** The larger idea, a
  When2Meet for clubs, is designed in the separate `shadein` repository.
- **The maker is a browser, not an account.** The `bt` cookie, hashed with the
  plan's code. Clear it and nobody can pick the day.
- **The migration goes in before the push.** A push deploys, and without the
  functions every plan page answers 503.

### Living inside the free tier, December 21, 2026

Supabase stays on the free plan: 500 megabytes of database, 1 gigabyte of
files. It had reached 869 megabytes and 6.3 gigabytes.

- **One snapshot a date.** `saveSnapshot` in `worker/src/wall/check.ts`
  writes the new board and drops the date's older ones. Every reader asks for
  the newest only. What it costs: how a day took shape, hour by hour, is no
  longer kept, which the first wall migration's comment says it is.
- **A preview picture is copied only for a story holding a tile**, after the
  checker has handed the tiles out. Copies for stories without a tile were
  6.0 of the 6.3 gigabytes and no page drew them. A story that wins a tile
  gets its picture on that same tick.
- **Remove files through the storage interface, never with SQL.** Deleting
  the row in `storage.objects` leaves the file behind.

### The sting, October 19, 2026

Nathan's spec: the board's second verb. Built the same day.

- **One sting a day per browser (or app install), across every open hive,**
  separate from the buzzes. Same identity as a buzz (the `bt` token on the
  web, App Attest in the app), the same per address limit, the same thirty
  second Undo. Posted to the same `/boost` and `/unboost` with `k=sting`; no
  new route and no new page.
- **Pick a side.** A caller who buzzed a story cannot sting it, and the
  other way round: `wall_stings_before_insert` and the new
  `wall_boosts_one_side` trigger, plus a word from the server first.
- **The trial is a replay, not a column.** `web/src/trial.ts`, copied byte
  for byte to `worker/src/wall/trial.ts` and held there by
  `worker/test/wall-trial-copy.test.ts`. Three stings since the last trial
  open one, ending at the next top of the hour (or the seal, if sooner).
  More stings than buzzes then (gross buzzes, all day) buries the story;
  a tie or more buzzes survives and is immune for six hours. Rows never
  change, so the graveyard of a sealed hive is the same forever: that is
  how the sealed record includes it without storing it.
- **What the database does not enforce:** immunity and burial. It cannot
  run the replay. The site answers both in words before it asks, and the
  replay ignores a sting cast during immunity and anything cast at a buried
  story, so a direct caller gains nothing.
- **The crown goes to most buzzes, gross.** A buried crown holder loses it
  at the moment of burial to whoever then has the most buzzes, the first to
  reach that count winning a tie (`crownWithBurials`). With no sting on a
  day the crown is exactly what it was.
- **On the page:** a tile on trial goes gray and cracked with "ON TRIAL:
  the hive is deciding", the buzz and sting score and the minutes to the
  verdict. A survivor wears "Survived a trial". The buried leave the board
  for the graveyard strip under it (`graveyard` in `wall.ts`), on the date
  page, the full screen hive and the sealed page. The receipt says where
  the trial stands and carries the sting.
- **Not done, named:** the full screen hive's script runs no trial (no trial
  bar there, no sting button, and its crown replay drops a buried story's
  buzzes entirely); the iOS app has no sting; the sealed share picture
  does not draw the graveyard.
- **To turn on:** apply `20261019000000_the_sting.sql`. Until then every
  sting read fails quietly and the site behaves exactly as before, except
  that the Sting button is drawn and answers that it could not save.

### The three biggest costs, cut October 11, 2026

Nathan's instruction. Three changes, each committed on its own, none pushed
by the session.

- **The tick runs every hour, not every quarter hour.** `render.yaml`,
  `birthed-wall`, `schedule: "0 * * * *"`. The tick ends with two editor
  calls, `rate-facts` and `rate-stories`, and they are the one thing in the
  product that pays a model per run. At about half a cent to a cent a run,
  four ticks an hour was the main variable spend, and nobody reads the board
  four times an hour. About three quarters of the editor spend goes with it.
  What it costs: the day's news reaches the hive within the hour rather than
  within fifteen minutes; a never-passed source gets one retry in its first
  hour rather than four (`RETRY_WINDOW_MS` in `worker/src/wall/recheck.ts`,
  unchanged in value); a story stands on a changed page for at most four
  hours and one hourly tick. The seal reads `closes_at` and is not moved.
  It is the only schedule in the repository that changed: the sealed recap
  workflow has its own cron, and nothing in `supabase/` schedules anything.
- **Every sentence that promised the quarter hour was rewritten.** The one
  the reader sees after a buzz now says "The hive redraws every hour, so a
  bigger tile can take up to an hour to show; your mark is there now", on the
  date page (`web/src/wall.ts`) and in the app (`HiveCopy.counted`); the
  receipt's "Not checked yet" line says within the hour; the panel's score
  button says within the hour; the README and its diagram say every hour. A
  test in `web/test/wall.test.ts` pins the sentence and refuses "quarter
  hour" and "few minutes". Nothing may promise freshness the tick does not
  deliver; if the cadence moves again, that test is where it fails first.
  `docs/the-wall.md` sections 11 and 12 still say fifteen minutes and are
  left as the record of what was decided then.
- **The share pictures are regenerated only when their design changes.**
  `npm run og:ci` used to download Chromium and shoot 732 pictures on every
  deploy, which was the build minutes. `web/src/og-ci.ts` now fingerprints
  the picture's sources (`og.ts`, everything it imports, and the covers and
  faces it inlines) and keeps the pictures and the fingerprint under
  `$XDG_CACHE_HOME`, which Render keeps between builds. A build whose
  fingerprint matches, with every expected picture present, copies them into
  `out/og` and never starts Chromium. Anything else, including an empty or
  cleared cache or `OG_FORCE=1`, generates, and a generation that fails still
  fails the deploy: skipping when unchanged is not tolerating failure, and
  366 broken previews stay impossible. Two things to know: a data change
  (new people, a new hive) no longer refreshes the pictures by itself, set
  `OG_FORCE=1` on a deploy to refresh them; and a skipped build writes no
  readers' own pictures (`personal/`), so the date page falls back to the
  plain square for them, which is the fallback it already had.
- **The tick says what it spent.** Its last line is
  `editor: 2 calls, ~$0.02 (facts 1 run, stories 1 call)`, from the counts
  the two Edge Functions already answer with and the two prices in
  `worker/src/spend.ts`. The prices are the estimates recorded in this file,
  not a metered figure; when Google's price moves, change them there.

### The number the hive is judged on, decided September 11, 2026

- **One number, and it is repeat buzzing: of the boosters who buzz at all, the
  share who buzz again on a different day.** Not visits, not stories submitted,
  not buzzes cast. A person who buzzes once has tried it; a person who comes
  back on a second day has found a reason to, and that reason is the whole
  product. `docs/measuring.md` holds the four queries behind it and a sentence
  each saying what would make the number lie.
- **Two thresholds, and the clock starts when traffic does, not today.** A
  month after real people start arriving: **under one in five and the mechanic
  is wrong**, which is a reason to change what the hive asks of a person rather
  than to push harder on getting them there. **Over one in three and everything
  goes into distribution**, because the thing works and the only problem left
  is that nobody has seen it.
- **Neither threshold means anything before there is traffic.** On September
  11, 2026 the number was two boosters out of four, which is not a rate, is
  almost certainly the two of us, and would read the same by accident. A number
  resting on four rows cannot pass or fail a threshold, and reading it as
  though it could is the failure this entry exists to prevent. Note the date
  the first month of real traffic starts, and count from there.
- **A booster is a browser token or an app install, never a person.** One
  person with both is two. One person who clears cookies is a new one tomorrow.
  The number is a floor for that reason and is never to be quoted as a share of
  people.
- **Where to read it.** `/admin/numbers/`, behind the sign in every curation
  policy already uses, linked from nothing, never cached, and never shown to a
  reader. Nothing was added to the database to make it possible: every figure
  is a count of rows that were already there.

### What takes the board, and how big, decided September 11, 2026

Nathan's decision, the measurements behind it and what it withdraws are in
`docs/the-wall.md` section 18. The short form:

- **A history row's reach is measured on `historical_events.subject_url`,
  never on `source_url`.** The source is the date page and is the same
  number on every line of the date. The subject is the one link the line is
  about, chosen by `worker/src/subject.ts` and refused rather than guessed;
  pinned against three real pages in `worker/test/subject.test.ts`.
- **The spike is the lower of the last two anniversaries, in views over the
  median, never a ratio.** A ratio put a Wikipedia main page feature (840
  views one year, 16,224 the next) above the September 11 attacks. Measured
  before it was changed; the numbers are pinned in `web/test/admin.test.ts`
  and `worker/test/wall-points.test.ts`.
- **The panel's points break the tie among unbacked history on the hive.**
  `worker/src/wall/points.ts` is a copy of the panel's formula and a test
  holds the two copies to the same numbers. One buzz beats every score.
- **The board is a pie and is always full.** A tile's size is its share of
  the date's buzzes, or of the points when nobody has buzzed. A tile can
  shrink, a placed tile can lose its place, and there is no tier ceiling in
  the pie; section 18 says what each of those costs. The growth engine
  stays as `allocateByGrowth` for a date carrying a story stamped false.
- **Migrations `20260911040000_what_a_history_row_is_about` and
  `20260911050000_reach_on_both_anniversaries` were applied by Jason on
  September 11, 2026.** The events have been re-imported and the panel's
  "Measure every date" has run.
- **Event tiles draw their article's lead picture; news tiles draw the
  publisher's preview picture.** `docs/the-wall.md` sections 19 and 20. Event
  pictures are free Commons files, copied at tile width by `npm run pictures`
  into the public `pictures` bucket and recorded in `event_pictures`. News
  pictures are the page's own og:image, copied by the tick and recorded in
  `story_pictures`; the receipt says they belong to the publisher and come
  down on request. The site's image policy names the project's address and
  nothing else; no page asks Wikipedia, Commons or a news site for a picture.
  Migrations `20260911070000_albums_and_films_on_the_hive` and
  `20260911080000_event_pictures` were applied by Jason on September 11, 2026;
  `20260911090000_story_pictures` is written and tested in a rolled back
  transaction, applied when Jason says. A shared reader, stored-pictures.ts,
  keys a tile's picture by its subject or, for the news, by `story:<id>`.

### The hive moves live, decided September 11, 2026

- **The full screen hive of a date taking buzzes is the one live page, and
  the one page on birthed.app that runs a script besides `/add` and
  `/admin`.** `docs/the-wall.md` section 21. It lays the board out in the
  browser with a plain JavaScript copy of the pie,
  `web/src/hive-allocator.ts`, held to `worker/src/wall/allocator.ts` by
  `worker/test/wall-allocator-web.test.ts` on four hundred generated boards,
  subscribes to inserts on `wall_boosts` over Supabase Realtime, and buzzes
  through `POST /boost` asking for a JSON answer. The 366 date pages, the
  birthday flow and every sealed or future hive are byte for byte the
  scriptless pages they were; `liveHiveDates` in `serve.ts` is the one rule
  and both the header and the render read it.
- **The worker's snapshot now carries `board.scores`**, the panel's points
  by story id, so the page cuts the pie from the numbers the tick did. No
  schema change for that.
- **Migration `20260911100000_the_hive_moves_live` adds `wall_boosts` to the
  `supabase_realtime` publication**, tested inside a rolled back transaction
  on the live project on September 11, 2026, applied when Jason says.
- **The privacy page was edited in the same commit**: two pages run a
  script now, and it says what the second one sends and receives.
- **Fraunces is served from this origin** under `web/static/fonts`, Open
  Font License beside it. Named by the live hive alone until September 22,
  2026; by every page since, see the entry below.

### What the first strangers hit, September 11, 2026

Two posts to r/InternetIsBeautiful, one taken down. The room's rules refuse
sites that ask for personal information and accounts that post their own
work weekly, and the top comment on the first post, at thirty points, was
that the site harvests birthdays; the footer that says otherwise was not
read. That room is not where this product's readers are, and the plan in
section 5 already says distribution is short video pointing at date pages.
Stripped of the cynicism the thread left four notes, and three are fixed:

- **A date page carries thirty people, not ten.** A reader who shares May 7
  with Tchaikovsky and Brahms found neither: fourteenth and twenty second
  on the date by English Wikipedia attention, behind two footballers and a
  YouTuber. `PER_PAGE` in `web/src/build.ts`. The list is folded under the
  hive, so a longer one costs nothing on screen. The ranking was left open
  here and was settled on September 22, 2026; see below.
- **The panel tells a reader born before 1959 that there is no song for
  their week**, instead of promising one the chart cannot give. "The most
  popular songs stopped 10 years before I was born." `FIRST_CHART_YEAR` in
  `render.ts` mirrors `build.ts` and a test holds them equal.
- **A reader with a year sees their own row in the song strip**, outlined
  with "The week you were born" in front of it. `songMark` in `serve.ts`,
  the same shape as `yoursMark`. It puts the year in a style rule on the
  reader's own no-store page, which the page already gave away in the age
  and the decade; the test that said the year never reaches the page now
  says it reaches only that rule.
- **The mark is bigger and answers a hover**, so it reads as the way home.
- **Not done, and named:** the front door still opens with "When is your
  birthday?", and a stranger reads that as the harvesting. Letting the
  front door be today's page, with the year asked only after the reader
  already likes it, is the trust fix. That changes the first screen and is
  a decision, not a patch.

### The ranking, decided September 22, 2026

- **A date page is ordered by `notable_people.world_score`, not by
  `notability_score`.** It is `sqrt(monthly_views) * sitelink_count`, a stored
  generated column, migration `20260922000000_the_world_score`, applied to the
  live project the day it was written.
- **Why.** `notability_score` is English Wikipedia attention with bonuses, and
  read as an ordering of a date it produced: Theo James first on December 16
  with **Beethoven eighth and Jane Austen sixth**; a teenage footballer first
  on October 2 with **Gandhi below him**; Kaley Cuoco over Churchill on
  November 30; three footballers over Tagore, who has articles in 245
  languages, on May 7. The reader who called the site American and
  entertainment heavy was reading that ordering.
- **A blend, because both pure orderings were already tried and both failed.**
  `worker/src/notability.ts` records them: sitelinks alone gave a page of
  European footballers, attention alone gave working screen actors and, on
  five dates, a serial killer. The square root is the whole trick. It keeps
  attention in the answer, so Elvis, Elon Musk, John Cena and Michael Jackson
  still lead the dates they led and a reader born on May 7 still finds MrBeast
  near the top, while stopping one viral English month from outweighing four
  hundred years in two hundred languages.
- **`notability_score` is untouched and still does its other job.** It carries
  the adult content and violent notoriety screens, which force it to nought,
  and a nought there is a nought in `world_score`, checked in the expression
  rather than left to the ordering. Nobody those screens caught can reach a
  date page through the new column.
- **Nathan's call, September 22, 2026**, with the argument that organising
  knowledge by date rather than by name is worth doing properly, and that a
  date page which puts Beethoven eighth on his own birthday is not that.

### One look for the website, decided September 22, 2026

Nathan's calls, on `notes/web-redesign-brief.md`. The full screen live hive
was the only page that looked designed, so every page looks like it now.

- **`web/src/theme.ts` is the one place a colour or a typeface lives.** Its
  tokens are custom properties on `:root` and every stylesheet reads them.
  Do not write a hex colour into `render.ts`, `wall.ts`, `pages.ts` or
  `hive-live.ts`; add a token. The share cards in `share.ts` are pictures
  and keep their own.
- **Nothing is pink but the wordmark.** Every other accent is honey, and
  "live, now, today" is ember. `dayHue` answers honey for every month; the
  twelve month hues are gone and can come back only as tints of honey.
- **Fraunces on every heading and headline, on every page**, and
  `font-src 'self'` on every page's policy, with a test that reads the
  header on seven paths. The privacy page says so.
- **The date page's board is the live hive's board.** Dark cells, cream
  Fraunces, honey buttons, the tier as a stripe. A small tile draws the
  start of its headline, reversing the year-alone rule in
  `docs/the-wall.md` section 27 for boards wide enough for words; under 480
  pixels the year still stands in, and a pictured small tile on a phone is
  the picture alone.
- **One bar, `siteBar` in `render.ts`, on every page**: wordmark, the date
  where there is one, then Today, Every date, Random, About, Get the app.
  A test holds every page to the date page's bar.
- **The comb is hexagons.** Offset rows in a grid, one cell shape, the glow
  by buzzes. A kind is ranked by `combRank` (buzzes, then priority, then
  desks, then arrival; no new number) and folds past `COMB_SHOWN` under a
  count. Still no script anywhere but `/add`, `/admin` and the live hive.
- **Screenshots come from the test fixtures**, rendered by
  `notes/web-preview` tooling in the cloud, because neither shell can
  reach birthed.app or the project. A data change still needs a manual
  deploy; a style change under `web/**` deploys on push.

### Two lists of people, decided September 25, 2026

- **A date page shows who was born on it as two lists: "Big right now" and
  "Legends".** Nathan's call. The world score in the entry above put
  Beethoven first on December 16, and by the same arithmetic sank
  Clavicular, the most read person born on December 17 at about 230,000
  English views a month against Pope Francis's 110,000, to 35th, because he
  has nine languages. Each ordering is right about something the other gets
  wrong, so the page keeps both. `bornLists` in `render.ts`, five a side.
- **Legends is drawn first and keeps its place; Big right now is the most
  read people who are not already in it.** The other way round put
  Beethoven under "Big right now" on his own birthday.
- **Big right now is `monthly_views` with `notability_score` above nought**,
  so the adult content and violence screens still hold. Controversial but
  not screened people rank by attention like anybody else: Nathan's call,
  made knowing what Clavicular's article says.
- **`monthly_views` is only as fresh as the last import**, which was
  September 6, 2026 when this was written. "Right now" means last month as
  of that run until the views are refreshed on a schedule. Not built.
- **Next, decided the same day and not built:** hand-picked creators who
  have no Wikipedia article, added by Nathan or Jason and suggested by
  readers for approval, each with the creator's own birthday post as the
  receipt. A reader suggestion is new data from readers, so the privacy page
  changes in the same commit as the form.

### The sealed picture, built September 25, 2026

- **Every sealed hive gets one 1080 by 1080 picture**: the date, the total
  buzzes, the crown and up to four more of the most buzzed stories.
  `web/src/recap.ts` is pure and tested; `web/src/recap-job.ts` renders it
  with Playwright and stores it. Nathan's call. Generation and storage only:
  nothing posts it anywhere.
- **Sealed only, refused otherwise.** `isSealed` reads the same close the
  hive reads, and `sealedRecap` answers null before it. Running the job
  early does nothing, never something wrong.
- **Stored once, never replaced**, at
  `<SUPABASE_URL>/storage/v1/object/public/sealed/<yyyy-mm-dd>.png`. The job
  skips a date already stored and uploads with `x-upsert: false`, because the
  day can never change and neither should its picture.
- **Run by `.github/workflows/sealed-recap.yml`** twenty minutes after
  midnight Eastern in both summer and winter time, plus a noon catch up,
  over every date sealed in the last three days. Needs the repository
  secrets `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, and migration
  `20260925000000_sealed_pictures` for the bucket. Neither was in place when
  this was written.
- **The songs have a slot.** `sealedRecap` takes the song answers as a list
  and the picture draws "Stuck in everyone's head" when it is not empty,
  with two stories under the crown instead of four so the square fits. The
  prompt passes that list in when it ships; nothing else changes.
- **It reads the wall tables only**, never `notable_people` or the view
  counts.

### The song in your head, decided September 25, 2026, built October 3, 2026

`docs/the-wall.md` section 31 is the whole of it. The short form:

- **The lead of today's date page: "What song is in your head today?"**
  Above the hive, which stays where it was. Nathan's call on September 25,
  from a critique of the live hive, which read as a history quiz with six
  buzzes on it. Jason moved it to the front of the queue on October 3, ahead
  of the people import rerun and the daily views job it was waiting behind.
- **An answer is a real song picked from Apple's search, never typed text.**
  The database reads the track from Apple itself (`wall_song_lookup`), so a
  hand made post cannot put its own words on a tile, and a sealed hive keeps
  nothing a person typed. The phrase searched for is never stored.
- **One answer a day per browser, free, and each answer is a free buzz on its
  song**, Jason's call: a `wall_boosts` row with `answer = true`, outside the
  three a day. The crown, the pie, the decade line and the live hive count it
  with no new rule. A song can take most of a quiet day's hive, and Jason
  chose it knowing that.
- **One tile per song however it is spelled**: keyed by Apple's artist number
  and the folded title, so the single, the album version and the clean
  version are one story.
- **The web writes it the way it buzzes**, the token cookie and the per
  address limit in `serve.ts`, recorded as `web_token`. The September 25
  entry said the write would go through `wall-write` and App Attest; that is
  the app's path, and the app does not answer yet.
- **Covers come through `/cover/<track>.jpg` on this site**, fetched from
  Apple's image host by the server, so no reader's browser asks Apple for
  anything.
- **The empty board shows examples marked "Example"**, this date's own past
  number ones, gone at the first real answer, and **a chart strip labelled as
  Apple Music's United States chart**, never sealed.
- **A curator can hide a song before the seal**, `wall_hide_song` and
  `wall_stories.hidden_at`; the read policy refuses a hidden story to every
  reader and the worker skips it.
- **Today's date page runs one script, named by its hash**, for search as you
  type. Everything works without it. The privacy page changed in the same
  commit.
- **Turning it on:** apply `20261003000000_the_song_in_your_head.sql`, then
  push. The anniversary migration of September 11 and the refill migration of
  September 23, both still unapplied, now go after it, and each says so in its
  header and fails if applied first.
- **Recently dead people stay in "Big right now", labelled.** The row
  already says "died 2025". Nathan's call: it is true that people are
  looking them up.

### One game, and the museum under it, decided October 5, 2026

`docs/the-wall.md` section 32 is the whole of it. The short form:

- **The date page is one game, and the record of the date is under it.**
  Jason's brief: five things at the same volume read as bloated, and the hive
  is the product. First: the song in your head, the hive with what is left to
  spend and when it seals, the board, the crown, "What else mattered today?",
  and Pick between two. On a phone the first screen is the game and nothing
  else.
- **The museum is everything with a birthday on the date, folded:** history,
  Born on (Big right now and Legends, then everybody else), Number ones by
  year, and the comb. All of it is baked into the page outside the swapped
  section, so the search inventory is whole. Closed details, never hidden.
- **A museum row buzzes the same.** Its button names the row by a key shared
  with the worker's story ("person:Q937"), baked switched off, and switched
  on by a style block in the live section (`museumMarks`). `/boost` finds the
  story by the key; a row not filed yet spends nothing and says so.
- **Cut:** "Today's feed"; the comb card, now six cells and "Open the comb";
  the decade teams on the date page (the full screen hive keeps them); and
  the typed field, replaced by the suggestion box.
- **Nothing twice.** History, people and number ones are the museum's alone
  (`MUSEUM_KINDS`); songs are the song board's; suggestions are their list's.
  The board shows whatever is winning. A buzz lands where its story is drawn
  (`keptAt`).
- **The board is today, plus anything buzzed**, Jason's call: unbuzzed, only
  the day's news takes a tile, and history waits in the museum until somebody
  buzzes it. Changed in the worker and its web copy together, so the app and
  the full screen hive match. Nothing sealed is re-cut.
- **Suggestions, without the app.** Search Wikipedia, pick a real article,
  never typed text; the database reads the article itself
  (`wall_topic_lookup`). One per browser per day. A free buzz, Jason's call.
  The guard is a website buzz's, the cookie and the per address ceiling it
  shares with `/boost`, Jason's call: on the web the buzz has no phone check.
  If it is already a tile, the page and the database both point at the tile:
  buzz it instead. It lands at once in "Suggested today" and in the sealed
  picture. The database caps new suggestions for the whole site at twenty a
  minute and three hundred a day, because the function is the anonymous
  role's to call and a fresh token passes every per browser rule. The
  privacy page changed in the same commit.
- **Turning it on:** apply `20261005000000_suggestions_on_the_page.sql`, then
  push, then redeploy the worker. The anniversary and refill migrations go
  after it. Not run on the live project when this was written, so the
  database has not yet asked the real Wikipedia.
- **The song migration, `20261003000000_the_song_in_your_head.sql`, was
  applied on October 4, 2026**, and the song prompt is live.

### The editor on the hive, decided September 22, 2026

Nathan's call, the night of the Hacker News post. The unbuzzed board was
ordered by a priority of 0 to 3 stamped by rules, which put a film market
trade item and the Emancipation Proclamation as equals.

- **Every story on an open date gets the editor's one to ten**, the same
  question the facts editor asks: would somebody born on this day stop
  scrolling and tell a friend. `wall_stories.interest`, written by the
  `rate-stories` Edge Function (`_shared/story-editor.ts`), one call a date
  with search off, about a cent. A death, an attack or a crash is capped at
  six in the prompt, and the violent notoriety screen still runs in front.
- **One buzz beats every score.** The allocator weights by support wherever
  anybody has buzzed; the score decides only among stories nobody has. It
  never touches a sealed board. The worker's `scoresFor` reads it as
  `story:<id>` at ten times the score, on the panel's own scale, and the
  panel's points for a subject stand in until a story is scored. On the web
  `combRank` sorts by support, then interest, then priority.
- **Two ways to run it**: the hourly tick calls it after the facts
  editor (`worker/src/stories-editor.ts`), and the curation panel has a
  "Score the open hives" button for not waiting.
- **Not fake buzzes.** Asked for and refused the same night: a sealed board
  is what people chose, the seed path is labelled, the code is public, and
  Hacker News opens receipts. Ordering is honest curation; votes are not.
- **To turn on**: apply migration `20260923000000_the_editor_on_the_hive`,
  deploy `rate-stories` with JWT verification off (like `rate-facts`), then
  redeploy the worker. Neither had been done when this was written.

### The tick read whatever it was sent, found September 22, 2026

- **The worker cron died on every run for an hour** with `FATAL ERROR: Reached
  heap limit Allocation failed`, exit 139, after `wall scores 2026-09-22`. The
  log shows it giving up at 252 of 258 megabytes.
- **`fetchPage` called `response.text()` with no cap.** On the same day the
  picture job was printing `too big: 64440402 bytes` for a nasa.gov page. That
  is a 64 megabyte download becoming a JavaScript string of up to twice that,
  inside a heap that stops at 256.
- **`story-pictures.ts` measured after it allocated.** It read the whole body
  into an `ArrayBuffer` and then checked `byteLength > MAX_BYTES` and threw.
  The message said "too big" only once the bytes were already in memory, which
  is why that line is evidence rather than reassurance.
- **Both read in chunks now and stop at the cap**, and both check a declared
  `content-length` first so an oversized page is never fetched at all. A page
  past the cap comes back unreadable with its size in the detail, never
  truncated, because a quotation matched against the first eight megabytes of
  a page is a check asserting something it cannot know.
- **The heap was also smaller than the container.** Node sizes its own heap
  from the memory it can see and settled on 256 megabytes inside 512, so half
  the container sat unused while the process died. `NODE_OPTIONS` sets
  `--max-old-space-size=400` on the cron in `render.yaml`.
- **Which of the three was decisive is not known.** The caps are right on
  their own and the heap flag is right on its own. The tick loads sixteen open
  days and eleven thousand stories, and that number grows daily, so the
  ceiling was going to be met with or without the 64 megabyte page.
- **Not run.** Nothing here has executed against the live feeds. The next
  scheduled tick after the worker redeploys is the test, and the thing to look
  for in its log is a `too big to read` line where the crash used to be.

### The editorial pass, September 22, 2026

`docs/editorial-pass.md` holds the plan and what is left. The short form:

- **The violence screen reaches the hive.** `planHistory` drops anyone
  `isViolentNotoriety` catches. The score alone forced them to nought, and
  the hive reads every person on a date with no floor, so they were still
  filed with a Buzz button.
- **A feed row is silent about the claimed tier** and names every tier
  above it. The receipt still names all three.
- **A reader with a year gets their own order and their own ages**, all in
  the per reader style block: the song strip starts at their week and each
  card says "You were 16.", and a feed row that opens with a year says "You
  were 11" above it. The baked page and every other reader are unchanged.
- **Known limit:** the cookie holds a year and not a birthday, so on a date
  that is not the reader's an age can be one year high. Fixing it changes
  what the privacy page says is stored.
- **Short headlines are next, and the rule comes before the code:** shorten,
  never add, checked by names and numbers, thrown out when the source
  changes. Never written over `headline`.

### History before 1600 does not exist, found September 22, 2026

- **`WIKIDATA_YEAR_FROM` defaulted to 1600**, so the earliest person in
  `notable_people` was born in 1600 and 21,971 of the 25,741 rows are people
  born after 1900. Four centuries, 1600 to 1800, hold 946 people between them.
  No Shakespeare, no Leonardo, no Galileo, nobody at all before 1600.
- **The floor is 1400 now.** Day-precision birth records thin out fast before
  then, so 1400 is about as far back as the query can usefully reach.
  `WIKIDATA_YEAR_FROM` still overrides it.
- **Checked against the query service on September 22, 2026**, because the
  floor is worth nothing if the people behind it fail another filter. Leonardo
  da Vinci (1452-04-24), Galileo (1564-02-25), Copernicus (1473-02-28) and
  Michelangelo (1475-03-15) all carry day precision and pass every filter the
  importer has. They arrive on the next run.
- **Shakespeare never will, and that is correct.** Wikidata records his birth
  at precision 10, which is the month and not the day, because his birth date
  is genuinely unknown: what survives is a baptism record. `FILTER(?precision
  >= 11)` refuses him and should. An earlier note in this session said the
  floor would bring him; it does not, and no floor ever will. If he is ever
  wanted on April 23 it has to be as a written fact rather than as a row in
  `notable_people`, because the row would be asserting a date nobody knows.
- **Untested: whether the longer query still answers.** The `VALUES` list goes
  from 416 literals to 616, and `docs/specs/SDS.md` section 17 has always named the query
  service's sixty second limit as the one unknown that could change the
  approach. The first run of `import:all` is the test, and it is 366 queries
  against a volunteer-funded service.
- **Not run.** Changing the floor changes nothing until the importer runs
  again for a date, and the query has not been executed against Wikidata from
  here because neither shell in this session can reach it. The first run is
  the test.
- **The other four had a second cause, and it is found.** Einstein, Darwin,
  Mozart and Marie Curie are inside the old window and were missing anyway.
  All three of the first were put to the query service on September 22, 2026
  and every one of them passes every filter the importer's query has: the
  exact date literal, day precision, human, an English article, 321, 279 and
  274 sitelinks. The query was never the problem.
- **`toRows` was.** It sorted by `notability_score` and cut the date at
  `maxPerDay`, so attention decided who *existed* and not only who came
  first. Einstein is dead, born before the modern cut, not a creator and not
  on social media, so he collects no bonus at all while the people who beat
  him collect up to 3.15. March 14 held exactly fifty people, `maxPerDay` was
  exactly fifty, and none of them was Einstein.
- **The cut is ordered by `worldScore` now**, the same arithmetic as the
  database column, in `worker/src/notability.ts` so the two cannot drift. A
  test pins the shape: one dead scientist with 321 languages against fifty
  living entertainers with every multiplier, cut at fifty.
- **`IMPORT_MAX_PER_DAY` is 120, not 50.** Fifty was the whole of a date. The
  mural draws forty tiles on its own and the date page carries thirty people
  under it, and a site that means to be the record of a date cannot hold
  fifty of them.
- **None of this is true of the live table until the importer runs again.**
  The change is to what a run keeps, so every date has to be re-imported for
  Einstein to appear.

### The editor, decided September 22, 2026

- **A model decides which found facts are shown, by how interesting they
  are, and a person's decision in the panel still beats it.** Nathan's call,
  after the first test of the Mine deal led with a minor league baseball
  score and then "six days older than Battlefield 1942": true, cited, and
  nothing anybody would say out loud. "Automatically, we need a process."
- **One question, one to ten:** would somebody born on this day stop
  scrolling and tell a friend. Published at 7 and above (`PUBLISH_AT` in
  `supabase/functions/_shared/editor.ts`), only when the cited page answered.
  Scores and the reason live on the row (`interest`, `interest_note`), so the
  bar can move without asking the model again.
- **Search off, one call a run, about half a cent.** find-facts scores its
  own run inline; `rate-facts` sweeps anything unscored, twenty runs a
  tick from the wall tick, and costs nothing once the backlog is gone.
- **It learns from people, not from edits here.** Every call carries recent
  panel rejections and the most liked facts as examples.
- **"Every fact lands off the page and waits" was never live.** The
  repository's find-facts held new facts for a person, but the deployed
  version (22) still published on the citation check alone, so all 2,471
  published facts reached readers without a person or a taste check. The
  repository version went live on September 22 together with the editor,
  which is now the gate. The panel still overrides it.
- **On the phone, `FactOrder` deals likes first, then the nines and tens, then
  the sevens and eights.**

### What a public figure is for, decided September 6, 2026

- **Somebody you follow gets no notification of any kind.** A notification is a
  promise that something is worth doing when it arrives, and there is nothing
  to do about a celebrity's birthday. The feature table cut following in the
  first place for spending the sixty four slots on people who will never text
  back, and the reversal on the same day that kept public figures argued only
  that an empty People tab with nothing on it but an instruction is where this
  app dies. That is an argument for their being on the tab. It was never an
  argument for their waking anybody's phone. `SettingsView` already gave them
  no three day warning, which was the same instinct half applied. This
  supersedes that half measure.
- **The filter is in `NotificationService.reachable`, not in the planner and
  not at the call sites.** Four places call `reschedule`, and a filter every
  caller has to remember is a filter one caller will forget.
  `NotificationPlanner` still ranks people you know above people you follow,
  and its tests still pass, because it is fed directly and knows nothing about
  this.
- **Tapping a public figure gives a card, not a composer.** A composer is a
  thing you edit and send to somebody, and a public figure has no somebody:
  `SaySomethingView` already turned Messages off for them, which left a large
  empty text box, one flat sentence, and nowhere to send it. That is why it
  read as thin.
- **The line on that card puts the reader in it.** Not "Idris Elba turns 54
  today", which anybody can look up in four seconds and nobody posts, but
  "Idris Elba was 30 when I was born", which is the same two birth years
  arranged so the sentence is about the reader. It is the move the whole
  product is built on, applied to a person instead of to a video game, and it
  needs no new data, no network and no model. `FigureCard` in the People
  feature.
- **The month and day are part of that arithmetic and are not decoration.**
  Somebody born in December 1972 had not had their birthday yet when a reader
  arrived in February 2002, so they were 29 that day and not 30. Absent beats
  wrong, and so does one year out.
- **The rehearsal harness in Settings offers friends only.** It has already
  made the mistake of offering a reminder the app correctly refuses to send,
  and answering "nothing in the plan matches that" is the harness being wrong
  and the app being right, which is the wrong way round for a test to fail.

### The Mine panel, decided September 6, 2026

- **The stage is a panel, not a page, and the candle stands on its bottom
  edge.** `CandleMark` works on the app icon and on the share card and failed
  on this screen, and the difference was never the drawing: the first two are a
  bounded warm field with the candle as the subject, and this screen was an
  unbounded cream page with the candle loose on it. The fix was to reproduce
  the condition the object already succeeds in rather than to invent a plate, a
  holder or a table edge, none of which exist anywhere else in the app's
  vocabulary. `candleDrop` is back above zero because there is a real edge to
  run off again.
- **`StagePalette.wax` is the same in light and dark, and only the page around
  the panel follows the appearance.** The complaint that started this was about
  light mode, and the reason light mode was flat is physical rather than a
  matter of taste: cream is already close to white, so a glow laid on it has
  nowhere to go and reads as a stain, which is what the bloom behind the flame
  looked like. Wax is dark enough for warm light to fall across, so the glow is
  ember here rather than accent. It also means there is one set of colours
  inside the panel to keep right instead of two.
- **`StagePalette.forScheme` was not touched.** Seven files read it, including
  the Today tab and both share cards, and changing it would have redesigned
  screens nobody asked about.
- **One pink kicker above the fold, and it belongs to the song.** There were
  six on one screen, which is a texture rather than a kicker. The song keeps
  the one because it is the only thing up there whose label is itself the fact:
  nobody says "my day" out loud and people do say "the number one song the week
  I was born". A panel is a boundary and a boundary is a label, so nothing else
  needs a line of capitals to say what it is.
- **One number wins by a factor of five rather than by argument.** Eighty four
  points against fifteen. The day count takes the slot on ordinary days and the
  age takes it on the birthday, because "31 today" is the event and a day count
  is not, which is a deliberate small disagreement with the feature table. With
  no birth year the countdown stands in, so the slot is never empty.
- **The fixed 540 point minimum height is gone, and that is what the dead band
  was.** It was a height chosen when the album and the film were on this screen
  and it was still holding the stack open after they came off. The floor comes
  from the bottom band, which is as tall as the candle because it is the band
  the candle stands in. That space has an object in it, which is the difference
  between it and the hole it replaces.
- **The older than sentence is the control.** Tapping it swaps in the next line
  and the choice is stored by subject, not by position or by sentence, so it
  survives the sentence changing from fifteen years to sixteen on the reader's
  next birthday. It is the sentence itself and not a button beside it, per the
  rule about a second control doing the first control's job. The cycle glyph is
  set inline after the last word, inside the same tap target.
- **Every card exported from Mine is the panel's palette now.** The screen and
  the export are meant to be the same picture, so a reader in light mode must
  not share a cream card of a wax screen.
- **The shadow is cast by a plain shape behind the panel, not by the panel.**
  The panel contains a flame that redraws every frame, and a shadow on it would
  put that animation through an offscreen pass sixty times a second for a soft
  edge that never changes.

### The wall leads the date page, decided September 10, 2026

- **A date page opens with its name and the wall.** The wall is the main
  mechanic on birthed.app now. The three "also on this date" cards follow it,
  then the remembrance question as its own section, and then what happened,
  what came out, the number one song and who shares the date, folded into one
  details element under a line that counts what is inside. Nothing was
  deleted: the imported history is the search plan (a page with fewer than
  eight people is already kept out of the index) and it is the wall's own
  context, what did matter about the date under what will. A crawler reads
  the folded text; a reader sees the wall and one line.
- **Reading and voting are two controls on a tile.** The headline opens the
  receipt, because that is what a headline does everywhere else, and a small
  Buzz button spends the unit. The first version made the headline the vote
  and nobody could find the receipt.
- **The unit is a buzz, on every date.** The mascot is a bee, so the button
  says Buzz, the count says buzzes, the mark says You buzzed this. `Voice` in
  `web/src/wall.ts` is the one place the word lives, mirrored by `HiveVoice`
  in `Birthed/Domain/Hive.swift`. A solemn second voice (Back this, tap) and
  a `PLAIN_DATES` list still exist in both, but the list is empty since
  September 11, 2026, decided by Jason: one product speaks one voice, and a
  hive that says Buzz on one date and Back this on the next reads as two apps.
  Refilling the list is the only change needed to bring the solemn voice back.
- **No honey, no karma.** A reward for backing stories that last was raised
  and refused, because `docs/the-wall.md` sections 6 and 8 refuse any score
  and the outcomes that would feed one are a year away. If it is ever built
  it is a private mark on the sealed page, never a number.
- **Open, and not a layout question:** the page runs two games with two
  clocks, remembrance answers sealed for a year and buzzes sealed for good.
  The honest long term shape may be one mechanic with two faces. That changes
  the year two measurement and belongs to Nathan and Jason. Settled the same
  night, below.

### One feed, one verb, and the hive, decided September 10, 2026

- **Everything with a birthday on a date is a pixel.** What happened on it,
  who was born on it, what came out on it and the day's news are all wall
  stories in one pool, they take the same three buzzes a day, and any of them
  can take the board. `worker/src/wall/history.ts` files the imported rows as
  stories when a date opens, with the row's own link and the row's own
  sentence, and marks the source `imported` so the checker leaves it alone
  and the receipt says what was read. `docs/the-wall.md` section 13.
- **The three answer remembrance game is off the page.** No separate budget,
  no "I remember it", no birth year question, no "What people remember".
  Nothing of it is dropped from the database and `/remember` still answers;
  no page sends it anything. One feed, one button, one word.
- **The board is the hive.** On the page, in the copy and in the path
  (`/<date>/hive/`). "Square" was the allocator's word and it leaked.
- **The date's biggest history goes on first.** `wall_stories.priority`: 3 for
  a row Wikipedia's editors picked or somebody wrote a lead line for, 2 for
  the three most looked up people, 1 for other history, 0 for the news feeds.
  The allocator and the feed order use it only among stories with equal
  support. One buzz beats any priority.
- **The whole feed is on the page, no fold.** Most buzzed first, then
  priority, then arrival, the way a reddit reads its feed. The number one
  songs are the one thing still behind a line, because a song is keyed to a
  year and a chart rather than a day and is not a pixel yet.
- **Before the worker has filed a date, the baked history stands in.** Plain
  rows without buttons under the promise on a date with no hive, and in place
  of the feed on a hive with nothing filed yet. The moment the worker files
  them they are stories with the button, and the baked rows are not drawn
  twice.

### The hive on iOS, decided September 10, 2026

- **One tap is one unit in the app too.** Nathan's call, and
  `docs/the-wall.md` section 4 was edited before the code that depended on
  it, because the document wins. The one, two or three unit conviction sizing
  is gone from the product. The database still accepts one to three and no
  client sends more than one.
- **One story takes one buzz from one install, and that rule is the client's.**
  The budget trigger counts units against the day and does not care which
  story they land on, so without this the three taps could all land on one
  story and the conviction sizing would be back through the side door.
  `WallService.buzz` refuses it and the tap never leaves the phone. The
  website's `already` is the same rule in the same kind of place.
- **The mark is the device's own memory.** `wall_boosts.booster_id` is
  revoked from the app's role on purpose, `wall_units_left` returns a number,
  and `wall_web_standing` is the website's browser token and refuses an
  authenticated caller. So `HiveMarks` lives in `UserDefaults`, the way this
  account's own remembrance answers already do. A reinstall forgets the mark
  and never the vote. Making it survive means a `wall_my_boosts` migration
  that was not written. Do not reach for `wall_web_standing`.
- **The window on the board is a port and is held to the website's answers.**
  `WallBoard.viewport` is `viewportFor` from `web/src/wall.ts`, halved in
  floating point because that is what the website does. `HiveTests` asserts
  values printed from that function, including a spread whose centre lands on
  a half module, where whole number division gives a different origin. If the
  website's rule changes, both change together or neither does.
- **One feed on the Today tab, and it is `DayFeed` with the buzz hung off
  it.** This year's news at the top, the reader's own timeline in its own
  order with a count and a button on any row the worker filed a story for,
  then anything filed the timeline did not draw. A story on the hive is not
  repeated below it; its tile carries the reader's age line instead, which is
  the one thing this app has that the website does not.
- **The board is the hive and a unit is a buzz, except on the eight dates in
  `HiveDates`.** `HiveCopy` holds every sentence and each takes a voice.
  `WallCopy` was retired rather than renamed so an old sentence cannot survive
  by being referenced. A story nobody backed shows no count, never a nought. A
  test sweeps every reachable sentence for wall, square, boost and remember.
- **`HivePalette` is the honey, and `StagePalette.forScheme` was not touched.**
  Seven files including both share cards read that one.
- **The three answer game came off the Today tab, and so did its clock.**
  Taking only the buttons would have left a second clock and a second budget
  ticking beside the hive's, which is the thing section 13 named. Nothing is
  dropped from the database and `/remember` still answers.
- **Open:** a sealed date still reorders by memory and the sentence that
  explained it said "remembered", so it came off and nothing replaced it.
  Either that order needs a sentence in the hive's words or it belongs to the
  archive rather than to Today.
- **Nothing in that session was compiled.** No Swift toolchain in the
  container or in the shell on the Mac, and the proxy refuses
  `download.swift.org`. Every rule has a test and not one has been run.

### The ballot, not the button, September 10, 2026

- **A board of ticket guides and console opinion is a ballot nobody should
  spend on.** The wall shipped and the first real board was ten beige tiles,
  three from one video game site, none about the date. The mechanic was
  working as built. Everything below follows from the candidates being the
  problem rather than the button.
- **The history seeder threw on every tick from the day it shipped.**
  `cultural_events.event_date` is a date column and the read asked PostgREST
  for `event_date=like.*-09-09`, which Postgres answers 42883, no
  `date ~~ text` operator. The 400 took out the whole `Promise.all`, and
  `tick.ts` logged one line and carried on to the news. So section 13's
  promise that everything with a birthday on a date is a pixel was never once
  true in production. **Never send LIKE to a date column through the
  automatic interface.** The date is screened in code now.
- **A stage that fails every run looks like one that failed once.** The only
  record of a full day of failure was a Render cron log. Nothing in the
  product can answer "has the history seeder ever succeeded." Not fixed.
- **Variety is a rule now, in `varied` in the allocator.** Order alone was
  choosing the board, and fixing the seeder would have flipped it from eight
  news tiles to eight encyclopedia events. At most three unbacked tiles are
  the day's news, at most two of those from one outlet, at most three are any
  one kind of history. History is not capped by outlet on purpose: every
  event cites the same encyclopedia. **One buzz beats every one of these
  caps**, and a slot the caps cannot fill is filled in plain order rather
  than left empty.
- **The news seeder screens headlines that are not a thing that happened.**
  Opinion, question headlines, listicles, where-to-buy, release dates,
  reviews, both apostrophes. Written against the 129 real headlines the live
  feeds filed for September 9 and pinned in `wall-news.test.ts`: twelve it
  must catch, sixteen it must not. Narrow on purpose, because a false
  positive costs the day's news and the junk costs one tile.
- **Open: the tier palette is decorative.** Every seeded story is `claimed`
  forever because nothing adds a second source, so the three tones of honey
  are one tone. Clustering the same story across the independently owned
  feeds would make `reported` real and turn corroboration into free editorial
  judgment. Not built: a wrong merge puts two different events under one
  receipt, and that needs a rule argued on real headlines.
- **Open: the typed field is the better answer.** Ask what mattered about the
  date and find it in the pool, rather than asking somebody to shop a list of
  forty. If a model is used it picks from a closed list with grounded search
  off and returns an identifier, never words. The miss is the valuable case:
  it becomes the front door to submission. What is stored of what people type
  is Nathan's call, not a session's.
- **Nothing in that session was run against the live feeds.** The worker's
  291 tests pass on fixtures and on headlines copied out of the database. The
  next tick is the test.

### Search, decided September 5, 2026

- **A date page with fewer than eight people carries `noindex` and stays out of the sitemap.** It is still built and still loads. A new domain that hands a crawler 366 URLs with most of them empty teaches the crawler that the site is thin, and that judgement is made once and is expensive to undo. The threshold is eight rather than `FR-022`'s ten because a few real dates have fewer people with English Wikipedia articles.

### Hosting, decided September 5, 2026

- **birthed.app runs as a Render web service on the Starter plan, not a static site.** Render has no Starter plan for static sites; static hosting is their free product and Starter is a plan for services. `web/src/serve.ts` is that service: it reads the already rendered pages off disk and sets headers, with no dependencies and no database connection, so a Supabase outage cannot take the site down.
- **The pages are baked into each deploy.** After the importer adds people, redeploy or the site keeps serving what it was built with.

### A data change needs a manual deploy, September 6, 2026

- **Render's buildFilter means pushing a data fix deploys nothing.**
  `render.yaml` rebuilds only when something under `web/**` changes, which is
  right for code and wrong for data. The pages are baked at build time, so a
  change that lives entirely in the database or in `worker/` never triggers the
  build that would publish it. The push succeeds, Render reports nothing, and
  the site keeps serving the old pages with no error anywhere to notice it by.
- **This was hit the day the adult performer fix and the event screen landed.**
  Both were correct in the database, the iOS app had them immediately because
  it reads live, and birthed.app served the previous build for another hour.
- **So after any importer run, any screen, or any hand edit to the data:
  Render dashboard, birthed-web, Manual Deploy, Deploy latest commit.** There
  is no way around it short of widening the filter, and widening it means the
  iOS target and the specs rebuild the site, which is what the filter is there
  to prevent.

### Vercel, evaluated and rejected, September 6, 2026

- **birthed.app is on Render and stays there.** A Vercel project was created
  from this repository on September 6 and every URL on it returned 404. It was
  pointed at the repository root, which has no `package.json`, no `index.html`
  and no framework, so Vercel built nothing and had nothing to serve.
- **Pointing it at `web/` would not have fixed it.** `web/src/serve.ts` is a
  long running Node process and `render.yaml` starts it with
  `node dist/src/serve.js`. Vercel serves static files and serverless
  functions and has nowhere to put a start command. Making it work means
  building to static output and moving every header out of `serve.ts` and into
  a `vercel.json`.
- **The header move is the trap, and it is the real reason this is not a small
  job.** `securityFor` widens the policy for `/add` alone. On Vercel
  `serve.ts` never runs, so `/add` would get `default-src 'none'`, the browser
  would drop its script, and the page would come up empty with nothing on
  screen to say why: the exact bug the security policy decision above already
  records. Worse, `web/test/serve.test.ts` would still pass, because it reads
  the header out of `serve.ts` rather than off the live site. The test suite
  would report a healthy site while `/add` was broken.
- **The missing environment variables were a third problem, not the cause.**
  `web/out/` is gitignored, so any host builds the 366 pages itself and
  `build.ts` throws without `SUPABASE_ANON_KEY`. Render already holds it.
  Setting it on Vercel would not have fixed the 404.
- **Render is healthy and was verified on September 6.** The home page, a date
  page and `/add` all render, and `/add` draws its own controls, which means
  the policy exception is working.
- **If a Vercel project is ever created again, remove its GitHub app access to
  this repository when tearing it down**, or it builds a broken deployment on
  every push to main and sends mail about each one. That is cleanup after the
  fact, not the reason it was rejected.

---

## 6. Rules that prevent specific known bugs

Each of these exists because of something real, not as a style preference.

**Never use `UNTimeIntervalNotificationTrigger`.** Use `UNCalendarNotificationTrigger` built from `DateComponents` including hour and minute. An interval trigger scheduled 40 days out lands an hour off if daylight saving changes in between. A competitor's public reviews contain exactly this complaint.

**Never use `addingTimeInterval` for day arithmetic.** Use `calendar.date(byAdding: .day, value:to:)`. Some days are 23 or 25 hours long.

**Resolve February 29 at read time, never at write time.** The stored birthday stays February 29 forever. The observance setting is consulted every time the next occurrence is computed. And when scheduling the birthday notification, build the trigger from the **observed** date, not the stored one, or a February 29 user gets no notification in three years out of four.

**A calendar birthday is two integers, `birth_month` and `birth_day`.** Never a `Date`, never a timestamp, never passed through a time zone.

**A chart date is the exception, and it still is not a `Date`.** `ChartWeek` carries a year because a chart week happens once and never recurs. It reasons in a fixed coordinated universal time calendar rather than the reader's, so the answer does not change with the reader's time zone, and it parses `yyyy-mm-dd` by hand rather than with a `DateFormatter`, because a formatter reads the reader's locale and calendar and can return a different year for the same eight digits.

**No reward rule may exist without the sentence from the source that supports it.** `offer_rules.source_quote` is `not null` with a minimum length. The extraction pipeline checks every quotation by exact string match against the archived page before a human ever sees it. A model that paraphrases produces a quotation that is not present, and the row is discarded. This is the single most important control in the system.

**The app never states a rule the source did not state.** Where information is absent, display "Not stated by the brand." Never display an assumed default.

**Never send precise coordinates to the Birthed backend.** Location is used on device and passed to WeatherKit only.

**MapKit does not expose store hours.** This is verified, not assumed. Typical hours live on the `brands` row, curated by the pipeline, and must be labeled in the interface as typical for the brand rather than confirmed for that location.

**The events import writes what is true now and removes what is no longer true.** Every row's fingerprint covers its sentence, so an edited sentence on Wikipedia is a new row rather than a changed one, and without a prune the old wording and the new wording of the same event sit one above the other on the Today feed. Each run stamps `imported_at` with the run's own start, and afterwards deletes rows for that date from before it. It prunes **only dates that read successfully and returned events**, so a failed fetch never empties a date: nothing is deleted on the strength of an absence, only on the strength of a good read that no longer contains it.

**A line before the common era is refused, not filed under the same number.** "44 BC" would otherwise reach the database as the year 44, which is wrong by two millennia and looks perfectly reasonable in a list. The importer counts these apart from lines with no year at all, because the report used to call both a missing year and they are not the same problem.

**Row level security is enabled on every table in the public schema, with no exceptions.** A policy written against a table that does not have it enabled does nothing at all, and Supabase publishes every public table through its automatic interface to the anonymous key that ships inside the app. Tables nothing should read, such as `events` and `terms_snapshots`, get row level security enabled and no policy, so only the service role can touch them.

**Read birth date precision from the full statement, never from the truthy property.** Wikidata stores a birth date known only to the year as January 1 of that year with a precision value of 9. The truthy property `wdt:P569` hands that value back with no precision attached, so a month and day filter over it would put every year-only person on January 1. The importer walks `p:P569/psv:P569` and requires `wikibase:timePrecision` of 11.

**A collection anchored redemption window has no end date until collection is recorded.** Dutch Bros runs 30 days from the day the reward was collected, which on the birthday morning has not happened yet. The window stays open until a collection date exists, and only then does the clock start. Anchoring it to the birthday instead drops the reward out of the day plan on the one day it is certainly available.

**A buzz is deletable only by `wall_forget_boost`, and the flag alone is not what stops anything else.** `wall_boosts` is immutable and its trigger refuses every update and every delete. The one exception is a delete that carries the transaction local flag `wall.boost_undo`, which only `wall_forget_boost` sets, and that is also a row cast in the last thirty seconds on a date that has not sealed, which the trigger checks itself. Both halves are load bearing. A session setting is something anybody with raw SQL can set, so the flag on its own would make the word immutable a matter of good manners; the window and the seal are on the row and cannot be talked past. If you ever find yourself widening either half to make something pass, you are editing written history, which is the thing `docs/the-wall.md` refuses on every page.

**A source's own words never go inside a style rule.** `wallMarks` writes a `<style>` block and everything in it is generated text, which is why it is safe. A headline, a quotation or an outlet name is the source's wording: `escapeHtml` does not apply inside a CSS `content:` string, and one carrying the characters that end a style element ends the stylesheet and spills the rest of the page. Anything that has to show a source's words to one reader alone is drawn into the section on a request answered `no-store`, the way `foundBlock` and the anniversary are.

**`NotificationService.reschedule` clears every pending reminder and rebuilds the whole plan, so anything it needs it has to fetch itself.** A caller that forgets to hand over one kind of reminder does not add fewer reminders, it deletes every reminder of that kind the reader had waiting, and a reminder that is not registered does not announce itself: it simply never arrives. This is why `reachable` filters public figures inside the method, and why the sealed hive notes are read from `HiveNoteStore` there rather than passed in by any of the four call sites. If you add a new kind of reminder, give it a store and read it in `reschedule`; do not add a parameter. And anything that calls `reschedule` outside those four sites has to pass the real people list, because an empty one deletes every birthday on the phone.

**A new action in the `wall-write` Edge Function has to consume its grant.** The function writes one App Attest grant per call, before it dispatches, and the database function it calls is expected to spend it through `wall_require_attestation`. An action that does not spend it leaves a live grant behind, and the next direct call to `wall_cast_boost` from anywhere spends that one instead of attesting. This is why `wall_forget_boost` consumes a grant on its authenticated path even though it can only ever reach the caller's own row.

**`CycleCalculator` is the only thing that decides `cycle_year`.** Carry-over requirements are written under the sentinel 0 and annually recurring ones under the real cycle year, and that choice comes from the offer's rules. Duplicating the decision anywhere else is how an annual requirement silently becomes permanent.

---

## 7. Slice 1, the current task

**One calendar date, end to end.** Nothing else.

Build:

1. A Supabase project with `notable_people` and `historical_events`, created through a checked-in migration.
2. A worker script that pulls people born on September 4 from the Wikidata query service and upserts them.
3. An iOS day page that fetches and renders September 4: names, years, descriptions, and visible attribution.
4. A share image rendered on device with `ImageRenderer`.

Do **not** build in this slice: accounts, offers, the catalog, notifications, the day plan, the paywall, or the other two tabs.

**Acceptance criteria**

- The migration runs clean on a fresh database.
- The importer inserts more than 10 rows for September 4, every row has a source and a license recorded, and no row has a birth date lacking day precision.
- The day page renders in under 2 seconds from the network. The 300 millisecond figure in `NFR-011` is not a slice 1 criterion, because slice 1 builds no cache.
- The share image generates with the network disabled.
- Attribution to Wikipedia and Wikidata is reachable within two taps.

**Starting query, expected to need tuning.** This filters every entity carrying a date of birth, which will likely time out on the public endpoint. If it does, the fallbacks are to narrow by sitelink count first, to slice by birth year, or to import from a Wikidata dump instead. **Test this before assuming the plan works.** It is open technical question 1 in `docs/specs/SDS.md` section 17 and it is the only unknown that could change the approach.

```sparql
SELECT ?person ?personLabel ?personDescription ?birth ?death ?sitelinks WHERE {
  ?person wdt:P569 ?birth .
  ?person wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks > 20)
  FILTER(MONTH(?birth) = 9 && DAY(?birth) = 4)
  OPTIONAL { ?person wdt:P570 ?death . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY DESC(?sitelinks)
LIMIT 50
```

`P569` is date of birth and `P570` is date of death. Send a descriptive user agent with contact information, and respect the endpoint's rate limits.

**The likely fix if it times out.** `MONTH()` and `DAY()` are computed over every entity in Wikidata carrying a birth date, which cannot use an index, against a 60 second limit. Stop computing them. Bind exact dates instead: one query per calendar date carrying a `VALUES` list of roughly 150 exact year values, which the index serves directly. Untested as of this writing, so test it before anything else. The shipped importer also reads precision from `p:P569/psv:P569` rather than from `wdt:P569`, for the January 1 reason in section 6.

---

## 8. Then, in order

**Slice 2.** The Domain module and its full test suite from `docs/specs/SRS.md` NFR-003, plus onboarding, the anonymous account and the countdown. Nothing here is visually hard, and every future date bug is prevented in this slice.

**Slice 3.** Three offers with deliberately different rule shapes: **Starbucks** for advance signup plus an annually recurring prior purchase plus a tier-dependent window, **Sephora** for a birthday-month anchor plus per-channel minimum spend, and **Dutch Bros** for an app requirement plus a window anchored to collection rather than to the birthday. Full schema, qualification engine, catalog screen. If the model handles these three it handles the other 147.

**Slice 4.** The notification ladder on top of slice 3.

**Slice 5.** The pipeline worker and the catalog build-out. Review the first 20 brands in the Supabase table editor. Build a purpose-made review screen only past roughly 100 rules.

**Slice 6.** The day plan, including hours, `MKLocalSearch` and WeatherKit.

**Slice 7.** Entitlements, paywall, submission.

---

## 9. Setup

Environment variables, never committed:

```
SUPABASE_URL=
SUPABASE_ANON_KEY=            # iOS app, safe to ship
SUPABASE_SERVICE_ROLE_KEY=    # worker only, never in the app
ANTHROPIC_API_KEY=            # worker only
```

The iOS app uses only the anonymous key and relies on row level security. **If the service role key ever appears in the app target, that is a security incident, not a bug.**

**Where each one lives.** The worker reads them from `worker/.env`, which is gitignored, and `worker/.env.example` shows the shape. The iOS app reads them from `Birthed/Config/Secrets.swift`, which is also gitignored, and which is one enum:

```swift
enum Secrets {
    static let supabaseURL = URL(string: "https://<project>.supabase.co")!
    static let supabaseAnonKey = "<anonymous key>"
}
```

**The project.** Supabase project `Birthed`, reference `lunqqhjwqrpbujwxwdzk`, region us-west-1, created September 4, 2026. Neither the reference nor the project address is secret. The keys are in the dashboard under Project Settings, API Keys.

Apple capabilities needed: WeatherKit, Sign in with Apple, Push Notifications not required.

---

## 10. House rules for anything written

- **No em dashes.** Not in code comments, not in commit messages, not in user-facing copy, not in documentation. Use commas, colons or separate sentences.
- **Write out an abbreviation before using it.** "Uniform resource locator" before "URL", and prefer the plain full term throughout.
- **Degrees Fahrenheit only.** Never Celsius.
- **Cite requirement identifiers in commits**, for example `feat(dayplan): order by redemption window close (FR-092)`.
- **Say what is unknown rather than guessing.** If a design question is not answered in the specs, ask rather than inventing an answer and burying it in code.
- **Commit finished work without being asked, September 6, 2026.** Nathan's instruction. Work that is written, reviewed and passing its tests gets committed as it lands, in coherent commits rather than one heap, with the author configuration in section 10 below. Pushing stays Jason's. The older rule was to commit only when asked, and waiting for permission on every change turned out to cost more than it protected.
- **Commit as `-c user.name="Jason Page" -c user.email="72579902+jasonepage@users.noreply.github.com"`**, with the Claude co-author trailer. The number and the e matter: `jasonpage@users.noreply.github.com`, which this line said until September 22, 2026, belongs to a stranger's GitHub account and credited 472 commits to them until the history was rewritten, and split by what changed rather than by when it was written. A document touched by three pieces of work belongs in three commits, one section each.
- **Ask before writing code that cannot be undone by a commit**, which in practice means anything that deletes from the live database or spends money at Google. Writing Swift, TypeScript or documentation is not in that category.

---

## 11. Where the risk actually is

Not in SwiftUI. Four pure Swift types carry nearly all of the product's correctness risk: `BirthdayCalendar`, `QualificationEngine`, `DayPlanBuilder` and `CycleCalculator`. They have no dependencies and no excuses. Test them exhaustively.

The other risk is not code at all. It is the freshness of the reward catalog, against brands that explicitly reserve the right to change their terms without notice. The controls are automatic downgrade after 180 days, the archived-page change watcher, and one-tap problem reports from users. If those decay, the product's only real differentiator goes with them.
