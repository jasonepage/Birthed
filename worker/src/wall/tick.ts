// One tick of the wall, for the schedule in render.yaml: the history seeder,
// hindsight, the news seeder, the checker and then the tiles' pictures, every
// hour. It was every quarter hour until October 11, 2026. Until October 14,
// 2026 the tick ended with two editor calls that paid a model per run; they
// were the only variable spend in the product and they are gone, slice 0 of
// the pivot in CLAUDE.md section 5. Nothing in this run calls a model.
//
//   node dist/src/wall/tick.js
//
// The news lands first so the checker can read the new pages in the same
// run. Either half failing is reported and does not stop the other, because
// a feed that is down is no reason to leave yesterday's quotations
// unchecked, and a page that will not answer is no reason to skip today's
// news. The close job, session three, will run here too.

import { loadConfig, loadDotEnv } from "../config.js";
import { run as check } from "./check.js";
import type { Db } from "./db.js";
import { run as hindsight } from "./hindsight.js";
import { run as history } from "./history.js";
import { run as news } from "./news.js";
import { run as pictures } from "./story-pictures.js";

/**
 * Off since December 21, 2026: no story and no date is filed any more. The
 * tick still checks and redraws the hives that were already open, so they
 * seal the way they were promised to; the last closes at midnight Eastern
 * ending December 23. Turning this on again brings the hive back, and
 * LAST_HIVE in web/src/wall.ts has to come off with it.
 */
export const FILING = false;

/** The stages that write new stories. Answers whether any of them failed. */
async function fileStories(db: Db, userAgent: string): Promise<boolean> {
  let failed = false;
  // The date's own history first, so a wall opens looking like the date and
  // its picks take the first tiles ahead of the feeds.
  try {
    await history(db);
  } catch (error: unknown) {
    failed = true;
    console.error(`wall history failed: ${error instanceof Error ? error.message : error}`);
  }
  // Last year's board comes back into this year's pool, and the verdicts on
  // last year's are written on the anniversary. After the history so a
  // returning page that the history also files is filed once, before the
  // news so the day's stories find it there. section 23.
  try {
    await hindsight(db);
  } catch (error: unknown) {
    failed = true;
    console.error(`wall hindsight failed: ${error instanceof Error ? error.message : error}`);
  }
  try {
    await news(db, { userAgent: userAgent });
  } catch (error: unknown) {
    failed = true;
    console.error(`wall news failed: ${error instanceof Error ? error.message : error}`);
  }
  return failed;
}

async function main(): Promise<void> {
  await loadDotEnv();
  const config = loadConfig({ needsWrite: true });
  const db: Db = { url: config.supabaseUrl, key: config.serviceRoleKey };
  let failed = false;

  if (FILING) failed = await fileStories(db, config.userAgent);
  try {
    await check(db);
  } catch (error: unknown) {
    failed = true;
    console.error(`wall check failed: ${error instanceof Error ? error.message : error}`);
  }
  // The publisher's preview picture for every story with a tile, read once.
  // After the checker, because the checker is what hands out the tiles.
  // Copying one for every story filled 6 gigabytes nobody saw. section 20.
  try {
    await pictures(db, { userAgent: config.userAgent });
  } catch (error: unknown) {
    failed = true;
    console.error(`wall pictures failed: ${error instanceof Error ? error.message : error}`);
  }
  if (failed) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
