import { strict as assert } from "node:assert";
import { test } from "node:test";

import { CLAIMED_CEILING } from "../src/wall/allocator.js";
import { checkSource, hiddenOn, saveSnapshot, settle, type DayRow, type SourceRow, type StoryRow } from "../src/wall/check.js";
import type { Fetched } from "../src/wall/page.js";
import { HOLD_MS } from "../src/wall/pool.js";

const NOW = "2026-09-09T20:00:00.000Z";
const EARLIER = new Date(Date.parse(NOW) - HOLD_MS - 60_000).toISOString();
const JUST_NOW = new Date(Date.parse(NOW) - 60_000).toISOString();

const DAY: DayRow = {
  wall_date: "2026-09-09",
  opens_at: "2026-09-08T04:00:00Z", live_at: "2026-09-09T04:00:00Z", closes_at: "2026-09-11T04:00:00Z", closed_at: null,
};

const OWNERS = [
  { domain: "npr.org", owner: "National Public Radio" },
  { domain: "cnn.com", owner: "Warner Bros. Discovery" },
  { domain: "nbcnews.com", owner: "Comcast" },
  { domain: "cnbc.com", owner: "Comcast" },
];

const A_PERSON = "11111111-1111-1111-1111-111111111111";

function story(id: string, overrides: Partial<StoryRow> = {}): StoryRow {
  return {
    id, wall_date: "2026-09-09", submitted_at: EARLIER, submitted_by: A_PERSON, status: "pool", tier: "claimed", support: 0, priority: 0, placed_at: null,
    anchor_mx: null, anchor_my: null, w_modules: null, h_modules: null, ...overrides,
  };
}

function source(id: string, storyId: string, url: string, overrides: Partial<SourceRow> = {}): SourceRow {
  return {
    id, story_id: storyId, url, owner: "", quotation: "Five tankers were hit and sunk on Tuesday morning.",
    verified_at: NOW, is_primary_doc: false, imported: false, ...overrides,
  };
}

const PAGE = `<html><head><title>A page</title>
<meta property="og:description" content="Five tankers were hit &amp; sunk on Tuesday morning."></head>
<body><script>var x = "Five tankers were struck";</script>
<p>The   U.S. military said five   tankers were hit and sunk on
Tuesday morning.</p></body></html>`;

function fetched(status: number | null, body: string | null): Fetched {
  return { status, body, finalUrl: status === null ? null : "https://npr.org/a", detail: status === null ? "no answer within 15 seconds" : `${status}` };
}

// ---------------------------------------------------------------------------
// Quotation checks
// ---------------------------------------------------------------------------

test("an exact quotation passes, and verified_at becomes the check time", () => {
  const s = source("s1", "a", "https://npr.org/a", { quotation: "five tankers were hit and sunk on Tuesday morning.", verified_at: null });
  const judged = checkSource(s, fetched(200, PAGE), NOW);
  assert.equal(judged.checks.length, 2);
  assert.deepEqual(judged.checks.map((c) => [c.kind, c.passed]), [["resolves", true], ["quotation", true]]);
  assert.equal(judged.verifiedAt, NOW);
});

test("whitespace is folded on both sides and entities are decoded, and nothing else is forgiven", () => {
  const folded = source("s1", "a", "https://npr.org/a", { quotation: "Five tankers were hit & sunk on\n\nTuesday morning." });
  assert.equal(checkSource(folded, fetched(200, PAGE), NOW).verifiedAt, NOW);
  const cased = source("s1", "a", "https://npr.org/a", { quotation: "five tankers were hit & sunk on tuesday morning." });
  assert.equal(checkSource(cased, fetched(200, PAGE), NOW).verifiedAt, null);
});

test("a paraphrase fails and clears verified_at, with a row that says so", () => {
  const s = source("s1", "a", "https://npr.org/a", { quotation: "Five tankers were struck and sunk on Tuesday morning." });
  const judged = checkSource(s, fetched(200, PAGE), NOW);
  assert.deepEqual(judged.checks.map((c) => [c.kind, c.passed]), [["resolves", true], ["quotation", false]]);
  assert.equal(judged.verifiedAt, null);
  assert.match(judged.checks[1]!.detail, /does not contain/);
});

test("text inside a script is not the page's text", () => {
  const s = source("s1", "a", "https://npr.org/a", { quotation: "Five tankers were struck" });
  assert.equal(checkSource(s, fetched(200, PAGE), NOW).verifiedAt, null);
});

