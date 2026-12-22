import { strict as assert } from "node:assert";
import { test } from "node:test";

import { renderDayPage, renderHivePage, renderStoryPage } from "../src/render.js";
import {
  eastern,
  yearsAgo,
  combRank,
  BEE, PLAIN, PLAIN_DATES, VIEW_MIN, allowanceOn, emptyWallDay, fetchWall, hivePath, newestByDate, storyPath, takingBoosts,
  tapsLeftSentence, tierLabel, yearAttr, SAVE_PICTURE, tiersDiffer, hiveDaysNav, units, viewportFor, voiceFor, wallMarks, wallSection, pictureRules, songParts, subjectOf, takeTurns, tileKind, kindMark, WALL_STYLE, sealedLine, picturedSubjects, hindsightLine, latestOutcome, outcomeStamp, recordStanding, yoursLine, fitType, tileYear, type WallDay, type WallStory,
} from "../src/wall.js";
import { SHARE_SCRIPT } from "../src/share-button.js";

const PAGE = { month: 9, day: 9, people: [] };

function story(overrides: Partial<WallStory> = {}): WallStory {
  return {
    id: "11111111-2222-3333-4444-555555555555",
    wallDate: "2026-09-09",
    submittedAt: "2026-09-09T14:00:00Z",
    headline: "Council approves the river crossing after a decade of study",
    url: "https://www.example.org/news/river-crossing",
    outlet: "example.org",
    status: "placed",
    tier: "reported",
    support: 12,
    priority: 0,
    placedAt: "2026-09-09T16:00:00Z",
    rect: { mx: 8, my: 7, w: 2, h: 1 },
    falseAt: null,
    falseNote: null,
    subjectKind: null,
    subjectId: null,
    sources: [{
      id: "s1", url: "https://www.example.org/news/river-crossing", outlet: "example.org", owner: "Example Media",
      headline: "Council approves the river crossing after a decade of study",
      quotation: "The council voted seven to two on Tuesday night to approve the crossing.",
      verifiedAt: "2026-09-09T14:05:00Z", addedAt: "2026-09-09T14:01:00Z",
      checks: [
        { checkedAt: "2026-09-09T14:04:00Z", kind: "resolves", passed: true, httpStatus: 200, detail: "final address unchanged" },
        { checkedAt: "2026-09-09T14:05:00Z", kind: "quotation", passed: true, httpStatus: 200, detail: "matched at offset 2210" },
      ],
    }],
    ...overrides,
  };
}

function day(stories: WallStory[], overrides: Partial<WallDay> = {}): WallDay {
  return {
    wallDate: "2026-09-09", year: 2026, month: 9, day: 9,
    opensAt: "2026-09-08T04:00:00Z", liveAt: "2026-09-09T04:00:00Z", closesAt: "2026-09-11T04:00:00Z", closedAt: null,
    stories, ...overrides,
  };
}

test("a date page without a hive yet says when its first one opens", () => {
  const html = renderDayPage(PAGE);
  assert.ok(html.includes('class="wall wpromise"'));
  assert.ok(html.includes("September 9 has no hive yet. Its first one opens on September 8,"));
  // A blank board is drawn with the opening date on it, and no tiles.
  assert.ok(html.includes('class="wboard wblank"'));
  assert.ok(html.includes("First hive opens September 8,"));
  assert.ok(!html.includes('class="wtile'));
});

test("a tile sits at its stored anchor and size, and links to its receipt", () => {
  const s = story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 40 });
  const html = wallSection(day([s]), "September 9", Date.parse("2026-09-09T20:00:00Z"));
  // Drawn inside the viewport: an eight module window centred on the tile,
  // so the stored anchor at column 3, row 5 lands at column 3, row 4 of the
  // window, whose origin is (1, 2).
  assert.ok(html.includes('style="--side:8"'));
  assert.ok(html.includes("grid-column:3 / span 4;grid-row:4 / span 3"));
  assert.ok(html.includes(`href="${storyPath(s)}"`));
  assert.ok(html.includes("Council approves the river crossing"));
  assert.ok(html.includes("example.org"));
  assert.ok(html.includes("40 buzzes"));
  // One tier on the board, so no key to three: the tile's colour is its tier.
  assert.ok(!html.includes('class="wlegend"'));
  assert.ok(html.replace(/<[^>]+>/g, "").includes("Seals at midnight Eastern ending September 10, 2026, then permanent."));
  assert.ok(html.includes('<em class="wkey">Seals</em>'), "the coined words are set apart");
});

test("a closed wall says it is permanent", () => {
  const html = wallSection(day([story()]), "September 9", Date.parse("2026-09-12T00:00:00Z"));
  assert.ok(html.replace(/<[^>]+>/g, "").includes("Sealed at midnight Eastern ending September 10, 2026. Permanent."));
});

test("a story shown false keeps its rectangle and is stamped", () => {
  const stamped = story({ status: "false", falseAt: "2026-09-10T10:00:00Z", falseNote: "The outlet corrected the vote count." });
  const html = wallSection(day([stamped]), "September 9");
  assert.ok(html.includes("grid-column:4 / span 2;grid-row:5 / span 1"));
  assert.ok(html.includes("wfalse"));
  assert.ok(html.includes("Shown false"));
  const page = renderStoryPage(stamped, day([stamped]));
  assert.ok(page.includes("later shown false"));
  assert.ok(page.includes("The outlet corrected the vote count."));
});

test("the receipt shows the headline, the link, the tier, every quotation and every check", () => {
  const s = story();
  const html = renderStoryPage(s, day([s]));
  assert.ok(html.includes("Council approves the river crossing after a decade of study"));
  assert.ok(html.includes('href="https://www.example.org/news/river-crossing"'));
  assert.ok(html.includes("Two or more independently owned outlets."));
  assert.ok(html.includes("The council voted seven to two on Tuesday night to approve the crossing."));
  assert.ok(html.includes("Link resolves"));
  assert.ok(html.includes("Page contains the quotation"));
  assert.ok(html.includes("matched at offset 2210"));
  assert.ok(html.includes("12 buzzes"));
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  // The words the document forbids never appear.
  assert.ok(!/verified truth|fact checked/i.test(html));
});

test("a baked receipt carries no form, and a live one carries the buzz and the mark's anchor", () => {
  const s = story({ status: "pool", rect: null, placedAt: null, support: 0 });
  const baked = renderStoryPage(s, day([s]));
  assert.ok(!baked.includes("<form"), "a baked receipt never offers a buzz");
  assert.ok(baked.includes(`id="w-${s.id}"`), "but the mark has somewhere to land");
  const live = renderStoryPage(s, day([s]), LIVE_NOW, { interactive: true });
  assert.equal((live.match(/<form class="wbuzz"/g) ?? []).length, 1);
  assert.ok(live.includes('name="v" value="receipt"'));
  assert.ok(live.includes("Three buzzes left today."));
  assert.ok(live.includes("You buzzed this"));
  // A story shown false takes no buzz, on the receipt as on the tile.
  const stamped = story({ status: "false", falseAt: "2026-09-10T10:00:00Z" });
  assert.ok(!renderStoryPage(stamped, day([stamped]), LIVE_NOW, { interactive: true }).includes("<form"));
  // After the date seals, none either.
  assert.ok(!renderStoryPage(s, day([s]), Date.parse("2026-09-12T00:00:00Z"), { interactive: true }).includes("<form"));
});

test("the receipt says nothing about who submitted or boosted", () => {
  const s = story();
  const html = renderStoryPage(s, day([s]));
  assert.ok(!/submitted by|booster|profile|handle/i.test(html));
});

test("the date page draws the hive under the name and nothing else in front of it", () => {
  const s = story();
  const html = renderDayPage(PAGE, day([s]));
  const h1 = html.indexOf("<h1>September 9</h1>");
  const wallAt = html.indexOf('class="wall"');
  assert.ok(h1 > 0 && h1 < wallAt);
  assert.ok(html.includes("The hive for September 9, 2026"));
  assert.ok(!html.includes('class="remember"'), "the remembrance game is off the page");
  assert.ok(!html.includes('action="/remember"'), "and so is its button");
});

test("a date page shows only the newest year's wall", () => {
  const older = day([story({ id: "aaaaaaaa-0000-0000-0000-000000000009", wallDate: "2025-09-09" })], { wallDate: "2025-09-09", year: 2025 });
  const newer = day([story()]);
  const picked = newestByDate([older, newer]);
  assert.equal(picked.get("9-9")?.year, 2026);
  assert.equal(picked.size, 1);
});

