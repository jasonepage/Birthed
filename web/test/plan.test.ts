import "./clock.js";
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { bestDays, calendarFile, planPath, planWho, renderPlan, renderPlanForm, shade, type Plan } from "../src/plan.js";
import { securityFor, start } from "../src/serve.js";

const CODE = "abcDEF123_-x";
const plan = (over: Partial<Plan> = {}): Plan => ({
  title: "Annie's birthday", around: "2027-01-13",
  days: ["2027-01-08", "2027-01-09", "2027-01-13", "2027-01-16"],
  expected: 4, final: null, owner: false, answered: 2,
  free: { "2027-01-09": 2, "2027-01-16": 2, "2027-01-08": 1 },
  mine: { name: "Sam", days: ["2027-01-09"] }, names: null, ...over,
});

test("a plan address is a code and nothing looser", () => {
  assert.deepEqual(planPath("/plan/"), { code: null, file: false });
  assert.deepEqual(planPath(`/plan/${CODE}`), { code: CODE, file: false });
  assert.deepEqual(planPath(`/plan/${CODE}/day.ics`), { code: CODE, file: true });
  for (const path of ["/planet/", "/plan/short/", `/plan/${CODE}/x`, "/plan/../admin/"]) assert.equal(planPath(path), null, path);
});

test("best is most free, then nearest the birthday, and never a day nobody can do", () => {
  assert.deepEqual(bestDays(plan()), ["2027-01-16", "2027-01-09", "2027-01-08"]);
});

test("another answer never makes a day lighter", () => {
  const before = shade(plan(), "2027-01-09");
  assert.equal(before, 0.5);
  assert.equal(shade(plan({ answered: 3 }), "2027-01-09"), before);
  assert.equal(shade(plan({ answered: 6, free: { "2027-01-09": 6 } }), "2027-01-09"), 1, "more people than expected is still whole");
});

test("one browser on two plans is two people", () => {
  assert.notEqual(planWho(CODE, "a-token-of-sixteen"), planWho("zzzzzzzzzzzz", "a-token-of-sixteen"));
});

test("typed words are escaped, and the group shade waits until you answer", () => {
  const html = renderPlan(CODE, plan({ title: `<script>x</script>`, mine: null }));
  assert.ok(!html.includes("<script>x"));
  assert.ok(!html.includes('id="pgroup"'));
  assert.ok(renderPlan(CODE, plan()).includes('id="pgroup"'));
  assert.ok(!renderPlanForm("bad", `"><b>`).includes(`"><b>`));
});

test("an all day event ends the next day, across a year and a clock change", () => {
  const file = calendarFile(CODE, plan({ title: "Cake, then; bowling" }), "2027-12-31", new Date("2026-12-25T12:00:00Z"));
  assert.match(file, /DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101\r\nSUMMARY:Cake\\, then\\; bowling\r\n/);
  assert.match(file, /DTSTAMP:20261225T120000Z/);
  assert.match(calendarFile(CODE, plan(), "2027-03-14"), /DTEND;VALUE=DATE:20270315/);
});

test("a plan runs two scripts by hash and no others", () => {
  const policy = securityFor(`/plan/${CODE}/`)["Content-Security-Policy"] ?? "";
  assert.equal(policy.match(/'sha256-/g)?.length, 2);
  assert.ok(!/script-src[^;]*unsafe-inline/.test(policy));
  assert.ok(!(securityFor("/planet/")["Content-Security-Policy"] ?? "").includes("script-src"));
});

test("making a plan sets the cookie, and the database is never sent it", async (t) => {
  const realFetch = globalThis.fetch;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_ANON_KEY = "test-key";
  const calls: string[] = [];
  let answer: unknown = "made";
  let status = 200;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).includes("supabase")) return realFetch(input, init);
    calls.push(String(init?.body));
    return new Response(JSON.stringify(answer), { status });
  }) as typeof fetch;
  const server = start({ root: "nowhere", port: 0 });
  await new Promise((done) => server.once("listening", done));
  t.after(() => {
    server.close();
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previousKey;
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const made = await realFetch(`${base}/plan/`, { method: "POST", redirect: "manual", body: new URLSearchParams({ title: "Cake", around: "2027-01-13", expected: "6" }) });
  assert.equal(made.status, 303);
  assert.match(made.headers.get("location") ?? "", /^\/plan\/[A-Za-z0-9_-]{12}\/$/);
  const token = /^bt=([^;]+);.*HttpOnly/.exec(made.headers.get("set-cookie") ?? "")?.[1];
  assert.ok(token);
  assert.ok(!calls[0]!.includes(token));

  answer = null;
  assert.equal((await realFetch(`${base}/plan/${CODE}/`)).status, 404);
  status = 500;
  assert.equal((await realFetch(`${base}/plan/${CODE}/`)).status, 503, "a failed read is not a missing plan");
  assert.equal((await realFetch(`${base}/plan/${CODE}/`, { method: "DELETE" })).status, 405);
});
