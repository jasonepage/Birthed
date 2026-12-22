// The checker. docs/the-wall.md section 5, and section 12 for what this
// session decided.
//
//   node dist/src/wall/check.js                # every open date
//   node dist/src/wall/check.js --date 2026-09-09
//   node dist/src/wall/check.js --dry          # read and report, write nothing
//
// Runs on the worker's schedule, every hour, beside the news
// seeder. For every source on every open wall that recheck.ts says is due,
// it fetches the page and judges a check of kind resolves, then tests
// whether the page contains the stored quotation by exact string match and
// judges a check of kind quotation. Exact match only. No model is ever asked
// whether a quotation matches, and a quotation is never rewritten to make it
// match. verified_at is set only by a passing quotation check and is cleared
// by a failing one, on every read, whether or not the read is written down.
// A read whose result differs from the last recorded one is always written;
// a page that changes after a pass gets a new failing row and the old row is
// never edited. A read that says what the last row already says is written
// only as an occasional heartbeat, so a receipt stays a receipt. The
// schedule and the heartbeat are recheck.ts, with the reasons.
//
// Then, per story, it recomputes the tier through tierFor, graduates stories
// out of the pool under the pool rules including HOLD_HOURS, and hands the
// date to the allocator. A story that finds no room becomes overflow and is
// tried again on the next run. A story stamped false keeps its rectangle and
// is never grown.
//
// Two halves. checkSource and settle are pure and tested, as is the policy
// in recheck.ts; run is the glue that reads, fetches and writes.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadConfig, loadDotEnv } from "../config.js";
import { allocate, type Rect, type StoryInput, type Tier } from "./allocator.js";
import { insert, remove, rows, update, type Db } from "./db.js";
import { HostSilence, fetchPage, ownerOf, pageContains, type Fetched, type OwnerRow } from "./page.js";
import { eligibleForWall, tierFor } from "./pool.js";
import { NEVER_CHECKED, dueForCheck, shouldRecord, summarize } from "./recheck.js";
import { scoreEvents, type ReachRow, type ScoredEventRow } from "./points.js";
import { coverageScores } from "./coverage.js";
import { trialsAt } from "./trial.js";
import { outletOf } from "./url.js";

// ---------------------------------------------------------------------------
// Rows as the database holds them
// ---------------------------------------------------------------------------

export type Status = "pool" | "placed" | "overflow" | "false";

export interface DayRow {
  wall_date: string;
  opens_at: string;
  live_at: string;
  closes_at: string;
  closed_at: string | null;
}

export interface StoryRow {
  id: string;
  wall_date: string;
  submitted_at: string;
  submitted_by: string | null;
  status: Status;
  tier: Tier;
  support: number;
  priority: number;
  /** The imported row this story stands for, or null for the day's news. Read by the allocator's variety pass. */
  subject_kind?: string | null;
  /** The imported row's own identifier, so its score can be looked up. */
  subject_id?: string | null;
  outlet?: string;
  placed_at: string | null;
  anchor_mx: number | null;
  anchor_my: number | null;
  w_modules: number | null;
  h_modules: number | null;
}

export interface SourceRow {
  id: string;
  story_id: string;
  url: string;
  owner: string;
  quotation: string;
  verified_at: string | null;
  is_primary_doc: boolean;
  /** The importer read this page once; the checker leaves it alone. */
  imported: boolean;
}

export interface CheckRow {
  source_id: string;
  checked_at: string;
  kind: "resolves" | "quotation";
  passed: boolean;
  http_status: number | null;
  detail: string;
}

// ---------------------------------------------------------------------------
// One source, one fetch, two checks
// ---------------------------------------------------------------------------

export interface Judgement {
  checks: CheckRow[];
  /** What verified_at becomes: the check time on a pass, null on a fail. */
  verifiedAt: string | null;
}

/**
 * What one fetch says about one source. Always two rows: the page answered
 * or did not, and the page contains the quotation or does not. A page that
 * could not be read cannot contain anything, so that is a failed quotation
 * check too, and verified_at is cleared until a later run finds it again.
 */
