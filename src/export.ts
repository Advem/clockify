// Prints your time entries for a date range, plus a per-day summary.
// Usage: npm run export -- 2026-09-01 2026-09-30 [--json]
import { Clockify } from "./clockify.js";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const [from, to] = args.filter((a) => !a.startsWith("--"));
if (!from || !to) throw new Error("Usage: npm run export -- YYYY-MM-DD YYYY-MM-DD [--json]");

const api = Clockify.fromEnv();
const user = await api.getUser();
const timeZone = user.settings.timeZone;
const workspaceId = user.activeWorkspace;
const projects = new Map((await api.getProjects(workspaceId)).map((p) => [p.id, p.name]));

// Pad the range by a day on each side and filter by local date below, so time zones don't cut off entries.
const start = new Date(new Date(from + "T00:00:00Z").getTime() - 86_400_000).toISOString();
const end = new Date(new Date(to + "T00:00:00Z").getTime() + 2 * 86_400_000).toISOString();
const entries = await api.getTimeEntries(workspaceId, user.id, start, end);

const localDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));
const localTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const rows = entries
  .filter((e) => e.timeInterval.end)
  .map((e) => ({
    date: localDate(e.timeInterval.start),
    start: localTime(e.timeInterval.start),
    end: localTime(e.timeInterval.end!),
    hours: (new Date(e.timeInterval.end!).getTime() - new Date(e.timeInterval.start).getTime()) / 3_600_000,
    project: e.projectId ? projects.get(e.projectId) ?? e.projectId : null,
    description: e.description,
  }))
  .filter((r) => r.date >= from && r.date <= to)
  .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  console.log(`Time zone: ${timeZone}\n`);
  for (const r of rows) {
    console.log(`${r.date}  ${r.start}-${r.end}  ${r.hours.toFixed(2)}h  ${r.project ?? "(no project)"}  ${r.description}`);
  }
  const total = rows.reduce((sum, r) => sum + r.hours, 0);
  console.log(`\n${rows.length} entries, ${new Set(rows.map((r) => r.date)).size} days, ${total.toFixed(2)}h total`);
}
