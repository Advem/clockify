// Shows the entries.*.json files as a day-by-day timeline in the browser.
// Usage: npm run view  (then open http://localhost:5173)
// Needs no Clockify API key: it only reads the JSON files in this folder.
import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";

interface EntryFields {
  project?: string;
  task?: string;
  description?: string;
  start?: string;
  end?: string;
  hours?: number;
}
interface Entry extends EntryFields {
  date: string;
}
interface EntriesFile {
  defaults?: EntryFields;
  workdays?: { from: string; to: string; skip?: string[]; blocks?: EntryFields[] };
  entries?: Entry[];
}
interface ViewEntry {
  date: string;
  start: string; // minutes from midnight
  end: string;
  project: string;
  task: string;
  description: string;
}

const port = Number(process.env.PORT ?? 5173);
const fileName = /^entries\.[\w-]+\.json$/;

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// Same rules as fill.ts: defaults, then workdays (Mon-Fri minus skip), then single entries.
function expand(config: EntriesFile): ViewEntry[] {
  const raw: Entry[] = [];
  if (config.workdays) {
    const { from, to, skip = [], blocks = [{}] } = config.workdays;
    for (let day = new Date(from + "T00:00:00Z"); day <= new Date(to + "T00:00:00Z"); day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      const weekday = day.getUTCDay();
      if (weekday !== 0 && weekday !== 6 && !skip.includes(date)) for (const block of blocks) raw.push({ ...block, date });
    }
  }
  raw.push(...(config.entries ?? []));
  return raw.map((entry) => {
    const e = { ...config.defaults, ...entry };
    if (!e.start) throw new Error(`${e.date}: missing start time`);
    let end: string;
    if (entry.end || (e.end && entry.hours === undefined)) end = e.end!;
    else if (e.hours !== undefined) end = toTime(toMinutes(e.start) + Math.round(e.hours * 60));
    else throw new Error(`${e.date}: needs either end or hours`);
    return { date: e.date, start: e.start, end, project: e.project ?? "", task: e.task ?? "", description: e.description ?? "" };
  });
}

async function listFiles() {
  const names = (await readdir(".")).filter((n) => fileName.test(n) && n !== "entries.example.json");
  const files = [];
  for (const name of names) {
    try {
      const entries = expand(JSON.parse(await readFile(name, "utf8")));
      const first = entries.map((e) => e.date).sort()[0];
      files.push({ name, month: first?.slice(0, 7) ?? "" });
    } catch {
      files.push({ name, month: "" });
    }
  }
  return files.sort((a, b) => b.month.localeCompare(a.month));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
    } else if (url.pathname === "/api/files") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(await listFiles()));
    } else if (url.pathname === "/api/entries") {
      const name = url.searchParams.get("file") ?? "";
      if (!fileName.test(name)) throw new Error("Bad file name");
      const entries = expand(JSON.parse(await readFile(name, "utf8")));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(entries));
    } else {
      res.writeHead(404).end("Not found");
    }
  } catch (err) {
    res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: String(err) }));
  }
});

server.listen(port, "127.0.0.1", () => console.log(`Timesheet view: http://localhost:${port}`));