export function checkSource(source: SourceRow, fetched: Fetched, at: string): Judgement {
  const resolves = fetched.status !== null && fetched.status >= 200 && fetched.status < 400;
  const checks: CheckRow[] = [{
    source_id: source.id,
    checked_at: at,
    kind: "resolves",
    passed: resolves,
    http_status: fetched.status,
    detail: fetched.detail,
  }];

  let contains = false;
  let detail: string;
  if (!resolves || fetched.body === null) {
    detail = "the page could not be read, so the quotation could not be checked";
  } else if (pageContains(fetched.body, source.quotation)) {
    contains = true;
    detail = "the page contains the quotation, exactly";
  } else {
    detail = "the page does not contain the quotation, exactly";
  }
  checks.push({
    source_id: source.id,
    checked_at: at,
    kind: "quotation",
    passed: contains,
    http_status: fetched.status,
    detail,
  });

  return { checks, verifiedAt: contains ? at : null };
}

// ---------------------------------------------------------------------------
// Settling a date: tiers, graduation, placement
// ---------------------------------------------------------------------------

export interface StoryUpdate {
  id: string;
  tier?: Tier;
  status?: Status;
  placed_at?: string | null;
  anchor_mx?: number | null;
  anchor_my?: number | null;
  w_modules?: number | null;
  h_modules?: number | null;
}

export interface SourceOwnerUpdate {
  id: string;
  owner: string;
}

export interface Snapshot {
  wall_date: string;
  taken_at: string;
  reason: "tick";
  board: {
    tiles: Array<{ story_id: string; mx: number; my: number; w: number; h: number; support: number; tier: Tier }>;
    overflow: string[];
    /**
     * The panel's points for every story the allocator was handed that has
     * any, by story id. docs/the-wall.md section 21: the live hive page runs
     * the same allocator in the browser between ticks, and it reads these
     * off the newest snapshot so it cuts the pie from the numbers this run
     * did. A story with no score is absent, which the page reads as nought,
     * the same as the allocator does.
     */
    scores: Record<string, number>;
    /** The stories the hive had buried when this was taken. October 19, 2026. */
    buried?: string[];
  };
}

export interface Settled {
  stories: StoryUpdate[];
  owners: SourceOwnerUpdate[];
  snapshot: Snapshot | null;
}

function rectOf(story: StoryRow): Rect | null {
  if (story.anchor_mx === null || story.anchor_my === null || story.w_modules === null || story.h_modules === null) {
    return null;
  }
  return { mx: story.anchor_mx, my: story.anchor_my, w: story.w_modules, h: story.h_modules };
}

function sameRect(a: Rect | null, b: Rect): boolean {
  return a !== null && a.mx === b.mx && a.my === b.my && a.w === b.w && a.h === b.h;
}

/**
 * One date, after its sources have been checked. Pure.
 *
 * Owners are resolved through the ownership table from each source's host
 * and written back when they differ, so an edit to the table reaches the
 * receipts. The tier is what tierFor says the sources earn, with seen
 * directly only when a source a person marked as the thing itself has a
 * verified quotation. A pool story with enough evidence and enough support
 * is handed to the allocator alongside everything already placed; what
 * finds no room is overflow and is offered again next run. A false story is
 * laid down at its rectangle and grown by nothing.
 */