test("a 404, a timeout and a paywall each write two failing rows and clear verified_at", () => {
  for (const f of [fetched(404, "<html>not found</html>"), fetched(null, null), fetched(403, "<html>subscribe</html>")]) {
    const judged = checkSource(source("s1", "a", "https://npr.org/a"), f, NOW);
    assert.equal(judged.checks[0]!.kind, "resolves");
    assert.equal(judged.checks[0]!.passed, false);
    assert.equal(judged.checks[0]!.http_status, f.status);
    assert.equal(judged.checks[1]!.kind, "quotation");
    assert.equal(judged.checks[1]!.passed, false);
    assert.equal(judged.verifiedAt, null);
  }
});

test("a page that resolves but has lost the quotation gets a passing resolves row and a failing quotation row", () => {
  const judged = checkSource(source("s1", "a", "https://npr.org/a"), fetched(200, "<html><p>The story was rewritten.</p></html>"), NOW);
  assert.deepEqual(judged.checks.map((c) => c.passed), [true, false]);
});

// ---------------------------------------------------------------------------
// Tiers
// ---------------------------------------------------------------------------

test("two verified sources under different owners reach reported", () => {
  const settled = settle(DAY, [story("a")], [
    source("s1", "a", "https://www.npr.org/x"),
    source("s2", "a", "https://edition.cnn.com/y"),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.tier, "reported");
});

test("two verified sources under one owner stay claimed", () => {
  const settled = settle(DAY, [story("a")], [
    source("s1", "a", "https://www.nbcnews.com/x"),
    source("s2", "a", "https://www.cnbc.com/y"),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.tier, undefined, "claimed already, so nothing to write");
});

test("an unverified second source counts for nothing", () => {
  const settled = settle(DAY, [story("a")], [
    source("s1", "a", "https://www.npr.org/x"),
    source("s2", "a", "https://edition.cnn.com/y", { verified_at: null }),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.tier, undefined);
});

test("seen directly needs a source a person marked as the thing itself, with a verified quotation", () => {
  const marked = settle(DAY, [story("a")], [source("s1", "a", "https://nasa.gov/x", { is_primary_doc: true })], OWNERS, NOW);
  assert.equal(marked.stories.find((u) => u.id === "a")?.tier, "seen_direct");

  const unverified = settle(DAY, [story("a")], [source("s1", "a", "https://nasa.gov/x", { is_primary_doc: true, verified_at: null })], OWNERS, NOW);
  assert.equal(unverified.stories.find((u) => u.id === "a")?.tier, undefined);

  const notMarked = settle(DAY, [story("a")], [source("s1", "a", "https://nasa.gov/x")], OWNERS, NOW);
  assert.equal(notMarked.stories.find((u) => u.id === "a")?.tier, undefined, "a host name never earns the tier");
});

test("a tier that falls is written down too", () => {
  const settled = settle(DAY, [story("a", { tier: "reported" })], [
    source("s1", "a", "https://www.npr.org/x"),
    source("s2", "a", "https://edition.cnn.com/y", { verified_at: null }),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.tier, "claimed");
});

test("owners are resolved through the table and corrected on the source, and an unknown domain is its own owner", () => {
  const settled = settle(DAY, [story("a")], [
    source("s1", "a", "https://edition.cnn.com/y", { owner: "cnn.com" }),
    source("s2", "a", "https://example.org/z", { owner: "example.org" }),
  ], OWNERS, NOW);
  assert.deepEqual(settled.owners, [{ id: "s1", owner: "Warner Bros. Discovery" }]);
});

// ---------------------------------------------------------------------------
// Graduation and placement
// ---------------------------------------------------------------------------

test("a single source story graduates after the hold, and not before", () => {
  const sources = [source("s1", "a", "https://www.npr.org/x")];
  const early = settle(DAY, [story("a", { support: 1, submitted_at: JUST_NOW })], sources, OWNERS, NOW);
  assert.equal(early.stories.length, 0);
  assert.equal(early.snapshot, null);

  const held = settle(DAY, [story("a", { support: 1, submitted_at: EARLIER })], sources, OWNERS, NOW);
  const a = held.stories.find((u) => u.id === "a")!;
  assert.equal(a.status, "placed");
  assert.equal(a.placed_at, NOW);
  // The pie: the one story on the board is the whole board. Section 18.
  assert.deepEqual([a.anchor_mx, a.anchor_my, a.w_modules, a.h_modules], [0, 0, 16, 16]);
  assert.equal(held.snapshot?.board.tiles.length, 1);
});

test("two independently owned verified sources place at once, without the hold", () => {
  const settled = settle(DAY, [story("a", { support: 1, submitted_at: JUST_NOW })], [
    source("s1", "a", "https://www.npr.org/x"),
    source("s2", "a", "https://edition.cnn.com/y"),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.status, "placed");
});

test("a story with evidence and no support waits, which is how tomorrow's date waits", () => {
  const settled = settle(DAY, [story("a", { support: 0 })], [
    source("s1", "a", "https://www.npr.org/x"),
    source("s2", "a", "https://edition.cnn.com/y"),
  ], OWNERS, NOW);
  assert.equal(settled.stories.find((u) => u.id === "a")?.status, undefined);
  assert.equal(settled.snapshot, null);
});

test("a story that never verifies never leaves the pool, however long it waits and however many boosts it has", () => {
  // A 404, a timeout or a paywall: the quotation is never found, so
  // verified_at stays null. The hold in pool.ts would let a one source story
  // through after twelve hours, but the hold is for a source that verified
  // and was not confirmed a second way. No verified source is no evidence.
  const settled = settle(DAY, [story("a", { support: 30, submitted_at: "2026-09-01T00:00:00Z" })],
    [source("s1", "a", "https://www.npr.org/x", { verified_at: null })], OWNERS, NOW);
  assert.equal(settled.stories.length, 0);
  assert.equal(settled.snapshot, null);
});

test("placed stories are cut afresh as a pie by their shares; the snapshot is the whole board, and it is full", () => {
  const stories = [
    story("a", { status: "placed", support: 20, placed_at: EARLIER, anchor_mx: 8, anchor_my: 7, w_modules: 1, h_modules: 1, tier: "reported" }),
    story("b", { status: "placed", support: 1, placed_at: JUST_NOW, anchor_mx: 9, anchor_my: 7, w_modules: 5, h_modules: 3 }),
  ];
  const settled = settle(DAY, stories, [
    source("s1", "a", "https://www.npr.org/x"), source("s2", "a", "https://edition.cnn.com/y"),
    source("s3", "b", "https://www.npr.org/z"),
  ], OWNERS, NOW);
  const a = settled.stories.find((u) => u.id === "a")!;
  const b = settled.stories.find((u) => u.id === "b")!;
  // Twenty buzzes against one: a holds twelve plus twenty of twenty one
  // shares of the rest, which the bands cut to about seven eighths of the
  // board. The stored rectangles decided nothing. Section 18.
  assert.equal(a.w_modules! * a.h_modules! + b.w_modules! * b.h_modules!, 256, "the board is full");
  assert.ok(a.w_modules! * a.h_modules! >= 200, `${a.w_modules! * a.h_modules!}`);
  assert.equal(a.placed_at, undefined, "an already placed story keeps its placed_at");
  assert.equal(settled.snapshot?.board.tiles.length, 2);
});

test("the pie has no tier ceiling: a claimed story alone is the whole board", () => {
  // Section 5's cap was withdrawn in section 18 and the reason is written
  // there. CLAIMED_CEILING still bounds the growth engine.
  const settled = settle(DAY, [story("a", { support: 500 })], [source("s1", "a", "https://www.npr.org/x")], OWNERS, NOW);
  const a = settled.stories.find((u) => u.id === "a")!;
  assert.equal(a.w_modules! * a.h_modules!, 256);
  assert.ok(CLAIMED_CEILING < 256);
});

test("a story beyond the twelve becomes overflow, keeps placed_at, and is offered again next run; one the pie moves off gives up its rectangle", () => {
  // A full board of stories with more support than the newcomer; the one
  // past the cap is overflow. Sixty since September 22, 2026, section 27,
  // because that is what the board holds now.
  const full: StoryRow[] = [];
  for (let n = 0; n < 60; n++) {
    full.push(story(`f${String(n).padStart(2, "0")}`, {
      status: "placed", support: 10, placed_at: EARLIER,
      anchor_mx: (n % 8) * 2, anchor_my: Math.floor(n / 8) * 2, w_modules: 2, h_modules: 2,
    }));
  }
  const late = story("late", { support: 5 });
  const sources = [...full.map((s) => source(`src-${s.id}`, s.id, "https://www.npr.org/x")), source("src-late", "late", "https://www.npr.org/late")];

  const first = settle(DAY, [...full, late], sources, OWNERS, NOW);
  const l = first.stories.find((u) => u.id === "late")!;
  assert.equal(l.status, "overflow");
  assert.equal(l.placed_at, NOW);
  assert.deepEqual(first.snapshot?.board.overflow, ["late"]);

  // Next run: still overflow, and nothing is written for it because nothing changed.
  const second = settle(DAY, [...full, { ...late, status: "overflow", placed_at: NOW }], sources, OWNERS, "2026-09-09T20:15:00.000Z");
  assert.equal(second.stories.find((u) => u.id === "late"), undefined);
  assert.deepEqual(second.snapshot?.board.overflow, ["late"]);

  // Backed past the weakest tile, it takes the board and that tile gives
  // its rectangle up, so nothing draws a stale one.
  const third = settle(DAY, [...full, { ...late, status: "overflow", placed_at: NOW, support: 11 }], sources, OWNERS, "2026-09-09T20:30:00.000Z");
  assert.equal(third.stories.find((u) => u.id === "late")?.status, "placed");
  const bumped = third.stories.find((u) => u.status === "overflow")!;
  assert.ok(bumped, "one of the twelve came off");
  assert.deepEqual([bumped.anchor_mx, bumped.anchor_my, bumped.w_modules, bumped.h_modules], [null, null, null, null]);
});

test("a story stamped false keeps its exact rectangle and grows by nothing", () => {
  const stories = [
    story("f", { status: "false", support: 500, tier: "reported", placed_at: EARLIER, anchor_mx: 8, anchor_my: 7, w_modules: 1, h_modules: 1 }),
  ];
  const settled = settle(DAY, stories, [], OWNERS, NOW);
  assert.equal(settled.stories.length, 0);
  assert.deepEqual(settled.snapshot?.board.tiles[0], { story_id: "f", mx: 8, my: 7, w: 1, h: 1, support: 500, tier: "reported" });
});

test("the snapshot carries the scores the board was cut with, by story, and only for stories that have one", () => {
  // docs/the-wall.md section 21: the live hive page reads these off the
  // newest snapshot so its own copy of the allocator is handed the numbers
  // this run was. A story with no score is absent rather than written as
  // nought, which is what the allocator reads a missing score as.
  const stories = [
    story("a", { status: "placed", placed_at: EARLIER, anchor_mx: 0, anchor_my: 0, w_modules: 4, h_modules: 3, subject_kind: "historical_event", subject_id: "13857" }),
    story("b", { status: "overflow", placed_at: EARLIER, subject_kind: "historical_event", subject_id: "2" }),
    story("c", { status: "placed", placed_at: EARLIER, anchor_mx: 4, anchor_my: 0, w_modules: 4, h_modules: 3 }),
  ];
  const scores = new Map([["historical_event:13857", 99], ["historical_event:2", 29]]);
  const settled = settle(DAY, stories, [
    source("s1", "a", "https://en.wikipedia.org/wiki/A", { imported: true }),
    source("s2", "b", "https://en.wikipedia.org/wiki/B", { imported: true }),
    source("s3", "c", "https://www.npr.org/z"),
  ], OWNERS, NOW, scores);
  assert.deepEqual(settled.snapshot?.board.scores, { a: 99, b: 29 });
});

// ---------------------------------------------------------------------------
// The song in your head, docs/the-wall.md section 31
// ---------------------------------------------------------------------------

test("a song answer is placed on the tick after its first answer, seen directly, like any backed story", () => {
  // Filed by wall_answer_song with no submitter, one imported source at
  // Apple marked as the thing itself, and the answer's own free buzz.
  const settled = settle(DAY, [story("song", { submitted_by: null, submitted_at: JUST_NOW, support: 1, subject_kind: "answer", subject_id: "1738363970", outlet: "Apple Music" })], [
    source("s1", "song", "https://music.apple.com/us/album/espresso/1738363766?i=1738363970", { is_primary_doc: true, imported: true }),
  ], OWNERS, NOW);
  const u = settled.stories.find((x) => x.id === "song");
  assert.equal(u?.tier, "seen_direct");
  assert.equal(u?.status, "placed", "an answer does not wait out the twelve hour hold: the song is the thing itself");
});

test("a song every answer was taken back from waits in the pool rather than taking a tile", () => {
  const settled = settle(DAY, [story("song", { submitted_by: null, submitted_at: JUST_NOW, support: 0, subject_kind: "answer", subject_id: "1738363970", outlet: "Apple Music" })], [
    source("s1", "song", "https://music.apple.com/us/album/espresso/1738363766?i=1738363970", { is_primary_doc: true, imported: true }),
  ], OWNERS, NOW);
  const u = settled.stories.find((x) => x.id === "song");
  assert.equal(u?.status, undefined, "nothing placed");
  assert.equal(u?.placed_at, undefined);
  assert.equal(settled.snapshot, null, "and nothing else on the date, so no board");
});

test("a suggestion is placed on the tick after it is made, and one taken back waits, while unbuzzed history never takes the board", () => {
  // Filed by wall_suggest_topic with no submitter, one imported source at
  // Wikipedia, and the suggester's own free buzz. Section 32.
  const wiki = (id: string): ReturnType<typeof source> =>
    source(`s-${id}`, id, "https://en.wikipedia.org/wiki/Hurricane_Milton", { imported: true });
  const settled = settle(DAY, [
    story("idea", { submitted_by: null, submitted_at: JUST_NOW, support: 1, subject_kind: "suggestion", subject_id: "Q130428849", outlet: "Wikipedia" }),
    story("gone", { submitted_by: null, submitted_at: JUST_NOW, support: 0, subject_kind: "suggestion", subject_id: "Q35637", outlet: "Wikipedia" }),
    story("legend", { submitted_by: null, submitted_at: JUST_NOW, support: 0, subject_kind: "person", subject_id: "Q937", outlet: "wikidata.org", priority: 2 }),
  ], [wiki("idea"), wiki("gone"), source("s-legend", "legend", "https://www.wikidata.org/wiki/Q937", { imported: true })], OWNERS, NOW);
  assert.equal(settled.stories.find((x) => x.id === "idea")?.status, "placed", "a suggestion does not wait out the hold: a reader asked for it");
  assert.equal(settled.stories.find((x) => x.id === "gone")?.status, undefined, "a suggestion every buzz was taken back from waits in the pool");
  const legend = settled.stories.find((x) => x.id === "legend");
  assert.notEqual(legend?.status, "placed", "an unbuzzed legend waits in the museum");
});

test("the hidden stories are read on their own, and a read that fails hides nothing", async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify([{ id: "h1" }]), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    assert.deepEqual([...await hiddenOn({ url: "https://project.example", key: "k" }, "2026-10-03")], ["h1"]);
    // Before the song migration the column does not exist and PostgREST
    // answers 400. The worker carries on as it did.
    const said: string[] = [];
    globalThis.fetch = (async () => new Response('{"message":"column wall_stories.hidden_at does not exist"}', { status: 400 })) as typeof fetch;
    assert.deepEqual([...await hiddenOn({ url: "https://project.example", key: "k" }, "2026-10-03", (line) => said.push(line))], []);
    assert.match(said[0] ?? "", /none are skipped this run/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a changed board is written before the date's older ones are dropped, and an unchanged one touches nothing", async () => {
  const realFetch = globalThis.fetch;
  const db = { url: "https://project.example", key: "k" };
  const board = { tiles: [], overflow: ["a"], scores: {}, buried: [] };
  const calls: string[] = [];
  let stored: unknown[] = [{ board: { tiles: [], overflow: [] } }];
  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${String(url)}`);
      return method === "GET" ? new Response(JSON.stringify(stored), { status: 200 }) : new Response(null, { status: 204 });
    }) as typeof fetch;
    const snapshot = { wall_date: "2026-12-21", taken_at: "2026-12-21T10:00:00.000Z", reason: "tick" as const, board };
    await saveSnapshot(db, snapshot);
    assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["GET", "POST", "DELETE"]);
    assert.ok(calls[2]!.endsWith("wall_snapshots?wall_date=eq.2026-12-21&taken_at=lt.2026-12-21T10%3A00%3A00.000Z"), "only this date, only older");
    calls.length = 0;
    stored = [{ board }];
    await saveSnapshot(db, snapshot);
    assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["GET"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
