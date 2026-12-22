// The wall on a date page, and the receipt page for each story on it.
// docs/the-wall.md is the authority, and section 10 records the decisions
// this file was built on.
//
// The pages are baked at build time like every other section, from the
// rectangles the server side allocator stored, so every reader sees the same
// wall. A date page shows the newest wall its month and day have; every
// story on every year's wall gets a receipt page under the date.
//
// Boosting from the web, decided September 10, 2026, docs/the-wall.md
// section 13. While a date is taking boosts, and only in the section
// serve.ts renders at request time, every tile and every list row is a
// plain form: the headline is the button, one tap posts one unit to /boost,
// and the outlet name is the link to the receipt. No script, on a site that
// ships none. A baked page never carries the forms, so a date that closed
// after a deploy does not offer a tap the database would refuse. What a
// reader has left and which stories they backed are theirs alone, and are
// written into the page as a style block by wallMarks, the way my_answers
// hands remembrance answers back: nothing about anybody else, no count of
// people, no direction.
//
// The three open dates are the exception, decided September 9, 2026 in the
// second build session, docs/the-wall.md section 12. While a date is open its
// wall changes on every tick, hourly since October 11, 2026, and section 7
// promises a reader watches
// the day take shape, so for those three pages serve.ts reads the wall at
// request time through fetchWallDay below and swaps it into the baked page
// between the markers wallSection writes. When anything about that read
// fails the baked wall is served untouched, and a closed date calls nothing.
//
// Nothing in this module may cost anything at import. serve.ts imports
// render.ts which imports this, and a module that builds a formatter or
// reads a clock at load runs before the server has listened.

import { agreeOnNews } from "./agree.js";
import { monthName, slug } from "./model.js";
import { shareBlock } from "./share-button.js";
import { beeSvg } from "./mascot.js";
import { boostFrom, crownLine, crownMark, crownOf, crownSaid, noCrownYet, type Crown, type WallBoost } from "./crown.js";
import { REFILLS_ON, arrivedBy, nextRefillWords } from "./refills.js";
import { TRIAL_WORDS, buriedOf, crownWithBurials, trialsAt, type TrialState } from "./trial.js";
import { decadeLine, decadeOf, decadeStanding } from "./decades.js";
import { suggestionName } from "./suggest.js";
import { coverPath, songsFrom, type SongInfo } from "./song-prompt.js";

export type { Crown, CrownChange, WallBoost } from "./crown.js";

// Its own copy rather than render.ts's, because render.ts imports this file
// for the section and the styles, and a module cycle that reads a constant
// at load time fails in one import order and works in the other.
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type WallTier = "claimed" | "reported" | "seen_direct";
export type WallStatus = "pool" | "placed" | "overflow" | "false";

export const BOARD_MODULES = 16;

export interface WallCheck {
  checkedAt: string;
  kind: "resolves" | "quotation";
  passed: boolean;
  httpStatus: number | null;
  detail: string | null;
}

export interface WallSource {
  id: string;
  url: string;
  outlet: string;
  owner: string;
  headline: string;
  quotation: string;
  verifiedAt: string | null;
  addedAt: string;
  checks: WallCheck[];
}

export interface WallStory {
  id: string;
  wallDate: string;
  submittedAt: string;
  headline: string;
  url: string;
  outlet: string;
  status: WallStatus;
  tier: WallTier;
  /** Boost units. */
  support: number;
  /** Order among unbacked stories in the feed: the date's own history above the news feeds. 0 to 9. */
  priority: number;
  /** The editor's one to ten, would somebody born on this day tell a friend; null until the sweep reaches it. Orders what nobody has buzzed. September 22, 2026. */
  interest?: number | null;
  placedAt: string | null;
  rect: { mx: number; my: number; w: number; h: number } | null;
  falseAt: string | null;
  falseNote: string | null;
  /**
   * The imported row this story stands for, or null for the day's news:
   * "song" and an issue date, "person" and a Wikidata identifier, and so on.
   * The worker writes both. Together they are the tile's data-subject, which
   * is what a baked picture rule matches; see pictureRules.
   */
  subjectKind: string | null;
  subjectId: string | null;
  sources: WallSource[];
  /**
   * How the story aged, written by the worker on its first, fifth and
   * tenth anniversary: held, false or forgotten. docs/the-wall.md section
   * 23. Absent until the first anniversary, so a sealed board today draws
   * nothing from it.
   */
  outcomes?: WallOutcome[];
}

export type WallOutcomeKind = "held" | "false" | "forgotten";
export interface WallOutcome {
  anniversary: number;
  outcome: WallOutcomeKind;
  note: string | null;
  recordedAt: string;
}

interface OutcomeRow { story_id: string; anniversary: number; outcome: WallOutcomeKind; note: string | null; recorded_at: string }

function outcomeFrom(o: Omit<OutcomeRow, "story_id">): WallOutcome {
  return { anniversary: o.anniversary, outcome: o.outcome, note: o.note, recordedAt: o.recorded_at };
}

/** One sting, as the website's role may read it: never the caller. */
export interface WallSting { id: number; storyId: string; castAt: string }

/** A sting row from the database, or null for anything not shaped like one. */
export function stingFrom(row: unknown): WallSting | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const id = Number(r.id);
  if (!Number.isFinite(id) || typeof r.story_id !== "string" || typeof r.cast_at !== "string" || Number.isNaN(Date.parse(r.cast_at))) return null;
  return { id, storyId: r.story_id, castAt: r.cast_at };
}

export interface WallDay {
  wallDate: string;
  year: number;
  month: number;
  day: number;
  opensAt: string;
  liveAt: string;
  closesAt: string;
  closedAt: string | null;
  stories: WallStory[];
  /**
   * The day's buzz rows in the order they were cast, without the booster,
   * which the website's role cannot select. The crown and every change of
   * hands are replayed from these, docs/the-wall.md section 30. Absent on a
   * day built by a fixture that predates the crown; treated as none.
   */
  boosts?: WallBoost[];
  /**
   * The day's sting rows, October 19, 2026, without the caller. Trials,
   * burials and immunity are replayed from these and the buzz rows
   * (trial.ts). Absent or empty before the sting migration, which is a hive
   * where nothing was ever stung.
   */
  stings?: WallSting[];
  /**
   * The songs the day's answers name, by Apple track number, from
   * wall_songs. docs/the-wall.md section 31. Absent on a day built by a
   * fixture or read before the song migration, which draws no songs.
   */
  songs?: Map<string, SongInfo>;
  /**
   * True when the read could tell which buzzes are answers, which is when
   * the song migration has been applied. The question is drawn only then,
   * so a site pushed before the migration carries on exactly as it was.
   */
  answers?: boolean;
  /**
   * True when the read could tell which buzzes are suggestions, which is when
   * the suggestions migration has been applied. docs/the-wall.md section 32.
   * The box is drawn only then, so a site pushed before the migration shows
   * no box rather than one that cannot work.
   */
  suggestions?: boolean;
}

/** "9-9" for a month and day, the same key shape the rest of the build uses. */
export function wallKey(month: number, day: number): string {
  return `${month}-${day}`;
}