test("tier labels are the document's words and never a verdict", () => {
  assert.equal(tierLabel("seen_direct"), "Seen directly");
  assert.equal(tierLabel("reported"), "Reported");
  assert.equal(tierLabel("claimed"), "Claimed");
});

test("the receipt address sits under its date", () => {
  assert.equal(storyPath(story()), "/september-9/wall/11111111-2222-3333-4444-555555555555/");
});

test("a project without the wall tables yet is an empty wall, not a failed build", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  try {
    assert.deepEqual(await fetchWall("https://example.invalid", "key"), []);
  } finally {
    globalThis.fetch = real;
  }
});

test("the big tables are paged by id, never by an offset, and the stories come back in the order they were filed", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  const row = (n: number) => ({ id: String(n).padStart(4, "0"), wall_date: "2026-12-21", submitted_at: new Date(Date.UTC(2026, 11, 21) - n * 1000).toISOString() });
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("/wall_days?")) return new Response(JSON.stringify([{ wall_date: "2026-12-21" }]), { status: 200 });
    if (!url.includes("/wall_stories?")) return new Response("[]", { status: 200 });
    return new Response(JSON.stringify(url.includes("id=gt.0999") ? [row(1000)] : Array.from({ length: 1000 }, (_, n) => row(n))), { status: 200 });
  }) as typeof fetch;
  try {
    const [only] = await fetchWall("https://example.invalid", "key");
    assert.equal(only!.stories.length, 1001);
    assert.equal(only!.stories[0]!.id, "1000", "the earliest filed is first, whatever its id");
    for (const table of ["wall_stories", "wall_sources", "wall_checks"]) {
      const calls = asked.filter((u) => u.includes(`/${table}?`));
      assert.ok(calls.length > 0 && calls.every((u) => !u.includes("offset=")), table);
    }
  } finally {
    globalThis.fetch = real;
  }
});

test("a wall that exists and cannot be read still fails the build", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("", { status: 500 })) as typeof fetch;
  try {
    await assert.rejects(fetchWall("https://example.invalid", "key"));
  } finally {
    globalThis.fetch = real;
  }
});

// ---------------------------------------------------------------------------
// Boosting from the web, docs/the-wall.md section 13
// ---------------------------------------------------------------------------

const LIVE_NOW = Date.parse("2026-09-09T20:00:00Z");

test("a story nobody backed never prints a count of nothing", () => {
  assert.equal(units(0), "");
  assert.equal(units(1), "1 buzz");
  assert.equal(units(3), "3 buzzes");
  assert.equal(units(3, PLAIN), "3 taps");
  const s = story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 0 });
  const html = wallSection(day([s]), "September 9", LIVE_NOW);
  assert.ok(!/0 (boosts|taps)/.test(html));
  assert.ok(!/\bboost/i.test(html), "the page does not say boost anywhere; a reader is not told what one is");
  const page = renderStoryPage(s, day([s]));
  assert.ok(page.includes("Nobody has backed it yet."));
  assert.ok(!/0 (boosts|taps)/.test(page));
});

test("yesterday, today and tomorrow each take three buzzes, and a closed wall takes none", () => {
  const d = day([story({ rect: { mx: 3, my: 5, w: 4, h: 3 } })]);
  const before = Date.parse("2026-09-08T20:00:00Z");
  const after = Date.parse("2026-09-10T20:00:00Z");
  const closed = Date.parse("2026-09-11T05:00:00Z");
  assert.equal(takingBoosts(d, before), true);
  assert.equal(takingBoosts(d, LIVE_NOW), true);
  assert.equal(takingBoosts(d, after), true);
  assert.equal(takingBoosts(d, closed), false);
  assert.equal(allowanceOn(d, before), 3);
  assert.equal(allowanceOn(d, LIVE_NOW), 3);
  assert.equal(allowanceOn(d, after), 3);
  assert.equal(allowanceOn(d, closed), 0);

  const early = wallSection(d, "September 9", before, { interactive: true });
  assert.ok(early.includes("<form"), "tomorrow's hive takes buzzes while it is open");
  assert.ok(early.includes("Three buzzes left today."), "tomorrow shows its independent allowance");
  assert.ok(!early.includes("Opens tonight"), "tomorrow is open, not waiting for its date");
  const late = wallSection(d, "September 9", after, { interactive: true });
  assert.ok(late.includes("<form"));
  assert.ok(late.includes("Three buzzes left today."));
  const shut = wallSection(d, "September 9", closed, { interactive: true });
  assert.ok(!shut.includes("<form"));
  assert.ok(!shut.includes("buzzes left"));
});

test("the remaining count says what it means", () => {
  assert.equal(tapsLeftSentence(3, 3), "Three buzzes left today.");
  assert.equal(tapsLeftSentence(2, 3), "Two buzzes left today.");
  assert.equal(tapsLeftSentence(1, 3), "One buzz left today.");
  assert.equal(tapsLeftSentence(0, 3), "No buzzes left today.");
  assert.equal(tapsLeftSentence(2, 3, PLAIN), "Two taps left today.");
});

test("every date speaks the one voice, buzz, September 11 included", () => {
  assert.equal(PLAIN_DATES.size, 0, "no date is solemn any more");
  assert.equal(voiceFor(9, 11), BEE);
  assert.equal(voiceFor(9, 9), BEE);
  const s = story({ wallDate: "2026-09-11", rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 2 });
  const d = day([s], { wallDate: "2026-09-11", day: 11, liveAt: "2026-09-11T04:00:00Z", opensAt: "2026-09-10T04:00:00Z", closesAt: "2026-09-13T04:00:00Z" });
  const now = Date.parse("2026-09-11T20:00:00Z");
  const html = wallSection(d, "September 11", now, { interactive: true });
  assert.ok(html.includes("Three buzzes left today."));
  assert.ok(html.includes(">Buzz</button>"));
  assert.ok(html.includes("You buzzed this"));
  assert.ok(html.includes("2 buzzes"));
  assert.ok(!/back this|backed this|taps? left/i.test(html), "no solemn wording anywhere");
  // The wall itself is unchanged: it still opens and still takes support.
  assert.ok(html.includes('action="/boost"'));
  const marks = wallMarks({ left: 1, allowance: 3, backed: [s.id] }, d, now);
  assert.ok(marks.includes("One buzz left today."));
});

test("a reader's own marks reveal their taps and their count, and nothing about anybody else", () => {
  const d = day([story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 7 })]);
  const marks = wallMarks({ left: 2, allowance: 3, backed: ["11111111-2222-3333-4444-555555555555", "not a uuid; }"] }, d, LIVE_NOW);
  assert.ok(marks.startsWith("<style>") && marks.endsWith("</style>"));
  assert.ok(marks.includes('.wleft::after{content:"Two buzzes left today."}'));
  assert.ok(marks.includes("#w-11111111-2222-3333-4444-555555555555 .wmine{display:block}"));
  assert.ok(!marks.includes("not a uuid"));
  assert.ok(!/\d+ (people|readers)/.test(marks));
  // Nothing at all for a browser that has done nothing on a closed date.
  assert.equal(wallMarks({ left: 0, allowance: 0, backed: [] }, d, Date.parse("2026-09-12T00:00:00Z")), "");
});

test("a tile is drawn at the height it has, and the headline gets the lines it can hold", () => {
  // The same 58 character headline in two tiles. Since September 21, 2026
  // the size and the line budget are worked out together by fitType from the
  // box and the sentence, so a bigger tile holds the same words in larger
  // type rather than in more lines of small type.
  const short = wallSection(day([story({ rect: { mx: 0, my: 0, w: 4, h: 3 } })]), "September 9", LIVE_NOW);
  assert.ok(short.includes("grid-row:1 / span 3;--lines:4;--fit:1.11;"));
  const tall = wallSection(day([story({ rect: { mx: 0, my: 0, w: 6, h: 5 } })]), "September 9", LIVE_NOW);
  assert.ok(/--lines:\d+;--fit:([0-9.]+);/.test(tall) && Number(/--fit:([0-9.]+);/.exec(tall)![1]) > 1.11, "taller and wider, so larger type");
  // Six by five and up is a poster, October 18, 2026: a kicker over the
  // headline, the kind's mark large in the corner, and the line budget fitted
  // to the room the kicker leaves.
  assert.ok(tall.includes("wposter wp-news"));
  assert.ok(tall.includes('<span class="wkick" aria-hidden="true">In the news today</span>'));
  assert.ok(tall.includes('<span class="wglyph" aria-hidden="true">'));
  assert.ok(!short.includes("wposter"), "a small tile stays a tile");
});

