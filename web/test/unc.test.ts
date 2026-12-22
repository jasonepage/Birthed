import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { redirectFor, securityFor } from "../src/serve.js";
import { renderHome, renderPrivacy } from "../src/pages.js";
import { renderDayPage } from "../src/render.js";

const html = readFileSync("static/unc/index.html", "utf8");
const data = (id: string) => JSON.parse(html.match(new RegExp(`id="${id}">([\\s\\S]*?)</script>`))![1]!);
const cards = data("cards") as Array<[string, string, string, number, number?]>;

test("the short game link resolves the art and font inside /unc/", () => {
  assert.equal(redirectFor("/unc"), "/unc/");
  assert.equal(redirectFor("/unc/"), null);
  const assets = new Set(html.match(/[\w-]+\.(?:webp|woff2)/g));
  assert.ok(assets.has("bee-0.webp") && assets.has("bee-3.webp"));
  for (const name of assets) assert.ok(readFileSync(`static/unc/${name}`).length, name);
});

test("the game may run its script and may send nothing", () => {
  for (const path of ["/unc", "/unc/", "/unc/index.html"]) {
    const policy = securityFor(path)["Content-Security-Policy"] ?? "";
    assert.match(policy, /script-src 'unsafe-inline'/, path);
    assert.ok(policy.startsWith("default-src 'none'") && !policy.includes("connect-src"), `${path} has nowhere to send a birth year`);
  }
  assert.ok(!(securityFor("/uncle/")["Content-Security-Policy"] ?? "").includes("script-src"));
  assert.ok(renderPrivacy().includes("birthed.app/unc"), "the privacy page describes it");
});

test("every card is whole, dealt once, and has a sane year", () => {
  assert.equal(new Set(cards.map((c) => c[0])).size, cards.length);
  for (const [name, emoji, sub, year, last] of cards) {
    assert.ok(name && emoji && sub, name);
    assert.ok(year >= 1940 && (last ?? year) <= 2026 && (last ?? year) >= year, name);
  }
  assert.ok(cards.length > 100);
});

test("every percentage has a rank and every mood has a line", () => {
  const talk = data("talk") as { ranks: Array<[number, string, string[]]> } & Record<string, string[]>;
  for (const [, rank, roasts] of talk.ranks) assert.ok(roasts.some((l) => !l.includes("{x}")), `${rank} needs a roast that names no card`);
  assert.ok(talk.ranks.at(-1)![0] > 100);
  for (const mood of ["start", "hit", "hot", "miss", "slow", "dead"]) assert.ok(talk[mood]!.length > 0, mood);
});

test("the daily is the same seven for everyone, and never a card with no answer", () => {
  const source = html.match(/function dailyCards[\s\S]*?\n  }/)![0];
  type Card = (typeof cards)[number];
  const daily = new Function(`${source}; return dailyCards;`)() as (c: Card[], day: number, ok: (c: Card) => boolean) => Card[];
  const names = (day: number, born?: number) => daily(cards, day, (c) => born === undefined || born < c[3] || born > (c[4] ?? c[3])).map((c) => c[0]);
  const turns = Math.floor(cards.length / 7);
  const seen = new Set<string>();
  for (let day = turns; day < turns * 2; day++) for (const name of names(day)) { assert.ok(!seen.has(name), name); seen.add(name); }
  for (let day = 1; day < 60; day++) for (const born of [1950, 1985, 2004, 2012]) {
    const mine = names(day, born);
    assert.equal(new Set(mine).size, 7);
    const shared = names(day).filter((n) => { const c = cards.find((x) => x[0] === n)!; return born < c[3] || born > (c[4] ?? c[3]); });
    assert.deepEqual(mine.slice(0, shared.length), shared, "only an own year card is swapped, and its stand in goes last");
  }
});

test("a pasted link has a picture", () => {
  assert.match(html, /og:image" content="https:\/\/birthed\.app\/unc\/share\.jpg"/);
  assert.ok(readFileSync("static/unc/share.jpg").length > 10_000);
});

test("the game and the site lead to each other", () => {
  for (const page of [renderDayPage({ month: 12, day: 21 }), renderHome()]) {
    assert.ok(page.includes('<a class="pill play" href="/"'));
  }
  assert.ok(renderDayPage({ month: 12, day: 21 }).includes('<a class="unc" href="/">'));
  assert.ok(!/(?:src|srcset|href)="[\w-]+\.webp/.test(html), "the game answers at the root, so its files are named from the root");
  assert.ok(html.includes('href="/today/"') && !html.includes("noindex"));
});