function parts(wallDate: string): { year: number; month: number; day: number } {
  const [y, m, d] = wallDate.split("-").map(Number);
  return { year: y ?? 0, month: m ?? 0, day: d ?? 0 };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * Reads a table whole. A 404 means the table is not there, which is what
 * production looks like before the wall migration has run, and that is an
 * empty wall rather than a failed build: the September 9 deploy failed on
 * exactly this, and a section that does not exist yet must never take the
 * site down. Any other failure still throws, because a wall that exists and
 * cannot be read is a real problem.
 */
async function rows<T>(url: string, key: string, path: string): Promise<T[]> {
  const pageSize = 1000;
  const out: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const joiner = path.includes("?") ? "&" : "?";
    const response = await fetch(`${url}/rest/v1/${path}${joiner}limit=${pageSize}&offset=${offset}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (response.status === 404) {
      console.log(`wall: ${path.split("?")[0]} is not there yet, so no page carries a wall`);
      return [];
    }
    if (!response.ok) throw new Error(`wall: ${path} failed with ${response.status}`);
    const page = (await response.json()) as T[];
    out.push(...page);
    if (page.length < pageSize) return out;
  }
}

/**
 * A big table read whole, in id order. Each page starts after the last id
 * rather than at an offset, so the database never sorts or walks the rows
 * already read: the December 21, 2026 deploy failed when an offset read of
 * 302,000 checks passed the statement timeout.
 */
async function rowsById<T extends { id: string | number }>(url: string, key: string, path: string): Promise<T[]> {
  const out: T[] = [];
  for (let after = ""; ; after = `&id=gt.${out[out.length - 1]!.id}`) {
    const response = await fetch(`${url}/rest/v1/${path}&order=id.asc&limit=1000${after}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`wall: ${path} failed with ${response.status}`);
    const page = (await response.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

/** Orders two rows by a time and then by id, the order the database used to answer in. */
const byTime = (at: string, bt: string, a: { id: string }, b: { id: string }): number =>
  at < bt ? -1 : at > bt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

interface DayRow { wall_date: string; opens_at: string; live_at: string; closes_at: string; closed_at: string | null }
interface StoryRow {
  id: string; wall_date: string; submitted_at: string; headline: string; url: string; outlet: string;
  status: WallStatus; tier: WallTier; support: number; priority: number | null; interest?: number | null; placed_at: string | null;
  anchor_mx: number | null; anchor_my: number | null; w_modules: number | null; h_modules: number | null;
  false_at: string | null; false_note: string | null;
  subject_kind?: string | null; subject_id?: string | null;
}
interface SourceRow {
  id: string; story_id: string; url: string; outlet: string; owner: string; headline: string; quotation: string;
  verified_at: string | null; added_at: string;
}
interface CheckRow {
  source_id: string; checked_at: string; kind: "resolves" | "quotation"; passed: boolean;
  http_status: number | null; detail: string | null;
}

/**
 * Every wall day with its stories, sources and checks, read whole. Four
 * tables and a few thousand rows at most for a long time, and the build
 * reads everything else whole for the same reason.
 */
export async function fetchWall(url: string, key: string): Promise<WallDay[]> {
  const days = await rows<DayRow>(url, key, "wall_days?select=wall_date,opens_at,live_at,closes_at,closed_at&order=wall_date.asc");
  if (days.length === 0) return [];
  const stories = await rowsById<StoryRow>(url, key,
    "wall_stories?select=id,wall_date,submitted_at,headline,url,outlet,status,tier,support,priority,interest,placed_at,anchor_mx,anchor_my,w_modules,h_modules,false_at,false_note,subject_kind,subject_id");
  stories.sort((a, b) => byTime(a.submitted_at, b.submitted_at, a, b));
  const sources = await rowsById<SourceRow>(url, key,
    "wall_sources?select=id,story_id,url,outlet,owner,headline,quotation,verified_at,added_at");
  sources.sort((a, b) => byTime(a.added_at, b.added_at, a, b));
  const checks = await rowsById<CheckRow & { id: number }>(url, key,
    "wall_checks?select=id,source_id,checked_at,kind,passed,http_status,detail");
  const outcomes = await rows<OutcomeRow>(url, key,
    "wall_outcomes?select=story_id,anniversary,outcome,note,recorded_at&order=anniversary.asc,id.asc");
  // The columns the role may select, and not one more: booster_id is not
  // granted and is never asked for. docs/the-wall.md section 30. The answer
  // column since October 3, 2026, section 31; before the song migration it
  // is not there, the read is refused, and the build reads as it did and
  // draws no songs.
  // The suggested column since October 5, 2026, section 32, read the same
  // way: before that migration the read with it is refused, and the one
  // without it is the song era's.
  let answers = true;
  let suggestions = true;
  let boosts: unknown[];
  try {
    boosts = await rows<unknown>(url, key, "wall_boosts?select=id,story_id,wall_date,units,cast_at,answer,suggested&order=cast_at.asc,id.asc");
  } catch {
    suggestions = false;
    try {
      boosts = await rows<unknown>(url, key, "wall_boosts?select=id,story_id,wall_date,units,cast_at,answer&order=cast_at.asc,id.asc");
    } catch {
      answers = false;
      boosts = await rows<unknown>(url, key, "wall_boosts?select=id,story_id,wall_date,units,cast_at&order=cast_at.asc,id.asc");
    }
  }
  // The stings, October 19, 2026. Before the sting migration the table is
  // not there and the read is refused, which is a calendar nobody stung.
  let stingRows: unknown[] = [];
  try {
    stingRows = await rows<unknown>(url, key, "wall_stings?select=id,story_id,wall_date,cast_at&order=cast_at.asc,id.asc");
  } catch {
    stingRows = [];
  }
  const stingsByDate = new Map<string, WallSting[]>();
  for (const raw of stingRows) {
    const st = stingFrom(raw);
    const wallDate = (raw as { wall_date?: unknown }).wall_date;
    if (st === null || typeof wallDate !== "string") continue;
    stingsByDate.set(wallDate, [...(stingsByDate.get(wallDate) ?? []), st]);
  }
  const songs = answers
    ? songsFrom(await rows<unknown>(url, key, "wall_songs?select=track_id,title,artist,album,released,explicit,artwork_url&order=track_id.asc"))
    : new Map<string, SongInfo>();
  const boostsByDate = new Map<string, WallBoost[]>();
  for (const raw of boosts) {
    const b = boostFrom(raw);
    const wallDate = (raw as { wall_date?: unknown }).wall_date;
    if (b === null || typeof wallDate !== "string") continue;
    const list = boostsByDate.get(wallDate) ?? [];
    list.push(b);
    boostsByDate.set(wallDate, list);
  }
  const outcomesByStory = new Map<string, WallOutcome[]>();
  for (const o of outcomes) {
    const list = outcomesByStory.get(o.story_id) ?? [];
    list.push(outcomeFrom(o));
    outcomesByStory.set(o.story_id, list);
  }

  const checksBySource = new Map<string, WallCheck[]>();
  for (const c of checks) {
    const list = checksBySource.get(c.source_id) ?? [];
    list.push({ checkedAt: c.checked_at, kind: c.kind, passed: c.passed, httpStatus: c.http_status, detail: c.detail });
    checksBySource.set(c.source_id, list);
  }
  const sourcesByStory = new Map<string, WallSource[]>();
  for (const s of sources) {
    const list = sourcesByStory.get(s.story_id) ?? [];
    list.push({
      id: s.id, url: s.url, outlet: s.outlet, owner: s.owner, headline: s.headline, quotation: s.quotation,
      verifiedAt: s.verified_at, addedAt: s.added_at, checks: checksBySource.get(s.id) ?? [],
    });
    sourcesByStory.set(s.story_id, list);
  }
  const storiesByDate = new Map<string, WallStory[]>();
  for (const s of stories) {
    const list = storiesByDate.get(s.wall_date) ?? [];
    list.push({
      id: s.id, wallDate: s.wall_date, submittedAt: s.submitted_at, headline: s.headline, url: s.url, outlet: s.outlet,
      status: s.status, tier: s.tier, support: s.support, priority: s.priority ?? 0, interest: s.interest ?? null, placedAt: s.placed_at,
      rect: s.anchor_mx === null || s.anchor_my === null || s.w_modules === null || s.h_modules === null
        ? null
        : { mx: s.anchor_mx, my: s.anchor_my, w: s.w_modules, h: s.h_modules },
      falseAt: s.false_at, falseNote: s.false_note,
      subjectKind: s.subject_kind ?? null, subjectId: s.subject_id ?? null,
      sources: sourcesByStory.get(s.id) ?? [],
      outcomes: outcomesByStory.get(s.id) ?? [],
    });
    storiesByDate.set(s.wall_date, list);
  }

  return days.map((d) => ({
    wallDate: d.wall_date, ...parts(d.wall_date),
    opensAt: d.opens_at, liveAt: d.live_at, closesAt: d.closes_at, closedAt: d.closed_at,
    stories: storiesByDate.get(d.wall_date) ?? [],
    boosts: boostsByDate.get(d.wall_date) ?? [],
    stings: stingsByDate.get(d.wall_date) ?? [],
    songs, answers, suggestions,
  }));
}

interface EmbeddedStoryRow extends StoryRow {
  wall_sources: Array<SourceRow & { wall_checks: CheckRow[] }>;
  wall_outcomes?: Array<Omit<OutcomeRow, "story_id">>;
}

function storyFrom(s: StoryRow, sources: WallSource[], outcomes: WallOutcome[] = []): WallStory {
  return {
    id: s.id, wallDate: s.wall_date, submittedAt: s.submitted_at, headline: s.headline, url: s.url, outlet: s.outlet,
    status: s.status, tier: s.tier, support: s.support, priority: s.priority ?? 0, interest: s.interest ?? null, placedAt: s.placed_at,
    rect: s.anchor_mx === null || s.anchor_my === null || s.w_modules === null || s.h_modules === null
      ? null
      : { mx: s.anchor_mx, my: s.anchor_my, w: s.w_modules, h: s.h_modules },
    falseAt: s.false_at, falseNote: s.false_note,
    subjectKind: s.subject_kind ?? null, subjectId: s.subject_id ?? null,
    sources,
    outcomes,
  };
}

// ---------------------------------------------------------------------------
// Pictures on tiles
// ---------------------------------------------------------------------------

/** "song:1994-09-10", "person:Q123": the subject a picture is for, as the tile carries it. */
export function subjectOf(story: Pick<WallStory, "subjectKind" | "subjectId">): string | null {
  if (story.subjectKind === null || story.subjectId === null) return null;
  return `${story.subjectKind}:${story.subjectId}`;
}

/**
 * The key a picture rule finds the tile by: the story's subject, or for a
 * story with none, which is the news, the story itself as "story:<id>".
 * stored-pictures.ts files pictures under the same two shapes.
 */
function subjectAttr(story: Pick<WallStory, "id" | "subjectKind" | "subjectId">): string {
  const subject = subjectOf(story) ?? `story:${story.id}`;
  return ` data-subject="${escapeHtml(subject)}"`;
}

export interface Picture {
  /** The subject, as subjectOf gives it. */
  subject: string;
  /**
   * A path on this domain, "/covers/abc.jpg", "/faces/Q123.jpg", or a
   * picture in the project's own public bucket, stored-pictures.ts. Never any
   * other host: the page sends img-src 'self' and the project's address,
   * and a picture from anywhere else is refused by the browser.
   */
  path: string;
}

/**
 * The style block that puts pictures on the tiles and rows of a date, baked
 * by build.ts beside the wall region rather than inside it.
 *
 * The wall section is swapped live by serve.ts on the open dates and the
 * live read has no idea which song has a cover on disk; the build does,
 * because it read the chart and listed static/covers. So the build writes
 * one rule per subject that has a picture, keyed by the data-subject the
 * worker's story carries, and whatever section is in the page, baked or
 * live, the tile for that subject draws its picture. The same trick as the
 * reader's own marks and the remaining count: the shared section carries
 * the structure and a style block lays the particular on top.
 *
 * Two rules, not one per picture with its colours repeated: one setting
 * --pic per subject, and one list selector giving every pictured subject
 * the light type and the scrim the tile needs over a photograph.
 */
export function pictureRules(pictures: Picture[]): string {
  if (pictures.length === 0) return "";
  const safe = (text: string): string => text.replace(/["\\]/g, "").replace(/[^A-Za-z0-9:_./-]/g, "");
  const each = pictures.map((p) => `[data-subject="${safe(p.subject)}"]{--pic:url("${safe(p.path)}")}`).join("");
  const all = pictures.map((p) => `.wtile[data-subject="${safe(p.subject)}"]`).join(",");
  // A pictured small tile is the picture and nothing else: its year is what
  // stands in when there is none. docs/the-wall.md section 27.
  const noYear = pictures.map((p) => `.wtile.small[data-subject="${safe(p.subject)}"] .wyr,.wtile.tiny[data-subject="${safe(p.subject)}"] .wyr`).join(",");
  return `<style class="wpics">${each}${noYear}{display:none}${all}{color:var(--cream);--wink:var(--cream);--wbtn:var(--honey-lite);--wbtn-ink:var(--on-honey);--wmark:var(--honey-lite);--glyph:0;justify-content:flex-end;--scrim:linear-gradient(to top,rgba(20,12,4,.94) 0%,rgba(20,12,4,.62) 48%,rgba(20,12,4,.18) 100%)}</style>`;
}

/**
 * The subjects whose pictures a date page actually draws: every tile on the
 * board. A feed row draws no picture, and the song covers moved to the comb
 * on September 22, 2026, so a rule for either is weight and nothing else.
 */
export function picturedSubjects(day: Pick<WallDay, "stories">): Set<string> {
  const out = new Set<string>();
  for (const s of day.stories) {
    if (s.status === "placed" || s.status === "false") out.add(subjectOf(s) ?? `story:${s.id}`);
  }
  return out;
}

/**
 * The covers of the day's song tiles, docs/the-wall.md section 31: served
 * from this site at /cover/<track>.jpg, which fetches Apple's artwork on
 * the server, so a song tile draws its cover by the same picture rule every
 * other tile uses and no reader's browser asks Apple for anything.
 */
export function answerPictures(day: Pick<WallDay, "stories">): Picture[] {
  const out: Picture[] = [];
  for (const s of day.stories) {
    if (s.subjectKind !== "answer" || s.subjectId === null) continue;
    const path = coverPath(s.subjectId);
    if (path !== null) out.push({ subject: `answer:${s.subjectId}`, path });
  }
  return out;
}

/**
 * The feed in the order a reader can use. Pure.
 *
 * Most backed first, always: a buzz is the one thing that outranks
 * everything. Under that the kinds take turns, the day's news, then
 * something that happened, then somebody born, then a fact, then a
 * release, round again, so the first dozen rows are a sample of the whole
 * day rather than forty encyclopedia events in a row followed by seventy
 * headlines. Inside a kind the order is the one the pool already had, the
 * date's picks ahead of the rest and then arrival. The same instinct as the
 * allocator's variety pass and the app's Today feed, which mixes the kinds
 * so they take turns. No model: it is arithmetic, and it costs nothing.
 */
export function takeTurns(stories: WallStory[]): WallStory[] {
  const backed = stories.filter((s) => s.support > 0);
  const rest = stories.filter((s) => s.support === 0);
  const byKind = new Map<string, WallStory[]>();
  for (const story of rest) {
    const kind = story.subjectKind ?? "news";
    const list = byKind.get(kind) ?? [];
    list.push(story);
    byKind.set(kind, list);
  }
  // News leads the rotation because today is the one thing the wall is for;
  // after that the kinds in the order the date page tells them.
  const order = ["news", "historical_event", "person", "birth_fact", "cultural_event", ...[...byKind.keys()].filter((k) => !["news", "historical_event", "person", "birth_fact", "cultural_event"].includes(k)).sort()];
  const queues = order.map((k) => byKind.get(k) ?? []).filter((q) => q.length > 0);
  const mixed: WallStory[] = [];
  while (queues.some((q) => q.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next !== undefined) mixed.push(next);
    }
  }
  return [...backed, ...mixed];
}

/** "1994", "\"Song\" by Artist" out of the headline the worker wrote for a song, or null. */
export function songParts(headline: string): { year: string; title: string } | null {
  const found = /^(\d{4}): (.+) was the number one song$/.exec(headline);
  return found === null ? null : { year: found[1]!, title: found[2]! };
}

/**
 * One date's wall, read at request time. Two requests, the day and its
 * stories with their sources and checks embedded, each under a deadline,
 * because this runs inside a page view and a slow answer is worse than the
 * baked wall. Throws on anything but a clean read; the caller catches and
 * serves the page as built. Null when the date has no wall row, which is
 * also a reason to serve the page as built.
 */
export async function fetchWallDay(url: string, key: string, wallDate: string, timeoutMs: number = 3000): Promise<WallDay | null> {
  // Without the checks. The worker writes two check rows per source on every
  // tick, so a day's checks run to thousands of rows and megabytes
  // by the afternoon, and the date page draws none of them. Reading them
  // here was what pushed the live read past its three seconds and handed
  // every reader the baked page, with no buttons and the wrong count. The
  // receipt is the one page that shows checks, and it asks for its own
  // story's through fetchChecksFor.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" };
    const dayResponse = await fetch(
      `${url}/rest/v1/wall_days?select=wall_date,opens_at,live_at,closes_at,closed_at&wall_date=eq.${wallDate}`,
      { headers, signal: controller.signal },
    );
    if (!dayResponse.ok) throw new Error(`wall: wall_days answered ${dayResponse.status}`);
    const days = (await dayResponse.json()) as DayRow[];
    const d = days[0];
    if (d === undefined) return null;

    const storiesResponse = await fetch(
      `${url}/rest/v1/wall_stories?select=id,wall_date,submitted_at,headline,url,outlet,status,tier,support,priority,interest,placed_at,anchor_mx,anchor_my,w_modules,h_modules,false_at,false_note,subject_kind,subject_id,`
      + `wall_sources(id,story_id,url,outlet,owner,headline,quotation,verified_at,added_at),`
      + `wall_outcomes(anniversary,outcome,note,recorded_at)`
      + `&wall_date=eq.${wallDate}&order=submitted_at.asc,id.asc&wall_sources.order=added_at.asc&wall_outcomes.order=anniversary.asc`,
      { headers, signal: controller.signal },
    );
    if (!storiesResponse.ok) throw new Error(`wall: wall_stories answered ${storiesResponse.status}`);
    const stories = (await storiesResponse.json()) as EmbeddedStoryRow[];

    // The day's buzzes, for the crown. The same columns the live page is
    // sent over Realtime, and never the booster. The answer column since
    // October 3, 2026, docs/the-wall.md section 31: before the song
    // migration it is not there, PostgREST answers 400, and the day is read
    // the way it was, with no songs drawn.
    // The suggested column since October 5, 2026, section 32, the same way.
    let answers = true;
    let suggestions = true;
    let boostsResponse = await fetch(
      `${url}/rest/v1/wall_boosts?select=id,story_id,units,cast_at,answer,suggested&wall_date=eq.${wallDate}&order=cast_at.asc,id.asc`,
      { headers, signal: controller.signal },
    );
    if (boostsResponse.status === 400) {
      suggestions = false;
      boostsResponse = await fetch(
        `${url}/rest/v1/wall_boosts?select=id,story_id,units,cast_at,answer&wall_date=eq.${wallDate}&order=cast_at.asc,id.asc`,
        { headers, signal: controller.signal },
      );
    }
    if (boostsResponse.status === 400) {
      answers = false;
      boostsResponse = await fetch(
        `${url}/rest/v1/wall_boosts?select=id,story_id,units,cast_at&wall_date=eq.${wallDate}&order=cast_at.asc,id.asc`,
        { headers, signal: controller.signal },
      );
    }
    if (!boostsResponse.ok) throw new Error(`wall: wall_boosts answered ${boostsResponse.status}`);
    const boostRows = (await boostsResponse.json()) as unknown;
    const boosts = Array.isArray(boostRows) ? boostRows.map(boostFrom).filter((b): b is WallBoost => b !== null) : [];

    // The day's stings, October 19, 2026. A read that fails, which before
    // the sting migration it does, is a hive nobody stung.
    let stings: WallSting[] = [];
    try {
      const stingsResponse = await fetch(
        `${url}/rest/v1/wall_stings?select=id,story_id,cast_at&wall_date=eq.${wallDate}&order=cast_at.asc,id.asc`,
        { headers, signal: controller.signal },
      );
      if (stingsResponse.ok) {
        const raw = (await stingsResponse.json()) as unknown;
        stings = Array.isArray(raw) ? raw.map(stingFrom).filter((x): x is WallSting => x !== null) : [];
      }
    } catch {
      stings = [];
    }

    // The songs the day's answers name. One small read, only when there are
    // any, and a read that fails costs the covers and the album names and
    // nothing else: the board falls back to the headline.
    const trackIds = [...new Set(stories.filter((s) => s.subject_kind === "answer" && typeof s.subject_id === "string" && /^\d{1,18}$/.test(s.subject_id)).map((s) => s.subject_id!))];
    let songs = new Map<string, SongInfo>();
    if (answers && trackIds.length > 0) {
      try {
        const songsResponse = await fetch(
          `${url}/rest/v1/wall_songs?select=track_id,title,artist,album,released,explicit,artwork_url&track_id=in.(${trackIds.join(",")})`,
          { headers, signal: controller.signal },
        );
        if (songsResponse.ok) songs = songsFrom(await songsResponse.json());
      } catch {
        songs = new Map();
      }
    }

    return {
      wallDate: d.wall_date, ...parts(d.wall_date),
      opensAt: d.opens_at, liveAt: d.live_at, closesAt: d.closes_at, closedAt: d.closed_at,
      boosts, stings, songs, answers, suggestions,
      stories: stories.map((s) => storyFrom(s, (s.wall_sources ?? []).map((src) => ({
        id: src.id, url: src.url, outlet: src.outlet, owner: src.owner, headline: src.headline, quotation: src.quotation,
        verifiedAt: src.verified_at, addedAt: src.added_at,
        checks: (src.wall_checks ?? []).map((c) => ({ checkedAt: c.checked_at, kind: c.kind, passed: c.passed, httpStatus: c.http_status, detail: c.detail })),
      })), (s.wall_outcomes ?? []).map(outcomeFrom))),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One story with its check history attached, read for its receipt alone.
 * A few hundred rows for one story's sources rather than a day's worth,
 * under the same deadline. A read that fails leaves the story as it was,
 * with no checks, and the receipt says no checks have run rather than
 * failing the page: the sources and the quotations are the receipt's
 * substance and they are already in hand.
 */
export async function withChecks(url: string, key: string, story: WallStory, timeoutMs: number = 3000): Promise<WallStory> {
  const ids = story.sources.map((s) => s.id);
  if (ids.length === 0) return story;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `${url}/rest/v1/wall_checks?select=source_id,checked_at,kind,passed,http_status,detail&source_id=in.(${ids.join(",")})&order=checked_at.asc,id.asc`,
      { headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: controller.signal },
    );
    if (!response.ok) return story;
    const rows = (await response.json()) as CheckRow[];
    if (!Array.isArray(rows)) return story;
    const bySource = new Map<string, WallCheck[]>();
    for (const c of rows) {
      if (typeof c?.source_id !== "string") continue;
      const list = bySource.get(c.source_id) ?? [];
      list.push({ checkedAt: c.checked_at, kind: c.kind, passed: c.passed, httpStatus: c.http_status, detail: c.detail });
      bySource.set(c.source_id, list);
    }
    return { ...story, sources: story.sources.map((s) => ({ ...s, checks: bySource.get(s.id) ?? s.checks })) };
  } catch {
    return story;
  } finally {
    clearTimeout(timer);
  }
}

let easternDate: Intl.DateTimeFormat | null = null;

/** The Eastern calendar date an instant falls on, as yyyy-mm-dd. Built on first use, never at import. */
export function easternDateOf(millis: number): string {
  if (easternDate === null) {
    easternDate = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
  }
  const p = Object.fromEntries(easternDate.formatToParts(new Date(millis)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * The instant a calendar date begins in Eastern time, the way the database's
 * wall_eastern_midnight computes it, without a time zone library: Eastern
 * midnight is 04:00 or 05:00 Coordinated Universal Time, and the formatter
 * says which.
 */
export function easternMidnight(wallDate: string): number {
  const [y, m, d] = wallDate.split("-").map(Number) as [number, number, number];
  for (const hour of [4, 5]) {
    const at = Date.UTC(y, m - 1, d, hour);
    if (easternDateOf(at) === wallDate && easternDateOf(at - 1) !== wallDate) return at;
  }
  return Date.UTC(y, m - 1, d, 5);
}

/**
 * A wall day with nothing on it, for a date that is open and has no row yet.
 * The day before a date is open for submissions and the news seeder files
 * nothing on it until the date arrives, so tomorrow's page had no wall at
 * all. It has one: an empty square and the hour it opens. The window is the
 * same arithmetic wall_days_fill_window does in the database.
 */
export function emptyWallDay(wallDate: string): WallDay {
  const [y, m, d] = wallDate.split("-").map(Number) as [number, number, number];
  const before = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  const after = new Date(Date.UTC(y, m - 1, d + 2)).toISOString().slice(0, 10);
  return {
    wallDate, year: y, month: m, day: d,
    opensAt: new Date(easternMidnight(before)).toISOString(),
    liveAt: new Date(easternMidnight(wallDate)).toISOString(),
    closesAt: new Date(easternMidnight(after)).toISOString(),
    closedAt: null,
    stories: [],
    boosts: [],
  };
}

/**
 * The three wall dates open at an instant: yesterday, today and tomorrow in
 * Eastern time, docs/the-wall.md section 3, keyed by month and day. These are
 * the only pages that read the wall at request time. December 31 opens
 * January 1 of the next year, and February 28 opens February 29 only in a
 * leap year, because the arithmetic is done on real dates.
 */
export function openWallDates(now: number = Date.now()): Map<string, string> {
  const [y, m, d] = easternDateOf(now).split("-").map(Number) as [number, number, number];
  const out = new Map<string, string>();
  for (const offset of [-1, 0, 1]) {
    const date = new Date(Date.UTC(y, m - 1, d + offset));
    out.set(wallKey(date.getUTCMonth() + 1, date.getUTCDate()), date.toISOString().slice(0, 10));
  }
  return out;
}

/**
 * The wall a date page shows: the newest year that has one. Decided on
 * September 9, 2026, docs/the-wall.md section 10. Older years' stories keep
 * their receipt pages and are reachable from them.
 */
export function newestByDate(days: WallDay[]): Map<string, WallDay> {
  const out = new Map<string, WallDay>();
  for (const day of days) {
    const key = wallKey(day.month, day.day);
    const current = out.get(key);
    if (current === undefined || day.year > current.year) out.set(key, day);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export function tierLabel(tier: WallTier): string {
  return tier === "seen_direct" ? "Seen directly" : tier === "reported" ? "Reported" : "Claimed";
}

/** What each tier means, in the words the document uses. Never a verdict. */
export function tierMeaning(tier: WallTier): string {
  if (tier === "seen_direct") return "Video, a filing, a record or an official statement.";
  if (tier === "reported") return "Two or more independently owned outlets.";
  return "Somebody said it and nobody has confirmed it.";
}

// ---------------------------------------------------------------------------
// The voice
// ---------------------------------------------------------------------------

/**
 * The words the wall uses for one unit of support. Decided September 10,
 * 2026: the mascot is a bee, so on the web a unit is a buzz. "You buzzed
 * this", "Two buzzes left today", a button that says Buzz. The word is one
 * place so the whole page changes together, and so it can be turned off.
 */
export interface Voice {
  /** The verb on the button: "Buzz", "Back this". */
  button: string;
  /** One unit, and more than one: "buzz", "buzzes". */
  one: string;
  many: string;
  /** What the reader did: "buzzed", "backed". */
  past: string;
  /** The verb that opens the sentence above the board: "Buzz", "Tap". */
  imperative: string;
}

export const BEE: Voice = { button: "Buzz", one: "buzz", many: "buzzes", past: "buzzed", imperative: "Buzz" };
export const PLAIN: Voice = { button: "Back this", one: "tap", many: "taps", past: "backed", imperative: "Tap" };

/**
 * Dates that speak plainly rather than making the buzz pun. Empty since
 * September 11, 2026, decided by Jason: every date is one product with one
 * voice, and a hive that says Buzz on one date and Back this on the next
 * reads as two apps. The solemn voice, PLAIN below, is kept as the second
 * entry of the Voice type so a date can be added back here without any
 * other change, but no date uses it now.
 */
export const PLAIN_DATES: ReadonlySet<string> = new Set<string>();

export function voiceFor(month: number, day: number): Voice {
  return PLAIN_DATES.has(wallKey(month, day)) ? PLAIN : BEE;
}

function voiceOf(day: WallDay): Voice {
  return voiceFor(day.month, day.day);
}

/**
 * How much support a story has, in the reader's own word for it. A story
 * nobody has backed says nothing at all: "0 boosts" on seventy tiles was
 * the whole of what the first wall communicated.
 */
export function units(n: number, voice: Voice = BEE): string {
  if (n <= 0) return "";
  return n === 1 ? `1 ${voice.one}` : `${n} ${voice.many}`;
}

// Built on first use rather than at module load. serve.ts imports render.ts,
// which imports this file, so anything evaluated here runs before the server
// listens. A time zone database that cannot name America/New_York would throw
// at import and the process would die before opening its port, with nothing in
// the log to say why. Nothing in this module may cost anything until it is
// called.
let easternFormat: Intl.DateTimeFormat | null = null;

function easternFormatter(): Intl.DateTimeFormat {
  if (easternFormat === null) {
    easternFormat = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    });
  }
  return easternFormat;
}

/** A time as it reads in Eastern, because that is the clock the wall runs on. */
export function eastern(iso: string): string {
  return easternFormatter().format(new Date(iso));
}

function longDate(day: WallDay): string {
  return `${monthName(day.month)} ${day.day}, ${day.year}`;
}

/** The address of a story's receipt page, under its date. */
export function storyPath(story: WallStory): string {
  const { month, day } = parts(story.wallDate);
  return `/${slug(month, day)}/wall/${story.id}/`;
}

/**
 * Whether the board offers "Save this picture". Off, September 22, 2026:
 * without pictures on the tiles the saved square is a grid of beige text and
 * undersells the page. The picture, the route and the reader's own version
 * all still work; this is the one switch that shows the link again.
 */
export const SAVE_PICTURE = false;

/** Whether the tiles on a board carry more than one tier, which is when a key to the tiers says anything. */
export function tiersDiffer(stories: readonly Pick<WallStory, "tier">[]): boolean {
  return new Set(stories.map((s) => s.tier)).size > 1;
}

function chip(tier: WallTier): string {
  return `<span class="wchip w-${tier}">${tierLabel(tier)}</span>`;
}

/**
 * The chip on a row, which says nothing for the lowest tier.
 *
 * Every seeded story is claimed and stays claimed, because nothing adds a
 * second source yet, so "Claimed" sat on every row of the feed and a label
 * on everything is a label on nothing. A row is silent about the floor and
 * speaks when a story rises above it. The receipt still names every tier,
 * claimed included, because that is where a reader goes to ask.
 * September 22, 2026.
 */
function rowChip(tier: WallTier): string {
  return tier === "claimed" ? "" : ` ${chip(tier)}`;
}

// ---------------------------------------------------------------------------
// The wall on a date page
// ---------------------------------------------------------------------------

/**
 * How much a tile can say, decided by its shape rather than its area. A
 * module is about 35 pixels on a phone, so one row of text needs three
 * modules of width and a headline needs two rows of height. A tall thin
 * tile is as mute as a small one: letters stacked down a column are not a
 * headline.
 */
/**
 * The year a tile can say when it cannot say a sentence. docs/the-wall.md
 * section 27.
 *
 * A date board is about years, so the year is the one word every tile can
 * carry at any size: "1862" reads at forty pixels and a headline does not.
 * Taken from the wording the story already has rather than from a new
 * column, because every shape the seeders write puts it there: a history
 * row and a release open with it, and a person closes with it.
 *
 * Null when there is none to be sure of, and a tile with no year and no
 * picture keeps its outlet, which is what it had before.
 */
export function tileYear(headline: string): string | null {
  const opens = /^(1[0-9]{3}|20[0-9]{2}):/.exec(headline);
  if (opens !== null) return opens[1]!;
  const born = /,\s(?:born\s)?(1[0-9]{3}|20[0-9]{2})(?:\sto\s(?:1[0-9]{3}|20[0-9]{2}))?\s*$/.exec(headline);
  if (born !== null) return born[1]!;
  return null;
}

function tileClass(rect: { w: number; h: number }): string {
  if (rect.w >= 4 && rect.h >= 3) return "big";
  if (rect.w >= 3 && rect.h >= 2) return "mid";
  if ((rect.w >= 3 && rect.h === 1) || (rect.w === 2 && rect.h >= 2)) return "small";
  return "tiny";
}

/**
 * How big the type on a tile should be, and how many lines of it fit.
 *
 * **The bug this exists for.** Until September 21, 2026 the type scaled with
 * the tile's width alone and the line budget came from its height alone, and
 * neither knew the other or knew how long the headline was. Two things went
 * wrong on the live board for September 21, both visible in one screenshot:
 * a tile sixteen modules wide and three tall took type sized for sixteen
 * modules, asked for three lines of it, and the third line was sliced
 * through the middle with the footer sitting on top of it; and a tile ten by
 * seven holding a short sentence set that sentence at the top and left the
 * bottom half of the biggest tile on the board empty.
 *
 * So the size is fitted to the box and to the sentence instead. Walk the
 * sizes upward and keep the largest one whose whole headline still fits in
 * the room left under the footer. Pure arithmetic, no measuring in a
 * browser, and the answer is the same everywhere because it is in modules
 * rather than pixels.
 *
 * The four constants were read off a rendered board rather than guessed, and
 * they are the reason this is allowed to be arithmetic. If the typeface or
 * the footer changes, they are what changes with it.
 */
/**
 * Average glyph advance as a share of the font size, for this serif at this
 * weight, with the waste at the end of a wrapped line counted in. Measured
 * across the eleven tiles of the September 21 board, where the real figure
 * ran from 0.55 on a long sentence to 0.71 on a tile whose long words broke
 * early. The high end is the one to take: a line that turns out narrower
 * than the guess costs a little white space, and one that turns out wider
 * costs a line, which is what gets sliced in half.
 */
const CHAR_WIDTH = 0.62;
/** The stylesheet's line height on a tile headline. Measured: exactly this. */
const TILE_LINE_HEIGHT = 1.2;
/**
 * The footer, the padding and the gap, in modules: the height a headline
 * never gets. Measured at 0.80 on a 645 pixel board and 1.03 on a 390 pixel
 * one, because the footer has a pixel floor and a phone's module is small.
 * Set between them, nearer the phone, because every other part of this
 * arithmetic rounds toward drawing one line too many.
 *
 * **The limit, named.** On a phone the size clamp's own floor of ten pixels
 * beats this arithmetic on the smallest tiles, so a four by three tile there
 * holds about four lines where the arithmetic asked for five. The extra line
 * is cut by the box rather than by the clamp, so it loses its ellipsis. It
 * does not spill, it does not cross the footer, and the sentence it belongs
 * to was never going to fit in a tile that size. Worth fixing the day the
 * tiles get a short written form; not worth a second arithmetic in pixels.
 */
const TILE_CHROME = 0.92;
/** The stylesheet's baseline size, in modules: 38cqi against a sixteen module side. */
const TILE_BASE = 0.38;
/** The smallest and largest the type is ever set, as a multiple of the baseline. */
const FIT_MIN = 0.85;
const FIT_MAX = 3;

/**
 * The ceiling on a poster tile, below: a tile at least six modules each way
 * may set its headline larger than the ordinary ceiling, because the pie can
 * hand one story most of the board and a headline capped for a six module
 * tile left the rest of a sixteen module one empty. Nathan, October 18,
 * 2026: "it simply cannot be blank, it looks like a glitch".
 */
export const POSTER_FIT_MAX = 5.5;

export function fitType(w: number, h: number, length: number, ceiling: number = FIT_MAX): { fit: number; lines: number } {
  const room = Math.max(0.4, h - TILE_CHROME);
  const smallest = FIT_MIN * TILE_BASE;
  // Smallest first, keeping the last that fits. The answer is not monotonic:
  // a larger size takes fewer characters per line, so it can need a whole
  // extra line and stop fitting, and a size above that can fit again.
  let best: { size: number; lines: number } | null = null;
  for (let size = smallest; size <= ceiling * TILE_BASE + 1e-9; size += 0.01) {
    const perLine = Math.max(1, Math.floor(w / (CHAR_WIDTH * size)));
    const lines = Math.max(1, Math.ceil(length / perLine));
    if (lines * TILE_LINE_HEIGHT * size <= room) best = { size, lines };
  }
  if (best === null) {
    // Longer than its tile holds at any size this will set. The smallest
    // type, and as many lines as the box has room for, so what is cut is cut
    // by the ellipsis at the end of a full line rather than by the tile's
    // edge through the middle of one.
    return { fit: FIT_MIN, lines: Math.max(1, Math.floor(room / (TILE_LINE_HEIGHT * smallest))) };
  }
  return { fit: Number((best.size / TILE_BASE).toFixed(2)), lines: best.lines };
}

/** The fields a buzz posts: the story, and the date page to come back to. */
/** Where a buzz lands the reader afterwards: the date page, the full screen hive, or the story's own receipt. */
export type TapBack = "day" | "hive" | "receipt" | "pick";

function tapFields(story: WallStory, back: TapBack): string {
  const { month, day } = parts(story.wallDate);
  return `<input type="hidden" name="s" value="${story.id}"><input type="hidden" name="m" value="${month}"><input type="hidden" name="d" value="${day}">`
    + (back === "day" ? "" : `<input type="hidden" name="v" value="${back}">`);
}

/** The reader's own mark, hidden until wallMarks reveals it for the stories this browser backed. */
function mine(voice: Voice): string {
  return `<span class="wmine">You ${voice.past} this</span>`;
}

/**
 * The one control that spends a unit: a small form with one button, in the
 * tile's footer or at the end of a row. Decided September 10, 2026, after
 * the first person to use the wall could not find the receipt: the
 * headline had been the tap and the outlet name the link, and nobody
 * guesses that. A headline opens the story, because that is what a
 * headline does everywhere else, and the thing that votes says what it is.
 */
function buzzForm(story: WallStory, voice: Voice, back: TapBack = "day"): string {
  return `<form class="wbuzz" method="post" action="/boost">${tapFields(story, back)}`
    + `<button type="submit" aria-label="${escapeHtml(`${voice.button}: ${story.headline}`)}">${voice.button}</button></form>`;
}

/**
 * The other verb, October 19, 2026: one sting, posted to the same /boost
 * with k=sting. Small and dark beside the honey Buzz, so the page still
 * leans toward building up rather than tearing down.
 */
function stingForm(story: WallStory, back: TapBack = "day"): string {
  return `<form class="wsting" method="post" action="/boost">${tapFields(story, back)}<input type="hidden" name="k" value="sting">`
    + `<button type="submit" title="Sting it: this one does not matter" aria-label="${escapeHtml(`Sting: ${story.headline}`)}">Sting</button></form>`;
}

/** Taking a sting back, inside its thirty seconds. */
function unstingForm(story: WallStory, back: TapBack = "day"): string {
  return `<form class="wundo" method="post" action="/unboost">${tapFields(story, back)}<input type="hidden" name="k" value="sting">`
    + `<button type="submit" aria-label="${escapeHtml(`Undo that sting: ${story.headline}`)}">Undo</button></form>`;
}

/**
 * The one control that takes a buzz back: the same shape as the buzz form,
 * posting to /unboost, carrying the same three fields plus where to come
 * back to.
 *
 * Drawn only inside the sentence that follows a buzz that counted, and only
 * when the server knows which story that was, so a page somebody is merely
 * reading never carries one. docs/the-wall.md, the last entry in section 16:
 * the window is for a misclick and it is far too short to be a way of
 * changing your mind. Neither this nor the button's presence is permission;
 * the database decides and answers in one word.
 */
function undoForm(story: WallStory, voice: Voice, back: TapBack = "day"): string {
  return `<form class="wundo" method="post" action="/unboost">${tapFields(story, back)}`
    + `<button type="submit" aria-label="${escapeHtml(`Undo that ${voice.one}: ${story.headline}`)}">Undo</button></form>`;
}

/**
 * What kind of thing a tile is, drawn as a small line mark so the board
 * reads its mix at a glance: something that happened, somebody born, a
 * number one song, or the day's news. Four, not one per table: a fact, an
 * event and a release are all things that happened. Our own drawings at
 * one stroke weight, the same box as the marks in the bar, and never an
 * emoji, which is drawn differently by every phone.
 */
export type TileKind = "happened" | "born" | "song" | "album" | "film" | "news" | "answer" | "suggestion";

export function tileKind(story: Pick<WallStory, "subjectKind">): TileKind {
  if (story.subjectKind === null) return "news";
  if (story.subjectKind === "person") return "born";
  if (story.subjectKind === "song") return "song";
  if (story.subjectKind === "album") return "album";
  if (story.subjectKind === "film") return "film";
  // A song somebody has in their head today, docs/the-wall.md section 31.
  if (story.subjectKind === "answer") return "answer";
  // Something a reader suggested today, section 32.
  if (story.subjectKind === "suggestion") return "suggestion";
  return "happened";
}

export const KIND_WORD: Record<TileKind, string> = { happened: "Happened on this date", born: "Born on this date", song: "The number one song", album: "The number one album", film: "The number one film", news: "In the news today", answer: "Stuck in someone's head today", suggestion: "Suggested today" };

const KIND_MARK: Record<TileKind, string> = {
  happened: `<circle cx="12" cy="12" r="8.6"/><path d="M12 7.6V12l3.2 2.1"/>`,
  born: `<path d="M8.4 11.2h7.2v9.4H8.4zM12 3.6c1.8 1.9 2.7 3.2 2.7 4.4a2.7 2.7 0 0 1-5.4 0c0-1.2.9-2.5 2.7-4.4z"/>`,
  song: `<circle cx="7.5" cy="17" r="2.9"/><circle cx="16.5" cy="15" r="2.9"/><path d="M10.4 17V6.2l9-2.2V15"/>`,
  album: `<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="2.4"/>`,
  film: `<rect x="3.6" y="6" width="16.8" height="12" rx="1.6"/><path d="M3.6 10.2h16.8M8 6v12M16 6v12"/>`,
  news: `<rect x="3.6" y="5" width="16.8" height="14" rx="2.4"/><path d="M7.2 9.2h5.6M7.2 12.4h9.6M7.2 15.6h9.6"/>`,
  // Headphones: the song somebody is listening to in their head.
  answer: `<path d="M4.4 15.6v-3a7.6 7.6 0 0 1 15.2 0v3"/><rect x="3.6" y="14.2" width="4" height="6" rx="1.6"/><rect x="16.4" y="14.2" width="4" height="6" rx="1.6"/>`,
  // A raised hand: somebody put this here today.
  suggestion: `<path d="M8.6 12.4V5.8a1.5 1.5 0 0 1 3 0v5.4M11.6 10.6V4.4a1.5 1.5 0 0 1 3 0v6.2M14.6 11V6a1.5 1.5 0 0 1 3 0v8.2c0 3.7-2.6 6.4-6.1 6.4-2.4 0-4-1.1-5.3-3.1l-2-3.2a1.5 1.5 0 0 1 2.5-1.6l1 1.4"/>`,
};

export function kindMark(kind: TileKind): string {
  return `<span class="wkind wk-${kind}" title="${KIND_WORD[kind]}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${KIND_MARK[kind]}</svg><span class="sr">${KIND_WORD[kind]}.</span></span>`;
}

function footer(story: WallStory, live: boolean, voice: Voice, hive: boolean, trial: TrialState | null = null): string {
  const count = units(story.support, voice);
  // The sting sits after the buzz, on a story that can still be stung.
  const sting = live && !hive && trial?.phase !== "buried" ? stingForm(story, "day") : "";
  // The control first, then the count it changes, then the outlet, cut with
  // an ellipsis when the tile is narrow. No tier chip: the tile's colour is
  // its tier, the legend says so, and a chip beside the outlet was what
  // pushed a phone tile down to one line of headline.
  return `<span class="wfoot">${kindMark(tileKind(story))}${live ? buzzForm(story, voice, hive ? "hive" : "day") : ""}${sting}${count === "" ? "" : `<span class="wn">${count}</span>`}<span class="wo">${escapeHtml(story.outlet)}</span></span>`;
}

/**
 * One tile. The headline links to the receipt. While the date is taking
 * support, a button in the footer spends one unit. Either way it sits at
 * the anchor the server stored, at the size it stored.
 */
/**
 * The part of the square the page draws. The board is sixteen by sixteen and
 * a quiet day's tiles sit in the middle third of it, so drawn whole the
 * square was mostly black. The page zooms to the tiles: the smallest square
 * that holds every placed tile, never smaller than eight modules across so
 * one tile is not a wall, never larger than the board. It is still a square
 * and still one picture on a phone and a desktop; the stored rectangles are
 * untouched, and as the day fills the view widens until it is the whole
 * board. The sealed square, when it arrives, is drawn whole.
 */
export interface Viewport {
  ox: number;
  oy: number;
  side: number;
}

export const VIEW_MIN = 8;

export function viewportFor(rects: Array<{ mx: number; my: number; w: number; h: number }>): Viewport {
  if (rects.length === 0) return { ox: 0, oy: 0, side: VIEW_MIN };
  let x0 = BOARD_MODULES, y0 = BOARD_MODULES, x1 = 0, y1 = 0;
  for (const r of rects) {
    x0 = Math.min(x0, r.mx); y0 = Math.min(y0, r.my);
    x1 = Math.max(x1, r.mx + r.w); y1 = Math.max(y1, r.my + r.h);
  }
  const side = Math.min(BOARD_MODULES, Math.max(VIEW_MIN, x1 - x0, y1 - y0));
  const clamp = (v: number): number => Math.max(0, Math.min(BOARD_MODULES - side, v));
  const ox = clamp(Math.floor((x0 + x1) / 2 - side / 2));
  const oy = clamp(Math.floor((y0 + y1) / 2 - side / 2));
  return { ox, oy, side };
}

// ---------------------------------------------------------------------------
// Hindsight, docs/the-wall.md section 23
// ---------------------------------------------------------------------------

/** The latest verdict on a story, or null before its first anniversary. */
export function latestOutcome(story: Pick<WallStory, "outcomes">): WallOutcome | null {
  const all = story.outcomes ?? [];
  if (all.length === 0) return null;
  return [...all].sort((a, b) => b.anniversary - a.anniversary)[0]!;
}

/**
 * The mark in a tile's corner. The checker's stamp stands on its own and
 * wins; a verdict from the anniversary job marks a tile held or forgotten.
 * Nothing before the first anniversary, so a sealed board today is drawn
 * exactly as it was.
 */
export function outcomeStamp(story: Pick<WallStory, "status" | "outcomes">): string {
  if (story.status === "false") return `<span class="wstamp">Shown false</span>`;
  const latest = latestOutcome(story);
  if (latest === null || latest.outcome === "false") return "";
  return latest.outcome === "held"
    ? `<span class="wstamp wheld" title="Buzzed again on a later year's hive for this date">Held</span>`
    : `<span class="wstamp wforgot" title="On the board that day. Not buzzed on any later hive for this date">Forgotten</span>`;
}

const YEARS_ON: Record<number, string> = { 1: "One year on", 5: "Five years on", 10: "Ten years on" };

/**
 * The line under a sealed board once its stories have a verdict: "One year
 * on: two held, one forgotten." Counts the tiles on the board at the latest
 * anniversary any of them has reached. Null when none has, which is every
 * board until September 9, 2027.
 */
export function hindsightLine(day: Pick<WallDay, "stories">): string | null {
  const onWall = day.stories.filter((s) => s.rect !== null && (s.status === "placed" || s.status === "false"));
  const latest = Math.max(0, ...onWall.flatMap((s) => (s.outcomes ?? []).map((o) => o.anniversary)));
  if (latest === 0) return null;
  const counts = { held: 0, false: 0, forgotten: 0 };
  for (const s of onWall) {
    const at = (s.outcomes ?? []).find((o) => o.anniversary === latest);
    if (at) counts[at.outcome] += 1;
  }
  const word = (n: number, one: string, many: string): string => `${n === 1 ? "one" : n === 2 ? "two" : n === 3 ? "three" : n} ${n === 1 ? one : many}`;
  const partsOut: string[] = [];
  if (counts.held > 0) partsOut.push(`${word(counts.held, "held", "held")}`);
  if (counts.false > 0) partsOut.push(`${word(counts.false, "was shown false", "were shown false")}`);
  if (counts.forgotten > 0) partsOut.push(`${word(counts.forgotten, "forgotten", "forgotten")}`);
  if (partsOut.length === 0) return null;
  return `${YEARS_ON[latest] ?? `${latest} years on`}: ${partsOut.join(", ")}.`;
}

/**
 * The trial on a tile, October 19, 2026: the words, the score both sides
 * can see, and the minutes to the verdict. Nothing for a story with no
 * trial; a small mark for one that just survived.
 */
export function trialBar(trial: TrialState | null, now: number): string {
  if (trial === null) return "";
  if (trial.phase === "immune") return `<span class="wimmunebar" title="${TRIAL_WORDS.immune}. Stings bounce off it for now.">Survived a trial</span>`;
  if (trial.phase !== "trial" || trial.endsAt === null) return "";
  const minutes = Math.max(1, Math.ceil((Date.parse(trial.endsAt) - now) / 60_000));
  return `<span class="wtrialbar" role="status"><b>${TRIAL_WORDS.trial}</b>`
    + `<span class="wtrialscore"><span class="wtb">Buzz ${trial.buzzes}</span> <span class="wts">Sting ${trial.stings}</span></span>`
    + `<span class="wtrialclock">Verdict in ${minutes} min</span></span>`;
}

function tile(story: WallStory, live: boolean, voice: Voice, view: Viewport, hive: boolean, index: number = 0, crowned: boolean = false, trial: TrialState | null = null, now: number = Date.now()): string {
  const rect = story.rect!;
  const size = tileClass(rect);
  const count = units(story.support, voice);
  const label = `${story.headline}. ${story.outlet}. ${tierLabel(story.tier)}${count === "" ? "" : `, ${count}`}.`
    + (story.status === "false" ? " Later shown false." : "")
    + (crowned ? " Wears the crown." : "");
  // The crown, docs/the-wall.md section 30: on the most buzzed story and
  // nowhere else. A mark the stylesheet pins to the corner, on every size
  // of tile, because a crown that only the big tiles could wear would be
  // missing on the very day a small tile takes it.
  const crown = crowned ? crownMark() : "";
  // A poster: a big tile gets a kicker naming what kind of story it is, the
  // kind's mark drawn large and faint in the corner, a warm ground and type
  // allowed to grow until it fills the box. A tile with a picture draws the
  // picture over all of it. October 18, 2026: a big tile with no picture was
  // a headline in the top corner of an empty brown box.
  const poster = size === "big" && rect.w >= 6 && rect.h >= 5;
  const kind = tileKind(story);
  // The size and the line budget, fitted to the box and the sentence
  // together. fitType says why the two used to be worked out apart. A
  // poster's kicker takes about two thirds of a module off the top.
  const { fit, lines } = poster
    ? fitType(rect.w, rect.h - 0.7, story.headline.length, POSTER_FIT_MAX)
    : fitType(rect.w, rect.h, story.headline.length);
  // --i is the tile's place in the deal, for the stagger when the board
  // rises in. The same variable the covers and the feed rise on.
  // --tw is the tile's width in modules. Since the pie, docs/the-wall.md
  // section 18, a tile can be a quarter of the board or the whole of it,
  // and a headline set for a four module tile leaves a sixteen module one
  // three quarters empty. The stylesheet grows the type with the width.
  // The trial bar takes about two lines of the headline's room.
  const room = trial?.phase === "trial" ? Math.max(1, lines - 2) : trial?.phase === "immune" ? Math.max(1, lines - 1) : lines;
  const style = `grid-column:${rect.mx - view.ox + 1} / span ${rect.w};grid-row:${rect.my - view.oy + 1} / span ${rect.h};--lines:${room};--fit:${fit};--tw:${rect.w};--i:${index}`;
  const stamp = outcomeStamp(story);
  const classes = `wtile ${size} w-${story.tier}${rect.h <= 3 ? " wh3" : ""}${story.status === "false" ? " wfalse" : ""}${crowned ? " wcrowned" : ""}${poster ? ` wposter wp-${kind}` : ""}${trial?.phase === "trial" ? " wtrial" : ""}${trial?.phase === "immune" ? " wimmune" : ""}`;
  // The tile's decade, docs/the-wall.md section 30, so a stylesheet can
  // find a team's tiles. Absent when the headline carries no year.
  const decade = decadeOf(story);
  const team = decade === null ? "" : ` data-decade="${decade}"`;
  const receipt = storyPath(story);

  if (size === "tiny" || size === "small") {
    // The mural's ordinary tile. docs/the-wall.md section 27 made it its
    // picture, and where there was no picture its year, because a sentence
    // does not read at forty pixels. Nathan's call on September 22, 2026,
    // looking at the two boards side by side: the live hive's small tiles,
    // which draw the first words of the headline and cut it, read far better
    // than a board of bare years, and "2017" or "patents.google.c" on its own
    // tells a reader nothing. So the tile draws the headline, clamped, the
    // way the live tile does. The year is still in the markup and the
    // stylesheet shows it instead of the words on a board too narrow for
    // words, which is a phone, where the old rule was right. A tile with no
    // year says its outlet there, as it did before.
    //
    // Whether a tile has a picture is known only to the rules pictureRules
    // writes; there the year is hidden on a pictured tile, and the headline
    // reads over the picture through the scrim the same rules set.
    const year = tileYear(story.headline);
    const inner = `<span class="wh wsh">${escapeHtml(story.headline)}</span>`
      + `<span class="wyr">${escapeHtml(year ?? story.outlet)}</span>`
      + (count === "" ? "" : `<span class="wn">${count}</span>`);
    const small = trial?.phase === "trial" ? `<span class="wtrialtag" title="${TRIAL_WORDS.trial}: buzz ${trial.buzzes}, sting ${trial.stings}">Trial</span>` : "";
    return `<a class="${classes}${year === null ? " wnoyr" : ""}" id="w-${story.id}" href="${receipt}" style="${style}"${subjectAttr(story)}${team} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${inner}${small}${stamp}${crown}</a>`;
  }

  const takes = live && story.status !== "false";
  const kicker = poster ? `<span class="wkick" aria-hidden="true">${KIND_WORD[kind]}</span>` : "";
  const glyph = poster ? `<span class="wglyph" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${KIND_MARK[kind]}</svg></span>` : "";
  return `<div class="${classes}" id="w-${story.id}" style="${style}"${subjectAttr(story)}${team} role="listitem">`
    + `${glyph}<span class="wtop">${kicker}<a class="wh" href="${receipt}" title="${escapeHtml(label)} The receipt: every source, every quotation, every check.">${escapeHtml(story.headline)}</a></span>`
    + `${trialBar(trial, now)}${mine(voice)}<span class="wstungmark">You stung this</span>${footer(story, takes, voice, hive, trial)}${stamp}${crown}</div>`;
}

/**
 * One tile on the live hive, docs/the-wall.md section 21. The same headline,
 * mark, button, count and outlet as tile(), inside a cell the page's script
 * can light, move and resize. The tile is positioned by four custom
 * properties in modules of the whole board rather than by the grid, so the
 * script moves it by changing four numbers and the stylesheet animates the
 * move; the cell inside carries the glow, --heat, nought for a story nobody
 * has buzzed and one for the most buzzed. Only serve.ts draws these, for the
 * live section of an open date's full screen hive, and the script builds the
 * same shape for a story the pie brings onto the board later.
 */
export function liveTile(story: WallStory, live: boolean, voice: Voice, index: number = 0, heat: number = 0, crowned: boolean = false): string {
  const rect = story.rect!;
  const count = units(story.support, voice);
  const label = `${story.headline}. ${story.outlet}. ${tierLabel(story.tier)}${count === "" ? "" : `, ${count}`}.`
    + (story.status === "false" ? " Later shown false." : "")
    + (crowned ? " Wears the crown." : "");
  const { fit, lines } = fitType(rect.w, rect.h, story.headline.length);
  const style = `--x:${rect.mx};--y:${rect.my};--w:${rect.w};--h:${rect.h};--lines:${lines};--fit:${fit};--tw:${rect.w};--i:${index}`;
  const stamp = outcomeStamp(story);
  const classes = `wtile big w-${story.tier}${rect.h <= 3 ? " wh3" : ""}${story.status === "false" ? " wfalse" : ""}${crowned ? " wcrowned" : ""}`;
  const takes = live && story.status !== "false";
  // The crown goes inside the cell, which is what the script moves and
  // lights, so it travels with the tile. The script adds and removes the
  // same mark as the crown changes hands.
  return `<div class="${classes}" id="w-${story.id}" style="${style}"${subjectAttr(story)} role="listitem">`
    + `<div class="wcell" style="--heat:${heat}"><span class="wstripe"></span>`
    + `<a class="wh" href="${storyPath(story)}" title="${escapeHtml(label)} The receipt: every source, every quotation, every check.">${escapeHtml(story.headline)}</a>`
    + `${mine(voice)}${footer(story, takes, voice, true)}${stamp}${crowned ? crownMark() : ""}</div></div>`;
}

/** "bbc.com and npr.org", "bbc.com, npr.org and theguardian.com". */
export function andList(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]!}`;
}

/**
 * The year a history row is about, as an attribute, so the server can put
 * the reader's age on it without touching the baked page. Only a headline
 * that opens "1975: " has one; the news and the people do not, because the
 * news is this year and a person's birth year is not something that
 * happened to the reader. See ageMark in serve.ts.
 */
export function yearAttr(headline: string): string {
  const found = /^(\d{3,4}): /.exec(headline);
  return found === null ? "" : ` data-y="${found[1]}"`;
}


function stateLine(day: WallDay, now: number): string {
  const closes = day.closedAt ?? day.closesAt;
  const closed = Date.parse(closes) <= now;
  const notYet = now < Date.parse(day.opensAt);
  // The third day is the one after the date, and the close is the midnight
  // that ends it.
  const after = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  const ending = `${monthName(after.getUTCMonth() + 1)} ${after.getUTCDate()}, ${after.getUTCFullYear()}`;
  // The three words that carry the mechanic are set apart, so the clock line
  // teaches them: a hive is open, it seals at a fixed hour, and then it is
  // permanent. Nathan, September 10, 2026.
  const key = (word: string): string => `<em class="wkey">${word}</em>`;
  if (closed) return `<b>Sealed</b> at midnight Eastern ending ${ending}. ${key("Permanent")}.`;
  if (notYet) return `<b>Opens tonight</b> at midnight Eastern. ${key("Seals")} at midnight Eastern ending ${ending}, then ${key("permanent")}.`;
  return `<b>Open.</b> ${key("Seals")} at midnight Eastern ending ${ending}, then ${key("permanent")}.`;
}

/**
 * The square. Sixteen by sixteen modules, drawn as a grid whose columns and
 * rows are fixed, so it is one square on a phone and one square on a desktop
 * and never a layout that reflows. Every tile sits at the anchor the server
 * stored, at the size it stored, and links to its receipt.
 */
/** The comments a live wall is swapped in between. Present on every date page, wall or no wall. */
export const WALL_START = "<!--wall:start-->";
export const WALL_END = "<!--wall:end-->";

/**
 * The date's history rows sit inside the wall region, in the one feed, and
 * they are baked: the live read has no history data and needs none. These
 * markers let serve.ts lift them out of the baked page and hand them back to
 * the live section, so one feed can be half live and half baked.
 */
export const HISTORY_START = "<!--history:start-->";
export const HISTORY_END = "<!--history:end-->";

/** The baked history rows inside a page's wall region, or "". */
export function historyFrom(html: string): string {
  const start = html.indexOf(HISTORY_START);
  const end = html.indexOf(HISTORY_END, start);
  if (start < 0 || end < 0) return "";
  return html.slice(start + HISTORY_START.length, end);
}

/**
 * The baked page with a fresh wall section in place of the baked one, or
 * null when the page carries no markers, in which case it is served as it
 * was. Written with a function so a dollar sign in a headline cannot be
 * read as a capture group.
 */
export function replaceWall(html: string, section: string): string | null {
  const start = html.indexOf(WALL_START);
  const end = html.indexOf(WALL_END, start);
  if (start < 0 || end < 0) return null;
  return html.slice(0, start) + section + html.slice(end + WALL_END.length);
}

export interface WallOptions {
  /**
   * Draw the tap forms. Only serve.ts sets this, for the section it renders
   * at request time, and only then if the date is taking boosts by the
   * clock. A baked page never carries a form, so the fallback for a failed
   * live read is a wall that can be read and not tapped, which is the honest
   * state when the database cannot be reached.
   */
  interactive?: boolean;
  /**
   * The full screen page: the hive alone, as big as the window, with its
   * count and its sentences and nothing else. A buzz from it comes back to
   * it.
   */
  hive?: boolean;
  /**
   * The month and day the page is for, so a date with no wall yet can say
   * when its first hive opens. Without it a page with no wall draws
   * nothing, as before.
   */
  date?: { month: number; day: number };
  /**
   * The story a buzz just counted for, on the one request that follows it,
   * so the sentence saying it counted can carry the Undo button. Null on
   * every other request, and the button is drawn nowhere else.
   *
   * It travels in the query string rather than in the fragment, because the
   * fragment is what scrolls the page to the tile and a fragment never
   * reaches a server. docs/the-wall.md, the last entry in section 16.
   */
  undo?: WallStory | null;
  /** The story a sting just landed on, for its thirty second Undo. October 19, 2026. */
  stingUndo?: WallStory | null;
  /**
   * What this browser backed on this same day in earlier years, newest
   * first. docs/the-wall.md section 15.
   *
   * Drawn by the server into the section rather than written by wallMarks as
   * a style rule, which is what the brief for it asked for and is a
   * deliberate departure. A headline is the source's own wording and can
   * carry a quotation mark or the characters that end a style element, and
   * inside a CSS `content:` string escapeHtml does not apply and a headline
   * containing `</style>` ends the stylesheet and spills the rest of the page.
   * `foundBlock` already draws one reader's own stories into this section on
   * a request that is never stored, and this is that same shape. The count
   * and the marks stay in wallMarks, where they are generated text.
   *
   * Only ever on a request answered `no-store`, and only ever this browser's
   * own. No count, no rank, nobody else's.
   */
  anniversary?: Anniversary[];

  /**
   * Whether to draw the link to this browser's own record. docs/the-wall.md
   * section 25.
   *
   * True for a request carrying the token cookie and for no other, because
   * the only thing that ever mints that token is tapping Buzz, so the link
   * is shown to readers who have a record and to nobody else. A request
   * that draws it is answered `no-store` for the same reason the marks and
   * the Undo button make one: the page carries something that is one
   * reader's own.
   */
  yours?: boolean;
}

/** One buzz this browser cast on this day in an earlier year. */
export interface Anniversary {
  storyId: string;
  headline: string;
  /** "2025-09-10". */
  wallDate: string;
}

// ---------------------------------------------------------------------------
// The private record. docs/the-wall.md section 25.
// ---------------------------------------------------------------------------

/** One buzz on this browser's own record, as wall_web_record answers it. */
export interface RecordRow {
  storyId: string;
  headline: string;
  /** "2026-09-09". */
  wallDate: string;
  /** Whether the date has sealed, by the database's clock rather than this one. */
  sealed: boolean;
  /** The story's own status: pool, placed, overflow or false. */
  status: string;
  /** The latest anniversary's verdict, or null, which is every row until September 9, 2027. */
  outcome: WallOutcomeKind | null;
}

/**
 * Where one story on the record stands, in one word or two.
 *
 * The ladder in section 25, and a later fact replaces an earlier one rather
 * than sitting beside it, so a row is one sentence. Shown false comes before
 * everything because a story stamped false takes no more buzzes whether its
 * date has sealed or not, and the anniversary's verdict comes before the
 * board because it is the newer fact about the same story.
 *
 * Every word here is about the story. None of it is about the reader, which
 * is the whole rule this page is built inside.
 */
export function recordStanding(row: Pick<RecordRow, "sealed" | "status" | "outcome">): string {
  if (row.outcome === "false" || row.status === "false") return "Shown false";
  if (row.outcome === "held") return "Held";
  if (row.outcome === "forgotten") return "Forgotten";
  if (!row.sealed) return "Open";
  return row.status === "placed" ? "On the board" : "In the pool";
}

/**
 * The way to this browser's own record, under the board.
 *
 * One link and one clause, and deliberately not a count: section 25 refuses
 * every number on this page and a number in front of it would be the same
 * thing one step earlier.
 */
export function yoursLine(yours: boolean | undefined, voice: Voice): string {
  if (yours !== true) return "";
  // Just the link, since September 22, 2026. What the page is, that only
  // this browser sees it and that it is not a score, is said on the page
  // itself, where it is true, rather than twice.
  return `<p class="wnote wyours"><a href="/yours/">Everything you have ${voice.past}</a></p>`;
}

export function wallSection(day: WallDay | null, name: string, now: number = Date.now(), options: WallOptions = {}): string {
  return `${WALL_START}${wallBody(day, name, now, options)}${WALL_END}`;
}

/** "/september-9/hive/", the full screen page for a date's hive. */
export function hivePath(month: number, day: number): string {
  return `/${slug(month, day)}/hive/`;
}

/**
 * The three hives open at once, as a row of pills: yesterday's, which still
 * takes one buzz, today's, and tomorrow's, which takes stories. The one being
 * read is marked and not a link. Drawn at request time only, because a baked
 * page cannot know which three dates are open. September 22, 2026.
 */
export function hiveDaysNav(month: number, day: number, now: number = Date.now()): string {
  const words = ["Yesterday", "Today", "Tomorrow"];
  const pills = [...openWallDates(now).values()].map((wallDate, i) => {
    const [, m, d] = wallDate.split("-").map(Number) as [number, number, number];
    const label = `<b>${words[i]}</b> ${monthName(m).slice(0, 3)} ${d}`;
    return m === month && d === day
      ? `<span class="wday here" aria-current="page">${label}</span>`
      : `<a class="wday" href="${hivePath(m, d)}">${label}</a>`;
  });
  return `<nav class="wdays" aria-label="The three open hives">${pills.join("")}</nav>`;
}

/**
 * What a date with no hive yet says. Every date gets its first hive the day
 * before it arrives, and the page says so rather than saying nothing.
 */
export function promise(name: string, month: number, day: number, now: number): string {
  const [y] = easternDateOf(now).split("-").map(Number) as [number];
  // The next time this date comes round, by the Eastern calendar.
  let year = y;
  const todayKey = easternDateOf(now);
  const candidate = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (candidate < todayKey) year = y + 1;
  const before = new Date(Date.UTC(year, month - 1, day - 1));
  const opens = `${monthName(before.getUTCMonth() + 1)} ${before.getUTCDate()}, ${before.getUTCFullYear()}`;
  // The blank board is drawn, with the opening date on it, so a date with
  // no hive yet looks like a hive waiting rather than a paragraph.
  return `<section class="wall wpromise" aria-labelledby="wallhead">
<p class="whead">${beeSvg()}<span class="section" id="wallhead">The hive for ${escapeHtml(name)}</span> <span class="wstate">Not open yet.</span></p>
<p class="wlede">${escapeHtml(name)} has no hive yet. Its first one opens on ${opens} at midnight Eastern, takes the day's news and the buzzes people give it, and seals two days later, for good. Every date gets one a year, and they stack.</p>
<div class="wboard wblank" role="img" aria-label="An empty hive with a birthday candle on it. The first one for ${escapeHtml(name)} opens ${opens}.">
<p class="wnothing"><img class="wcandle" src="/hero/candle.svg" alt="" width="1200" height="2290"><b>First hive opens ${opens}</b><span>at midnight Eastern. Buzzing starts then.</span></p>
</div>
</section>`;
}

/** Hours until an instant, said plainly. */
function hoursUntil(iso: string, now: number): string {
  const hours = Math.max(0, Math.round((Date.parse(iso) - now) / 3_600_000));
  if (hours === 0) return "less than an hour";
  return hours === 1 ? "about an hour" : `about ${hours} hours`;
}

/** Whether the date is taking boosts at an instant: all three open days. */
export function takingBoosts(day: WallDay, now: number): boolean {
  const closes = day.closedAt ?? day.closesAt;
  return now >= Date.parse(day.opensAt) && now < Date.parse(closes);
}

/**
 * The taps a fresh browser has on a date at an instant, by the rule in
 * docs/the-wall.md section 4: three on each of yesterday's, today's and
 * tomorrow's hives. Each hive keeps its own budget.
 */
export function allowanceOn(day: WallDay, now: number): number {
  if (!takingBoosts(day, now)) return 0;
  return 3;
}

const WORDS = ["No", "One", "Two", "Three", "Four"];

/**
 * The remaining count, said so it means something: "Two taps left today."
 * The same sentence is written for every reader by the section and
 * rewritten for one reader by wallMarks, through ::after content, so the
 * shared, cached section carries the allowance and the browser's own number
 * lands on top of it.
 */
export function tapsLeftSentence(left: number, allowance: number, voice: Voice = BEE, next: string = ""): string {
  const n = Math.max(0, Math.min(left, WORDS.length - 1));
  const word = WORDS[n]!;
  const tap = n === 1 ? voice.one : voice.many;
  // Kept for old stored responses and the unapplied refill migration. The
  // current three-hive rule always sends an allowance of three.
  const legacyDayAfter = allowance === 1;
  // With refills, docs/the-wall.md section 30, the count is what has arrived
  // and not been spent, and the sentence says when the next one comes:
  // "No buzzes left right now. The next one arrives at 4 pm Eastern." The
  // words come from refills.ts and are "" until the migration is applied.
  if (next !== "") {
    const arriving = ` The next one arrives at ${next}.`;
    if (n === 0) return `No ${voice.many} left right now.${arriving}`;
    return `${word} ${tap} left right now.${arriving}`;
  }
  if (n === 0) return legacyDayAfter ? `No ${voice.many} left today on this date.` : `No ${voice.many} left today.`;
  return legacyDayAfter ? `${word} ${tap} left today on this date. It closes tonight.` : `${word} ${tap} left today.`;
}

/**
 * The count for a browser that has done nothing on the date: what has
 * arrived by now with refills on, the day's allowance without. The day's
 * allowance is still what the dots draw and what "on this date" is decided
 * by; this is the number in the sentence.
 */
export function freshLeft(day: WallDay, now: number, on: boolean = REFILLS_ON): number {
  const allowance = allowanceOn(day, now);
  if (!on || allowance === 0) return allowance;
  return Math.min(allowance, arrivedBy(now, day.wallDate));
}

function countLine(day: WallDay, now: number, voice: Voice, live: boolean = true): string {
  // Before the date arrives the square itself says when it opens, and after
  // it seals there is nothing to count. And only where a buzz can be spent:
  // the baked page carries no forms, and a count on it is the allowance for
  // a browser that has done nothing, shown to a reader who may have done
  // everything.
  if (!takingBoosts(day, now) || !live) return "";
  const allowance = allowanceOn(day, now);
  return `<p class="wcount"><span class="wleft"></span></p>` +
    `<style>.wleft::after{content:"${tapsLeftSentence(freshLeft(day, now), allowance, voice, nextRefillWords(now, day.wallDate, allowance))}"}</style>`;
}

/**
 * What the page says back after a tap, one sentence per outcome, hidden
 * until the redirect names one. The same trick the remembrance answers use:
 * :target reveals a sentence already on the page, so the site answers
 * without running a script. Every wall section carries them, baked pages
 * included, because a tap can be refused on a date that closed after the
 * page was served, and that reader lands on the baked page.
 */
export function afterwords(voice: Voice, name: string, undo: WallStory | null = null, back: TapBack = "day", live: boolean = false, took: string | null = null, stingUndo: WallStory | null = null): string {
  const v = voice;
  // The crown, when the buzz that just counted took it. Jason's call,
  // September 23, 2026: the list under the board says it two lines down,
  // and the sentence that answers the tap should say it too.
  const crowned = took === null ? "" : ` <b class="wcrowntook">${escapeHtml(took)}</b>`;
  // The Undo button, only on the page that follows a buzz that counted, and
  // only when the redirect said which story it counted for. The sentence is
  // the same one either way: what changes is whether there is still a way
  // back out of it.
  const takeItBack = undo === null
    ? ""
    // A div, not a paragraph. A paragraph cannot contain a form: a browser
    // closes it before the form, which puts the button outside whatever the
    // paragraph was doing. That is exactly the bug this line had first.
    : `<div class="wundoline">${undoForm(undo, v, back)}<span class="wundonote">Thirty seconds, for a tap you did not mean.</span></div>`;
  // On the live hive the tile has already grown by the time this shows, so
  // the hourly sentence would be false there; the page writes what the
  // buzz moved into the span instead (HiveShare in hive-live.ts).
  const kept = live
    ? `That counts. <span class="wshare" id="wshare"></span> <span class="wleft"></span>`
    : `That counts.${crowned} <span class="wleft"></span> The hive redraws every hour, so a bigger tile can take up to an hour to show; your mark is there now.`;
  const rallied = live
    ? `
<p class="wsaid" id="wrallied">Link copied. Send it to whoever should ${v.one} this. It opens the hive with that tile lit, and nothing about you or them travels with it.</p>`
    : "";
  return `<div class="wsaids">
<div class="wsaid" id="wkept"><p>${beeSvg()}${kept}</p>${takeItBack}</div>
<p class="wsaid" id="wundone">Taken back. That ${v.one} is gone and you have it again. <span class="wleft"></span></p>
<p class="wsaid" id="wtoolate">That one stands. A ${v.one} can be taken back for thirty seconds after it is cast, and only by the browser that cast it. Nothing was changed.</p>
<p class="wsaid" id="walready">You already ${v.past} that one, on this browser. It did not spend a ${v.one}.</p>
<p class="wsaid" id="wspent">That is every ${v.one} you have on this date today, so that one did not count. It is still a good story to have picked. <a class="uncgo" href="/unc/">Play how unc are you?</a></p>
<p class="wsaid" id="wnotyet">Not yet. A date takes ${v.many} from the day itself, and this one has not arrived.</p>
<p class="wsaid" id="wclosed">This hive has sealed and is permanent now. That ${v.one} arrived after midnight and was not counted.</p>
<p class="wsaid" id="wfalse">That story was later shown false. It keeps its place on the hive and takes no ${v.many}.</p>
<p class="wsaid" id="wfailed">That did not save, and it was this end rather than yours. The date is fine. Try it again.</p>${rallied}
<p class="wsaid" id="wabsent">That one is not on this hive yet, so there was nothing to ${v.one}. Nothing was spent.</p>
<p class="wsaid" id="wmiss">Nothing filed for ${escapeHtml(name)} says that. Nothing was spent. On today's hive you can suggest it: search for it in the box under the board.</p>
<p class="wsaid" id="wblank">Those words are too common to search on. Try a name, a place or what happened. Nothing was spent.</p>
<p class="wsaid" id="wnofind">The hive could not be searched just now: either it has sealed, or this end could not reach it. Nothing was spent. Try it again.</p>
<div class="wsaid wsaidsting" id="wstung"><p>Stung. That was your one sting today. Three stings put a story on trial, and the hive decides at the next redraw.</p>${stingUndo === null ? "" : `<div class="wundoline">${unstingForm(stingUndo, back)}<span class="wundonote">Thirty seconds, for a sting you did not mean.</span></div>`}</div>
<p class="wsaid" id="walreadystung">You already stung that one, on this browser. Nothing was spent.</p>
<p class="wsaid" id="wsided">You ${v.past} that one. A story gets your ${v.one} or your sting, never both. Pick a side.</p>
<p class="wsaid" id="wstingspent">That is your one sting for today. It comes back tomorrow.</p>
<p class="wsaid" id="wimmune">${TRIAL_WORDS.immune}. Stings bounce off it for six hours. Nothing was spent.</p>
<p class="wsaid" id="wburied">${TRIAL_WORDS.buried}. Nothing moves it now, and nothing was spent.</p>
<p class="wsaid" id="wunstung">Sting taken back. You have it again.</p>
</div>`;
}

/**
 * What to say when a buzz that just counted took the crown, or null. The
 * crown's last change of hands has to be to this story and inside the last
 * minute, so a buzz on a story that already wore it says nothing, and a
 * page opened later with the same query says nothing either.
 */
export function crownTook(day: WallDay, storyId: string, now: number): string | null {
  const crown = crownFor(day);
  const last = crown.changes[crown.changes.length - 1];
  if (last === undefined || last.to !== storyId || crown.holder !== storyId) return null;
  if (now - Date.parse(last.at) > 60_000 || now < Date.parse(last.at) - 5_000) return null;
  const names = new Map(day.stories.map((s) => [s.id, crownName(s)]));
  return crownSaid(last, (id) => names.get(id) ?? "a story in the feed");
}

/** The one line above an open board, docs/the-wall.md section 30. */
export const HOW_TO = "Crown what mattered today. Each buzz makes its tile bigger.";

/** The most a reader may type into the field. The input says so and the server holds it to the same. */
export const ASK_MAX = 120;

/**
 * How long ago, in words. "one year ago today", "two years ago today".
 *
 * Years, because that is the only span this can be: the anniversary is the
 * same month and day in an earlier year, so the difference is always a whole
 * number of years and never a number of days. Plain numerals past ten, which
 * this site will not reach for another decade.
 */
export function yearsAgo(from: string, to: string): string {
  const was = Number(from.slice(0, 4));
  const now = Number(to.slice(0, 4));
  const gap = now - was;
  if (!Number.isFinite(gap) || gap < 1) return "";
  const words = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const said = gap < words.length ? words[gap]! : String(gap);
  return `${said} ${gap === 1 ? "year" : "years"} ago today`;
}

/**
 * What this browser backed on this day in earlier years.
 *
 * docs/the-wall.md section 15: not a score and not karma, which sections 6
 * and 8 refuse. A memory, shown only to the person who made it. So there is
 * no count on it, no rank, no total and nothing about anybody else: the
 * headline they backed, when, and a link to the receipt that is still there.
 *
 * A story keeps its receipt page after a newer wall takes the hive on the
 * date page, which is what the build already promises, so the link works
 * years later.
 */
export function anniversaryBlock(entries: Anniversary[], day: WallDay, voice: Voice): string {
  if (entries.length === 0) return "";
  const rows = entries.map((entry) => {
    const { month, day: d } = parts(entry.wallDate);
    const when = yearsAgo(entry.wallDate, day.wallDate);
    return `<li><span class="wannivwhen">You ${voice.past} this, ${escapeHtml(when)}</span>`
      + `<a href="/${slug(month, d)}/wall/${entry.storyId}/">${escapeHtml(entry.headline)}</a></li>`;
  }).join("\n");
  return `<section class="wanniv" aria-labelledby="wannivhead">
<h2 class="section" id="wannivhead">You were here</h2>
<p class="wnote">Only you can see this. It is on this browser and it is not a score.</p>
<ul class="wannivlist">
${rows}
</ul>
</section>`;
}

/**
 * The order of a kind on the comb, September 22, 2026: a page with three
 * hundred cells of news in the order they arrived was a list, not a comb.
 * What people buzzed comes first, because one buzz beats every score, then
 * the date's own biggest history by the priority the seeder stamped (3 for
 * a row Wikipedia's editors picked or somebody wrote a lead line for, 2 for
 * the three most looked up people, 1 for the rest, 0 for the feeds), then
 * the news by how many desks carried it, which agreeOnNews already sorted
 * it by and this keeps, then arrival. Nothing here is a new number; every
 * rank it reads already existed.
 */
export function combRank(stories: readonly WallStory[], alsoIn: ReadonlyMap<string, readonly string[]>): WallStory[] {
  const desks = (s: WallStory): number => (alsoIn.get(s.id)?.length ?? 0);
  // The editor's score sits between buzzes and priority: a buzz beats it,
  // it beats the rules. September 22, 2026.
  return [...stories].sort((a, b) =>
    b.support - a.support
    || (b.interest ?? 0) - (a.interest ?? 0)
    || b.priority - a.priority
    || desks(b) - desks(a)
    || a.submittedAt.localeCompare(b.submittedAt)
    || a.id.localeCompare(b.id));
}

/**
 * The moment the board sealed, in numbers, under a sealed board. Hana's
 * walkthrough, September 22, 2026: the hive for September 20 had 8 tiles
 * sealed where an open hive shows 43, and nothing said why, so it read as
 * though the seal had thrown the rest away.
 *
 * It had not. Nothing leaves a board when it seals. Every hive that sealed
 * before September 22, 2026 was cut under the old rule, which put at most
 * eight stories nobody had buzzed on the board (worker/src/wall/allocator.ts,
 * UNBACKED_PLACED, raised to forty that day), and the sealed board is never
 * re-cut. So this says how many buzzes the board sealed with, and, on those
 * older hives, that the smaller board is the rule of the time.
 */
export const OLD_BOARD_SEALED_BY = Date.parse("2026-09-22T04:00:00Z");

export function sealedLine(day: Pick<WallDay, "closesAt" | "closedAt">, onWall: Array<Pick<WallStory, "support">>, voice: Voice = BEE): string {
  const buzzes = onWall.reduce((sum, s) => sum + Math.max(0, s.support), 0);
  const backed = onWall.filter((s) => s.support > 0).length;
  const tiles = onWall.length === 1 ? "1 story" : `${onWall.length} stories`;
  const said = buzzes === 0
    ? `Nobody ${voice.past} this hive before it sealed, so the board is the ${tiles} it opened with.`
    : `It sealed with ${units(buzzes, voice)} on ${backed === 1 ? "1 story" : `${backed} stories`}, and those are the biggest tiles.`;
  const older = Date.parse(day.closedAt ?? day.closesAt) <= OLD_BOARD_SEALED_BY
    ? ` Hives that sealed before September 22, 2026 put at most eight stories nobody had ${voice.past} on the board, so they are smaller than today's.`
    : "";
  return said + older;
}

/**
 * The crown as it stands on this day, from the buzz rows and the stories.
 * docs/the-wall.md section 30. A day with no rows read has no crown.
 */
export function crownFor(day: Pick<WallDay, "stories" | "boosts"> & Partial<Pick<WallDay, "stings" | "closesAt" | "closedAt">>, now: number = Date.now()): Crown {
  // With no sting on the day, exactly the crown it always was.
  if ((day.stings ?? []).length === 0 || day.closesAt === undefined) return crownOf(day.boosts ?? [], day.stories);
  // A story the hive buries loses the crown at the moment it is buried,
  // October 19, 2026. trial.ts says how.
  const states = trialsFor({ stories: day.stories, boosts: day.boosts, stings: day.stings, closesAt: day.closesAt, closedAt: day.closedAt ?? null }, now);
  const burials = new Map<string, string>();
  for (const [id, st] of states) if (st.phase === "buried" && st.buriedAt !== null) burials.set(id, st.buriedAt);
  const eligible = new Set(day.stories.filter((x) => x.status !== "false").map((x) => x.id));
  const replay = crownWithBurials((day.boosts ?? []).map((b) => ({ storyId: b.storyId, at: b.castAt, units: b.units })), eligible, burials);
  return { holder: replay.holder, count: replay.count, changes: replay.changes };
}

/**
 * Every story's trial on a day at an instant, October 19, 2026: clear, on
 * trial, immune or buried, with its buzzes and its stings. A replay of the
 * rows (trial.ts), so the same at any time for any reader.
 */
export function trialsFor(day: Pick<WallDay, "stories" | "boosts" | "stings" | "closesAt" | "closedAt">, now: number = Date.now()): Map<string, TrialState> {
  return trialsAt(
    (day.boosts ?? []).map((b) => ({ storyId: b.storyId, at: b.castAt, units: b.units })),
    (day.stings ?? []).map((x) => ({ storyId: x.storyId, at: x.castAt })),
    now,
    day.closedAt ?? day.closesAt,
  );
}

/**
 * What a story is called in a crown line: a person's name, a song's title
 * with its artist, an album's or a film's title, and otherwise the headline.
 * "Bruce Springsteen took the crown from Ray Charles" is the sentence the
 * brief asked for, and a person's tile headline is their name, what they
 * are and their years, which is three clauses too many for it. Anything
 * this cannot read stays the headline, cut at a word by the replay.
 */
export function crownName(story: Pick<WallStory, "headline" | "subjectKind"> & { url?: string }): string {
  const h = story.headline;
  // A suggestion goes by its article's title, read off its own address,
  // without the description the headline carries after it. Section 32.
  if (story.subjectKind === "suggestion" && story.url !== undefined) return suggestionName({ url: story.url, headline: h });
  if (story.subjectKind === "person") {
    const m = /^(.+?), .*\bborn \d{3,4}/.exec(h);
    if (m !== null) return m[1]!;
  }
  if (story.subjectKind === "song") {
    const s = songParts(h);
    if (s !== null) return s.title;
  }
  if (story.subjectKind === "album") {
    const m = /^\d{4}: (.+) was the number one album$/.exec(h);
    if (m !== null) return m[1]!;
  }
  if (story.subjectKind === "film") {
    const m = /^\d{4}: (.+) was the number one film/.exec(h);
    if (m !== null) return m[1]!;
  }
  // A song in somebody's head: its title and artist, the same words a
  // number one's crown line uses, without the year in front.
  if (story.subjectKind === "answer") {
    const m = /^(?:\d{4}: )?(".+" by .+)$/s.exec(h);
    if (m !== null) return m[1]!;
  }
  return h;
}

/**
 * The list under the board: every time the crown changed hands, oldest
 * first, each line with the Eastern time of the buzz that moved it. An
 * open board nobody has buzzed says so in one line, so the reader knows
 * the first buzz takes it. A sealed board with no buzzes shows nothing,
 * because the line under it already says nobody buzzed, and a date that
 * has not opened shows nothing, because there is nothing to replay.
 *
 * It is a fact about tiles. Every line names two stories and a time of
 * day, and the time of day is when an anonymous buzz landed, which the
 * live hive already shows as it happens and the privacy page says. No
 * line names, counts or points at a person.
 *
 * `live` adds the empty status line the live page writes a takeover into.
 */
export function crownBlock(day: WallDay, crown: Crown, voice: Voice, now: number, live: boolean = false): string {
  const notYet = now < Date.parse(day.opensAt);
  if (notYet) return "";
  const closed = !takingBoosts(day, now);
  if (closed && crown.changes.length === 0) return "";
  const names = new Map(day.stories.map((s) => [s.id, crownName(s)]));
  const nameOf = (id: string): string => names.get(id) ?? "a story in the feed";
  const items = crown.changes.length === 0
    ? `<li class="wcrownnone">${escapeHtml(noCrownYet(voice))}</li>`
    : crown.changes.map((c) => `<li>${escapeHtml(crownLine(c, nameOf))}</li>`).join("\n");
  const say = live ? `\n<p class="wcrownsay" id="wcrownsay" role="status" aria-live="polite"></p>` : "";
  const sub = closed
    ? `The most ${voice.past} story wore it. Every time it changed hands before the seal:`
    : `The most ${voice.past} story wears it. Every time it changes hands today:`;
  return `<div class="wcrown" id="wcrown">
<p class="wcrownhead">${crownMark()}<b>The crown</b> <span class="wcrownsub">${sub}</span></p>${say}
<ol class="wcrownlist" id="wcrownlist">
${items}
</ol>
</div>`;
}

/**
 * Decade teams, docs/the-wall.md section 30: which decade holds the most
 * of the hive, by buzzes. One line under the board, and the top three
 * decades with their counts. Nothing with no buzzes, nothing before the
 * date opens. It counts buzzes on tiles and never anything about a reader.
 * `live` adds the id the live page rewrites.
 */
export function decadesBlock(day: WallDay, name: string, voice: Voice, now: number, live: boolean = false): string {
  if (now < Date.parse(day.opensAt)) return "";
  const closed = !takingBoosts(day, now);
  const standing = decadeStanding(day);
  const line = decadeLine(day, name, voice, closed);
  if (line === "") return live ? `<div class="wdecades" id="wdecades" hidden><p class="wdecadeline" id="wdecadeline"></p><p class="wdecadeteams" id="wdecadeteams"></p></div>` : "";
  // The top three, or every decade in a tie at the top: a line that names
  // four decades level over chips that show three reads as a mistake.
  const teams = standing.teams.slice(0, Math.max(3, standing.leaders.length)).map((t) => `<span class="wdecade">${t.decade}s <b>${t.buzzes}</b></span>`).join(" ");
  return `<div class="wdecades" id="wdecades"><p class="wdecadeline" id="wdecadeline">${escapeHtml(line)}</p><p class="wdecadeteams" id="wdecadeteams">${teams}</p></div>`;
}

/**
 * Where a buzz that counted lands on the date page: the tile when the story
 * is on the board, and the sentence that says it counted everywhere else.
 * The date page draws the board and nothing else since October 18, 2026,
 * docs/strip-to-the-hive.md, so a story drawn nowhere lands on the sentence.
 */
export function keptAt(story: WallStory): string {
  const onBoard = story.rect !== null && (story.status === "placed" || story.status === "false");
  return onBoard ? `w-${story.id}` : "wkept";
}

/** The line under the date: open, when it seals and then permanent, with the hours to go on a live page. */
function liveStateLine(day: WallDay, now: number): string {
  const closes = day.closedAt ?? day.closesAt;
  if (!takingBoosts(day, now)) return stateLine(day, now);
  const key = (word: string): string => `<em class="wkey">${word}</em>`;
  // A hive takes buzzes on its date and the day after, so on the date itself
  // the seal is tomorrow night, and "at midnight Eastern" alone read as
  // tonight beside "about 30 hours". The night is named: tonight on the last
  // day, and the weekday and date before it.
  const lastDay = easternDateOf(Date.parse(closes) - 60_000);
  const [y, m, d] = lastDay.split("-").map(Number) as [number, number, number];
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  const when = lastDay === easternDateOf(now)
    ? "tonight at midnight Eastern"
    : `at midnight Eastern ending ${weekday}, ${monthName(m)} ${d}`;
  return `<b>Open.</b> ${key("Seals")} ${when}, in ${hoursUntil(closes, now)}, then ${key("permanent")}.`;
}

// ---------------------------------------------------------------------------
// The scoreboard over the date page's board, October 18, 2026
// ---------------------------------------------------------------------------

/**
 * Buzzes per story, from the buzz rows, for the stories that can hold the
 * crown: the same count the crown's replay keeps, so the scoreboard and the
 * crown can never disagree about who leads.
 */
export function crownCounts(day: Pick<WallDay, "stories" | "boosts">): Map<string, number> {
  const eligible = new Set(day.stories.filter((s) => s.status !== "false").map((s) => s.id));
  const counts = new Map<string, number>();
  for (const b of day.boosts ?? []) {
    if (!eligible.has(b.storyId)) continue;
    counts.set(b.storyId, (counts.get(b.storyId) ?? 0) + b.units);
  }
  return counts;
}

/**
 * The title fight: the story with the most buzzes after the crown's, and how
 * many more it needs to take it. A tie does not move the crown, so it needs
 * one more than the gap. Null with no crown, or with nothing else buzzed.
 */
export function titleFight(day: Pick<WallDay, "stories" | "boosts">, crown: Crown): { id: string; count: number; need: number } | null {
  if (crown.holder === null) return null;
  let best: { id: string; count: number } | null = null;
  for (const [id, count] of crownCounts(day)) {
    if (id === crown.holder || count <= 0) continue;
    if (best === null || count > best.count) best = { id, count };
  }
  if (best === null) return null;
  return { ...best, need: crown.count - best.count + 1 };
}

/** A name cut at a word, for a cell in the scoreboard. */
function cut(text: string, limit: number = 52): string {
  return text.length > limit ? `${text.slice(0, limit).replace(/\s+\S*$/, "")}…` : text;
}

/** Seconds as h:mm:ss, the way the seal clock reads. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/**
 * The seal clock, ticking with no script. Three registered integers, the
 * hours, minutes and seconds, are each stepped down by a CSS animation that
 * starts part way through, so the clock begins where it stood when the
 * section was drawn and stops on 0:00:00. The date page runs no script and
 * this keeps it that way. The section is shared and cached for twenty
 * seconds, so the clock can be that far behind, never ahead.
 */
export function tickStyle(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const intoMinute = 59 - s;
  const intoHour = (59 - m) * 60 + intoMinute;
  const rules = [
    `@keyframes wts{from{--ws:59}to{--ws:0}}`,
    `@keyframes wtm{from{--wm:59}to{--wm:0}}`,
    `.wtick::after{--wh:${h};--wm:${m};--ws:${s};animation:wts 60s steps(60,jump-none) -${intoMinute}s ${h * 60 + m + 1} forwards,wtm 3600s steps(60,jump-none) -${intoHour}s ${h + 1} forwards${h > 0 ? `,wth ${(h + 1) * 3600}s steps(${h + 1},jump-none) -${intoHour}s 1 forwards` : ""}}`,
  ];
  if (h > 0) rules.splice(2, 0, `@keyframes wth{from{--wh:${h}}to{--wh:0}}`);
  return `<style>${rules.join("")}</style>`;
}

/** The crown's drawing alone, for a label that already says the word. */
function crownIcon(): string {
  return crownMark().replace(/<span class="sr">[^<]*<\/span>/, "").replace(/ title="[^"]*"/, "");
}

/** The look of a spent buzz in the pips, written into the per reader rule. */
const SPENT_PIP = "background:#35291A;box-shadow:none;transform:scale(.82);opacity:.36";

/** The rule that dims the pips a reader has spent. */
export function pipRule(left: number): string {
  return `.wpips i:nth-child(n+${Math.max(0, left) + 1}){${SPENT_PIP}}`;
}

/**
 * The scoreboard. What used to be four lines of prose between the date and
 * the board, as one panel a player reads at a glance: whether the hive is
 * live and the clock to the seal, what you have left to spend, who wears
 * the crown, who is closest to taking it, and the one line of what to do.
 * Nathan, October 18, 2026: "a Roblox developer would improve it 100x".
 * The coined words, seals and permanent, are still set apart, because the
 * clock line is what teaches them.
 */
export function scoreboard(day: WallDay, now: number, onWall: WallStory[], crown: Crown, voice: Voice, interactive: boolean): string {
  const key = (word: string): string => `<em class="wkey">${word}</em>`;
  const closes = day.closedAt ?? day.closesAt;
  const notYet = now < Date.parse(day.opensAt);
  const live = takingBoosts(day, now);
  const names = new Map(day.stories.map((s) => [s.id, crownName(s)]));
  const placed = new Set(onWall.map((s) => s.id));
  const nameOf = (id: string): string => {
    const name = escapeHtml(cut(names.get(id) ?? "a story in the feed"));
    return placed.has(id) ? `<a class="whudname" href="#w-${id}">${name}</a>` : `<span class="whudname">${name}</span>`;
  };
  const cell = (label: string, body: string, extra: string = ""): string =>
    `<div class="whudcell${extra}"><span class="whudk">${label}</span>${body}</div>`;

  if (notYet) {
    return `<div class="whud whudsoon">
<p class="whudtop"><span class="wbadge wsoon">Soon</span><span class="whudclock">Opens tonight at midnight Eastern. That is ${hoursUntil(day.liveAt, now)} from now.</span></p>
</div>`;
  }

  if (!live) {
    const total = [...crownCounts(day).values()].reduce((a, b) => a + b, 0);
    const backed = onWall.filter((s) => s.support > 0).length;
    const after = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
    const ending = `${monthName(after.getUTCMonth() + 1)} ${after.getUTCDate()}, ${after.getUTCFullYear()}`;
    const winner = crown.holder === null
      ? cell(`${crownIcon()} The crown`, `<span class="whudname">Nobody took it</span>`)
      : cell(`${crownIcon()} Won the crown`, `${nameOf(crown.holder)}<span class="whudsub">${units(crown.count, voice)}</span>`, " wcrowncell");
    const final = cell("Final count", total === 0
      ? `<span class="whudbig">0</span><span class="whudsub">Nobody ${voice.past} this hive before it sealed</span>`
      : `<span class="whudbig">${total}</span><span class="whudsub">${total === 1 ? voice.one : voice.many} on ${backed === 1 ? "1 story" : `${backed} stories`}</span>`);
    const older = Date.parse(closes) <= OLD_BOARD_SEALED_BY
      ? `\n<p class="whudnote">Hives that sealed before September 22, 2026 put at most eight stories nobody had ${voice.past} on the board, so they are smaller than today's.</p>`
      : "";
    return `<div class="whud whuddone">
<p class="whudtop"><span class="wbadge wdone">Sealed</span><span class="whudclock">Sealed at midnight Eastern ending ${ending}. ${key("Permanent")}.</span></p>
<div class="whudgrid">${winner}${final}</div>${older}
</div>`;
  }

  // Live.
  const lastDay = easternDateOf(Date.parse(closes) - 60_000);
  const [y, mo, d] = lastDay.split("-").map(Number) as [number, number, number];
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]!;
  const when = lastDay === easternDateOf(now) ? "Tonight at midnight Eastern" : `At midnight Eastern ending ${weekday}, ${monthName(mo)} ${d}`;
  const seconds = (Date.parse(closes) - now) / 1000;
  const clock = `${key("Seals")} in <b class="wtick" role="timer" aria-label="${hoursUntil(closes, now)}"></b>${tickStyle(seconds)}`;
  const top = interactive
    ? `<p class="whudtop"><span class="wbadge wlivebadge"><i></i>Live</span><span class="whudclock">${clock}</span></p>
<p class="whudwhen">${when}. Then it is ${key("permanent")}.</p>`
    : `<p class="whudtop"><span class="wbadge wlivebadge"><i></i>Open</span><span class="whudclock">${stateLine(day, now).replace(/^<b>Open\.<\/b> /, "")}</span></p>`;

  const allowance = allowanceOn(day, now);
  const mine = interactive
    ? cell("Your buzzes", `<span class="wpips" aria-hidden="true">${"<i></i>".repeat(allowance)}</span><p class="wcount"><span class="wleft"></span> <span class="wstingleft"></span></p><style>.wstingleft::after{content:"One sting left today."}.wleft::after{content:"${tapsLeftSentence(freshLeft(day, now), allowance, voice, nextRefillWords(now, day.wallDate, allowance))}"}${pipRule(freshLeft(day, now))}</style>`, " wminecell")
    : "";
  const crowned = crown.holder === null
    ? cell(`${crownIcon()} The crown`, `<span class="whudname">Up for grabs</span><span class="whudsub">The first ${voice.one} takes it</span>`, " wcrowncell")
    : cell(`${crownIcon()} The crown`, `${nameOf(crown.holder)}<span class="whudsub">${units(crown.count, voice)}</span>`, " wcrowncell");
  const fight = titleFight(day, crown);
  const challenger = crown.holder === null
    ? ""
    : fight === null
      ? cell("Title fight", `<span class="whudname">No challenger yet</span><span class="whudsub">Any story with ${units(crown.count + 1, voice)} takes it</span>`, " wfightcell")
      : cell("Title fight", `${nameOf(fight.id)}<span class="whudsub">${units(fight.need, voice)} from the crown</span>`, " wfightcell");
  const goal = interactive ? `\n<p class="wlede"><b class="wgoal">Goal</b> ${HOW_TO}</p>` : "";
  return `<div class="whud whudlive">
${top}
<div class="whudgrid">${mine}${crowned}${challenger}</div>${goal}
</div>`;
}

/**
 * The crown's changes of hands on the date page, folded under one line,
 * since the scoreboard above the board already says who wears it. Nothing
 * when it has never changed hands. The full screen hive keeps crownBlock.
 */
export function crownLog(day: WallDay, crown: Crown, now: number): string {
  if (now < Date.parse(day.opensAt) || crown.changes.length === 0) return "";
  const names = new Map(day.stories.map((s) => [s.id, crownName(s)]));
  const nameOf = (id: string): string => names.get(id) ?? "a story in the feed";
  const items = crown.changes.map((c) => `<li>${escapeHtml(crownLine(c, nameOf))}</li>`).join("\n");
  const n = crown.changes.length;
  return `<details class="wcrownlog">
<summary>${crownIcon()}Crown history <span>${n === 1 ? "1 change" : `${n} changes`}</span></summary>
<ol class="wcrownlist">
${items}
</ol>
</details>`;
}

function wallBody(day: WallDay | null, name: string, now: number, options: WallOptions): string {
  if (day === null) {
    if (options.date === undefined || options.hive) return "";
    return promise(name, options.date.month, options.date.day, now);
  }
  const live = options.interactive === true && takingBoosts(day, now);
  const hive = options.hive === true;
  const voice = voiceOf(day);
  // The trials, October 19, 2026. A buried story leaves the board for the
  // graveyard under it, whatever rectangle it was last given.
  const trials = trialsFor(day, now);
  const onWall = day.stories.filter((s) => s.rect !== null && (s.status === "placed" || s.status === "false") && trials.get(s.id)?.phase !== "buried");
  const view = viewportFor(onWall.map((s) => s.rect!));
  const crown = crownFor(day, now);
  // The crown sentence for the buzz that just counted, if it took it.
  const took = options.undo === undefined || options.undo === null ? null : crownTook(day, options.undo.id, now);
  const tiles = onWall.map((s, index) => tile(s, live, voice, view, hive, index, s.id === crown.holder, trials.get(s.id) ?? null, now)).join("\n");
  const grave = graveyard(day, trials, voice);
  const notYet = now < Date.parse(day.opensAt);
  const closed = !takingBoosts(day, now) && !notYet;
  const { month, day: d } = parts(day.wallDate);

  // The hive, always drawn, even empty: an empty hive with the hour it opens
  // is a promise, and a missing section was a page that looked like nothing
  // was ever going to happen here.
  const empty = onWall.length === 0
    ? `<p class="wnothing">${notYet
      ? `<b>Opens at midnight Eastern</b><span>That is ${hoursUntil(day.liveAt, now)} from now. What people ${voice.past} lands here.</span>`
      : closed
        ? `<b>Nothing reached the hive</b><span>Nothing reached the hive before it sealed.</span>`
        : `<b>Nothing on the hive yet</b><span>The day's news lands here within the hour. Pick between two to bring something else up.</span>`}</p>`
    : "";
  const hindsight = closed ? hindsightLine(day) : null;
  const board = `<div class="wboard${onWall.length === 0 ? " wblank" : ""}${closed ? " wsealed" : ""}" role="list" aria-label="The hive, ${onWall.length} stories" style="--side:${view.side}">
${tiles}${empty}
</div>${hindsight === null ? "" : `
<p class="whindsight">${escapeHtml(hindsight)} <span class="whindsightsay">The board is as it sealed. The marks are what happened since.</span></p>`}${grave === "" ? "" : `\n${grave}`}`;

  const full = onWall.length > 0 && !hive
    ? `<a class="wfull wview" href="${hivePath(month, d)}">Open the hive full screen</a>`
    : "";

  const save = SAVE_PICTURE && onWall.length > 0
    ? `<p class="wsave"><a href="/${slug(month, d)}/card/"><span class="wsaveall">Save this picture</span><span class="wsavemine">Save your version</span></a></p>`
    : "";

  // The three chips and one clause, only when the colours differ. September 22, 2026.
  const legend = !tiersDiffer(onWall) ? "" : `<p class="wlegend" title="Colour is how well a story is sourced, not whether it is true."><span class="wlegendsay">Sourcing</span> <span class="wchip w-seen_direct" title="${escapeHtml(tierMeaning("seen_direct"))}">Seen directly</span> <span class="wchip w-reported" title="${escapeHtml(tierMeaning("reported"))}">Reported</span> <span class="wchip w-claimed" title="${escapeHtml(tierMeaning("claimed"))}">Claimed</span></p>`;

  if (hive) {
    // The full screen hive keeps the decade teams, which left the date page
    // on October 5, 2026: one scoreboard there is the crown. Section 32.
    return `<section class="wall whive" aria-labelledby="wallhead">
<h2 class="section" id="wallhead">${escapeHtml(longDate(day))}</h2>
${countLine(day, now, voice, live)}${afterwords(voice, name, options.undo ?? null, "hive", false, took, options.stingUndo ?? null)}
${board}
${decadesBlock(day, name, voice, now)}
${crownBlock(day, crown, voice, now)}${closed ? `
<p class="wnote wunder whivesealed">${escapeHtml(sealedLine(day, onWall, voice))}</p>` : ""}
${legend}
${save}
${anniversaryBlock(options.anniversary ?? [], day, voice)}
${yoursLine(options.yours, voice)}
</section>`;
  }

  // The date page is the game and nothing else, October 18, 2026,
  // docs/strip-to-the-hive.md: the hive for the date with when it seals,
  // what is left to spend, the board, the crown, and the ways on. The song
  // prompt, the suggestion box, the museum and the comb came off; a buzz on
  // anything that is not on the board goes through Pick between two.
  const pick = live ? `<a class="wdo" href="/${slug(month, d)}/pick/">Pick between two</a>` : "";
  const reads = `<a class="wread" href="/about/">How it works</a>${options.yours === true ? `<a class="wread" href="/yours/">Your buzzes</a>` : ""}`;
  // Surprise me, October 18, 2026: a random story from the date, most
  // often one that is not on the board, so the rest of the day is one tap
  // away and not only two at a time through Pick between two.
  const surprise = onWall.length > 0 ? `<a class="wview wsurprise" href="${surprisePath(month, d)}">${DIE}Surprise me</a>` : "";
  const ways = `${pick === "" && full === "" && surprise === "" ? "" : `<p class="wways">${pick}${surprise}${full}</p>`}<p class="wways wwaysread">${reads}</p>`;
  const log = crownLog(day, crown, now);
  const small = log === "" && legend === "" && save === "" ? "" : `<div class="wafter">${log}${onWall.length > 0 ? legend : ""}${save}</div>`;

  return `<section class="wall" aria-labelledby="wallhead">
<p class="whead">${beeSvg()}<span class="section" id="wallhead">The hive for ${escapeHtml(longDate(day))}</span></p>
${scoreboard(day, now, onWall, crown, voice, options.interactive === true)}
${afterwords(voice, name, options.undo ?? null, "day", false, took, options.stingUndo ?? null)}
${board}
${ways}${small}
</section>
${anniversaryBlock(options.anniversary ?? [], day, voice)}`;
}

// ---------------------------------------------------------------------------
// One reader's own marks
// ---------------------------------------------------------------------------

/**
 * What this browser has done on this date, as a style block or "".
 *
 * The pixel problem, applied to the wall: a reader taps, and the page must
 * show them their own mark. This reveals "You backed this" on the stories
 * this browser backed and rewrites the remaining count to this browser's
 * own number. Nothing here is about anybody else: no totals, no other
 * token's taps, no count of people. It is one browser being shown what it
 * already told us, on the precedent of my_answers in serve.ts.
 *
 * A style block rather than rewritten tiles, because the section is shared
 * and cached for everybody for twenty seconds and this is the part that is
 * one reader's alone. The identifiers come out of our own database and are
 * used inside a selector, so anything not shaped like a uuid is dropped.
 */
export function wallMarks(standing: { left: number; allowance: number; backed: string[]; stingsLeft?: number; stung?: string | null }, day: WallDay, now: number): string {
  const rules: string[] = [];
  // The sting, October 19, 2026: how many this browser has left, and its
  // mark on the story it stung. Generated text and an identifier, nothing
  // of a source's.
  if (takingBoosts(day, now) && typeof standing.stingsLeft === "number") {
    rules.push(`.wstingleft::after{content:"${standing.stingsLeft > 0 ? "One sting left today." : "Sting used today."}"}`);
    if (standing.stingsLeft <= 0) rules.push(`.wsting button{opacity:.35}`);
  }
  if (typeof standing.stung === "string" && /^[0-9a-f-]{36}$/.test(standing.stung)) {
    rules.push(`#w-${standing.stung} .wstungmark{display:block}#w-${standing.stung}{outline:3px solid #8E8E8E;outline-offset:-3px}`);
  }
  if (takingBoosts(day, now)) {
    const sentence = tapsLeftSentence(standing.left, standing.allowance, voiceOf(day), nextRefillWords(now, day.wallDate, standing.allowance));
    rules.push(`.wleft::after{content:"${sentence}"}`, pipRule(standing.left));
  }
  for (const id of standing.backed) {
    if (!/^[0-9a-f-]{36}$/.test(id)) continue;
    // The mark takes a line, so the headline gives one up rather than
    // showing the top of a line it cannot finish.
    rules.push(`#w-${id} .wmine{display:block}#w-${id} .wmeta .wmine{display:inline}#w-${id} .wh{-webkit-line-clamp:calc(var(--lines, 3) - 1)}#w-${id}{outline:3px solid var(--wink, var(--on-honey));outline-offset:-3px}`);
  }
  if (rules.length === 0) return "";
  return `<style>${rules.join("")}</style>`;
}

// ---------------------------------------------------------------------------
// The receipt
// ---------------------------------------------------------------------------

function checkName(kind: WallCheck["kind"]): string {
  return kind === "resolves" ? "Link resolves" : "Page contains the quotation";
}

/**
 * A run of checks of one kind that all came out the same way: the same
 * result and the same status, one after another, with nothing of that kind
 * between them that differed. The receipt draws a run as one line.
 */
export interface CheckRun {
  kind: WallCheck["kind"];
  passed: boolean;
  httpStatus: number | null;
  /** Every check in the run, oldest first. Never fewer than one. */
  checks: WallCheck[];
}

/**
 * The check history folded into runs, in the order the runs began.
 *
 * The worker checked every source every quarter hour and wrote a row each
 * time, so a receipt was dozens of identical lines saying the link resolves
 * and the page contains the quotation: a log, not a receipt. Section 12
 * promises that a page that changes after a pass gets a new failing row and
 * the old row is never edited, so the fold keeps every change: a run breaks
 * on any check of its kind whose result or status differs, and the check
 * that broke it starts a run of its own, so a single failure between two
 * hundred passes is its own line.
 *
 * The two kinds interleave in the table, resolves then quotation every
 * tick, so runs are kept per kind and a run of one kind is not broken by
 * the other kind's rows. The detail is not part of the key on purpose: the
 * resolves detail carries the page's length in characters, which drifts
 * from fetch to fetch on a page that has not changed in any way the check
 * measures, and a fold that broke on it would fold nothing. The details are
 * still all on the page; the run row carries them.
 */
export function checkRuns(checks: WallCheck[]): CheckRun[] {
  const ordered = [...checks].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
  const runs: CheckRun[] = [];
  const open = new Map<WallCheck["kind"], CheckRun>();
  for (const c of ordered) {
    const current = open.get(c.kind);
    if (current !== undefined && current.passed === c.passed && current.httpStatus === c.httpStatus) {
      current.checks.push(c);
      continue;
    }
    const run: CheckRun = { kind: c.kind, passed: c.passed, httpStatus: c.httpStatus, checks: [c] };
    open.set(c.kind, run);
    runs.push(run);
  }
  return runs;
}

/** "about 11 hours", "about 3 days", "about 45 minutes": how long a run lasted, said plainly. */
export function spanWords(fromIso: string, toIso: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000));
  if (minutes < 60) return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours === 1 ? "about an hour" : `about ${hours} hours`;
  const days = Math.round(hours / 24);
  return `about ${days} days`;
}

function checkRow(c: WallCheck): string {
  return `<tr><td>${escapeHtml(eastern(c.checkedAt))}</td><td>${checkName(c.kind)}</td><td>${c.passed ? "Passed" : "Failed"}</td><td>${c.httpStatus ?? ""}</td><td>${escapeHtml(c.detail ?? "")}</td></tr>`;
}

/**
 * One line for a run. A run of one is the row it always was. A longer run
 * says how many times and over what period, and folds every row it stands
 * for into a details element under the line, because the evidence stays
 * complete and only the repetition goes. A details element opens without a
 * script, which is what lets a receipt fold anything at all.
 */
function runRow(run: CheckRun): string {
  const first = run.checks[0]!;
  if (run.checks.length === 1) return checkRow(first);
  const last = run.checks[run.checks.length - 1]!;
  const details = new Set(run.checks.map((c) => c.detail ?? ""));
  const wording = details.size === 1
    ? escapeHtml(first.detail ?? "")
    : `${escapeHtml(first.detail ?? "")} The wording varied; every check is below.`;
  const every = run.checks.map((c) => `<li>${escapeHtml(eastern(c.checkedAt))}: ${escapeHtml(c.detail ?? "")}</li>`).join("\n");
  return `<tr class="wrun"><td>${escapeHtml(eastern(first.checkedAt))} to ${escapeHtml(eastern(last.checkedAt))}</td><td>${checkName(run.kind)}</td><td>${run.passed ? "Passed" : "Failed"}</td><td>${run.httpStatus ?? ""}</td>`
    + `<td>${run.checks.length} checks over ${spanWords(first.checkedAt, last.checkedAt)}, the same result every time. ${wording}`
    + `<details class="wevery"><summary>Every one of the ${run.checks.length}</summary><ul>
${every}
</ul></details></td></tr>`;
}

function sourceBlock(source: WallSource, index: number, answer: boolean = false): string {
  // The runs, worked out once: the note below explains folding and there is
  // no sense explaining a folding that did not happen. A source checked twice
  // in two different ways has two rows and no run, and used to carry the
  // note anyway.
  const runs = checkRuns(source.checks);
  const folded = runs.some((run) => run.checks.length > 1);
  const verified = answer
    // A song answer's source is Apple's own record of the track, read by the
    // database from Apple when the song was picked. docs/the-wall.md
    // section 31. Nothing was matched on a page, so nothing says it was.
    ? `<p class="wnote">Apple's record of this track, read from Apple when it was picked${source.verifiedAt === null ? "" : `, ${escapeHtml(eastern(source.verifiedAt))}`}. Not checked again.</p>`
    : source.verifiedAt === null
      ? `<p class="wnote">The quotation has not yet been found on the page.</p>`
      : `<p class="wnote">Marked as found on the page, exactly, ${escapeHtml(eastern(source.verifiedAt))}. The check history below is the evidence.</p>`;
  const history = source.checks.length === 0
    ? `<p class="wnote">No checks run yet.</p>`
    : `<div class="wscroll"><table class="wchecks">
<thead><tr><th>When</th><th>Check</th><th>Result</th><th>Status</th><th>Detail</th></tr></thead>
<tbody>
${runs.map(runRow).join("\n")}
</tbody></table></div>`;
  return `<section class="wsource">
<h3 class="wsub">Source ${index + 1}: ${escapeHtml(source.outlet)}</h3>
<p><a href="${escapeHtml(source.url)}" rel="nofollow noopener">${escapeHtml(source.headline)}</a></p>
<p class="wmeta">Owned by ${escapeHtml(source.owner)}. Added ${escapeHtml(eastern(source.addedAt))}.</p>
<blockquote class="wquote">${escapeHtml(source.quotation)}</blockquote>
${verified}
<h4 class="wsub small">Check history</h4>
${folded ? `<p class="wnote">A run of checks that came out the same way is one line, with every check in it folded underneath. Any check that came out differently is its own line.</p>` : ""}
${history}
</section>`;
}

/**
 * The receipt. Plain and inspectable: the headline, the link, the tier and
 * what it means, every source with its quotation, and every check ever run.
 * No score, no name, nothing about who submitted or boosted it.
 */
export interface ReceiptOptions {
  /**
   * Draw the buzz control. Only serve.ts sets this, for a receipt it renders
   * at request time on an open date, and only then if the date is taking
   * boosts by the clock. A baked receipt never carries a form, for the same
   * reason a baked date page never does.
   */
  interactive?: boolean;
  /**
   * The story a buzz just counted for, so the sentence saying it counted can
   * carry the Undo button. The receipt draws the same sentences the date page
   * does and gets the button on the same one request.
   */
  undo?: WallStory | null;
  /**
   * The picture credit for a story that has a stored picture,
   * stored-pictures.ts. The tile shows the picture without a word; the
   * receipt is where the words go, the way the sources are.
   */
  /** The story a sting just landed on, for its Undo. October 19, 2026. */
  stingUndo?: WallStory | null;
  credit?: { credit: string; commonsUrl: string | null; licenseUrl: string | null; path?: string } | null;
}

/**
 * What the story says, in the source's own words, for the top of the
 * receipt, or null. Nathan, October 18, 2026: a reader should be able to
 * read the story without leaving. It costs nothing: the feed's own summary
 * is already stored as the quotation every check matches on the page. A
 * quotation that only repeats the headline (the date's history, a person's
 * line) says nothing new and is left out.
 */
export function storySummary(story: Pick<WallStory, "headline" | "sources">): { text: string; outlet: string } | null {
  const fold = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const source of story.sources) {
    const q = source.quotation.trim();
    if (q.length < 40) continue;
    if (fold(q) === fold(story.headline) || fold(story.headline).includes(fold(q)) || fold(q).startsWith(fold(story.headline))) continue;
    return { text: q.length > 600 ? `${q.slice(0, 600).replace(/\s+\S*$/, "")}…` : q, outlet: source.outlet };
  }
  return null;
}

/**
 * Where a story stands in the game, one line: the crown, the distance to
 * it, its place on the board, or what one buzz would do for it.
 */
export function standingLine(story: WallStory, day: WallDay, voice: Voice = BEE, now: number = Date.now()): string {
  if (story.status === "false") return "Shown false. It keeps its place and takes no buzzes.";
  // The trial comes first: it is the most urgent thing about a story.
  const trial = trialsFor(day, now).get(story.id) ?? null;
  if (trial?.phase === "buried") return `${TRIAL_WORDS.buried}: ${trial.stings === 1 ? "1 sting" : `${trial.stings} stings`} to ${units(trial.buzzes, voice) || `no ${voice.many}`}. It lies in the graveyard under the board.`;
  if (trial?.phase === "trial" && trial.endsAt !== null) {
    const minutes = Math.max(1, Math.ceil((Date.parse(trial.endsAt) - now) / 60_000));
    return `${TRIAL_WORDS.trial}. ${voice.button} ${trial.buzzes}, sting ${trial.stings}. Verdict in ${minutes} min: more stings than ${voice.many} buries it.`;
  }
  const immune = trial?.phase === "immune" ? ` ${TRIAL_WORDS.immune}.` : "";
  const crown = crownFor(day, now);
  const onWall = day.stories.filter((s) => s.rect !== null && (s.status === "placed" || s.status === "false"));
  const ranked = [...onWall].sort((a, b) => b.support - a.support || (b.rect!.w * b.rect!.h) - (a.rect!.w * a.rect!.h));
  const place = ranked.findIndex((s) => s.id === story.id);
  const where = place >= 0 ? `Number ${place + 1} of ${ranked.length} on the board.` : `Off the board. One ${voice.one} puts it on at the next redraw.`;
  if (crown.holder === story.id) return `Wears the crown with ${units(crown.count, voice)}. ${where}${immune}`;
  if (crown.holder === null) return `The first ${voice.one} on this hive takes the crown. ${where}${immune}`;
  const need = Math.max(1, crown.count - Math.max(0, story.support) + 1);
  return `${units(need, voice)} from the crown. ${where}${immune}`;
}

function creditBlock(credit: ReceiptOptions["credit"]): string {
  if (credit === null || credit === undefined) return "";
  const links = [
    credit.commonsUrl === null ? "" : `<a href="${escapeHtml(credit.commonsUrl)}" rel="nofollow noopener">Its page on Commons</a>`,
    credit.licenseUrl === null ? "" : `<a href="${escapeHtml(credit.licenseUrl)}" rel="nofollow noopener">The licence</a>`,
  ].filter((link) => link !== "");
  return `<p class="wfacts wcredit">${escapeHtml(credit.credit)}${links.length === 0 ? "" : ` ${links.join(" &middot; ")}.`}</p>`;
}

export function storyBody(story: WallStory, day: WallDay, now: number = Date.now(), options: ReceiptOptions = {}): string {
  const { month, day: d } = parts(story.wallDate);
  const voice = voiceFor(month, d);
  const live = options.interactive === true && takingBoosts(day, now) && story.status !== "false";
  const status = story.status === "placed"
    ? `On the hive, ${story.rect!.w} by ${story.rect!.h} modules at column ${story.rect!.mx}, row ${story.rect!.my}.`
    : story.status === "false"
      ? `On the hive and later shown false, ${escapeHtml(eastern(story.falseAt ?? story.submittedAt))}. It keeps its rectangle.`
      : story.status === "overflow"
        ? "Earned a place and found no room on the hive. In the feed."
        : "In the feed. Not on the hive yet.";
  const falseNote = story.status === "false" && story.falseNote
    ? `<p class="wfalsenote">${escapeHtml(story.falseNote)}</p>`
    : "";
  // The receipt as a story page first, October 18, 2026: the picture, what
  // kind of story it is, the headline, what it says in the source's own
  // words, and a game card with where it stands and the button. The tier,
  // the times and the sources follow, as the record.
  const kind = tileKind(story);
  const picture = options.credit?.path
    ? `<figure class="whero"><img src="${escapeHtml(options.credit.path)}" alt="" decoding="async"><figcaption>${escapeHtml(options.credit.credit)}</figcaption></figure>`
    : "";
  const summary = storySummary(story);
  const told = summary === null
    ? ""
    : `<blockquote class="wsummary"><p>${escapeHtml(summary.text)}</p><cite>${escapeHtml(summary.outlet)}</cite></blockquote>`;
  const outlets = [...new Set(story.sources.map((x) => x.outlet))];
  const allowance = live ? allowanceOn(day, now) : 0;
  const pips = live ? `<span class="wpips" aria-hidden="true">${"<i></i>".repeat(allowance)}</span>` : "";
  const play = `<div class="wplay${story.id === crownFor(day).holder ? " wplaycrown" : ""}">
<div class="wplayscore"><span class="wplaybig">${Math.max(0, story.support)}</span><span class="wplaysay">${story.support === 1 ? voice.one : voice.many}</span></div>
<div class="wplaymid"><p class="wplayline">${escapeHtml(standingLine(story, day, voice, now))}</p>${live ? `<div class="wplayrow">${pips}<span class="wcount"><span class="wleft"></span></span></div>` : `<p class="wplayline wplaydim">${takingBoosts(day, now) ? "Open the date to buzz." : "This hive has sealed."}</p>`}</div>
${live ? `<div class="wfacts wreceiptbuzz" id="w-${story.id}">${trialsFor(day, now).get(story.id)?.phase === "buried" ? "" : `${buzzForm(story, voice, "receipt")}${stingForm(story, "receipt")}`}${mine(voice)}<span class="wstungmark">You stung this</span></div>` : `<p class="wfacts" id="w-${story.id}">${mine(voice)}</p>`}
</div>${live ? `
<style>.wleft::after{content:"${tapsLeftSentence(freshLeft(day, now), allowance, voice, nextRefillWords(now, day.wallDate, allowance))}"}${pipRule(freshLeft(day, now))}</style>
${afterwords(voice, `${monthName(month)} ${d}`, options.undo ?? null, "receipt", false, null, options.stingUndo ?? null)}` : ""}`;
  return `<p class="wback"><a href="/${slug(month, d)}/">&larr; ${escapeHtml(monthName(month))} ${d}</a> &middot; the hive for ${escapeHtml(longDate(day))}</p>
${picture}
<p class="wkick wstorykick">${KIND_WORD[kind]}${outlets.length > 1 ? ` &middot; ${outlets.length} outlets` : ""}</p>
<h1 class="wtitle">${escapeHtml(story.headline)}</h1>
${told}
<p class="wreadon"><a href="${escapeHtml(story.url)}" rel="nofollow noopener">Read it on ${escapeHtml(story.outlet)} <span aria-hidden="true">&rarr;</span></a></p>
${play}
${falseNote}
<div class="wrecord">
<p class="wfacts">${chip(story.tier)} ${escapeHtml(tierMeaning(story.tier))} A tier is not a verdict.</p>
<p class="wfacts">${units(story.support, voice) === "" ? "Nobody has backed it yet." : `${units(story.support, voice)}.`} Submitted ${escapeHtml(eastern(story.submittedAt))}.${story.placedAt ? ` Placed ${escapeHtml(eastern(story.placedAt))}.` : ""}</p>
<p class="wfacts">${status}</p>
<p class="wlink"><a href="${escapeHtml(story.url)}" rel="nofollow noopener">${escapeHtml(story.url)}</a></p>
</div>
${shareBlock({ url: `https://birthed.app/${slug(month, d)}/wall/${story.id}/`, title: story.headline, lead: "Send this story:" })}
${picture === "" ? creditBlock(options.credit ?? null) : ""}
<h2 class="section">Sources</h2>
${story.subjectKind === "answer"
    ? `<p class="wnote">Somebody picked this song from Apple's catalogue as the song in their head on ${escapeHtml(longDate(day))}. The title, the artist and the year are Apple's, read from Apple when it was picked. Nobody typed them.</p>`
    : `<p class="wnote">The wording on the hive is the source's, never a person's. A check confirms a link resolves and that the page contains the quotation, by exact match. Nothing here decides what is true.</p>`}
${story.sources.map((source, i) => sourceBlock(source, i, story.subjectKind === "answer")).join("\n")}
${relatedBlock(story, day, voice)}`;
}

/** Where Surprise me lives for a date: a random story's receipt, by redirect. */
export function surprisePath(month: number, day: number): string {
  return `/${slug(month, day)}/surprise/`;
}

/**
 * The story Surprise me lands on, or null. Nathan, October 18, 2026: the
 * small tiles were too small to want to open, and the rest of the date was
 * out of sight. So it prefers a story that is not on the board, which is
 * the one a reader could not have found by looking, and never lands on a
 * story stamped false, nor on the one it was asked to skip. Pure.
 */
export function pickSurprise(stories: ReadonlyArray<Pick<WallStory, "id" | "status" | "rect">>, random: () => number = Math.random, skip: string | null = null): string | null {
  const fair = stories.filter((s) => s.status !== "false" && s.id !== skip);
  if (fair.length === 0) return null;
  const off = fair.filter((s) => s.rect === null || (s.status !== "placed"));
  const from = off.length > 0 ? off : fair;
  const index = Math.min(from.length - 1, Math.max(0, Math.floor(random() * from.length)));
  return from[index]!.id;
}

/** A die, the mark on Surprise me. */
const DIE = `<svg class="wdie" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.4" y="3.4" width="17.2" height="17.2" rx="4.6"/><circle cx="8.4" cy="8.4" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.6" cy="15.6" r="1.4" fill="currentColor" stroke="none"/></svg>`;

/**
 * The graveyard, October 19, 2026: every story the hive buried that day,
 * small and gray under the board, with the score that buried it. Part of
 * the sealed record: a sealed hive draws it from the same rows forever.
 */
export function graveyard(day: WallDay, trials: ReadonlyMap<string, TrialState>, voice: Voice = BEE): string {
  const ids = buriedOf(trials);
  if (ids.length === 0) return "";
  const byId = new Map(day.stories.map((x) => [x.id, x]));
  const rows = ids.flatMap((id) => {
    const story = byId.get(id);
    const t = trials.get(id)!;
    if (story === undefined) return [];
    return [`<li id="w-${story.id}"><a href="${storyPath(story)}">${escapeHtml(story.headline)}</a><span class="wgravescore">${t.stings === 1 ? "1 sting" : `${t.stings} stings`} to ${units(t.buzzes, voice) || `no ${voice.many}`}</span></li>`];
  });
  return `<div class="wgrave" aria-labelledby="wgravehead">
<p class="wgravehead" id="wgravehead">${TRIAL_WORDS.buried} <span>${rows.length}</span></p>
<ul class="wgravelist">
${rows.join("\n")}
</ul>
</div>`;
}

/**
 * The rest of the same hive, under a receipt. Hana's walkthrough, September
 * 22, 2026: a story page was a dead end, and the only way on was back to the
 * date. Five other stories from the same date and year, most buzzed first,
 * then the ones on the board, then the date's own history ahead of the
 * feeds, which is the order the feed itself uses. Headlines only, the
 * source's words, each a link to its own receipt.
 */
export function relatedBlock(story: WallStory, day: WallDay, voice: Voice = BEE, limit: number = 5): string {
  const { month, day: d } = parts(story.wallDate);
  const onBoard = (s: WallStory): number => (s.status === "placed" ? 1 : 0);
  const others = day.stories
    .filter((s) => s.id !== story.id && s.status !== "false")
    .sort((a, b) => b.support - a.support || onBoard(b) - onBoard(a) || b.priority - a.priority || a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id))
    .slice(0, limit);
  if (others.length === 0) return "";
  return `<h2 class="section">More from the hive for ${escapeHtml(longDate(day))}</h2>
<ul class="wlist wrelated">
${others.map((s) => `<li><a href="/${slug(month, d)}/wall/${s.id}/">${escapeHtml(s.headline)}</a> <span class="wmeta">${escapeHtml(s.outlet)}${s.support > 0 ? ` <span class="wn">${escapeHtml(units(s.support, voice))}</span>` : ""}</span></li>`).join("\n")}
</ul>
<p class="wnote"><a href="/${slug(month, d)}/">Everything on ${escapeHtml(monthName(month))} ${d}</a> · <a href="${surprisePath(month, d)}?not=${story.id}">Another random story from ${escapeHtml(monthName(month))} ${d}</a></p>`;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

/** Appended to the site stylesheet. Colours follow the day's own hue. */
export const WALL_STYLE = `
/* This or that, docs/the-wall.md section 30: two stories, one question, one tap. */
.wpickq { font-size: clamp(24px, 5vw, 36px); line-height: 1.1; margin: 8px 0 10px; text-wrap: balance; }
.wpickpair { display: grid; grid-template-columns: 1fr; gap: 10px; align-items: stretch; margin: 14px 0 0; }
@media (min-width: 640px) { .wpickpair { grid-template-columns: 1fr auto 1fr; } }
.wpickside { display: flex; flex-direction: column; gap: 8px; background: var(--cell); border: 1px solid var(--line-strong); border-radius: 14px; padding: 16px 16px 14px; --stripe: #9C8862; box-shadow: inset 4px 0 0 var(--stripe); min-height: 160px; }
.wpickside.w-reported { --stripe: #F0B84E; }
.wpickside.w-seen_direct { --stripe: #FF9A3C; }
.wpickkind { margin: 0; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--dim); }
.wpickkind .wkind svg { width: 14px; height: 14px; }
.wpickh { font-family: var(--serif); font-optical-sizing: auto; font-weight: 700; font-size: 20px; line-height: 1.2; color: var(--cream); text-decoration: none; flex: 1; }
.wpickh:hover { text-decoration: underline; text-decoration-color: rgba(255, 243, 224, .45); }
.wpickmeta { margin: 0; font-size: 12px; color: var(--dim); }
.wpickbuzz button { font-size: 16px; padding: 8px 22px; }
.wpickor { align-self: center; font-family: var(--serif); font-style: italic; color: var(--dimmer); font-size: 18px; text-align: center; }
.wpickskip { margin: 12px 0 0; font-size: 14px; }
.wpickskip a { color: var(--dim); text-decoration: none; border-bottom: 1px solid var(--line); }
.wpickskip a:hover { color: var(--honey-lite); border-color: var(--honey-lite); }
.wpicknote { color: var(--dimmer); font-size: 13px; }
.wpick .wsaid.wshow { display: block; }
.wcrowntook { color: var(--honey-lite); font-weight: 700; }
.wpickdone { font-size: 15px; }

.wall { margin: 8px 0 0; }
.wall h2.section { margin-top: 26px; }
/* The hive is the hero, September 10, 2026. What sits between the date's
   name and the board is one line naming the hive and its clock, one sentence,
   the field and the count. The heading is a line rather than a second
   headline: the name above it is the headline, and thirty two point type
   twice in a row was a screen with no board on it. */
.whead { margin: 0 0 6px; font-size: 13px; line-height: 1.5; color: var(--cream-2); }
.whead .section { font-family: var(--serif); font-weight: 800; font-size: 15px; color: var(--cream); margin-right: 6px; }
.wstate { display: block; margin: 0; font-size: 13px; font-weight: 600; color: var(--dim); }
.wstate b { color: var(--cream); font-weight: 800; }
/* The coined words, underlined in honey. */
.wstate .wkey { font-style: normal; color: var(--cream); text-decoration: underline; text-decoration-color: var(--honey); text-decoration-thickness: 2px; text-underline-offset: 3px; }
.wlede { margin: 0 0 12px; color: var(--dim); font-size: 15px; line-height: 1.4; max-width: 58ch; text-wrap: pretty; }
.wunder { margin: 8px 0 0; max-width: 62ch; }
/* The scoreboard, October 18, 2026. What sat between the date and the
   board as four lines of prose is one panel read at a glance: live or
   sealed, the clock to the seal, the buzzes a reader has left as pips, the
   crown and the title fight, and the goal. The clock ticks with no script:
   three registered integers stepped down by animations (tickStyle). */
@property --wh { syntax: "<integer>"; inherits: false; initial-value: 0; }
@property --wm { syntax: "<integer>"; inherits: false; initial-value: 0; }
@property --ws { syntax: "<integer>"; inherits: false; initial-value: 0; }
.wall:not(.whive) > .whead { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; }
.wall:not(.whive) > .whead .bee { width: 30px; }
.whud {
  margin: 0 0 14px; padding: 12px 14px 13px; border-radius: 16px;
  background: linear-gradient(180deg, rgba(244, 183, 64, .11), rgba(244, 183, 64, .025) 60%), var(--cell);
  border: 1px solid var(--line-strong);
  box-shadow: inset 0 1px 0 rgba(255, 232, 180, .08), 0 10px 26px rgba(0, 0, 0, .35);
}
.whudtop { margin: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; font-size: 14px; font-weight: 700; color: var(--cream-2); line-height: 1.35; }
.whudtop .wkey, .whudwhen .wkey { font-style: normal; color: var(--cream); text-decoration: underline; text-decoration-color: var(--honey); text-decoration-thickness: 2px; text-underline-offset: 3px; }
.wbadge { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; line-height: 1.4; }
.wlivebadge { color: #1C0E04; background: var(--ember); box-shadow: 0 0 14px rgba(255, 122, 69, .35); }
.wlivebadge i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
@media (prefers-reduced-motion: no-preference) { .wlivebadge i { animation: wbeat 1.4s ease-in-out infinite; } }
@keyframes wbeat { 50% { opacity: .25; } }
.wdone { color: var(--cream); background: var(--line-strong); }
.wsoon { color: var(--honey-lite); border: 1px solid var(--honey); }
.whudclock { display: inline; }
.wtick { font-family: var(--serif); font-weight: 800; font-size: 22px; line-height: 1; color: var(--honey-lite); font-variant-numeric: tabular-nums lining-nums; letter-spacing: .01em; }
.wtick::after { counter-reset: h var(--wh) m var(--wm) s var(--ws); content: counter(h) ":" counter(m, decimal-leading-zero) ":" counter(s, decimal-leading-zero); }
.whudwhen { margin: 3px 0 0; font-size: 12.5px; color: var(--dim); }
.whudgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 11px 0 0; }
.whudgrid:empty { display: none; }
.whudcell { min-width: 0; padding: 8px 10px 9px; border-radius: 12px; background: rgba(0, 0, 0, .28); border: 1px solid var(--line); display: flex; flex-direction: column; gap: 3px; }
.whudk { display: flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--dimmer); }
.whudk .wcrownmark { display: inline-block; width: 13px; height: 13px; color: var(--honey-lite); }
.whudk .wcrownmark svg { display: block; width: 100%; height: 100%; }
.whudname { font-family: var(--serif); font-weight: 800; font-size: 15px; line-height: 1.22; color: var(--cream); text-decoration: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
a.whudname:hover { color: var(--honey-lite); }
.whudsub { font-size: 12.5px; font-weight: 700; color: var(--honey-lite); }
.whudbig { font-family: var(--serif); font-weight: 900; font-size: 26px; line-height: 1; color: var(--honey-lite); }
.wcrowncell { border-color: rgba(244, 183, 64, .5); background: linear-gradient(180deg, rgba(244, 183, 64, .12), rgba(244, 183, 64, .04)); }
.wfightcell .whudsub { color: var(--ember); }
.wminecell { grid-column: 1 / -1; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 4px 10px; }
.wminecell .whudk { flex: none; }
.wpips { display: inline-flex; gap: 7px; }
.wpips i { position: relative; display: block; width: 18px; height: 20px; clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); background: linear-gradient(145deg, var(--honey-lite), var(--honey)); box-shadow: 0 0 10px rgba(244, 183, 64, .28); transition: transform .3s, opacity .3s; }
.wpips i::after { content: ""; position: absolute; width: 5px; height: 5px; border-radius: 50%; left: 50%; top: 50%; transform: translate(-50%, -50%); background: var(--on-honey); }
.wminecell .wcount { margin: 0; font-size: 13px; font-weight: 700; color: var(--cream-2); }
.whud .wlede { margin: 10px 0 0; font-size: 13.5px; line-height: 1.4; color: var(--dim); }
.wgoal { display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--on-honey); background: var(--honey); vertical-align: 1px; }
.whudnote { margin: 8px 0 0; font-size: 12px; color: var(--dimmer); }
@media (max-width: 639px) {
  .whud { padding: 10px 12px 11px; margin-bottom: 12px; }
  .whudwhen { font-size: 12px; }
  .whudgrid { gap: 6px; margin-top: 9px; }
  .whudcell { padding: 7px 9px 8px; }
  .wminecell { flex-wrap: nowrap; gap: 8px; }
  .wminecell .wcount { font-size: 12.5px; }
  .whudname { font-size: 14px; }
  .whud .wlede { margin-top: 8px; font-size: 12.5px; }
}
@media (min-width: 640px) {
  .whudgrid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .whuddone .whudgrid { grid-template-columns: 2fr 1fr; }
  .wminecell { grid-column: auto; flex-direction: column; align-items: flex-start; }
}
/* What is under the board on the date page: the ways on in one row, and
   the crown's history and the colour key folded small under it. */
.wcrownlog { font-size: 13px; color: var(--dim); }
.wcrownlog summary { cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-weight: 700; color: var(--cream-2); list-style: none; }
.wcrownlog summary::-webkit-details-marker { display: none; }
.wcrownlog summary::after { content: "+"; color: var(--dimmer); font-weight: 800; }
.wcrownlog[open] summary::after { content: "\\2212"; }
.wcrownlog summary span { color: var(--dimmer); font-weight: 600; }
.wcrownlog summary .wcrownmark { display: inline-block; width: 14px; height: 14px; color: var(--honey-lite); }
.wcrownlog summary .wcrownmark svg { display: block; width: 100%; height: 100%; }
.wcrownlog .wcrownlist { margin: 6px 0 0; }
.wlegendsay { font-weight: 700; color: var(--dimmer); }
/* The board is the live hive's board, September 22, 2026: dark honeycomb
   under dark cells with cream headlines and honey buttons. The date page
   used to draw the same stories as pale wax tiles with dark type, so the
   same board wore two looks and the date page's was the weak one. */
.wboard {
  display: grid; grid-template-columns: repeat(var(--side, 16), minmax(0, 1fr)); grid-template-rows: repeat(var(--side, 16), minmax(0, 1fr));
  gap: 4px; width: 100%; max-width: 100%; aspect-ratio: 1 / 1; margin: 0 auto;
  padding: 4px; box-sizing: border-box; border-radius: 16px; border: 1px solid var(--line);
  background: radial-gradient(circle at 28% 32%, rgba(255, 150, 50, .07), transparent 54%), radial-gradient(circle at 78% 20%, rgba(244, 183, 64, .035), transparent 48%), url("/honeycomb.svg") 0 0 / 56px 96px repeat, #17110A;
}
/* On a phone the board runs edge to edge, because a gutter either side of
   the one picture on the page is forty pixels of nothing. The sticky bar
   runs edge to edge with it, or the tiles show either side of the bar as
   the page scrolls under it, which is what the first version did. On a wide
   screen the board stays the column's width for the same reason: the bar
   is the column's width, and a board wider than the bar scrolls out from
   under it. The full screen page sizes its own. */
@media (max-width: 760px) {
  .wall:not(.whive) .wboard { width: calc(100% + 40px); max-width: none; margin-left: -20px; margin-right: -20px; border-radius: 0; }
  .day .daybar { margin-left: -20px; margin-right: -20px; padding-left: 20px; padding-right: 20px; }
  /* The full screen hive's column is padded 16 pixels, not 20, so the bar
     bled four pixels past the screen and the page scrolled sideways on a
     phone. Found in the October 18, 2026 audit. */
  .hivepage .day .daybar { margin-left: -16px; margin-right: -16px; padding-left: 16px; padding-right: 16px; }
}
/* The empty board. A faint grid of the modules nothing has filled, the
   centre cleared for the words, so a hive that has not opened, or sealed
   with nothing on it, or does not exist yet, looks like a board waiting
   rather than a box with a sentence in it. Gradients, not an image: the
   page sends img-src 'self' and a data address is an image. */
.wboard.wblank {
  display: grid; place-items: center; aspect-ratio: 16 / 7; position: relative;
  background:
    radial-gradient(ellipse 62% 70% at 50% 50%, var(--cell) 38%, rgba(16, 13, 22, 0) 100%),
    linear-gradient(rgba(255, 243, 224, .07) 1px, transparent 1px) 0 0 / calc(100% / 16) calc(100% / 16),
    linear-gradient(90deg, rgba(255, 243, 224, .07) 1px, transparent 1px) 0 0 / calc(100% / 16) calc(100% / 16),
    var(--cell);
}
/* The candle from the hero art, design/hero, October 18, 2026, waiting on
   the blank board of a date with no hive yet. */
.wcandle { display: block; width: auto; height: clamp(64px, 22cqi, 120px); margin: 0 auto 10px; }
.wnothing { grid-column: 1 / -1; grid-row: 1 / -1; align-self: center; justify-self: center; margin: 0; padding: 0 8%; text-align: center; font-size: 14px; line-height: 1.5; color: var(--dimmer); text-wrap: balance; max-width: 40ch; }
.wnothing b { display: block; margin: 0 0 6px; font-family: var(--serif); font-weight: 800; font-size: clamp(20px, 5.4cqi, 30px); line-height: 1.15; color: #EFE0B8; }
.wnothing span { display: block; }
/* A sealed board is edged in honey, the one quiet sign on the picture
   itself that this one is finished. A chip on the board covered a tile. */
.wboard.wsealed { box-shadow: inset 0 0 0 1px rgba(255, 233, 176, .38); }
/* Under the board: one row, the legend on the left and the full screen link
   on the right, then the one line note. Three stacked lines of small grey
   type at three different alignments was the awkward version. */
.wafter { display: flex; align-items: center; justify-content: space-between; gap: 10px 18px; flex-wrap: wrap; margin: 10px 0 0; }
.wafter .wlegend { margin: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wafter .wlegend .wchip { margin: 0; }
.wafter .wlegend .wlegendsay { margin-left: 4px; }
.wafter .wsave { margin: 0; flex: none; }
/* Both labels are in the page and one of them is shown. The reader's own
   version is revealed by a rule serve.ts appends on the open dates, because
   the baked page is shared and cannot know who is reading it. */
.wsave { margin: 8px 0 0; text-align: right; font-size: 13px; }
.wsave a { color: var(--dim); text-decoration: none; border-bottom: 1px solid var(--line); }
.wsave a:hover { color: var(--honey-lite); border-color: var(--honey-lite); }
.wsavemine { display: none; }
.whive .wsave { max-width: 60ch; margin: 8px auto 0; }




.whivesealed { max-width: 60ch; margin: 10px auto 0; text-align: center; }
/* The full screen page: the hive as big as the window allows, and little else. */
.wreceiptbuzz { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 10px 0 0; }
/* The mark's outline is for a tile; on the receipt the words are enough. */
.wstory .wfacts { outline: none !important; }
.wreceiptbuzz .wmine { margin: 0; }
.wstory .wcount { margin: 10px 0 0; }
.whive { margin: 0; }
.whive h2.section { margin: 10px 0 6px; font-size: 18px; }
.wrap.hivepage { max-width: none; padding: 16px 16px 40px; }
/* HIVE_MAX is a ceiling in CSS pixels. Tied to the window's height alone,
   the board grew by exactly as much as a zoom out shrank it, so zooming did
   nothing at all. September 22, 2026. */
.day.wsq { max-width: min(100%, calc(100vh - 40px), 1040px); margin: 0 auto; }
/* The footer is held to the same width as the board and centred with it.
   The full screen page widens the wrapper so the board can be as big as the
   window, and the footer was left full width under a centred board, so it
   hung off the left edge under the legend. */
.hivepage footer { max-width: min(100%, calc(100vh - 40px), 1040px); margin-left: auto; margin-right: auto; }
/* The three open hives, drawn at request time above an open date's hive. */
.wdays { display: flex; gap: 8px; flex-wrap: wrap; margin: 4px 0 14px; }
.wdays .wday { display: inline-flex; align-items: baseline; gap: 6px; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line-strong); background: rgba(30, 23, 16, .7); color: var(--dim); font-size: 13px; text-decoration: none; }
.wdays .wday b { color: #FFF3E0; font-weight: 700; }
.wdays a.wday:hover { border-color: var(--honey); color: var(--honey-lite); }
.wdays .wday.here { border-color: var(--honey); background: linear-gradient(180deg, var(--honey-lite), var(--honey)); color: #3A2A10; }
.wdays .wday.here b { color: var(--on-honey); }
.whive .wboard { width: 100%; }
.whive .wlegend { max-width: 60ch; margin: 12px auto 0; }
/* Honey. Decided September 10, 2026: the tile's colour is its tier, and the
   three tiers are three tones of the same hive, pale wax for claimed, amber
   for reported, deep honey for seen directly. Every seeded story is claimed,
   so a wall drawn in the day's hue was a grey square on a black page. Wax
   is the candle's own colour, so the site keeps one palette. */
.wtile {
  position: relative; display: block; min-width: 0; min-height: 0; overflow: hidden;
  border-radius: 10px; text-decoration: none; color: var(--cream); box-sizing: border-box;
  background: var(--cell); border: 1px solid var(--line-strong);
  --wink: var(--cream); --wbtn: var(--honey); --wbtn-ink: var(--on-honey); --wmark: var(--honey-lite);
  /* The tier is a stripe down the left edge, the live tile's own mark, in
     three tones of honey: how well the story is sourced, never whether it
     is true. */
  --stripe: #9C8862;
  box-shadow: inset 4px 0 0 var(--stripe);
}
.wtile.w-reported { --stripe: #F0B84E; }
.wtile.w-seen_direct { --stripe: #FF9A3C; }
.wtile:hover { border-color: var(--honey); }
/* Juice, September 10, 2026, in style and nowhere else because the site
   sends default-src 'none'. Three things: the tiles rise in when the board
   loads, the way the covers do; a tile lifts under the pointer; and the
   tile a reader just buzzed reads as changed. The last one is :target. A
   tap that counts comes back to the page with the story's own id in the
   fragment, so the browser scrolls to the tile and lights it, and the
   sentence above the board is shown by :has rather than by the fragment,
   which can only name one element. Every ring here is a box shadow rather
   than an outline, because the reader's own mark already owns the outline. */
.wtile { transition: transform 160ms ease, box-shadow 160ms ease; }
.wtile:hover { transform: translateY(-2px); box-shadow: inset 4px 0 0 var(--stripe), 0 10px 22px rgba(0, 0, 0, .5); z-index: 2; }
/* The section is a column so the sentence for a tap can move: after a tap
   that counted the browser lands on the tile, so the sentence and the count
   go under the board where the reader is looking, and the tile lands a
   third of the way down the window with room for them beneath it. */
.wall:not(.whive) { display: flex; flex-direction: column; }
.wall:not(.whive) > * { order: 0; }
.wall:not(.whive) > .wunder, .wall:not(.whive) > .wafter, .wall:not(.whive) > .wways { order: 2; }
.day:has(.wtile:target) .wall > .wsaids { order: 1; margin: 12px 0 0; }
.wtile:target, .wlist li:target {
  z-index: 3; scroll-margin-top: 34vh;
  box-shadow: 0 0 0 3px var(--honey-lite), 0 0 28px rgba(255, 217, 138, .55);
}
.wtile:target { outline: 3px solid var(--honey-lite) !important; outline-offset: -3px; }
.wlist li:target { position: relative; }

@keyframes wpop {
  0% { transform: scale(.92); box-shadow: 0 0 0 0 rgba(255, 217, 138, .95), 0 0 0 rgba(255, 217, 138, 0); }
  55% { transform: scale(1.04); }
  100% { transform: none; box-shadow: 0 0 0 3px var(--honey-lite), 0 0 28px rgba(255, 217, 138, .55); }
}
@media (prefers-reduced-motion: no-preference) {
  .wboard .wtile { animation: rise 460ms cubic-bezier(0.22, 0.61, 0.36, 1) backwards; animation-delay: calc(var(--i, 0) * 45ms); }
  .wboard .wtile:target { animation: rise 460ms cubic-bezier(0.22, 0.61, 0.36, 1) backwards, wpop 720ms cubic-bezier(0.22, 0.61, 0.36, 1) 480ms both; }
  .wlist li:target { animation: wpop 720ms cubic-bezier(0.22, 0.61, 0.36, 1) 200ms both; }
  .wtile:hover { transition: transform 160ms ease, box-shadow 160ms ease; }
}
@media (prefers-reduced-motion: reduce) { .wtile { transition: none; } .wtile:hover { transform: none; } }
/* A picture, when the page's picture rules name one for this tile's subject:
   the cover or the face fills the tile and a scrim darkens the bottom so the
   headline reads over it. A tile no rule names has --pic unset and draws as
   it always did. */
.wtile::before, .wtile::after { content: ""; position: absolute; inset: 0; pointer-events: none; }
.wtile::before { background: var(--pic, none) center / cover no-repeat; }
.wtile::after { background: var(--scrim, none); }
.wtile > * { position: relative; z-index: 1; }
.wtile.tiny .wn { z-index: 1; }

.wchip {
  display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 700;
  letter-spacing: .04em; text-transform: uppercase; vertical-align: middle;
}
.wchip.w-claimed { background: #9C8862; color: var(--on-honey); }
.wchip.w-reported { background: #F0B84E; color: var(--on-honey); }
.wchip.w-seen_direct { background: #FF9A3C; color: var(--on-honey); }
.wlegend, .wnote { font-size: 13px; color: var(--dimmer); line-height: 1.45; }
.wlegend { margin: 10px 0 0; }
.wunder a, .wlegend a { color: var(--dim); text-decoration: none; border-bottom: 1px solid var(--line); }
.wunder a:hover { color: var(--honey-lite); border-color: var(--honey-lite); }
.wlegend .wchip { margin-right: 4px; }
.wsub { font-family: var(--serif); font-weight: 800; font-size: 19px; margin: 26px 0 4px; }
.wsub.small { font-size: 15px; margin-top: 14px; }
.wlist { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 8px; }
.wlist li { display: block; background: var(--cell); border-radius: 12px; padding: 10px 13px; font-size: 15px; line-height: 1.4; }
.wlist a { text-decoration: none; font-weight: 600; }
.wlist a:hover { text-decoration: underline; }
.wmeta { font-size: 13px; color: var(--dim); }
.wback { font-size: 13px; color: var(--dimmer); margin: 0 0 14px; }
.wback a { color: var(--dim); text-decoration: none; border-bottom: 1px solid var(--line); }
.wtitle { font-size: clamp(26px, 6vw, 40px); }
/* The receipt as a story page, October 18, 2026. */
.whero { position: relative; margin: 0 0 16px; border-radius: 16px; overflow: hidden; border: 1px solid var(--line-strong); aspect-ratio: 16 / 9; background: var(--cell); }
.whero img { display: block; width: 100%; height: 100%; object-fit: cover; }
.whero figcaption { position: absolute; left: 0; right: 0; bottom: 0; padding: 18px 12px 7px; font-size: 11px; color: rgba(255, 243, 224, .78); background: linear-gradient(to top, rgba(12, 8, 4, .82), transparent); }
.wstorykick { margin: 0 0 8px; }
.wsummary { margin: 4px 0 14px; padding: 14px 16px; border-left: 3px solid var(--honey); border-radius: 0 12px 12px 0; background: rgba(244, 183, 64, .06); }
.wsummary p { margin: 0; font-family: var(--serif); font-size: clamp(17px, 2.4vw, 20px); line-height: 1.5; color: var(--cream); }
.wsummary cite { display: block; margin: 8px 0 0; font-style: normal; font-size: 12.5px; font-weight: 700; color: var(--dim); }
.wreadon { margin: 0 0 18px; }
.wreadon a { font-weight: 700; color: var(--honey-lite); text-decoration: none; border-bottom: 1px solid rgba(244, 183, 64, .4); }
.wreadon a:hover { border-bottom-color: var(--honey-lite); }
.wplay {
  display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 14px; margin: 0 0 18px; padding: 14px 16px;
  border-radius: 16px; border: 1px solid var(--line-strong);
  background: linear-gradient(180deg, rgba(244, 183, 64, .11), rgba(244, 183, 64, .025) 60%), var(--cell);
  box-shadow: inset 0 1px 0 rgba(255, 232, 180, .08), 0 10px 26px rgba(0, 0, 0, .35);
}
.wplay.wplaycrown { border-color: var(--honey); box-shadow: 0 0 0 1px var(--honey), 0 0 22px rgba(244, 183, 64, .25); }
.wplayscore { display: flex; flex-direction: column; align-items: center; min-width: 56px; }
.wplaybig { font-family: var(--serif); font-weight: 900; font-size: 40px; line-height: 1; color: var(--honey-lite); font-variant-numeric: tabular-nums; }
.wplaysay { font-size: 10.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--dimmer); }
.wplaymid { min-width: 0; }
.wplayline { margin: 0; font-size: 14px; font-weight: 700; color: var(--cream-2); line-height: 1.4; }
.wplaydim { margin-top: 4px; font-weight: 600; color: var(--dim); font-size: 13px; }
.wplayrow { display: flex; align-items: center; gap: 8px; margin: 6px 0 0; flex-wrap: wrap; }
.wplayrow .wcount { margin: 0; font-size: 13px; }
.wplay .wreceiptbuzz { margin: 0; flex-direction: column; align-items: center; gap: 4px; }
.wplay .wbuzz button { font-size: 18px; padding: 12px 26px; border-radius: 999px; box-shadow: 0 0 18px rgba(244, 183, 64, .35); }
@media (max-width: 520px) {
  .wplay { grid-template-columns: auto 1fr; }
  .wplay .wreceiptbuzz, .wplay > .wfacts { grid-column: 1 / -1; }
  .wplay .wbuzz, .wplay .wbuzz button { width: 100%; }
}
.wrecord { margin: 0 0 6px; padding: 12px 0 0; border-top: 1px solid var(--line); }
.wrecord .wfacts { font-size: 13.5px; color: var(--dim); }
.wlink { font-size: 14px; word-break: break-all; margin: 0 0 12px; }
.wlink a { color: var(--dim); }
.wfacts { margin: 0 0 6px; font-size: 15px; color: var(--cream-2); }
.wfalsenote { background: var(--cell); border-left: 3px solid var(--cream); padding: 8px 12px; margin: 10px 0; font-size: 15px; }
.wsource { margin: 0 0 8px; }
.wsource p { margin: 0 0 6px; }
.wquote { margin: 8px 0; padding: 10px 14px; border-left: 3px solid var(--day, var(--honey)); background: var(--cell); font-family: var(--serif); font-size: 16px; line-height: 1.45; }
.wscroll { overflow-x: auto; }
.wchecks { border-collapse: collapse; font-size: 12.5px; min-width: 520px; }
.wchecks th, .wchecks td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
.wchecks th { color: var(--dimmer); font-weight: 600; }

/* The mural's ordinary tile. docs/the-wall.md section 27: it is its picture,
   and where there is no picture it is its year. Both are always in the
   markup; the rule below hides the year on a tile that turned out to have a
   picture, because only pictureRules knows which those are. */
.wtile.tiny, .wtile.small {
  display: flex; flex-direction: column; justify-content: flex-end; padding: 4px 5px 4px 8px; overflow: hidden;
}
/* The start of the headline, clamped, the way the live hive's small tiles
   read: three lines at most, cut with an ellipsis, over the picture when
   there is one. On a board narrower than 480 pixels a two module tile is
   under sixty pixels and no words fit, so the year is shown instead. */
.wsh {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
  font-family: var(--serif); font-optical-sizing: auto; font-weight: 600; text-wrap: pretty;
  font-size: clamp(9px, calc(27cqi / var(--side, 16)), 16px); line-height: 1.14; max-height: calc(3 * 1.14em);
}
.wtile.tiny .wsh { display: none; }
.wtile.small .wyr { display: none; }
@container (max-width: 479px) {
  .wtile.small .wsh { display: none; }
  .wtile.small .wyr { display: block; }
  .wtile.small { justify-content: center; align-items: center; padding: 2px; }
}
.wyr {
  position: relative; z-index: 1; font-family: var(--serif); font-weight: 700;
  line-height: 1; letter-spacing: -.01em; color: var(--wink, var(--cream));
  font-size: clamp(9px, calc(21cqi * var(--tw, 2) / var(--side, 16)), 34px);
}
/* A tile with no year says its outlet instead, which is what it said before,
   and an outlet is a word rather than four numerals so it is set smaller and
   allowed to wrap out of sight. */
.wtile.wnoyr .wyr {
  font-family: inherit; font-weight: 600; font-size: clamp(7px, calc(11cqi * var(--tw, 2) / var(--side, 16)), 13px);
  opacity: .75; text-align: center; overflow: hidden; max-width: 100%;
}
.wtile.tiny[data-subject] .wyr { display: block; }
.wtile.small .wn, .wtile.tiny .wn {
  position: absolute; right: 2px; top: 2px; z-index: 2;
  font-size: clamp(7px, calc(13cqi * var(--tw, 2) / var(--side, 16)), 12px); font-weight: 800;
}
.wtile.mid, .wtile.big { padding: 5px 6px; display: flex; flex-direction: column; justify-content: space-between; }
.wtile.mid .wh, .wtile.big .wh {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
  font-family: var(--serif); font-weight: 700; font-size: 11px; line-height: 1.2; text-wrap: pretty;
}
.wtile.big .wh { -webkit-line-clamp: 4; font-size: 13px; }
/* The reader's own mark sits on the footer, never floating in the middle of
   a tall tile. */
.wtile.mid > .wmine, .wtile.big > .wmine { margin-top: auto; }
.wtop { display: flex; flex-direction: column; min-height: 0; }
/* The poster, October 18, 2026: a big tile with no picture is a front page,
   not an empty box. A warm ground lit from the corner, the honeycomb faint
   under it, the kind's mark drawn large and faint, and a kicker saying what
   kind of story it is. A picture, when the tile has one, covers all of it,
   and pictureRules sets --glyph to nought so the mark goes with it. */
.wtile.wposter {
  background:
    radial-gradient(100% 80% at 100% 100%, rgba(244, 183, 64, .16), transparent 62%),
    radial-gradient(70% 60% at 0% 0%, rgba(255, 243, 224, .05), transparent 70%),
    linear-gradient(165deg, rgba(43, 31, 17, .94), rgba(26, 19, 11, .97) 70%),
    url("/honeycomb.svg") 0 0 / 84px 144px repeat, #1A130B;
}
.wtile.wposter.w-reported { background-color: #1E160C; }
.wtile > .wglyph {
  position: absolute; z-index: 0; right: -3%; bottom: 9%; width: min(48%, 62cqi); aspect-ratio: 1 / 1;
  color: var(--honey); opacity: calc(var(--glyph, 1) * .1); pointer-events: none;
}
.wglyph svg { display: block; width: 100%; height: 100%; }
.wkick {
  display: block; margin: 2px 0 .45em; font-family: var(--sans); font-weight: 800; letter-spacing: .14em; text-transform: uppercase;
  font-size: clamp(8px, calc(9cqi * var(--tw, 6) / var(--side, 16)), 13px); color: var(--honey-lite);
}
.wtile.wposter.big { padding: clamp(6px, 1.6cqi, 16px) clamp(8px, 2cqi, 20px); }
.wfoot { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; font-size: 9px; opacity: .9; margin-top: 3px; }
.wtile.mid .wtile.wfalse { opacity: .55; }
.wstamp {
  position: absolute; left: 0; right: 0; bottom: 0; padding: 2px 4px; font-size: 9px; font-weight: 800;
  letter-spacing: .06em; text-transform: uppercase; background: var(--on-honey); color: #FFF3DC; text-align: center;
}
/* Hindsight, docs/the-wall.md section 23: the verdict on a sealed tile. */
.wstamp.wheld { background: var(--honey); color: var(--on-honey); }
.wstamp.wforgot { background: var(--line); color: var(--dim); }
.whindsight { margin: 10px 0 0; font-size: 14px; color: var(--on-honey); }
.whindsight .whindsightsay { color: #6B5A42; font-size: 12px; }
/* The crown, docs/the-wall.md section 30. A mark pinned to the top right
   corner of the most buzzed tile, on every size of tile, and a honey edge
   so the tile reads as the leader from across the room. The list under
   the board is every time it changed hands, in the Eastern time of the
   buzz that moved it. */
.wtile > .wcrownmark, .wtile .wcell > .wcrownmark { position: absolute; top: 3px; right: 4px; z-index: 3; width: 18px; height: 18px; color: var(--honey-lite); filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .7)); pointer-events: none; }
.wcrownmark svg { display: block; width: 100%; height: 100%; }
.wcrownmark .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.wboard:not(.wlive) .wtile.wcrowned { border-color: var(--honey); box-shadow: inset 4px 0 0 var(--stripe), 0 0 0 1px var(--honey), 0 0 18px rgba(244, 183, 64, .28); }
.wtile.tiny > .wcrownmark, .wtile.small > .wcrownmark { width: 14px; height: 14px; top: 2px; right: 3px; }
.wlist li.wcrowned { box-shadow: inset 0 0 0 1px var(--honey); }
.wlist li.wcrowned .wcrownmark { display: inline-block; width: 16px; height: 16px; vertical-align: -3px; margin-right: 6px; color: var(--honey-lite); }
.wlist li.wcrowned .wcrownmark svg { display: block; }
.wcrown { margin: 12px 0 0; max-width: 62ch; }
.wcrownhead { margin: 0; font-size: 13px; color: var(--dimmer); line-height: 1.45; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.wcrownhead .wcrownmark { width: 16px; height: 16px; color: var(--honey-lite); display: inline-block; }
.wcrownhead .wcrownmark svg { display: block; }
.wcrownhead b { color: var(--cream); }
.wcrownlist { margin: 6px 0 0; padding: 0 0 0 1.2em; font-size: 13px; color: var(--dim); line-height: 1.5; }
.wcrownlist li { margin: 0 0 2px; }
.wcrownlist .wcrownnone { list-style: none; margin-left: -1.2em; color: var(--dimmer); }
.wcrownsay { margin: 6px 0 0; font-size: 14px; color: var(--honey-lite); min-height: 1.4em; }
.wcrownsay:empty { display: none; }
/* Decade teams, docs/the-wall.md section 30. One line and the top three. */
.wdecades { margin: 12px 0 0; max-width: 62ch; }
.wdecades[hidden] { display: none; }
.wdecadeline { margin: 0; font-family: var(--serif); font-optical-sizing: auto; font-weight: 700; font-size: 17px; line-height: 1.3; color: var(--cream); }
.wdecadeteams { margin: 4px 0 0; font-size: 13px; color: var(--dim); display: flex; flex-wrap: wrap; gap: 6px 12px; }
.wdecadeteams:empty { display: none; }
.wdecade b { color: var(--honey-lite); font-weight: 700; }
.wlivehive .whindsight, .hivepage .whindsight { color: #FFF3E0; }
.wlivehive .whindsightsay, .hivepage .whindsightsay { color: var(--dim); }

/* Boosting from the web, docs/the-wall.md section 13. Later than everything
   above on purpose: several of these override rules written for tiles that
   were links. */
/* The headline is a link to the receipt and looks like the headline it was.
   The one control that spends a unit is a small button in the footer. */
.wtile .wh, .wtile .wh:hover { color: inherit; text-decoration: none; }
.wtile .wh:hover { text-decoration: underline; text-decoration-color: rgba(255, 243, 224, .5); text-underline-offset: 2px; }
.wtile .wh:focus-visible { outline: 2px solid var(--wink); outline-offset: 2px; border-radius: 2px; }
.wbuzz { display: inline; margin: 0; flex: none; }
.wbuzz button {
  margin: 0; padding: 1px 7px; border: 0; border-radius: 999px; cursor: pointer;
  background: linear-gradient(180deg, var(--honey-lite), var(--honey)); color: var(--on-honey); font: inherit; font-weight: 800; line-height: 1.4;
}
.wbuzz button:disabled { background: #35291A; color: var(--dimmer); cursor: default; filter: none; }
.wbuzz button:hover { filter: brightness(1.15); }
.wbuzz button:focus-visible { outline: 2px solid var(--wink, var(--on-honey)); outline-offset: 2px; }
/* The sting, October 19, 2026. The other verb, dark beside the honey one. */
.wsting { display: inline; margin: 0; flex: none; }
.wsting button {
  margin: 0; padding: 1px 7px; border: 1px solid rgba(255, 243, 224, .28); border-radius: 999px; cursor: pointer;
  background: #241D17; color: #D9CFC2; font: inherit; font-weight: 800; line-height: 1.3;
}
.wsting button:hover { background: #3A2E25; border-color: #B9AC9C; }
.wsting button:focus-visible { outline: 2px solid var(--wink, var(--on-honey)); outline-offset: 2px; }
.wplay .wsting button { font-size: 15px; padding: 10px 18px; }
.wplay .wreceiptbuzz { flex-direction: row; flex-wrap: wrap; justify-content: center; }
.wstungmark { display: none; font-weight: 800; color: #B9AC9C; font-size: clamp(8px, calc(30cqi / var(--side, 16)), 13px); line-height: 1.3; flex: none; }
/* On trial: the tile goes gray and cracked, and the trial bar is the one
   thing on it in colour. Both sides see the score. */
.wtile.wtrial { background-color: #1E1B18; color: #D2C9BC; border: 1px dashed #8A7F72; box-shadow: inset 4px 0 0 #6E6559; }
.wtile.wtrial::before { filter: grayscale(1) brightness(.62); }
.wtile.wtrial::after {
  background:
    linear-gradient(118deg, transparent 47.8%, rgba(255, 243, 224, .22) 48.2%, transparent 48.9%),
    linear-gradient(64deg, transparent 61.6%, rgba(255, 243, 224, .16) 62%, transparent 62.6%),
    linear-gradient(152deg, transparent 72%, rgba(255, 243, 224, .12) 72.4%, transparent 73%),
    var(--scrim, linear-gradient(rgba(0, 0, 0, .25), rgba(0, 0, 0, .25)));
}
.wtrialbar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 4px 0 0; padding: 4px 7px; border-radius: 8px;
  background: rgba(20, 8, 6, .82); border: 1px solid #C0503A; color: #FFE3D6; font-size: clamp(9px, calc(28cqi / var(--side, 16)), 13px); line-height: 1.3;
}
.wtrialbar b { color: #FF8A6B; font-weight: 900; letter-spacing: .06em; text-transform: uppercase; }
.wtrialscore { font-weight: 800; font-variant-numeric: tabular-nums; }
.wtrialscore .wtb { color: var(--honey-lite); }
.wtrialscore .wts { color: #FFB4A0; }
.wtrialclock { color: #E9D8CF; opacity: .9; }
.wtrialtag { position: absolute; left: 3px; top: 3px; z-index: 3; padding: 0 4px; border-radius: 4px; background: #C0503A; color: #FFF3E0; font-size: 9px; font-weight: 900; letter-spacing: .06em; text-transform: uppercase; }
.wimmunebar { display: inline-block; align-self: flex-start; margin: 3px 0 0; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--honey); color: var(--honey-lite); font-size: clamp(8px, calc(24cqi / var(--side, 16)), 11px); font-weight: 800; }
@media (prefers-reduced-motion: no-preference) {
  .wtile.wtrial .wtrialbar b { animation: wbeat 1.6s ease-in-out infinite; }
}
/* The graveyard: what the hive buried today, small and gray, still there. */
.wgrave { margin: 10px 0 0; padding: 10px 12px; border-radius: 12px; background: #17130F; border: 1px solid #3A322A; }
.wgravehead { margin: 0 0 6px; font-size: 11px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #9A8F82; }
.wgravehead span { margin-left: 6px; color: #6E655A; }
.wgravelist { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.wgravelist li { display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%; padding: 4px 9px; border-radius: 8px; background: #221D18; border: 1px solid #332B24; font-size: 12.5px; filter: grayscale(1); }
.wgravelist a { color: #A79C8F; text-decoration: line-through; text-decoration-color: rgba(167, 156, 143, .45); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 34ch; }
.wgravelist a:hover { color: #D2C9BC; }
.wgravescore { flex: none; font-size: 11px; color: #7E7468; font-weight: 700; }
.wsaidsting { border-color: #6E655A; }
.wsaid#wstung:target, .wsaid#walreadystung:target, .wsaid#wsided:target, .wsaid#wstingspent:target, .wsaid#wimmune:target, .wsaid#wburied:target, .wsaid#wunstung:target { display: block; }
/* The reader's own mark, revealed by wallMarks on the stories this browser
   backed. A line of its own inside the tile, so it covers nothing and costs
   the reader one line of a headline they already read. */
.wmine { display: none; font-weight: 800; color: var(--wmark, #8A3F05); font-size: clamp(8px, calc(30cqi / var(--side, 16)), 13px); line-height: 1.3; flex: none; }
.wboard { container-type: inline-size; }
.wtile.mid, .wtile.big { gap: 2px; }
/* Type scales with the window, not the board: a twelve module window draws
   each module a third larger than the whole board would, and the words
   follow. */
/* And with the tile: a headline in a tile twice the minimum width is set
   about a third larger, and one across the whole board about twice as large,
   so the pie's biggest share reads as the biggest thing on the page rather
   than as the emptiest tile. --tw is the tile's width in modules, set on the
   tile; the minimum is four. */
.wtile.wposter .wh { font-size: clamp(10px, calc(38cqi / var(--side, 16) * var(--fit, 1)), 92px) !important; letter-spacing: -.01em; }
.wtile.mid .wh, .wtile.big .wh {
  font-size: clamp(10px, calc(38cqi / var(--side, 16) * var(--fit, 1)), 44px);
  -webkit-line-clamp: var(--lines, 3);
  /* The headline takes the room the footer leaves and no more. The clamp
     above is an arithmetic answer and the clamp's own floor of ten pixels
     can beat it on a small board, so this is the rule that holds whatever
     the arithmetic gets wrong: a headline may be cut, and it may never push
     the footer out of the tile or be sliced in half under it, which is what
     a sixteen module wide tile did on the live board for September 21. */
  flex: 1 1 auto; min-height: 0;
  /* And a hard ceiling in the same number of lines. The line clamp alone
     draws its ellipsis in the right place and still paints the line after
     it, which on the September 21 board put half a sentence across the
     footer of three tiles. A max-height in em is the same arithmetic said
     in a way the box cannot argue with. */
  max-height: calc(var(--lines, 3) * 1.2em);
}
.wtile.mid, .wtile.big { padding: clamp(5px, calc(14cqi / var(--side, 16)), 14px) clamp(6px, calc(16cqi / var(--side, 16)), 16px); }
.wfoot {
  flex: none; flex-wrap: nowrap; white-space: nowrap; overflow: hidden; margin-top: 0; min-width: 0;
  font-size: clamp(8px, calc(29cqi / var(--side, 16)), 13px);
}
.wfoot .wo { min-width: 0; overflow: hidden; text-overflow: ellipsis; opacity: .8; }
/* The kind mark, first in the footer, the size of the button's type. */
.wkind { display: inline-flex; flex: none; opacity: .85; }
.wkind svg { display: block; width: clamp(12px, calc(38cqi / var(--side, 16)), 17px); height: auto; }
.wfoot .wn { flex: none; font-weight: 700; }
.wfoot .wbuzz button { font-size: clamp(8px, calc(30cqi / var(--side, 16)), 13px); }
/* The two container rules that used to add a line on a wider board are gone
   with the guess they corrected: fitType works in modules, so a board twice
   the size draws the same tile twice as large with the same words in it. */
.wcount { margin: 0 0 10px; font-size: 15px; font-weight: 600; color: var(--cream-2); }
.wsaid {
  display: none; margin: 0 0 14px; padding: 13px 15px; border-radius: 12px;
  background: var(--cell); border: 1px solid var(--line); color: var(--cream-2); font-size: 14px; line-height: 1.5;
}
.wsaid:target { display: block; }
/* Taking a misclick back. A quiet outline button rather than a second amber
   one: the buzz is the thing this page wants you to press, and the undo is
   the thing that should be findable and never inviting. It sits on the
   sentence that says a buzz counted, and nowhere else. */
/* The anniversary. docs/the-wall.md section 15: a memory, shown to the one
   person who made it, and never a number. Quiet on purpose. It is the last
   thing under the hive rather than the first thing on the page, because it is
   about a date that is over and the page is about one that is not. */
.wanniv { margin: 22px 0 0; }
.wanniv .wnote { margin: 2px 0 10px; }
.wannivlist { margin: 0; padding: 0; list-style: none; }
.wannivlist li {
  /* display:block explicitly. The site's list rules put a row into flex, and
     inherited that turned the label and the headline into two columns. */
  display: block; margin: 0 0 8px; padding: 10px 13px; border-radius: 10px;
  background: var(--cell); border: 1px solid var(--line);
}
.wannivwhen {
  display: block; margin: 0 0 3px; color: var(--honey);
  font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase;
}
.wannivlist a {
  display: block; color: var(--cream-2); font-family: var(--serif);
  font-weight: 700; font-size: 16px; line-height: 1.35; text-decoration: none;
}
.wannivlist a:hover { text-decoration: underline; text-underline-offset: 2px; }
.wannivlist a:focus-visible { outline: 2px solid var(--honey); outline-offset: 2px; border-radius: 3px; }
/* The private record. docs/the-wall.md section 25. The link under the board
   is one quiet line, drawn only for a browser that has buzzed something, and
   the page it leads to borrows the anniversary's row so the two read as the
   same thing, which is what they are. */
.wyours { margin: 14px 0 0; }
/* The three ways on from the board, as buttons rather than grey underlined
   words, Jason, September 22, 2026: the full screen hive, how it works, and
   everything this browser has buzzed. One size, one shape, honey outline. */
.wways { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 14px 0 0; }
.wways a, .wyours a {
  display: inline-flex; align-items: center; min-height: 40px; padding: 9px 18px; box-sizing: border-box;
  font-size: 15px; font-weight: 700; line-height: 1.2; color: var(--honey-lite); text-decoration: none;
  border: 1px solid var(--line-strong); border-radius: 999px; background: rgba(244, 183, 64, .08);
}
.wways a:hover, .wyours a:hover { color: var(--on-honey); background: var(--honey); border-color: var(--honey); }
/* The one thing to do: filled. Another view: outlined. Things to read: plain text. */
.wways a.wdo { background: linear-gradient(180deg, var(--honey-lite), var(--honey)); color: var(--on-honey); border-color: var(--honey); box-shadow: 0 0 14px rgba(244, 183, 64, .25); }
.wways a.wdo:hover { filter: brightness(1.06); }
.wways a.wview { background: transparent; border-color: var(--honey); }
.wways a.wsurprise { gap: 7px; }
.wways a.wsurprise .wdie { flex: none; }
@media (prefers-reduced-motion: no-preference) { .wways a.wsurprise:hover .wdie { transform: rotate(18deg); transition: transform .2s; } }
.wways.wwaysread { margin-top: 6px; gap: 2px 14px; }
.wways.wwaysread a.wread { min-height: 32px; padding-top: 4px; padding-bottom: 4px; font-size: 14px; }
.wways a.wread { background: transparent; border-color: transparent; padding-left: 6px; padding-right: 6px; font-weight: 600; color: var(--dim); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 4px; }
.wways a.wread:hover { background: transparent; color: var(--honey-lite); text-decoration-color: var(--honey-lite); }
.wunder { margin: 12px 0 0; font-size: 14px; }
.wyours { margin: 10px 0 0; }
.wyourshead {
  margin: 18px 0 6px; color: var(--cream-2);
  font-family: var(--serif); font-size: 26px; line-height: 1.2;
}
.wyourslist { margin: 14px 0 0; padding: 0; list-style: none; }
.wyourslist li {
  display: block; margin: 0 0 8px; padding: 10px 13px; border-radius: 10px;
  background: var(--cell); border: 1px solid var(--line);
}
.wyourslist a {
  display: block; color: var(--cream-2); font-family: var(--serif);
  font-weight: 700; font-size: 16px; line-height: 1.35; text-decoration: none;
}
.wyourslist a:hover { text-decoration: underline; text-underline-offset: 2px; }
.wyourslist a:focus-visible { outline: 2px solid var(--honey); outline-offset: 2px; border-radius: 3px; }
.wyoursmeta {
  display: flex; gap: 10px; margin: 5px 0 0;
  font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase;
}
.wyourswhen { color: var(--dim); }
.wyoursstate { color: var(--honey); }
.wsaid > p { margin: 0; }
.wundoline { margin: 10px 0 0; }
.wundo { display: inline; margin: 0; }
.wundo button {
  margin: 0; padding: 2px 11px; border: 1px solid var(--dimmer); border-radius: 999px; cursor: pointer;
  background: transparent; color: var(--cream-2); font: inherit; font-weight: 700; line-height: 1.5;
}
.wundo button:hover { border-color: var(--dim); background: rgba(255, 255, 255, .06); }
.wundo button:focus-visible { outline: 2px solid var(--honey); outline-offset: 2px; }
.wundonote { margin-left: 7px; color: var(--dim); font-size: 13px; }
.wlist li { --wbtn: var(--honey); --wbtn-ink: var(--on-honey); --wmark: var(--honey); --wink: var(--honey); }
.wlist .wbuzz { margin-left: 6px; }
.wlist .wbuzz button { font-size: 12px; padding: 2px 9px; }
.wlist .wmine { margin-left: 6px; }
/* A run of identical checks, folded. The details element is the fold. */
.wevery { margin: 6px 0 0; }
.wevery > summary { cursor: pointer; color: var(--dimmer); }
.wevery > ul { margin: 6px 0 0; padding: 0 0 0 16px; list-style: disc; color: var(--dimmer); }
.wevery > ul > li { display: list-item; background: none; border-radius: 0; padding: 1px 0; font-size: 12px; }

#song { scroll-margin-top: 72px; }

#suggest { scroll-margin-top: 72px; }

`;