export function settle(
  day: DayRow,
  stories: StoryRow[],
  sources: SourceRow[],
  owners: OwnerRow[],
  now: string,
  /** The curation panel's points by "kind:id", from scoreEvents. Optional so the tests that are not about order need not build one. */
  scores: Map<string, number> = new Map(),
  /**
   * The stories the hive has buried by now, October 19, 2026 (trial.ts).
   * They go to no board: a placed one gives its rectangle up and waits as
   * overflow, and the date page draws it in the graveyard.
   */
  buried: ReadonlySet<string> = new Set(),
): Settled {
  // The editor's score for the story itself, when it has one, September 22,
  // 2026; the panel's points for its subject stand in until then. Keyed by
  // "story:<id>" so a news story, which has no subject, can carry one.
  const scoreOf = (story: StoryRow): number | undefined =>
    scores.get(`story:${story.id}`) ?? (story.subject_kind && story.subject_id ? scores.get(`${story.subject_kind}:${story.subject_id}`) : undefined);
  const updates = new Map<string, StoryUpdate>();
  const touch = (id: string): StoryUpdate => {
    const existing = updates.get(id);
    if (existing) return existing;
    const made: StoryUpdate = { id };
    updates.set(id, made);
    return made;
  };

  const ownerUpdates: SourceOwnerUpdate[] = [];
  const byStory = new Map<string, Array<{ owner: string; verified: boolean; primary: boolean }>>();
  for (const source of sources) {
    const owner = ownerOf(owners, outletOf(source.url));
    if (owner !== source.owner) ownerUpdates.push({ id: source.id, owner });
    const list = byStory.get(source.story_id) ?? [];
    list.push({ owner, verified: source.verified_at !== null, primary: source.is_primary_doc });
    byStory.set(source.story_id, list);
  }

  const input: StoryInput[] = [];
  for (const story of stories) {
    const its = byStory.get(story.id) ?? [];
    const rect = rectOf(story);

    if (buried.has(story.id) && story.status !== "false") {
      if (story.status === "placed") {
        const u = touch(story.id);
        u.status = "overflow";
        u.anchor_mx = null; u.anchor_my = null; u.w_modules = null; u.h_modules = null;
      }
      continue;
    }

    if (story.status === "false") {
      // Stamped. Keeps its exact rectangle, earns nothing, grows nowhere.
      if (rect !== null) input.push({ id: story.id, tier: story.tier, support: 0, placedAt: story.placed_at ?? story.submitted_at, anchor: rect, frozen: true });
      continue;
    }

    const seenDirect = its.some((s) => s.primary && s.verified);
    const tier = tierFor(its, seenDirect);
    if (tier !== story.tier) touch(story.id).tier = tier;

    if (story.status === "pool") {
      // No verified source, no evidence at all. The hold in pool.ts is for
      // a story whose one source says what the tile says and nobody has
      // confirmed it a second way; a dead link, a paywall or a rewritten
      // page is not a source that waited long enough, it is no source. So a
      // story that never verifies never leaves the pool. Section 12.
      if (!its.some((s) => s.verified)) continue;
      // A song nobody holds any more, every answer taken back inside its
      // thirty seconds, waits in the pool: a song is on the hive because it
      // is in somebody's head. docs/the-wall.md section 31. A suggestion
      // taken back the same way waits too, section 32.
      if ((story.subject_kind === "answer" || story.subject_kind === "suggestion") && story.support < 1) continue;
      if (!eligibleForWall({ support: story.support, submittedAt: story.submitted_at, submittedBy: story.submitted_by }, its, now)) continue;
      touch(story.id).placed_at = now;
      input.push({ id: story.id, tier, support: story.support, priority: story.priority, score: scoreOf(story), placedAt: now, anchor: null,
                   subjectKind: story.subject_kind ?? null, outlet: story.outlet });
      continue;
    }

    // placed or overflow: placed_at is when it earned its place, and an
    // overflow story keeps that so it is considered in the order it earned
    // rather than as new each run. Only a placed story carries its
    // rectangle in: since the pie, a story can leave the board, and a
    // rectangle it held once is not a claim on the board now.
    input.push({ id: story.id, tier, support: story.support, priority: story.priority, score: scoreOf(story), placedAt: story.placed_at ?? story.submitted_at,
                 anchor: story.status === "placed" ? rect : null, subjectKind: story.subject_kind ?? null, outlet: story.outlet });
  }

  if (input.length === 0) {
    return { stories: [...updates.values()], owners: ownerUpdates, snapshot: null };
  }

  const result = allocate(input);
  const byId = new Map(stories.map((s) => [s.id, s]));

  for (const placed of result.placed) {
    const story = byId.get(placed.id)!;
    if (story.status === "false") continue;
    const rect = { mx: placed.mx, my: placed.my, w: placed.w, h: placed.h };
    if (story.status === "placed" && sameRect(rectOf(story), rect)) continue;
    const u = touch(story.id);
    u.status = "placed";
    u.anchor_mx = rect.mx;
    u.anchor_my = rect.my;
    u.w_modules = rect.w;
    u.h_modules = rect.h;
  }
  for (const id of result.overflow) {
    const story = byId.get(id)!;
    if (story.status === "overflow") continue;
    const u = touch(id);
    u.status = "overflow";
    // A story the pie moved off the board gives its rectangle up, so
    // nothing reads a stale one.
    if (rectOf(story) !== null) { u.anchor_mx = null; u.anchor_my = null; u.w_modules = null; u.h_modules = null; }
  }

  const supportOf = new Map(stories.map((s) => [s.id, s.support]));
  const tierOf = (id: string): Tier => updates.get(id)?.tier ?? byId.get(id)!.tier;
  const scoresOut: Record<string, number> = {};
  for (const story of input) {
    if (typeof story.score === "number" && story.score > 0) scoresOut[story.id] = story.score;
  }
  const snapshot: Snapshot = {
    wall_date: day.wall_date,
    taken_at: now,
    reason: "tick",
    board: {
      tiles: result.placed.map((p) => ({
        story_id: p.id, mx: p.mx, my: p.my, w: p.w, h: p.h, support: supportOf.get(p.id) ?? 0, tier: tierOf(p.id),
      })),
      overflow: result.overflow,
      scores: scoresOut,
      buried: [...buried],
    },
  };

  return { stories: [...updates.values()], owners: ownerUpdates, snapshot };
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

export interface RunReport {
  dates: string[];
  sourcesChecked: number;
  /** Sources the schedule left alone this run. Imported sources are not counted either way. */
  sourcesWaiting: number;
  /** Sources that were due but whose host had already gone silent twice this run. Nothing is written for them. */
  sourcesSilenced: number;
  /** Check rows written, across every date. */
  checksWritten: number;
  verified: number;
  failed: number;
  graduated: number;
  overflow: number;
  retiered: number;
}

/** The columns of a check row the schedule reads. */
type HistoryRow = Pick<CheckRow, "source_id" | "kind" | "checked_at" | "passed">;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The curation panel's points for every history event on a date, read from
 * the same rows the panel reads: the events with their subjects, the reach
 * measured on those subjects, Wikipedia's picks and the lead lines. A read
 * that fails costs the scores and nothing else: the board is then ordered
 * by priority and arrival, the way it was before scores existed, and the
 * log says so rather than the tick failing.
 */
export async function scoresFor(db: Db, wallDate: string, log: (line: string) => void): Promise<Map<string, number>> {
  const [, m, d] = wallDate.split("-").map(Number) as [number, number, number];
  try {
    const events = await rows<ScoredEventRow>(db, `historical_events?select=id,event_year,subject_url&event_month=eq.${m}&event_day=eq.${d}`);
    const urls = [...new Set(events.map((e) => e.subject_url).filter((u): u is string => u !== null))];
    const reach: ReachRow[] = [];
    for (const batch of chunk(urls, 60)) {
      reach.push(...await rows<ReachRow>(db, `article_reach?select=source_url,views_year,views_on_date_low,views_median_day,error&source_url=in.(${batch.map((u) => `"${encodeURIComponent(u)}"`).join(",")})`));
    }
    const selected = await rows<{ event_year: number }>(db, `selected_anniversaries?select=event_year&event_month=eq.${m}&event_day=eq.${d}`);
    const leads = await rows<{ subject_id: string }>(db, `lead_lines?select=subject_id&subject_kind=eq.historical_event&event_month=eq.${m}&event_day=eq.${d}`);
    const scores = scoreEvents(events, reach, new Set(selected.map((s) => s.event_year)), new Set(leads.map((l) => l.subject_id)));
    const measured = reach.filter((r) => r.error === null && r.views_on_date_low !== null).length;
    // The editor's one to ten on each story, as a number on the panel's
    // scale: a ten is a hundred, the top of what a history row can reach,
    // so the two orderings are comparable where a story has no score yet.
    // One buzz beats all of this; the allocator weights by support wherever
    // anybody has buzzed.
    const rated = await rows<{ id: string; interest: number }>(db, `wall_stories?select=id,interest&wall_date=eq.${wallDate}&interest=not.is.null`);
    // The day's news, by how much of the day's news it is part of, October
    // 18, 2026 (coverage.ts). Without it every news story scored nothing and
    // the first eight the feeds sent after midnight held the board all day.
    // An editor's score, where one is left from before the model came off,
    // still wins.
    const news = await rows<{ id: string; headline: string; outlet: string; submitted_at: string }>(db, `wall_stories?select=id,headline,outlet,submitted_at&wall_date=eq.${wallDate}&subject_kind=is.null`);
    for (const [id, score] of coverageScores(news.map((n) => ({ id: n.id, headline: n.headline, outlet: n.outlet, submittedAt: n.submitted_at })))) scores.set(`story:${id}`, score);
    for (const r of rated) scores.set(`story:${r.id}`, r.interest * 10);
    log(`wall scores ${wallDate}: ${scores.size - rated.length - news.length} history rows scored, ${urls.length} name an article, ${measured} of those measured, ${news.length} news stories scored by coverage, ${rated.length} by the editor`);
    return scores;
  } catch (error: unknown) {
    log(`wall scores ${wallDate}: could not be read, so the board is ordered by priority alone this run: ${error instanceof Error ? error.message : error}`);
    return new Map();
  }
}

/**
 * The stories the hive has buried on a date by an instant, October 19,
 * 2026: the trial replayed from the buzz rows and the sting rows
 * (trial.ts). A read that fails, which it does before the sting migration,
 * is nothing buried, and the board is cut as it was.
 */
export async function buriedOn(db: Db, day: Pick<DayRow, "wall_date" | "closes_at" | "closed_at">, at: string, log: (line: string) => void = () => {}): Promise<Set<string>> {
  try {
    const stings = await rows<{ story_id: string; cast_at: string }>(db, `wall_stings?select=story_id,cast_at&wall_date=eq.${day.wall_date}&order=cast_at.asc,id.asc`);
    if (stings.length === 0) return new Set();
    const boosts = await rows<{ story_id: string; units: number; cast_at: string }>(db, `wall_boosts?select=story_id,units,cast_at&wall_date=eq.${day.wall_date}&order=cast_at.asc,id.asc`);
    const states = trialsAt(
      boosts.map((b) => ({ storyId: b.story_id, at: b.cast_at, units: b.units })),
      stings.map((x) => ({ storyId: x.story_id, at: x.cast_at })),
      Date.parse(at),
      day.closed_at ?? day.closes_at,
    );
    const buried = new Set([...states].filter(([, st]) => st.phase === "buried").map(([id]) => id));
    if (buried.size > 0) log(`wall trials ${day.wall_date}: ${buried.size} buried by the hive`);
    return buried;
  } catch (error: unknown) {
    log(`wall trials ${day.wall_date}: could not be read, so nothing is buried this run: ${error instanceof Error ? error.message.slice(0, 120) : error}`);
    return new Set();
  }
}

/**
 * The stories a curator hid on a date, docs/the-wall.md section 31. Read on
 * their own rather than as a filter on the day's read, because the worker
 * reads with the service role, which the read policy that hides them from
 * readers does not bind, and because the column does not exist until the
 * song migration is applied: a read that fails is "nothing hidden", so the
 * worker carries on exactly as it did whichever goes live first.
 */
export async function hiddenOn(db: Db, wallDate: string, log: (line: string) => void = () => {}): Promise<Set<string>> {
  try {
    return new Set((await rows<{ id: string }>(db, `wall_stories?select=id&wall_date=eq.${wallDate}&hidden_at=not.is.null`)).map((r) => r.id));
  } catch (error: unknown) {
    log(`wall check ${wallDate}: hidden stories could not be read, so none are skipped this run: ${error instanceof Error ? error.message.slice(0, 120) : error}`);
    return new Set();
  }
}

/**
 * Writes a board that changed and drops the date's older ones. Every reader
 * asks for the newest only, and keeping each hour's copy was 540 of the
 * database's 869 megabytes. The insert lands first, so a date is never
 * without a board.
 */
export async function saveSnapshot(db: Db, snapshot: Snapshot): Promise<void> {
  const last = await rows<{ board: Snapshot["board"] }>(db,
    `wall_snapshots?select=board&wall_date=eq.${snapshot.wall_date}&order=taken_at.desc&limit=1`);
  if (last.length > 0 && JSON.stringify(last[0]!.board) === JSON.stringify(snapshot.board)) return;
  await insert(db, "wall_snapshots", [snapshot]);
  await remove(db, "wall_snapshots", `wall_date=eq.${snapshot.wall_date}&taken_at=lt.${encodeURIComponent(snapshot.taken_at)}`);
}

export async function run(db: Db, options: { now?: Date; date?: string; dry?: boolean; log?: (line: string) => void } = {}): Promise<RunReport> {
  const now = options.now ?? new Date();
  const at = now.toISOString();
  const log = options.log ?? ((line: string) => console.log(line));
  // Pages are asked for the way a browser asks, PAGE_HEADERS in page.ts,
  // whatever the worker's configured agent says; that one is for Wikidata.
  // One silence tracker for the whole run, because a host that is not
  // answering for yesterday's wall is not answering for today's either.
  const silence = new HostSilence();

  const dayFilter = options.date
    ? `wall_date=eq.${options.date}`
    : `closes_at=gt.${encodeURIComponent(at)}&closed_at=is.null`;
  const days = await rows<DayRow>(db, `wall_days?select=wall_date,opens_at,live_at,closes_at,closed_at&${dayFilter}&order=wall_date.asc`);
  const report: RunReport = { dates: days.map((d) => d.wall_date), sourcesChecked: 0, sourcesWaiting: 0, sourcesSilenced: 0, checksWritten: 0, verified: 0, failed: 0, graduated: 0, overflow: 0, retiered: 0 };
  if (days.length === 0) {
    log("wall check: no open dates");
    return report;
  }
  const owners = await rows<OwnerRow>(db, "wall_outlet_owners?select=domain,owner");

  for (const day of days) {
    const hidden = await hiddenOn(db, day.wall_date, log);
    const stories = (await rows<StoryRow>(db,
      `wall_stories?select=id,wall_date,submitted_at,submitted_by,status,tier,support,priority,subject_kind,subject_id,outlet,placed_at,anchor_mx,anchor_my,w_modules,h_modules&wall_date=eq.${day.wall_date}&order=submitted_at.asc,id.asc`))
      .filter((s) => !hidden.has(s.id));
    const live = stories.filter((s) => s.status !== "false");
    const sources: SourceRow[] = [];
    for (const ids of chunk(live.map((s) => s.id), 80)) {
      sources.push(...await rows<SourceRow>(db,
        `wall_sources?select=id,story_id,url,owner,quotation,verified_at,is_primary_doc,imported&story_id=in.(${ids.join(",")})&order=added_at.asc,id.asc`));
    }

    // What the rows already say about each source, so the schedule can ask
    // when it was last read and what it said. Only the columns the policy
    // reads; the detail column is the bulk of a row and is not needed here.
    // Every row for the day's sources is read rather than the newest few,
    // because the policy also needs to know whether a source has ever
    // passed, and the volume is bounded by the policy itself once the rows
    // written before it age out with their walls.
    const priorChecks: HistoryRow[] = [];
    for (const ids of chunk(sources.filter((s) => !s.imported).map((s) => s.id), 80)) {
      priorChecks.push(...await rows<HistoryRow>(db,
        `wall_checks?select=source_id,kind,checked_at,passed&source_id=in.(${ids.join(",")})&order=checked_at.asc,id.asc`));
    }
    const histories = summarize(priorChecks);

    // One at a time: these are other people's servers and the wall is not
    // in a hurry. Which sources are read at all is recheck.ts's decision.
    const checks: CheckRow[] = [];
    let dueCount = 0;
    for (const source of sources) {
      // An imported source is the importer's own citation, read once when
      // the row was written. It is not fetched again and its verification
      // stands; the receipt says so. docs/the-wall.md section 13.
      if (source.imported) continue;
      const history = histories.get(source.id) ?? NEVER_CHECKED;
      if (!dueForCheck(history, source.verified_at, day.closes_at, at)) {
        report.sourcesWaiting += 1;
        continue;
      }
      if (silence.skips(source.url)) {
        report.sourcesSilenced += 1;
        continue;
      }
      const fetched = await fetchPage(source.url);
      silence.record(source.url, fetched);
      const judged = checkSource(source, fetched, at);
      if (shouldRecord(history, judged.checks)) checks.push(...judged.checks);
      dueCount += 1;
      report.sourcesChecked += 1;
      if (judged.verifiedAt !== null) report.verified += 1; else report.failed += 1;
      const before = source.verified_at;
      source.verified_at = judged.verifiedAt;
      // A pass moves verified_at to this check; a fail clears it. A fail on a
      // source that was already clear writes nothing. This happens whether
      // or not the check earned a row: for a passing source verified_at is
      // also how the schedule knows when the page was last read.
      if (!options.dry && before !== judged.verifiedAt) {
        await update(db, "wall_sources", `id=eq.${source.id}`, { verified_at: judged.verifiedAt });
      }
    }
    report.checksWritten += checks.length;
    if (!options.dry) {
      for (const batch of chunk(checks, 200)) await insert(db, "wall_checks", batch);
    }

    const settled = settle(day, stories, sources, owners, at, await scoresFor(db, day.wall_date, log), await buriedOn(db, day, at, log));
    report.graduated += settled.stories.filter((u) => u.placed_at !== undefined && u.status === "placed").length;
    report.overflow += settled.stories.filter((u) => u.status === "overflow").length;
    report.retiered += settled.stories.filter((u) => u.tier !== undefined).length;

    if (!options.dry) {
      for (const owner of settled.owners) await update(db, "wall_sources", `id=eq.${owner.id}`, { owner: owner.owner });
      for (const u of settled.stories) {
        const { id, ...fields } = u;
        // A story that earned a place and found none keeps placed_at, so it
        // is tried again in the order it earned. Everything else is written
        // exactly as settled.
        await update(db, "wall_stories", `id=eq.${id}`, fields);
      }
      if (settled.snapshot !== null) await saveSnapshot(db, settled.snapshot);
    }

    log(`wall check ${day.wall_date}: ${sources.length} sources, ${dueCount} read, ${checks.length} check rows written, ${stories.length} stories, `
      + `${settled.stories.filter((u) => u.status === "placed" && u.placed_at !== undefined).length} graduated, `
      + `${settled.stories.filter((u) => u.status === "overflow").length} overflow, ${settled.owners.length} owners corrected`
      + (options.dry ? " (dry, nothing written)" : ""));
  }
  // The hosts that went silent are the one thing in this log worth reading
  // on the day a host starts refusing the worker, so they get their own line.
  if (silence.silenced().length > 0) {
    log(`wall check: ${report.sourcesSilenced} sources left unread because their host did not answer twice this run: ${silence.silenced().join(", ")}`);
  }
  return report;
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

function argument(args: string[], name: string): string | undefined {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main(): Promise<void> {
  await loadDotEnv();
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const config = loadConfig({ needsWrite: !dry });
  const db: Db = { url: config.supabaseUrl, key: config.serviceRoleKey };
  const report = await run(db, { date: argument(args, "date"), dry });
  console.log(`checked ${report.sourcesChecked} sources on ${report.dates.length} dates, ${report.sourcesWaiting} not yet due, ${report.sourcesSilenced} on silent hosts, `
    + `${report.checksWritten} check rows written: ${report.verified} verified, ${report.failed} not, `
    + `${report.graduated} graduated, ${report.overflow} overflow, ${report.retiered} changed tier`);
}

function isEntryPoint(): boolean {
  const argv = process.argv[1];
  if (argv === undefined) return false;
  try {
    return realpathSync(argv) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
