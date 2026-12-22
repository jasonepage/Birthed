import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { renderPrivacy } from "../src/pages.js";
import { redirectFor, securityFor } from "../src/serve.js";

const html = readFileSync("static/guess/index.html", "utf8");
type Ask = [string, Array<[string, string, number?, number?]>];
const asks = JSON.parse(html.match(/id="asks">([\s\S]*?)<\/script>/)![1]!) as Ask[];
interface Bee {
  ages: number[]; odds: number[][][];
  start(): void; next(): number | null; answer(q: number, k: number): void; pass(q: number): void;
  taps(): number; limit(): number; wrong(older: boolean): void; tells(age: number): Array<[number, number]>; guess(): number; low(): number; high(): number;
}
const engine = new Function(`${html.match(/\/\/ engine:start([\s\S]*?)\/\/ engine:end/)![1]}; return engine;`)() as (a: Ask[], y: number, r?: () => number) => Bee;
/** A repeatable stand in for Math.random. */
const dice = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

test("the guessing page runs its script, sends nothing, and the privacy page says so", () => {
  assert.equal(redirectFor("/guess"), "/guess/");
  const policy = securityFor("/guess/")["Content-Security-Policy"] ?? "";
  assert.ok(policy.includes("script-src 'unsafe-inline'") && policy.startsWith("default-src 'none'") && !policy.includes("connect-src"));
  assert.ok(!(securityFor("/guesswork/")["Content-Security-Policy"] ?? "").includes("script-src"));
  assert.ok(renderPrivacy().includes("birthed.app/guess"));
  assert.ok(!/localStorage|document\.cookie/.test(html), "nothing tapped is saved");
  for (const [, path] of html.matchAll(/"\/(unc\/[\w-]+\.\w+)"/g)) assert.ok(existsSync(`static/${path}`), path);
});

test("every question has answers the engine can read", () => {
  for (const [words, answers] of asks) {
    const open = answers.filter((a) => a.length === 2).length;
    assert.ok(open === 0 ? answers.length >= 2 : answers.length === 2 && open === 1, words);
    for (const [label, back, from, to] of answers) assert.ok(label && back && back.length <= 30 && (from === undefined || from < to!), words);
  }
  for (const row of engine(asks, 2026).odds.flat()) assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-9 && row.every((p) => p > 0));
});

test("a pass costs no tap, never moves the guess, and never comes back", () => {
  const bee = engine(asks, 2026, dice(7));
  bee.start();
  bee.answer(bee.next()!, 0);
  const before = [bee.guess(), bee.low(), bee.high(), bee.taps()];
  const seen = new Set<number>();
  for (let q = bee.next(); q !== null; q = bee.next()) { assert.ok(!seen.has(q)); seen.add(q); bee.pass(q); }
  assert.deepEqual([bee.guess(), bee.low(), bee.high(), bee.taps()], before);
  assert.equal(seen.size, asks.length - 1);
});

test("someone who answers like their age is guessed close, at every age", () => {
  for (const age of [12, 16, 20, 25, 30, 35, 42, 50, 60]) for (let seed = 1; seed <= 20; seed++) {
    const bee = engine(asks, 2026, dice(seed * 991));
    bee.start();
    for (let q = bee.next(); q !== null; q = bee.next()) {
      const row = bee.odds[q]![bee.ages.indexOf(age)]!;
      bee.answer(q, row.indexOf(Math.max(...row)));
    }
    assert.equal(bee.taps(), 7);
    assert.ok(Math.abs(bee.guess() - age) <= 8, `${age} was guessed ${bee.guess()}`);
  }
});

test("told it is wrong and which way, it guesses again on that side after three more", () => {
  for (const older of [true, false]) for (let seed = 1; seed <= 20; seed++) {
    const bee = engine(asks, 2026, dice(seed * 77));
    bee.start();
    for (let q = bee.next(); q !== null; q = bee.next()) bee.answer(q, 1);
    const first = bee.guess();
    assert.equal(bee.tells(first).length, 2);
    bee.wrong(older);
    assert.equal(bee.limit(), 10);
    for (let q = bee.next(); q !== null; q = bee.next()) bee.answer(q, 1);
    assert.equal(bee.taps(), 10);
    assert.ok(older ? bee.guess() > first : bee.guess() < first, `${first} then ${bee.guess()}`);
  }
});