// ---------------------------------------------------------------------------
// One feed, one verb, decided September 10, 2026
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The hive is the product, decided September 10, 2026
// ---------------------------------------------------------------------------

test("the page zooms to the tiles: the smallest square that holds them, never under eight, never over the board", () => {
  assert.deepEqual(viewportFor([]), { ox: 0, oy: 0, side: VIEW_MIN });
  // Ten tiles in the middle of a quiet day.
  const quiet = viewportFor([{ mx: 6, my: 6, w: 4, h: 3 }, { mx: 10, my: 6, w: 4, h: 3 }, { mx: 6, my: 9, w: 5, h: 4 }, { mx: 2, my: 6, w: 4, h: 3 }]);
  assert.equal(quiet.side, 12);
  assert.ok(quiet.ox >= 0 && quiet.oy >= 0 && quiet.ox + quiet.side <= 16 && quiet.oy + quiet.side <= 16);
  // Every tile is inside the window.
  for (const r of [{ mx: 2, my: 6, w: 4, h: 3 }, { mx: 10, my: 6, w: 4, h: 3 }, { mx: 6, my: 9, w: 5, h: 4 }]) {
    assert.ok(r.mx >= quiet.ox && r.mx + r.w <= quiet.ox + quiet.side && r.my >= quiet.oy && r.my + r.h <= quiet.oy + quiet.side);
  }
  // A full day is the whole board.
  const full = viewportFor([{ mx: 0, my: 0, w: 4, h: 3 }, { mx: 12, my: 13, w: 4, h: 3 }]);
  assert.deepEqual(full, { ox: 0, oy: 0, side: 16 });
  // A tile in a corner: the window is clamped to the board rather than
  // hanging off it.
  const corner = viewportFor([{ mx: 0, my: 0, w: 4, h: 3 }]);
  assert.deepEqual(corner, { ox: 0, oy: 0, side: 8 });
});

test("tomorrow has an open empty hive with its three buzzes, not a missing section", () => {
  const tomorrow = emptyWallDay("2026-09-10");
  assert.equal(tomorrow.liveAt, "2026-09-10T04:00:00.000Z");
  assert.equal(tomorrow.opensAt, "2026-09-09T04:00:00.000Z");
  assert.equal(tomorrow.closesAt, "2026-09-12T04:00:00.000Z");
  assert.deepEqual(tomorrow.stories, []);
  // January is five hours behind, not four.
  assert.equal(emptyWallDay("2026-01-10").liveAt, "2026-01-10T05:00:00.000Z");
  const html = wallSection(tomorrow, "September 10", Date.parse("2026-09-10T01:00:00Z"), { interactive: true });
  assert.ok(html.includes('class="wboard wblank"'));
  assert.ok(html.includes("Three buzzes left today."));
  assert.ok(html.includes("Nothing on the hive yet"));
  assert.ok(!html.includes("Opens at midnight Eastern"));
  assert.ok(!html.includes("Opens tonight"));
});

test("the full screen page is the hive, its count and its sentences, and a buzz from it comes back to it", () => {
  const s = story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 2 });
  const d = day([s]);
  const section = wallSection(d, "September 9", LIVE_NOW, { interactive: true, hive: true });
  assert.ok(section.includes('class="wall whive"'));
  assert.ok(section.includes('name="v" value="hive"'));
  assert.ok(!section.includes("feed2") && !section.includes("Today's feed"), "the feed stays on the date page");
  const page = renderHivePage(d, 9, 9);
  assert.ok(page.includes('<meta name="robots" content="noindex">'));
  assert.ok(page.includes('href="/september-9/"'));
  assert.equal(hivePath(9, 9), "/september-9/hive/");
  // The date page links to it, and only when there is something to see.
  const dated = wallSection(d, "September 9", LIVE_NOW);
  assert.ok(dated.includes('href="/september-9/hive/">Open the hive full screen</a>'));
  assert.ok(!wallSection(emptyWallDay("2026-09-10"), "September 10", LIVE_NOW).includes("full screen"));
});

/** The page as a reader sees it: tags gone, entities left alone. Class names
 * and attribute values are markup and are not read by anybody. */
// ---------------------------------------------------------------------------
// The suggestion box. docs/the-wall.md section 32. It replaced the typed
// field of section 15 on October 5, 2026: the field could only find what was
// already filed, and a miss was a dead end.
// ---------------------------------------------------------------------------

import { HOW_TO, checkRuns, spanWords, keptAt, type WallCheck } from "../src/wall.js";

/** A day that knows which buzzes were suggestions, the way the read does after the migration. */
function suggestDay(stories: WallStory[], overrides: Partial<WallDay> = {}): WallDay {
  return day(stories, { suggestions: true, ...overrides });
}

function suggestion(overrides: Partial<WallStory> = {}): WallStory {
  return story({
    id: "dddddddd-0000-0000-0000-000000000042",
    headline: "Douglas Adams: English author and humorist",
    url: "https://en.wikipedia.org/wiki/Douglas_Adams",
    outlet: "Wikipedia",
    status: "pool",
    tier: "claimed",
    support: 1,
    rect: null,
    placedAt: null,
    subjectKind: "suggestion",
    subjectId: "Q42",
    ...overrides,
  });
}

test("the countdown names the night the hive seals, because the date and the day after both take buzzes", () => {
  // Found live on October 5, 2026: at 5:43 in the evening the line said
  // "Seals in about 30 hours, at midnight Eastern", which read as tonight.
  const d = day([story({ rect: { mx: 3, my: 5, w: 4, h: 3 } })]);
  const first = wallSection(d, "September 9", LIVE_NOW, { interactive: true });
  assert.ok(first.includes('<p class="whudwhen">At midnight Eastern ending Thursday, September 10. Then it is <em class="wkey">permanent</em>.</p>'));
  assert.ok(first.includes('<em class="wkey">Seals</em> in <b class="wtick" role="timer" aria-label="about 32 hours">'), "the clock says the hours to a screen reader");
  const last = wallSection(d, "September 9", Date.parse("2026-09-10T22:00:00Z"), { interactive: true });
  assert.ok(last.includes('<p class="whudwhen">Tonight at midnight Eastern.'));
  assert.ok(!first.includes("Tonight at midnight"), "never tonight on the date itself");
});

// ---------------------------------------------------------------------------
// The receipt's check history, folded.
// ---------------------------------------------------------------------------

function check(minute: number, kind: WallCheck["kind"], passed: boolean, httpStatus: number | null, detail: string): WallCheck {
  return { checkedAt: new Date(Date.UTC(2026, 8, 9, 14, minute)).toISOString(), kind, passed, httpStatus, detail };
}

/** A quarter hour of checks, the way the worker wrote them: a pair every fifteen minutes. */
function quarterHours(pairs: number, from: number = 0): WallCheck[] {
  const out: WallCheck[] = [];
  for (let i = 0; i < pairs; i += 1) {
    const minute = from + i * 15;
    out.push(check(minute, "resolves", true, 200, `200, text/html, ${48000 + i} characters`));
    out.push(check(minute + 1, "quotation", true, 200, "the page contains the quotation, exactly"));
  }
  return out;
}

test("a run of identical checks is one run per kind, and every change breaks it", () => {
  const same = quarterHours(4);
  const runs = checkRuns(same);
  assert.equal(runs.length, 2, "two kinds, two runs");
  assert.deepEqual(runs.map((r) => [r.kind, r.passed, r.httpStatus, r.checks.length]), [["resolves", true, 200, 4], ["quotation", true, 200, 4]]);
  // The run keeps every row, oldest first.
  assert.deepEqual(runs[0]!.checks.map((c) => c.detail), same.filter((c) => c.kind === "resolves").map((c) => c.detail));

  // The page changed after a pass: a failing quotation row between two runs
  // of passes is its own run, and the resolves run around it is untouched.
  const changed = [...quarterHours(3), check(45, "resolves", true, 200, "200, text/html, 48100 characters"), check(46, "quotation", false, 200, "the page does not contain the quotation, exactly"), ...quarterHours(2, 60)];
  const broken = checkRuns(changed);
  assert.deepEqual(broken.map((r) => [r.kind, r.passed, r.checks.length]), [
    ["resolves", true, 6], ["quotation", true, 3], ["quotation", false, 1], ["quotation", true, 2],
  ]);
  // A different status is a change too, even when the result is the same word.
  const moved = [check(0, "resolves", true, 200, "a"), check(15, "resolves", true, 301, "b"), check(30, "resolves", true, 301, "c")];
  assert.deepEqual(checkRuns(moved).map((r) => [r.httpStatus, r.checks.length]), [[200, 1], [301, 2]]);
  // Out of order rows are put in order first, so a run is a run in time.
  assert.deepEqual(checkRuns([...same].reverse()).map((r) => r.checks.length), [4, 4]);
  assert.deepEqual(checkRuns([]), []);
});