const page = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Timesheet view</title>
<style>
  :root { --bg:#fff; --fg:#1d1d1f; --muted:#6e6e73; --line:#e5e5ea; --weekend:#f5f5f7; --off:#fafafa; }
  @media (prefers-color-scheme: dark) { :root { --bg:#1c1c1e; --fg:#f2f2f7; --muted:#98989d; --line:#38383a; --weekend:#242426; --off:#202022; } }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font: 13px/1.4 -apple-system, system-ui, sans-serif; background: var(--bg); color: var(--fg); }
  header { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
  h1 { font-size: 18px; margin: 0; }
  select { font: inherit; padding: 4px 8px; }
  .summary { color: var(--muted); }
  .legend { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 12px; }
  .legend span { display: inline-flex; align-items: center; gap: 6px; }
  .legend i { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
  .grid { display: grid; grid-template-columns: 90px 1fr 60px; align-items: center; }
  .label, .total { padding: 0 8px; white-space: nowrap; height: 26px; line-height: 26px; border-bottom: 1px solid var(--line); }
  .total { text-align: right; font-variant-numeric: tabular-nums; }
  .track { position: relative; height: 26px; border-bottom: 1px solid var(--line); }
  .weekend { background: var(--weekend); }
  .empty .label, .empty .total { color: var(--muted); }
  .hour { position: absolute; top: 0; bottom: 0; border-left: 1px solid var(--line); }
  .bar { position: absolute; top: 4px; bottom: 4px; border-radius: 4px; overflow: hidden; color: #fff; font-size: 11px; padding: 0 4px; line-height: 18px; white-space: nowrap; }
  .axis { position: relative; height: 20px; }
  .axis span { position: absolute; transform: translateX(-50%); color: var(--muted); font-size: 11px; }
  .error { color: #d70015; }
  .norm b { color: var(--fg); font-weight: 600; }
  .over { color: #c93400; } .under { color: #0071e3; }
  .holiday .label { color: #d70015; }
  button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); cursor: pointer; }
  button[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
</style>
</head>
<body>
<header>
  <h1>Timesheet</h1>
  <select id="month"></select>
  <span class="summary" id="summary"></span>
  <span class="summary norm" id="norm"></span>
  <button id="fullDay" type="button" aria-pressed="false" title="Show the whole day, 00 to 24">Full day</button>
</header>
<div class="legend" id="legend"></div>
<div id="chart"></div>
<script>
// Visible hours: 07-22 by default, 00-24 with the Full day toggle (remembered in this browser).
let fullDay = localStorage.getItem("fullDay") === "1";
let FROM, TO;
const setRange = () => { FROM = fullDay ? 0 : 7 * 60; TO = fullDay ? 24 * 60 : 22 * 60; };
setRange();

// Polish public holidays (ustawa o dniach wolnych od pracy; 24 Dec is a holiday from 2025).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function polishHolidays(y) {
  const fixed = ["01-01", "01-06", "05-01", "05-03", "08-15", "11-01", "11-11", "12-25", "12-26"];
  if (y >= 2025) fixed.push("12-24");
  const set = new Set(fixed.map((md) => y + "-" + md));
  const e = easter(y);
  for (const offset of [0, 1, 49, 60]) set.add(iso(new Date(y, e.getMonth(), e.getDate() + offset))); // Easter, Easter Monday, Pentecost, Corpus Christi
  return set;
}
// Wymiar czasu pracy: 8h x (weekdays that are not holidays), minus 8h for each holiday that falls on a Saturday.
function workingNorm(y, m) {
  const holidays = polishHolidays(y);
  let days = 0, saturdayHolidays = 0;
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
    const date = new Date(y, m - 1, d), wd = date.getDay(), h = holidays.has(iso(date));
    if (wd >= 1 && wd <= 5 && !h) days++;
    if (wd === 6 && h) saturdayHolidays++;
  }
  return { days: days - saturdayHolidays, hours: (days - saturdayHolidays) * 8, saturdayHolidays, holidays };
}
const palette = ["#0071e3", "#34c759", "#ff9500", "#af52de", "#ff2d55", "#5ac8fa", "#ffcc00", "#8e8e93"];
// Fixed colours for the usual categories, so they look the same in every month.
const colors = new Map([["ROBOX Development", "#0071e3"], ["ROBOX Design", "#34c759"], ["Daily ROBOX", "#ff9500"]]);
const colorFor = (key) => { if (!colors.has(key)) colors.set(key, palette[colors.size % palette.length]); return colors.get(key); };
const minutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const pct = (m) => ((Math.min(Math.max(m, FROM), TO) - FROM) / (TO - FROM)) * 100;
const hours = (m) => String(Math.round((m / 60) * 100) / 100) + "h";
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const select = document.getElementById("month");

async function loadFiles() {
  const files = await (await fetch("/api/files")).json();
  const current = new URLSearchParams(location.search).get("file");
  select.innerHTML = "";
  for (const f of files) {
    const label = f.month ? new Date(f.month + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : f.name;
    const opt = new Option(label + "  (" + f.name + ")", f.name);
    select.add(opt);
  }
  if (current && files.some((f) => f.name === current)) select.value = current;
  await render();
}

let renderId = 0;
async function render() {
  const file = select.value;
  if (!file) return; // file list not loaded yet
  const id = ++renderId;
  history.replaceState(null, "", "?file=" + encodeURIComponent(file));
  const chart = document.getElementById("chart"), legend = document.getElementById("legend"), summary = document.getElementById("summary");
  const res = await fetch("/api/entries?file=" + encodeURIComponent(file));
  const data = await res.json();
  if (id !== renderId) return; // a newer render started meanwhile
  chart.innerHTML = legend.innerHTML = summary.textContent = "";
  if (!res.ok) { chart.append(el("p", "error", data.error)); return; }

  const byDay = new Map(), byCategory = new Map();
  for (const e of data) {
    const len = minutes(e.end) - minutes(e.start);
    (byDay.get(e.date) ?? byDay.set(e.date, []).get(e.date)).push(e);
    const key = e.description || e.task;
    byCategory.set(key, (byCategory.get(key) ?? 0) + len);
  }

  const dates = [...byDay.keys()].sort();
  const [y, m] = (dates[0] ?? "2000-01").split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const total = [...byCategory.values()].reduce((a, b) => a + b, 0);
  summary.textContent = hours(total) + " over " + byDay.size + " days, " + data.length + " entries";
  const norm = workingNorm(y, m), diff = total - norm.hours * 60;
  const normEl = document.getElementById("norm");
  normEl.innerHTML = "";
  normEl.title = "Polish working-time norm: 8h per working day, minus 8h for every holiday on a Saturday";
  normEl.append("Norm ", el("b", "", norm.hours + "h"), " (" + norm.days + " days" + (norm.saturdayHolidays ? ", incl. " + norm.saturdayHolidays + " day off for a Saturday holiday" : "") + ") · ",
    el("b", diff > 0 ? "over" : diff < 0 ? "under" : "", (diff > 0 ? "+" : diff < 0 ? "−" : "±") + hours(Math.abs(diff))));

  for (const [k, v] of [...byCategory.entries()].sort((a, b) => b[1] - a[1])) {
    const s = el("span"); const i = el("i"); i.style.background = colorFor(k);
    s.append(i, k + " · " + hours(v)); legend.append(s);
  }

  const grid = el("div", "grid");
  const axis = el("div", "axis");
  for (let h = FROM; h <= TO; h += 60) { const s = el("span", "", String(h / 60)); s.style.left = pct(h) + "%"; axis.append(s); }
  grid.append(el("div"), axis, el("div"));

  for (let d = 1; d <= daysInMonth; d++) {
    const date = y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    const day = new Date(y, m - 1, d);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const entries = (byDay.get(date) ?? []).sort((a, b) => a.start.localeCompare(b.start));
    const dayTotal = entries.reduce((a, e) => a + minutes(e.end) - minutes(e.start), 0);
    const holiday = norm.holidays.has(date);
    const rowCls = (weekend || holiday ? " weekend" : "") + (entries.length ? "" : " empty");
    const label = el("div", "label" + rowCls, day.toLocaleDateString("en-GB", { weekday: "short" }) + " " + d + (holiday ? " ·" : ""));
    if (holiday) { label.style.color = "#d70015"; label.title = "Public holiday"; }
    const track = el("div", "track" + rowCls);
    for (let h = FROM; h <= TO; h += 60) { const line = el("div", "hour"); line.style.left = pct(h) + "%"; track.append(line); }
    for (const e of entries) {
      const key = e.description || e.task;
      const bar = el("div", "bar");
      bar.style.left = pct(minutes(e.start)) + "%";
      bar.style.width = (pct(minutes(e.end)) - pct(minutes(e.start))) + "%";
      bar.style.background = colorFor(key);
      bar.title = e.start + "–" + e.end + "  " + key + (e.task ? " (" + e.task + ")" : "") + "\\n" + e.project;
      if (minutes(e.end) - minutes(e.start) >= 60) bar.textContent = e.start + "–" + e.end;
      track.append(bar);
    }
    grid.append(label, track, el("div", "total" + rowCls, dayTotal ? hours(dayTotal) : "–"));
  }
  chart.append(grid);
}

select.addEventListener("change", render);
const fullDayButton = document.getElementById("fullDay");
fullDayButton.setAttribute("aria-pressed", String(fullDay));
fullDayButton.addEventListener("click", () => {
  fullDay = !fullDay;
  localStorage.setItem("fullDay", fullDay ? "1" : "0");
  fullDayButton.setAttribute("aria-pressed", String(fullDay));
  setRange();
  render();
});
window.addEventListener("focus", render); // pick up edits to the JSON when you come back to the tab
loadFiles();
</script>
</body>
</html>`;
