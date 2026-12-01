// Reads entries from a JSON file and creates them in Clockify.
// Usage: npm run fill -- [entries.json] [--send]
// Without --send it only prints what would be created (dry run).
import { readFile } from "node:fs/promises";
import { Clockify, type NewTimeEntry, type Project } from "./clockify.js";

interface EntryFields {
  project?: string;
  task?: string;
  description?: string;
  tags?: string[];
  billable?: boolean;
  start?: string; // "HH:MM" local time
  end?: string; // "HH:MM" local time
  hours?: number; // used when end is not given
}

interface Entry extends EntryFields {
  date: string; // "YYYY-MM-DD"
}

interface EntriesFile {
  workspace?: string; // workspace name; defaults to your active workspace
  timeZone?: string; // IANA name; defaults to your Clockify profile time zone
  defaults?: EntryFields;
  workdays?: { from: string; to: string; skip?: string[]; blocks?: EntryFields[] }; // entries for every Mon-Fri
  entries?: Entry[];
}

const args = process.argv.slice(2);
const send = args.includes("--send");
const file = args.find((a) => !a.startsWith("--")) ?? "entries.json";
const config = JSON.parse(await readFile(file, "utf8")) as EntriesFile;

const api = Clockify.fromEnv();
const user = await api.getUser();
const timeZone = config.timeZone ?? user.settings.timeZone;

const workspaces = await api.getWorkspaces();
const workspace = config.workspace
  ? workspaces.find((w) => w.name.toLowerCase() === config.workspace!.toLowerCase())
  : workspaces.find((w) => w.id === user.activeWorkspace);
if (!workspace) throw new Error(`Workspace not found: ${config.workspace ?? user.activeWorkspace}`);

const projects = await api.getProjects(workspace.id);
const tags = await api.getTags(workspace.id);
const taskCache = new Map<string, Promise<Map<string, string>>>();

function findProject(name: string): Project {
  const project = projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!project) {
    throw new Error(`Project "${name}" not found. Available: ${projects.map((p) => p.name).join(", ")}`);
  }
  return project;
}

async function findTaskId(projectId: string, name: string): Promise<string> {
  // Cache the request itself, so entries built in parallel share one fetch per project.
  let tasks = taskCache.get(projectId);
  if (!tasks) {
    tasks = api.getTasks(workspace!.id, projectId).then((list) => new Map(list.map((t) => [t.name.toLowerCase(), t.id])));
    taskCache.set(projectId, tasks);
  }
  const id = (await tasks).get(name.toLowerCase());
  if (!id) throw new Error(`Task "${name}" not found in project`);
  return id;
}

function findTagId(name: string): string {
  const tag = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!tag) throw new Error(`Tag "${name}" not found. Available: ${tags.map((t) => t.name).join(", ")}`);
  return tag.id;
}

// Offset (ms) of timeZone from UTC at the given instant.
function zoneOffset(utcMs: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, Number(p.value)]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - utcMs;
}

// Converts a local date and "HH:MM" in timeZone to a UTC Date.
function localToUtc(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  const guess = naive - zoneOffset(naive);
  return new Date(naive - zoneOffset(guess));
}

function workdayEntries(): Entry[] {
  if (!config.workdays) return [];
  const { from, to, skip = [], blocks = [{}] } = config.workdays;
  const result: Entry[] = [];
  for (let day = new Date(from + "T00:00:00Z"); day <= new Date(to + "T00:00:00Z"); day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !skip.includes(date)) {
      for (const block of blocks) result.push({ ...block, date });
    }
  }
  return result;
}

async function toTimeEntry(entry: Entry): Promise<NewTimeEntry> {
  const e = { ...config.defaults, ...entry };
  if (!e.start) throw new Error(`${e.date}: missing start time`);
  const start = localToUtc(e.date, e.start);
  let end: Date;
  if (entry.end || (e.end && entry.hours === undefined)) end = localToUtc(e.date, e.end!);
  else if (e.hours !== undefined) end = new Date(start.getTime() + e.hours * 3_600_000);
  else throw new Error(`${e.date}: needs either end or hours`);
  if (end <= start) throw new Error(`${e.date}: end is not after start`);

  const project = e.project ? findProject(e.project) : undefined;
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    description: e.description,
    projectId: project?.id,
    taskId: project && e.task ? await findTaskId(project.id, e.task) : undefined,
    tagIds: e.tags?.map(findTagId),
    billable: e.billable,
  };
}

const entries = [...workdayEntries(), ...(config.entries ?? [])];
const planned = (await Promise.all(entries.map(toTimeEntry))).sort((a, b) => a.start.localeCompare(b.start));
if (planned.length === 0) throw new Error("No entries to send");

// Skip entries that already exist with the same start time, so re-running is safe.
const existing = await api.getTimeEntries(workspace.id, user.id, planned[0].start, planned[planned.length - 1].end);
const existingStarts = new Set(existing.map((e) => new Date(e.timeInterval.start).getTime()));

const fmt = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const projectName = (id?: string) => projects.find((p) => p.id === id)?.name ?? "(no project)";

console.log(`Workspace: ${workspace.name}, time zone: ${timeZone}, ${send ? "SENDING" : "dry run (add --send to create)"}\n`);
let totalHours = 0;
let created = 0;
for (const entry of planned) {
  const hours = (new Date(entry.end).getTime() - new Date(entry.start).getTime()) / 3_600_000;
  const line = `${fmt.format(new Date(entry.start))} - ${fmt.format(new Date(entry.end)).slice(-5)}  ${hours.toFixed(2)}h  ${projectName(entry.projectId)}  ${entry.description ?? ""}`;
  if (existingStarts.has(new Date(entry.start).getTime())) {
    console.log(`skip (exists)  ${line}`);
    continue;
  }
  totalHours += hours;
  if (send) {
    await api.createTimeEntry(workspace.id, entry);
    created++;
  }
  console.log(`${send ? "created" : "would create"}  ${line}`);
}
console.log(`\n${send ? `Created ${created} entries` : "Would create"}, ${totalHours.toFixed(2)}h total.`);