test("the receipt draws a run as one line with its count and its period, keeps every row underneath, and shows a change in full", () => {
  const checks = [...quarterHours(48), check(720, "quotation", false, 200, "the page does not contain the quotation, exactly")];
  const s = story({ sources: [{ ...story().sources[0]!, checks }] });
  const html = renderStoryPage(s, day([s]));
  // Forty eight pairs and one failure are four lines, not ninety seven.
  assert.equal((html.match(/<tr class="wrun"/g) ?? []).length, 2);
  assert.equal((html.match(/<tbody>[\s\S]*?<\/tbody>/)![0].match(/<tr[ >]/g) ?? []).length, 3);
  assert.ok(html.includes("48 checks over about 12 hours, the same result every time."));
  // Built from eastern() rather than pinned to one string: the exact wording
  // is the platform's Intl output and has already differed between versions,
  // which is not a thing this test is trying to hold still.
  // The two kinds alternate, so the resolves run is the even indices: it
  // opens at checks[0] and closes at checks[94], and the quotation run that
  // follows it closes one minute later.
  assert.ok(html.includes(`${eastern(checks[0]!.checkedAt)} to ${eastern(checks[94]!.checkedAt)}`));
  // The resolves detail drifts by a few characters between fetches, which
  // is not a change the check measures; the row says so and keeps them all.
  assert.ok(html.includes("The wording varied; every check is below."));
  assert.ok(html.includes("<summary>Every one of the 48</summary>"));
  assert.ok(html.includes("200, text/html, 48000 characters") && html.includes("200, text/html, 48047 characters"), "every row is still on the page");
  assert.equal((html.match(/the page contains the quotation, exactly/g) ?? []).length, 49, "the quotation run's detail once on the line and once per row underneath");
  // The failure is its own full line, never folded into the passes.
  assert.ok(html.includes("<td>Failed</td><td>200</td><td>the page does not contain the quotation, exactly</td>"));
  // No script does the folding. The one script on a receipt is the share
  // control's, since September 22, 2026, and it is only that.
  const scripts = html.match(/<script>[\s\S]*?<\/script>/g) ?? [];
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0], `<script>${SHARE_SCRIPT}</script>`);
  assert.ok(html.includes("<details class=\"wevery\">"));

  // A single check is the row it always was, with no note about runs.
  const one = renderStoryPage(story(), day([story()]));
  assert.ok(!one.includes("wrun"));
  assert.ok(!one.includes("A run of checks that came out the same way"));
});

test("a period is said plainly", () => {
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-09T14:00:00Z"), "about 0 minutes");
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-09T14:01:00Z"), "about a minute");
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-09T14:45:00Z"), "about 45 minutes");
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-09T15:00:00Z"), "about an hour");
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-10T01:00:00Z"), "about 11 hours");
  assert.equal(spanWords("2026-09-09T14:00:00Z", "2026-09-12T14:00:00Z"), "about 3 days");
});

// ---------------------------------------------------------------------------
// Pictures on tiles, and the number ones as a strip. docs/the-wall.md
// section 16, Nathan's ask on September 10, 2026.
// ---------------------------------------------------------------------------

const LIVE = Date.parse("2026-09-09T16:00:00Z");

function song(id: string, year: number, chartDate: string, support: number = 0, overrides: Partial<WallStory> = {}): WallStory {
  return story({
    id, headline: `${year}: "I'll Make Love to You" by Boyz II Men was the number one song`,
    url: `https://en.wikipedia.org/wiki/List_of_Billboard_Hot_100_number_ones_of_${year}`, outlet: "en.wikipedia.org",
    status: "pool", tier: "claimed", support, priority: 0, placedAt: null, rect: null,
    subjectKind: "song", subjectId: chartDate, ...overrides,
  });
}

test("a tile and a row carry the subject the worker filed them under, and news carries its own identifier", () => {
  const placedSong = song("aaaaaaaa-0000-0000-0000-000000000001", 1994, "1994-09-10", 3, { status: "placed", rect: { mx: 6, my: 6, w: 3, h: 3 }, placedAt: "2026-09-09T15:00:00Z" });
  const html = wallSection(day([placedSong, story({ id: "bbbbbbbb-0000-0000-0000-000000000002" })]), "September 9", LIVE);
  assert.ok(html.includes(`id="w-${placedSong.id}"`) && html.includes('data-subject="song:1994-09-10"'));
  const news = html.slice(html.indexOf('id="w-bbbbbbbb'), html.indexOf('id="w-bbbbbbbb') + 500);
  assert.ok(news.includes('data-subject="story:bbbbbbbb-0000-0000-0000-000000000002"'), "the day's news carries its own identifier, so a preview picture can find it");
  assert.equal(subjectOf({ subjectKind: null, subjectId: null }), null);
  assert.equal(subjectOf({ subjectKind: "person", subjectId: "Q42" }), "person:Q42");
});

test("the picture rules name a tile by its subject and put nothing but a path on this domain in them", () => {
  const css = pictureRules([
    { subject: "song:1994-09-10", path: "/covers/0123456789abcdef.jpg" },
    { subject: "person:Q42", path: "/faces/Q42.jpg" },
  ]);
  assert.ok(css.startsWith('<style class="wpics">') && css.endsWith("</style>"));
  assert.ok(css.includes('[data-subject="song:1994-09-10"]{--pic:url("/covers/0123456789abcdef.jpg")}'));
  assert.ok(css.includes('[data-subject="person:Q42"]{--pic:url("/faces/Q42.jpg")}'));
  assert.ok(css.includes('.wtile[data-subject="song:1994-09-10"],.wtile[data-subject="person:Q42"]{color:var(--cream)'), "one shared rule for the light type and the scrim");
  assert.equal(pictureRules([]), "");
  // A subject or a path with quotes or a closing tag in it cannot break out of the rule.
  const odd = pictureRules([{ subject: `song:1994"]}</style><script>`, path: `/covers/x.jpg")}` }]);
  assert.ok(!odd.includes("<script>") && !odd.includes("</style><"));
});

test("the year and the song come back out of the headline the worker wrote", () => {
  assert.deepEqual(songParts(`1994: "I'll Make Love to You" by Boyz II Men was the number one song`), { year: "1994", title: `"I'll Make Love to You" by Boyz II Men` });
  assert.equal(songParts("Council approves the river crossing"), null);
});

// ---------------------------------------------------------------------------
// The feed a reader can use: kinds take turns, a dozen shown, the rest folded.
// ---------------------------------------------------------------------------

function pooled(id: string, kind: string | null, support: number = 0, priority: number = 0): WallStory {
  return story({ id, headline: `${kind ?? "news"} ${id}`, status: "pool", rect: null, placedAt: null, support, priority, subjectKind: kind, subjectId: kind === null ? null : id });
}

test("under the backed stories the kinds take turns, news first, and a kind that runs out is skipped", () => {
  const input = [
    pooled("h1", "historical_event"), pooled("h2", "historical_event"), pooled("h3", "historical_event"),
    pooled("n1", null), pooled("n2", null),
    pooled("p1", "person"),
    pooled("b1", null, 2), pooled("h9", "historical_event", 1),
  ];
  const out = takeTurns(input).map((s) => s.id);
  assert.deepEqual(out, ["b1", "h9", "n1", "h1", "p1", "n2", "h2", "h3"]);
  // Within a kind the order it came in is kept, which is the pool's own order.
  assert.deepEqual(takeTurns([pooled("h2", "historical_event"), pooled("h1", "historical_event")]).map((s) => s.id), ["h2", "h1"]);
  assert.deepEqual(takeTurns([]), []);
});

test("every tile carries a kind mark: happened, born, song or news", () => {
  assert.equal(tileKind({ subjectKind: null }), "news");
  assert.equal(tileKind({ subjectKind: "person" }), "born");
  assert.equal(tileKind({ subjectKind: "song" }), "song");
  for (const kind of ["historical_event", "birth_fact", "cultural_event"]) assert.equal(tileKind({ subjectKind: kind }), "happened");
  const mark = kindMark("born");
  assert.ok(mark.includes('class="wkind wk-born"'));
  assert.ok(mark.includes('stroke-width="1.7"'), "one stroke weight, the bar's");
  assert.ok(mark.includes("Born on this date."), "a word for a screen reader");
  const s = story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, subjectKind: "song", subjectId: "1994-09-10" });
  const html = wallSection(day([s]), "September 9");
  assert.ok(html.includes('class="wkind wk-song"'));
  assert.ok(html.indexOf("wk-song") < html.indexOf('class="wo"'), "the mark leads the footer");
});

