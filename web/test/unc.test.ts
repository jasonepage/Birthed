import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { redirectFor, securityFor } from "../src/serve.js";
import { renderPrivacy } from "../src/pages.js";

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
