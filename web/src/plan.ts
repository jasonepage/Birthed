// Finding a day for somebody's birthday. Annie's idea, December 25, 2026: a
// blank calendar that shades in as a group chat answers, and never says whose
// days are whose.
//
// Linked from nowhere until the verdict on the game, the way /guess/ is.
// The rules live in the database, supabase/migrations/20261225000000_plans.sql;
// this file draws what plan_read answers and nothing it does not.
//
// Every write is a plain form, so it works with no script. The one script
// here deepens the days while somebody watches.

import { createHash, randomBytes } from "node:crypto";

import { monthName } from "./model.js";
import { FOOT_ADD, SITE, escapeHtml, head, siteBar } from "./render.js";
import { shareBlock } from "./share-button.js";

export interface Plan {
  title: string;
  around: string;
  days: string[];
  expected: number;
  final: string | null;
  owner: boolean;
  answered: number;
  free: Record<string, number>;
  mine: { name: string; days: string[] } | null;
  names: string[] | null;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_MS = 86_400_000;

/** "/plan/", "/plan/<code>/" or "/plan/<code>/day.ics", or null for anything else. */
export function planPath(path: string): { code: string | null; file: boolean } | null {
  const at = /^\/plan(?:\/([A-Za-z0-9_-]{12})(\/day\.ics)?)?\/?$/.exec(path);
  return at === null ? null : { code: at[1] ?? null, file: at[2] !== undefined };
}

export function newPlanCode(): string {
  return randomBytes(9).toString("base64url");
}

/** Who a browser is on one plan. The code is in it so two plans cannot be joined up. */
export function planWho(code: string, token: string): string {
  return createHash("sha256").update(`plan:${code}:${token}`).digest("hex");
}

/** A calendar date is a label, not an instant, so it is only ever read in Coordinated Universal Time. */
function parts(day: string): { weekday: string; month: string; date: number } {
  const at = new Date(`${day}T00:00:00Z`);
  return { weekday: WEEKDAYS[at.getUTCDay()]!, month: monthName(at.getUTCMonth() + 1), date: at.getUTCDate() };
}

function longDay(day: string): string {
  const { weekday, month, date } = parts(day);
  return `${weekday}, ${month} ${date}`;
}

/** Most people free, then nearest the birthday, then earliest. */
export function bestDays(plan: Plan): string[] {
  const free = (day: string) => plan.free[day] ?? 0;
  const away = (day: string) => Math.abs(Date.parse(day) - Date.parse(plan.around));
  return plan.days.filter((day) => free(day) > 0)
    .sort((a, b) => free(b) - free(a) || away(a) - away(b) || a.localeCompare(b));
}

/**
 * How deep a day is shaded, nought to one. Out of the people expected rather
 * than the people who have answered, so a new answer only ever deepens it.
 */
export function shade(plan: Plan, day: string): number {
  return (plan.free[day] ?? 0) / Math.max(plan.expected, plan.answered);
}

/** Three weeks, Sunday first, with a gap for each day already gone by. */
function weeks(plan: Plan, cell: (day: string) => string): string {
  const lead = plan.days.length === 0 ? 0 : new Date(`${plan.days[0]}T00:00:00Z`).getUTCDay();
  return `<div class="pgrid">${WEEKDAYS.map((d) => `<i aria-hidden="true">${d.slice(0, 3)}</i>`).join("")}${"<span></span>".repeat(lead)}${plan.days.map(cell).join("")}</div>`;
}

function face(plan: Plan, day: string): string {
  const { month, date } = parts(day);
  return `<small>${day === plan.around ? "the day" : month.slice(0, 3)}</small><b>${date}</b>`;
}

function groupCalendar(plan: Plan): string {
  return `<section id="pgroup" aria-label="When everybody is free">
${weeks(plan, (day) => {
    const n = plan.free[day] ?? 0;
    const deep = shade(plan, day);
    return `<div class="pday${deep > 0.5 ? " lit" : ""}" data-day="${day}" style="--n:${Math.round(deep * 100)}%" role="img" aria-label="${longDay(day)}, ${n} free">${face(plan, day)}<em>${n === 0 ? "" : n}</em></div>`;
  })}
<div id="pbest">${bestList(plan)}</div>
</section>`;
}

function bestList(plan: Plan): string {
  const best = bestDays(plan).slice(0, 3);
  const said = `<p class="pcount">${plan.answered} of about ${Math.max(plan.expected, plan.answered)} in</p>`;
  if (best.length === 0) return `${said}<p>Nobody has a free day yet.</p>`;
  return `${said}<h2>Best so far</h2><ol>${best.map((day) => `<li><b>${longDay(day)}</b> ${plan.free[day]} of ${plan.answered} free</li>`).join("")}</ol>`;
}

function answerForm(code: string, plan: Plan): string {
  const mine = new Set(plan.mine?.days ?? []);
  return `<form method="post" action="/plan/${code}/">
<fieldset><legend>Tap every day you are free</legend>
${weeks(plan, (day) => `<label class="pday"><input type="checkbox" name="day" value="${day}" aria-label="${longDay(day)}"${mine.has(day) ? " checked" : ""}><span>${face(plan, day)}</span></label>`)}
</fieldset>
<label class="pfield">Your name<input name="name" required maxlength="30" autocomplete="given-name" value="${escapeHtml(plan.mine?.name ?? "")}"></label>
<button class="pgo" name="do" value="answer">${plan.mine === null ? "Add me in" : "Save my days"}</button>
<p class="pnote">The group sees how many people are free each day, never who. Whoever made this sees that you answered. In a small group, people can still guess.</p>
</form>`;
}

function ownerTools(code: string, plan: Plan): string {
  const best = bestDays(plan);
  const rest = plan.days.filter((day) => !best.includes(day));
  const names = plan.names ?? [];
  return `<section class="powner"><h2>You made this</h2>
<p>${names.length === 0 ? "Nobody has answered yet." : `Answered: ${names.map(escapeHtml).join(", ")}.`}</p>
${plan.final !== null
    ? `<form method="post" action="/plan/${code}/"><button name="do" value="settle">Change the day</button></form>`
    : `<form method="post" action="/plan/${code}/"><label class="pfield">Pick the day<select name="day">${[...best, ...rest].map((day) => `<option value="${day}">${longDay(day)}, ${plan.free[day] ?? 0} free</option>`).join("")}</select></label><button class="pgo" name="do" value="settle">That is the day</button></form>`}
</section>`;
}

const SORRY: Record<string, string> = {
  bad: "Something in that did not look right. Check it and try again.",
  link: "A name for the plan cannot have a web address in it.",
  busy: "Too many at once. Give it a minute and try again.",
  full: "This plan already has 60 people, which is as many as it holds.",
  settled: "The day has already been picked.",
  failed: "That did not save. Try again in a moment.",
};

function sorry(word: string | null): string {
  const said = word === null ? undefined : SORRY[word];
  return said === undefined ? "" : `<p class="psorry" role="alert">${said}</p>`;
}

function page(title: string, description: string, path: string, body: string): string {
  return `${head(title, description, `${SITE}${path}`, `${SITE}/og-home.png`, true, "", `<style>${STYLE}</style>`)}
<div class="day plan">
${siteBar()}
${body}
</div>
${FOOT_ADD}`;
}

export function renderPlanForm(word: string | null = null, title = ""): string {
  return page("Find a day for a birthday", "Send one link. Everybody taps the days they are free, and the best day shades in.", "/plan/", `
<h1>Whose birthday?</h1>
<p class="lede">Send one link to the group. Everybody taps the days they are free, and the best day shades in.</p>
${sorry(word)}
<form method="post" action="/plan/">
<label class="pfield">What is it?<input name="title" required maxlength="60" placeholder="Annie's birthday" value="${escapeHtml(title)}"></label>
<label class="pfield">When is the birthday?<input type="date" name="around" required></label>
<label class="pfield">About how many people?<input type="number" name="expected" required min="2" max="60" value="6" inputmode="numeric"></label>
<button class="pgo">Make the calendar</button>
<p class="pnote">No account. This browser is the only one that can pick the day, and clearing its cookies gives that up. The plan stops working 30 days after the birthday.</p>
</form>`);
}

export function renderPlan(code: string, plan: Plan, word: string | null = null): string {
  const path = `/plan/${code}/`;
  const name = escapeHtml(plan.title);
  const calendar = plan.final === null ? "" : `<p class="padd"><a class="pgo" href="${path}day.ics">Add to calendar</a> <a href="${escapeHtml(googleLink(plan, plan.final))}" rel="noreferrer">Google Calendar</a></p>`;
  const share = plan.final === null ? `${plan.title}: which days are you free?` : `${plan.title} is ${longDay(plan.final)}`;
  const removes = plan.owner
    ? "Delete this plan and everybody's answers"
    : plan.mine !== null ? "Delete my answer" : null;
  const body = plan.final !== null
    ? `<p class="kicker">${name}</p><h1>It is ${longDay(plan.final)}</h1>${calendar}`
    : plan.mine === null
      ? `<h1>${name}</h1><p class="lede">${plan.answered === 0 ? "You are first." : `${plan.answered} of about ${Math.max(plan.expected, plan.answered)} in.`} The calendar shades in as people answer.</p>${sorry(word)}${answerForm(code, plan)}`
      : `<h1>${name}</h1>${sorry(word)}${groupCalendar(plan)}
<details><summary>Change my days</summary>${answerForm(code, plan)}</details>
<script>${PLAN_SCRIPT}</script>`;
  return page(share, plan.final === null ? `${plan.answered} in so far. Tap the days you are free.` : "The day is picked. Add it to your calendar.", path, `
${body}
${shareBlock({ url: `${SITE}${path}`, title: share, lead: "Send it to the group:" })}
${plan.owner ? ownerTools(code, plan) : ""}
${removes === null ? "" : `<details class="premove"><summary>Delete</summary><form method="post" action="${path}"><button name="do" value="remove">${removes}</button></form></details>`}`);
}

export function renderNoPlan(failed: boolean): string {
  return page(failed ? "Try again in a moment" : "No plan here", "Find a day for a birthday.", "/plan/", failed
    ? `<h1>Try again in a moment</h1><p class="lede">The calendar could not be read just now. Nothing is lost.</p>`
    : `<h1>No plan here</h1><p class="lede">It was deleted, it is more than 30 days past, or the link is missing a piece. <a href="/plan/">Make a new one</a>.</p>`);
}

/** "20270109", and the day after, because an all day event ends where the next day starts. */
function allDay(day: string): { from: string; to: string } {
  const plain = (at: Date) => at.toISOString().slice(0, 10).replace(/-/g, "");
  const at = new Date(`${day}T00:00:00Z`);
  return { from: plain(at), to: plain(new Date(at.getTime() + DAY_MS)) };
}

function googleLink(plan: Plan, day: string): string {
  const { from, to } = allDay(day);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: plan.title, dates: `${from}/${to}` })}`;
}

export function calendarFile(code: string, plan: Plan, day: string, now: Date = new Date()): string {
  const { from, to } = allDay(day);
  const title = plan.title.replace(/[\\;,]/g, (c) => `\\${c}`);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Birthed//Plan//EN", "BEGIN:VEVENT",
    `UID:${code}@birthed.app`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    `DTSTART;VALUE=DATE:${from}`, `DTEND;VALUE=DATE:${to}`, `SUMMARY:${title}`,
    "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}

/**
 * Reads this same page every five seconds while it is on screen and copies
 * the new depths across, so the days deepen where they are. It stops after
 * ten minutes: a tab left open all night should not read the database all night.
 */
export const PLAN_SCRIPT = `(function () {
  var left = 120;
  var chosen = false;
  document.addEventListener("change", function (e) { if (e.target.closest(".powner")) chosen = true; });
  var timer = setInterval(function () {
    if (document.hidden) return;
    if (left-- < 1) { clearInterval(timer); return; }
    fetch(location.pathname, { credentials: "same-origin" }).then(function (r) { return r.ok ? r.text() : null; }).then(function (html) {
      if (!html) return;
      var fresh = new DOMParser().parseFromString(html, "text/html");
      if (!fresh.getElementById("pgroup")) { location.reload(); return; }
      document.querySelectorAll("#pgroup [data-day]").forEach(function (cell) {
        var next = fresh.querySelector('#pgroup [data-day="' + cell.getAttribute("data-day") + '"]');
        if (!next) return;
        cell.className = next.className;
        cell.style.cssText = next.style.cssText;
        cell.setAttribute("aria-label", next.getAttribute("aria-label"));
        cell.innerHTML = next.innerHTML;
      });
      document.getElementById("pbest").innerHTML = fresh.getElementById("pbest").innerHTML;
      // The maker's picker opens on the best day, so it has to keep up, but
      // never under a finger or over a day already chosen.
      var tools = document.querySelector(".powner");
      var next = fresh.querySelector(".powner");
      if (tools && next && !chosen && !tools.contains(document.activeElement)) tools.innerHTML = next.innerHTML;
    }).catch(function () {});
  }, 5000);
})();`;

/** The value for script-src: this script and no other. */
export const PLAN_SCRIPT_SOURCE = `'sha256-${createHash("sha256").update(PLAN_SCRIPT).digest("base64")}'`;

const STYLE = `
.plan { max-width: 560px; margin: 0 auto; }
.plan h2 { font-family: var(--serif); font-size: 20px; margin: 22px 0 6px; }
.plan fieldset { border: 0; padding: 0; margin: 18px 0; min-width: 0; }
.plan legend { font-weight: 700; margin-bottom: 10px; }
.pgrid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin: 14px 0; }
.pgrid i { font-style: normal; font-size: 12px; text-align: center; color: var(--dim); }
.pday { position: relative; display: block; min-height: 64px; border-radius: 12px; text-align: center; }
div.pday, .pday span { border: 1px solid var(--line-strong); background: var(--cell); color: var(--cream); transition: background-color .7s ease, color .7s ease; }
div.pday { padding: 7px 0; background: color-mix(in srgb, var(--honey) var(--n), var(--cell)); }
div.pday.lit { color: var(--on-honey); }
.pday span { display: block; box-sizing: border-box; height: 100%; min-height: 64px; padding: 9px 0; border-radius: 12px; }
.pday small { display: block; font-size: 11px; }
.pday b { display: block; font-family: var(--serif); font-size: 20px; line-height: 1.2; }
.pday em { display: block; min-height: 14px; font-style: normal; font-size: 12px; line-height: 14px; }
.pday input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.pday input:checked + span { background: var(--honey); border-color: var(--honey-lite); color: var(--on-honey); }
.pday input:focus-visible + span { outline: 3px solid var(--cream); outline-offset: 2px; }
.pfield { display: block; margin: 14px 0; font-weight: 700; }
.pfield input, .pfield select { display: block; box-sizing: border-box; width: 100%; min-height: 48px; margin-top: 6px; padding: 10px 12px; font: inherit; font-size: 16px; font-weight: 400; color: var(--cream); background: var(--cell); border: 1px solid var(--line-strong); border-radius: 12px; }
.plan form button, .plan a.pgo { font: inherit; font-weight: 700; min-height: 44px; padding: 10px 18px; border-radius: 999px; border: 1px solid var(--line-strong); background: var(--cell); color: var(--cream); cursor: pointer; }
.plan form button.pgo, .plan a.pgo { background: var(--honey); border-color: var(--honey); color: var(--on-honey); text-decoration: none; display: inline-block; }
.plan form button.pgo { width: 100%; }
.pnote { font-size: 14px; color: var(--dim); }
.psorry { padding: 12px 16px; border: 1px solid var(--ember); border-radius: 12px; }
.pcount { font-weight: 700; color: var(--honey-lite); }
.plan ol { list-style: none; padding: 0; }
.plan li { margin: 6px 0; }
.plan summary { cursor: pointer; padding: 12px 0; }
.powner { margin-top: 26px; padding-top: 4px; border-top: 1px solid var(--line); }
@media (prefers-reduced-motion: reduce) { div.pday, .pday span { transition: none; } }
`;