test("the Undo button is inside the sentence that says a buzz counted, and a form is never put in a paragraph", () => {
  const s = story({ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
  const now = Date.parse("2026-09-09T18:00:00Z");
  const d = day([s]);

  // Without the story, the sentence carries no way back out of anything.
  const plain = wallSection(d, "September 9", now, { interactive: true, date: { month: 9, day: 9 } });
  assert.ok(!plain.includes("/unboost"), "no Undo on a page nobody just tapped on");

  const after = wallSection(d, "September 9", now, { interactive: true, date: { month: 9, day: 9 }, undo: s });
  assert.ok(after.includes('action="/unboost"'));
  assert.ok(after.includes(`<input type="hidden" name="s" value="${s.id}">`));

  // The bug this pins, found by rendering the page and looking at it. A form
  // is not permitted inside a paragraph, so a browser closes the paragraph
  // before the form: the Undo button ended up a sibling of the hidden
  // sentence rather than a child of it, which meant it was drawn on every
  // page, including pages nobody had tapped anything on. The sentence is a
  // div, and every element that carries a form has to be.
  const opened = after.slice(after.indexOf('id="wkept"'));
  const closed = opened.slice(0, opened.indexOf("</div>"));
  assert.ok(closed.includes("/unboost"), "the button is inside the element that is hidden until a buzz counts");
  assert.ok(!closed.includes("<p>That counts".replace("<p>", "<p class")), "the sentence itself is still a paragraph");
  // The promise the sentence makes has to match the schedule in render.yaml.
  // The tick has run hourly since October 11, 2026, so the page may not say
  // the hive redraws any sooner than that.
  assert.ok(after.includes("The hive redraws every hour, so a bigger tile can take up to an hour to show; your mark is there now."), "the kept sentence names the hourly tick");
  assert.ok(!after.includes("quarter hour") && !after.includes("few minutes"), "and promises nothing the tick no longer delivers");
  for (const carrier of [after, renderStoryPage(s, d, now, { interactive: true, undo: s })]) {
    for (const match of carrier.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
      assert.ok(!match[1]!.includes("<form"), `a form inside a paragraph: ${match[0]!.slice(0, 90)}`);
    }
  }
});

test("the receipt draws its buzz control in an element the reader's mark can land on", () => {
  const s = story({ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
  const now = Date.parse("2026-09-09T18:00:00Z");
  const html = renderStoryPage(s, day([s]), now, { interactive: true });
  // wallMarks writes "#w-<id> .wmine{display:block}", so the control and the
  // mark have to be inside the element that carries that id. They were in a
  // paragraph with a form in it, which a browser splits, so the mark could
  // never appear on a receipt.
  const opened = html.slice(html.indexOf(`id="w-${s.id}"`));
  const block = opened.slice(0, opened.indexOf("</div>"));
  assert.ok(block.includes('class="wbuzz"'), "the control is inside it");
  assert.ok(block.includes('class="wmine"'), "and so is the mark the rule reveals");
  assert.ok(wallMarks({ left: 2, allowance: 3, backed: [s.id] }, day([s]), now).includes(`#w-${s.id} .wmine{display:block}`));
});

test("the anniversary is drawn to one browser, links to the receipt, and is never a number", () => {
  const now = Date.parse("2026-09-09T18:00:00Z");
  const d = day([story({ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", support: 4 })]);

  // Nobody's anniversary is drawn without one.
  const plain = wallSection(d, "September 9", now, { interactive: true, date: { month: 9, day: 9 } });
  assert.ok(!plain.includes("You were here"));

  const html = wallSection(d, "September 9", now, {
    interactive: true, date: { month: 9, day: 9 },
    anniversary: [
      { storyId: "11111111-1111-1111-1111-111111111111", headline: "What mattered last year", wallDate: "2025-09-09" },
      { storyId: "22222222-2222-2222-2222-222222222222", headline: "And the year before", wallDate: "2024-09-09" },
    ],
  });
  assert.ok(html.includes("You were here"));
  assert.ok(html.includes("You buzzed this, one year ago today"));
  assert.ok(html.includes("You buzzed this, two years ago today"));
  assert.ok(html.includes("What mattered last year"));
  // The link is to the story's own receipt under its own year's date, which
  // the build keeps after a newer wall takes the hive on the date page.
  assert.ok(html.includes('href="/september-9/wall/11111111-1111-1111-1111-111111111111/"'));
  assert.ok(html.includes("Only you can see this. It is on this browser and it is not a score."));

  // Sections 6 and 8 refuse every score, so nothing in the block carries a
  // count, a rank or a total. The only digits allowed are the ones inside
  // identifiers and addresses.
  const block = html.slice(html.indexOf('<section class="wanniv"'));
  const visible = block.slice(0, block.indexOf("</section>"))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");
  assert.ok(!/\d/.test(visible), `a number reached the anniversary: ${visible}`);

  // A headline is the source's own wording, so it is escaped like every
  // other one on the page. This is why it is drawn here rather than written
  // into a style rule, where escapeHtml would not apply.
  const nasty = wallSection(d, "September 9", now, {
    interactive: true, date: { month: 9, day: 9 },
    anniversary: [{ storyId: "11111111-1111-1111-1111-111111111111", headline: '</style><script>x</script>"', wallDate: "2025-09-09" }],
  });
  assert.ok(!nasty.includes("<script>"), "a headline cannot close an element or open one");
  assert.ok(nasty.includes("&lt;/style&gt;"));
});

test("how long ago is counted in years, because that is the only span an anniversary has", () => {
  assert.equal(yearsAgo("2025-09-09", "2026-09-09"), "one year ago today");
  assert.equal(yearsAgo("2024-09-09", "2026-09-09"), "two years ago today");
  assert.equal(yearsAgo("2016-09-09", "2026-09-09"), "ten years ago today");
  // Past ten, numerals rather than a word this site does not have.
  assert.equal(yearsAgo("2015-09-09", "2026-09-09"), "11 years ago today");
  // The same year, and a future one, are not anniversaries and say nothing.
  assert.equal(yearsAgo("2026-09-09", "2026-09-09"), "");
  assert.equal(yearsAgo("2027-09-09", "2026-09-09"), "");
  // February 29 is an ordinary case here: the years subtract and the month
  // and day were already matched by the database.
  assert.equal(yearsAgo("2024-02-29", "2028-02-29"), "four years ago today");
});

test("the save link and the tier key are off while they say nothing", () => {
  // September 22, 2026: without pictures on the tiles the saved square
  // undersold the page, and every seeded story is claimed, so a key to three
  // colours explained one. The picture route still works; SAVE_PICTURE is
  // the switch that shows the link again.
  assert.equal(SAVE_PICTURE, false);
  const section = wallSection(day([story({ tier: "claimed" })]), "September 9", Date.parse("2026-09-09T20:00:00Z"), { date: { month: 9, day: 9 } });
  assert.ok(!section.includes("yours.png"), "no save link");
  assert.ok(!section.includes("wlegend"), "no key to one colour");
  assert.ok(!renderHivePage(day([story({ tier: "claimed" })]), 9, 9).includes("yours.png"));
  // The key comes back by itself the day a story rises above claimed.
  const mixed = wallSection(day([
    story({ tier: "claimed" }),
    story({ id: "aaaaaaaa-0000-0000-0000-00000000d002", tier: "reported", rect: { mx: 0, my: 0, w: 2, h: 1 } }),
  ]), "September 9", Date.parse("2026-09-09T20:00:00Z"), { date: { month: 9, day: 9 } });
  assert.ok(mixed.includes('class="wlegend"'));
  assert.ok(tiersDiffer([{ tier: "claimed" }, { tier: "reported" }]));
  assert.ok(!tiersDiffer([{ tier: "claimed" }, { tier: "claimed" }]));
});

// Hindsight, docs/the-wall.md section 23. The sealed board never changes;
// a verdict written on the anniversary marks a tile and adds one line.
test("a sealed board with no outcomes is drawn exactly as it was, and a verdict marks the tile and adds one line", () => {
  const sealedAt = Date.parse("2027-09-10T00:00:00Z");
  const plain = wallSection(day([story()]), "September 9", sealedAt);
  assert.ok(!plain.includes("whindsight") && !plain.includes("wheld") && !plain.includes("wforgot"), "nothing before the first anniversary");

  const held = story({ outcomes: [{ anniversary: 1, outcome: "held", note: "Buzzed again on the hive for 2027-09-09.", recordedAt: "2027-09-09T05:00:00Z" }] });
  const forgot = story({ id: "22222222-2222-3333-4444-555555555555", rect: { mx: 10, my: 7, w: 2, h: 1 }, support: 2, outcomes: [{ anniversary: 1, outcome: "forgotten", note: null, recordedAt: "2027-09-09T05:00:00Z" }] });
  const shownFalse = story({ id: "33333333-2222-3333-4444-555555555555", rect: { mx: 12, my: 7, w: 2, h: 1 }, status: "false", falseAt: "2026-09-10T00:00:00Z", outcomes: [{ anniversary: 1, outcome: "false", note: null, recordedAt: "2027-09-09T05:00:00Z" }] });
  const html = wallSection(day([held, forgot, shownFalse]), "September 9", sealedAt);
  assert.ok(html.includes('<span class="wstamp wheld"'), "held is marked");
  assert.ok(html.includes('<span class="wstamp wforgot"'), "forgotten is marked");
  assert.ok(html.includes('<span class="wstamp">Shown false</span>'), "the checker's stamp stands");
  assert.ok(html.includes("One year on: one held, one was shown false, one forgotten."), "and the line counts them");
  assert.ok(html.includes("The board is as it sealed. The marks are what happened since."));

  // The latest anniversary is the one counted, and an open day draws no line however it aged.
  assert.equal(hindsightLine({ stories: [story({ outcomes: [{ anniversary: 1, outcome: "forgotten", note: null, recordedAt: "" }, { anniversary: 5, outcome: "held", note: null, recordedAt: "" }] })] }), "Five years on: one held.");
  assert.equal(latestOutcome(story())?.outcome, undefined);
  assert.equal(outcomeStamp(story({ outcomes: [{ anniversary: 1, outcome: "false", note: null, recordedAt: "" }] })), "", "a false verdict without the stamp draws nothing rather than a second word for it");
  assert.equal(hindsightLine({ stories: [story({ status: "pool", rect: null, outcomes: [{ anniversary: 1, outcome: "held", note: null, recordedAt: "" }] })] }), null, "a story that never left the pool is not counted");
});


// ---------------------------------------------------------------------------
// The private record. docs/the-wall.md section 25.
// ---------------------------------------------------------------------------

test("where a story on the record stands is one word, and a later fact replaces an earlier one", () => {
  // The ladder, from the bottom up.
  assert.equal(recordStanding({ sealed: false, status: "pool", outcome: null }), "Open");
  assert.equal(recordStanding({ sealed: true, status: "pool", outcome: null }), "In the pool");
  assert.equal(recordStanding({ sealed: true, status: "overflow", outcome: null }), "In the pool");
  assert.equal(recordStanding({ sealed: true, status: "placed", outcome: null }), "On the board");
  // The anniversary's verdict is the newer fact about the same story, so it
  // takes the line rather than sitting beside the board's answer.
  assert.equal(recordStanding({ sealed: true, status: "placed", outcome: "held" }), "Held");
  assert.equal(recordStanding({ sealed: true, status: "placed", outcome: "forgotten" }), "Forgotten");
  // Shown false comes before everything: a story stamped false takes no more
  // buzzes whether its date has sealed or not.
  assert.equal(recordStanding({ sealed: false, status: "false", outcome: null }), "Shown false");
  assert.equal(recordStanding({ sealed: true, status: "placed", outcome: "false" }), "Shown false");
  // Every word here is about the story. None of them is about the reader.
  for (const word of ["Open", "In the pool", "On the board", "Held", "Forgotten", "Shown false"]) {
    assert.ok(!/\byou\b|\byour\b/i.test(word), word);
  }
});

test("the way to the record is drawn for a browser that has buzzed something and for no other", () => {
  assert.equal(yoursLine(false, BEE), "");
  assert.equal(yoursLine(undefined, BEE), "");
  const line = yoursLine(true, BEE);
  assert.ok(line.includes('href="/yours/"'));
  assert.ok(line.includes("buzzed"), "the hive's own word");
  assert.ok(!line.includes("not a score"), "said on the record page itself, not here");
  // A number in front of the page would be the thing the page refuses, one
  // step earlier. docs/the-wall.md section 25.
  assert.ok(!/\d/.test(line), `no number belongs on this line: ${line}`);
  // The solemn voice says it its own way, the way every other sentence does.
  assert.ok(yoursLine(true, PLAIN).includes("backed"));
});

test("a hive draws the way to the record only when it is asked to", () => {
  const d = day([story()]);
  assert.ok(!wallSection(d, "September 9", LIVE_NOW).includes('href="/yours/"'));
  assert.ok(wallSection(d, "September 9", LIVE_NOW, { yours: true }).includes('href="/yours/"'));
  assert.ok(wallSection(d, "September 9", LIVE_NOW, { hive: true, yours: true }).includes('href="/yours/"'));
});

// ---------------------------------------------------------------------------
// The type on a tile, fitted to its box and its sentence.
//
// The numbers below come from the real board for September 21, 2026,
// rendered and measured rather than imagined: eleven tiles, a 645 pixel
// board, a module of 40.3 pixels. Before this the type scaled with width
// alone and the line budget came from height alone, and the board showed
// both halves of that: a sixteen by three tile with its third line sliced
// through the middle under the footer, and a ten by seven tile with a short
// sentence at the top and the bottom half empty.
// ---------------------------------------------------------------------------

test("a wide short tile is not given more lines than its height holds", () => {
  // The 1993 tile: sixteen wide, three tall, a 106 character sentence. It is
  // the one that was sliced in half.
  const wide = fitType(16, 3, 106);
  assert.equal(wide.lines, 3);
  assert.ok(wide.lines * 1.2 * wide.fit * 0.38 <= 3, "three lines of this size fit in three modules");
});

test("a big tile holding a short sentence sets it large rather than leaving the tile empty", () => {
  // The 1784 tile: ten by seven, 122 characters, and it used to fill a third
  // of its own box.
  const big = fitType(10, 7, 122);
  const small = fitType(4, 3, 122);
  assert.ok(big.fit > 1.8, `a ten by seven tile sets its type large, got ${big.fit}`);
  assert.ok(big.fit > small.fit * 2, "and much larger than the same sentence in a four by three");
  // The same tile with three words in it is larger still, up to the ceiling.
  assert.ok(fitType(10, 7, 20).fit >= big.fit);
  assert.ok(fitType(16, 16, 12).fit <= 3, "and never past the ceiling");
});

test("nothing is ever set below the floor, and a sentence too long for its tile keeps whole lines", () => {
  // The 2001 tile: four by three, 155 characters. No size fits the whole
  // sentence, so it takes the floor and as many whole lines as the box has.
  const over = fitType(4, 3, 155);
  assert.equal(over.fit, 0.85);
  assert.ok(over.lines >= 4 && over.lines <= 6, `whole lines only, got ${over.lines}`);
  assert.ok(over.lines * 1.2 * over.fit * 0.38 <= 3);
  // A tile of any shape answers, and always with at least one line.
  for (let w = 3; w <= 16; w++) {
    for (let h = 2; h <= 16; h++) {
      for (const length of [12, 60, 122, 300]) {
        const got = fitType(w, h, length);
        assert.ok(got.lines >= 1, `${w}x${h} ${length}`);
        assert.ok(got.fit >= 0.85 && got.fit <= 3, `${w}x${h} ${length} fit ${got.fit}`);
        // The whole point: the lines it asks for fit in the room it has.
        assert.ok(got.lines * 1.2 * got.fit * 0.38 <= h, `${w}x${h} ${length} overflows`);
      }
    }
  }
});

test("a tile carries its size and its line budget, and the headline can never push the footer out", () => {
  const s = story({ rect: { mx: 0, my: 0, w: 16, h: 3 }, headline: "1993: A Transair Georgian Airlines Tu-134 is shot down by a missile in the Black Sea near Sokhumi, Georgia." });
  const html = wallSection(day([s]), "September 21", LIVE_NOW, { hive: true });
  assert.match(html, /--lines:3;--fit:[0-9.]+;/);
  // The two rules that hold whatever the arithmetic gets wrong.
  assert.ok(WALL_STYLE.includes("max-height: calc(var(--lines, 3) * 1.2em)"));
  assert.ok(WALL_STYLE.includes("flex: 1 1 auto; min-height: 0;"));
  // And the guess these replaced is gone.
  assert.ok(!WALL_STYLE.includes("--more"), "the container query that added a line is retired");
});

// ---------------------------------------------------------------------------
// The mural's ordinary tile. docs/the-wall.md section 27.
// ---------------------------------------------------------------------------

test("a tile knows the one word it can always say, which is its year", () => {
  // The three shapes the seeders write, and nothing else is guessed at.
  assert.equal(tileYear("1993: A Transair Georgian Airlines Tu-134 is shot down by a missile."), "1993");
  assert.equal(tileYear("2015: A rat dragged a slice of pizza down the stairs."), "2015");
  assert.equal(tileYear("Luke Wilson, American actor, born 1971"), "1971");
  assert.equal(tileYear("Michael Jackson, American singer, 1958 to 2009"), "1958", "a life gives the year it began");
  assert.equal(tileYear("1784: the Pennsylvania Packet began publishing"), "1784");
  // And the shapes that have no year to be sure of.
  assert.equal(tileYear("Apple's clever software lets iPhone batteries skirt shipping limits"), null);
  assert.equal(tileYear("The Mac Mini is still mighty, just not as cheap"), null);
  assert.equal(tileYear("A headline mentioning 1998 in the middle of it"), null, "a year in passing is not the date's year");
  assert.equal(tileYear(""), null);
});

test("a small tile draws the start of its headline, and carries its year for a board too narrow for words", () => {
  const small = story({ rect: { mx: 0, my: 0, w: 2, h: 2 }, support: 0, headline: "1862: Taiping Rebellion: The Ever Victorious Army defeats Taiping forces at the Battle of Cixi." });
  const html = wallSection(day([small]), "September 21", LIVE_NOW, { hive: true });
  // The headline, which the stylesheet clamps, the way the live hive's small
  // tiles read it. Nathan, September 22, 2026: a bare year tells a reader
  // nothing.
  assert.ok(html.includes('class="wh wsh">1862: Taiping Rebellion'), "a small tile draws its headline");
  // And the year, for a phone, where a two module tile is forty pixels and
  // the old rule that a year reads at any size is still right.
  assert.ok(html.includes('class="wyr">1862<'), "the year, which reads at any size");
  // It is still the whole of what a screen reader and a hover are handed,
  // and the receipt is one tap away.
  assert.match(html, /aria-label="1862: Taiping Rebellion/);
  assert.match(html, /href="\/september-9\/wall\//);
  // A story with no year falls back to what the tile said before.
  const newsy = story({ rect: { mx: 0, my: 0, w: 2, h: 2 }, outlet: "theverge.com", headline: "The Mac Mini is still mighty, just not as cheap" });
  const newsHtml = wallSection(day([newsy]), "September 21", LIVE_NOW, { hive: true });
  assert.ok(newsHtml.includes('class="wyr">theverge.com<'));
  assert.ok(newsHtml.includes("wnoyr"), "and says so, so the stylesheet can set it smaller");
});

test("a pictured small tile is the picture and nothing else", () => {
  // Which tiles have a picture is known only to the rules pictureRules
  // writes, so the year is always drawn and hidden there.
  const rules = pictureRules([{ subject: "person:Q39829", path: "/faces/Q39829.jpg" }]);
  assert.ok(rules.includes('.wtile.small[data-subject="person:Q39829"] .wyr'));
  assert.ok(rules.includes("{display:none}"));
  assert.ok(rules.includes('--pic:url("/faces/Q39829.jpg")'));
});

test("only a headline that opens with a year carries one", () => {
  assert.equal(yearAttr("1975: Sara Jane Moore tries to shoot the President"), ' data-y="1975"');
  assert.equal(yearAttr("476: The last emperor in the West is deposed"), ' data-y="476"');
  assert.equal(yearAttr("How Trump's media ban sparked a broadcaster boycott"), "");
  assert.equal(yearAttr("Tatiana Maslany, Canadian actress, born 1985"), "");
  assert.equal(yearAttr("10000 people march"), "");
});

test("an open hive links the other two open hives, and marks the one being read", () => {
  // Noon Eastern on September 22, 2026: yesterday is the 21st, tomorrow the 23rd.
  const now = Date.parse("2026-09-22T16:00:00Z");
  const today = hiveDaysNav(9, 22, now);
  assert.ok(today.includes('<a class="wday" href="/september-21/hive/"><b>Yesterday</b> Sep 21</a>'));
  assert.ok(today.includes('<span class="wday here" aria-current="page"><b>Today</b> Sep 22</span>'));
  assert.ok(today.includes('<a class="wday" href="/september-23/hive/"><b>Tomorrow</b> Sep 23</a>'));
  // From yesterday's hive the other two are links, and yesterday is marked.
  const yesterday = hiveDaysNav(9, 21, now);
  assert.ok(yesterday.includes('<span class="wday here" aria-current="page"><b>Yesterday</b> Sep 21</span>'));
  assert.ok(yesterday.includes('href="/september-22/hive/"') && yesterday.includes('href="/september-23/hive/"'));
  // Across a month end.
  const oct = hiveDaysNav(10, 1, Date.parse("2026-10-01T16:00:00Z"));
  assert.ok(oct.includes('href="/september-30/hive/"') && oct.includes('href="/october-2/hive/"'));
});

test("a receipt can be sent on, and leads to the rest of its hive", () => {
  const a = story({ id: "aaaaaaaa-0000-0000-0000-000000000001", headline: "The one being read", support: 0 });
  const b = story({ id: "aaaaaaaa-0000-0000-0000-000000000002", headline: "Buzzed <twice>", support: 2 });
  const c = story({ id: "aaaaaaaa-0000-0000-0000-000000000003", headline: "Nobody yet", support: 0 });
  const html = renderStoryPage(a, day([a, b, c]));
  assert.ok(html.includes('class="sharebox"'));
  assert.ok(html.includes(`data-url="https://birthed.app/september-9/wall/${a.id}/"`), "the address shared is the receipt's own");
  assert.ok(html.includes("More from the hive for"));
  assert.ok(html.indexOf("Buzzed &lt;twice&gt;") < html.indexOf("Nobody yet"), "most buzzed first, and escaped");
  assert.ok(!html.slice(html.indexOf("More from the hive")).includes(">The one being read<"), "never the story itself");
  // A hive of one has nothing more to show.
  assert.ok(!renderStoryPage(a, day([a])).includes("More from the hive"));
});

test("a sealed board says what it sealed with, and why an older one is small", () => {
  // September 20, 2026 sealed before the board grew, with nobody buzzing.
  const old = { closesAt: "2026-09-22T04:00:00Z", closedAt: null };
  const eight = Array.from({ length: 8 }, () => ({ support: 0 }));
  const line = sealedLine(old, eight, BEE);
  assert.ok(line.startsWith("Nobody buzzed this hive before it sealed, so the board is the 8 stories it opened with."));
  assert.ok(line.includes("Hives that sealed before September 22, 2026 put at most eight stories nobody had buzzed on the board"));
  // A later hive with buzzes on it says how many, and nothing about the old rule.
  const later = { closesAt: "2026-09-24T04:00:00Z", closedAt: null };
  const board = [{ support: 2 }, { support: 1 }, ...Array.from({ length: 40 }, () => ({ support: 0 }))];
  assert.equal(sealedLine(later, board, BEE), "It sealed with 3 buzzes on 2 stories, and those are the biggest tiles.");
  // And it is drawn under a sealed board, not an open one.
  const s = story({ support: 0 });
  const sealed = wallSection(day([s]), "September 9", Date.parse("2026-09-12T00:00:00Z"));
  assert.ok(sealed.includes("Nobody buzzed this hive before it sealed"));
  assert.ok(!wallSection(day([s]), "September 9", Date.parse("2026-09-09T20:00:00Z")).includes("before it sealed, so the board"));
});

// ---------------------------------------------------------------------------
// The strip, October 18, 2026. docs/strip-to-the-hive.md.
// ---------------------------------------------------------------------------

test("the baked section carries no forms, and the interactive one carries one buzz per tile and nothing off the board", () => {
  const onWall = story({ rect: { mx: 3, my: 5, w: 4, h: 3 }, support: 2 });
  const pooled = story({ id: "aaaaaaaa-0000-0000-0000-000000000001", status: "pool", rect: null, placedAt: null, support: 0 });
  const spilled = story({ id: "aaaaaaaa-0000-0000-0000-000000000002", status: "overflow", rect: null });
  const d = day([onWall, pooled, spilled]);

  const baked = wallSection(d, "September 9", LIVE_NOW);
  assert.ok(!baked.includes("<form"), "a baked page never offers a tap");
  assert.ok(baked.includes(`href="${storyPath(onWall)}"`));
  assert.ok(baked.includes('id="wkept"'), "the afterwords are on every page, for a tap refused after a page was served");

  const live = wallSection(d, "September 9", LIVE_NOW, { interactive: true });
  assert.equal((live.match(/<form class="wbuzz"/g) ?? []).length, 1, "one control, on the one tile");
  assert.ok(live.includes('action="/boost"'));
  assert.ok(live.includes(`name="s" value="${onWall.id}"`));
  assert.ok(!live.includes(pooled.id) && !live.includes(spilled.id), "what is off the board is reached through Pick between two");
  assert.ok(live.includes('href="/september-9/pick/"'), "and the way there is on the page");
  assert.ok(live.includes(`<a class="wh" href="${storyPath(onWall)}"`), "the headline is the link to the receipt");
  assert.ok(live.includes(`<p class="wlede"><b class="wgoal">Goal</b> ${HOW_TO}</p>`), "the how-to is above the board");
  assert.ok(live.indexOf('class="wlede"') < live.indexOf('class="wboard'), "above it, not under it");
  assert.ok(!baked.includes('class="wlede"'), "a page with nothing to spend says nothing about spending");
  assert.ok(live.includes("Three buzzes left today."));
  for (const gone of ['id="song"', 'id="suggest"', 'id="comb"', "data-k=", ".mbuzz", "museum"]) {
    assert.ok(!live.includes(gone), `${gone} is in the live section`);
  }
});

test("a buzz that counted lands on its tile, or on the sentence when its story is not on the board", () => {
  const onWall = story({ rect: { mx: 3, my: 5, w: 4, h: 3 } });
  const pooled = story({ id: "aaaaaaaa-0000-0000-0000-000000000001", status: "pool", rect: null, placedAt: null });
  const stamped = story({ id: "aaaaaaaa-0000-0000-0000-000000000004", status: "false", rect: { mx: 0, my: 0, w: 2, h: 2 } });
  assert.equal(keptAt(onWall), `w-${onWall.id}`);
  assert.equal(keptAt(stamped), `w-${stamped.id}`);
  assert.equal(keptAt(pooled), "wkept");
});

test("the empty board says where the rest of the date is now", () => {
  const empty = wallSection(emptyWallDay("2026-09-09"), "September 9", LIVE_NOW, { interactive: true });
  assert.ok(empty.includes("Pick between two to bring something else up."));
  assert.ok(!empty.includes("museum") && !empty.includes("Suggest something"));
});

import { boardPictures } from "../src/build.js";

test("the build draws a face or a cover only for a tile on the board, and only when the file is here", () => {
  const person = story({ id: "aaaaaaaa-0000-0000-0000-000000000010", rect: { mx: 0, my: 0, w: 4, h: 3 }, subjectKind: "person", subjectId: "Q937" });
  const faceless = story({ id: "aaaaaaaa-0000-0000-0000-000000000011", rect: { mx: 4, my: 0, w: 4, h: 3 }, subjectKind: "person", subjectId: "Q1" });
  const song = story({ id: "aaaaaaaa-0000-0000-0000-000000000012", rect: { mx: 0, my: 3, w: 4, h: 3 }, subjectKind: "song", subjectId: "1990-10-06" });
  const pooled = story({ id: "aaaaaaaa-0000-0000-0000-000000000013", status: "pool", rect: null, placedAt: null, subjectKind: "person", subjectId: "Q2" });
  const pictures = boardPictures(day([person, faceless, song, pooled]), new Map(), new Set(["Q937.jpg", "Q2.jpg"]), new Map([["1990-10-06", "abc123"]]));
  assert.deepEqual(pictures, [
    { subject: "person:Q937", path: "/faces/Q937.jpg" },
    { subject: "song:1990-10-06", path: "/covers/abc123.jpg" },
  ]);
});

// ---------------------------------------------------------------------------
// Surprise me, October 18, 2026
// ---------------------------------------------------------------------------

import { pickSurprise, surprisePath } from "../src/wall.js";
import { surpriseFor } from "../src/serve.js";

test("Surprise me prefers a story off the board, never a false one, never the one it was told to skip", () => {
  const on = { id: "on", status: "placed" as const, rect: { mx: 0, my: 0, w: 4, h: 4 } };
  const off = { id: "off", status: "overflow" as const, rect: null };
  const pooled = { id: "pooled", status: "pool" as const, rect: null };
  const lie = { id: "lie", status: "false" as const, rect: { mx: 4, my: 0, w: 2, h: 2 } };
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) seen.add(pickSurprise([on, off, pooled, lie], () => i / 20)!);
  assert.deepEqual([...seen].sort(), ["off", "pooled"]);
  assert.equal(pickSurprise([on, off], () => 0.99, "off"), "on", "with the only one off the board skipped, the board will do");
  assert.equal(pickSurprise([lie]), null);
  assert.equal(pickSurprise([on, off], () => 1), "off", "a roll of one stays in range");
});

test("Surprise me is a button under an open board and a link under every receipt", () => {
  assert.equal(surprisePath(10, 18), "/october-18/surprise/");
  assert.deepEqual(surpriseFor("/october-18/surprise/"), { month: 10, day: 18 });
  assert.deepEqual(surpriseFor("/october-18/surprise"), { month: 10, day: 18 });
  assert.equal(surpriseFor("/february-31/surprise/"), null);
  const s = story({ rect: { mx: 0, my: 0, w: 4, h: 3 } });
  const live = wallSection(day([s]), "September 9", LIVE_NOW, { interactive: true });
  assert.ok(live.includes('href="/september-9/surprise/"') && live.includes("Surprise me"));
  const page = renderStoryPage(s, day([s, story({ id: "bbbbbbbb-0000-0000-0000-000000000009", rect: null, status: "pool" })]));
  assert.ok(page.includes(`/september-9/surprise/?not=${s.id}`), "and the receipt offers another");
});

// ---------------------------------------------------------------------------
// The receipt as a story page, October 18, 2026
// ---------------------------------------------------------------------------

import { standingLine, storySummary } from "../src/wall.js";

test("the summary is the feed's own words, and never just the headline again", () => {
  const src = (quotation: string) => ({ id: "x", url: "https://example.org/a", outlet: "example.org", owner: "Example", headline: "h", quotation, verifiedAt: null, addedAt: "2026-10-18T00:00:00Z", checks: [] });
  const told = storySummary({ headline: "Gaza Family Reunion", sources: [src("Separated by war for more than a year, a captain attempts to reunite families torn apart.")] });
  assert.deepEqual(told, { text: "Separated by war for more than a year, a captain attempts to reunite families torn apart.", outlet: "example.org" });
  assert.equal(storySummary({ headline: "1905: Albert Einstein publishes the third of his Annus Mirabilis papers.", sources: [src("1905: Albert Einstein publishes the third of his Annus Mirabilis papers.")] }), null);
  assert.equal(storySummary({ headline: "Short", sources: [src("Too short to say much.")] }), null);
});

test("a receipt says where its story stands in the game", () => {
  const leader = story({ id: "aaaaaaaa-0000-0000-0000-000000000011", rect: { mx: 0, my: 0, w: 8, h: 8 }, support: 2 });
  const other = story({ id: "aaaaaaaa-0000-0000-0000-000000000012", rect: { mx: 8, my: 0, w: 4, h: 4 }, support: 0 });
  const off = story({ id: "aaaaaaaa-0000-0000-0000-000000000013", rect: null, status: "overflow", support: 0 });
  const d = day([leader, other, off]);
  d.boosts = [{ id: 1, storyId: leader.id, units: 1, castAt: "2026-09-09T12:00:00Z" }, { id: 2, storyId: leader.id, units: 1, castAt: "2026-09-09T13:00:00Z" }];
  assert.equal(standingLine(leader, d), "Wears the crown with 2 buzzes. Number 1 of 2 on the board.");
  assert.equal(standingLine(other, d), "3 buzzes from the crown. Number 2 of 2 on the board.");
  assert.equal(standingLine(off, d), "3 buzzes from the crown. Off the board. One buzz puts it on at the next redraw.");
  const page = renderStoryPage(off, d, LIVE_NOW, { interactive: true, credit: { credit: "Picture: the publisher's.", commonsUrl: null, licenseUrl: null, path: "https://example.supabase.co/storage/v1/object/public/pictures/x.jpg" } });
  assert.ok(page.includes('<figure class="whero"><img src="https://example.supabase.co/storage/v1/object/public/pictures/x.jpg"'));
  assert.ok(page.includes('class="wplay"') && page.includes('<form class="wbuzz"'));
  assert.ok(page.indexOf('class="wplay"') < page.indexOf("Sources"), "the game card is above the record");
});
