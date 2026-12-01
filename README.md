# Clockify timesheet

Fills Clockify time entries from a JSON file.

## Setup

```sh
npm install
cp .env.example .env   # then put your API key in CLOCKIFY_API_KEY
```

## Usage

1. `npm run info` lists your workspaces, projects and tasks (use these names in the JSON).
2. Copy `entries.example.json` to `entries.json` and edit it.
3. `npm run fill` does a dry run and prints what would be created.
4. `npm run fill -- --send` creates the entries. Entries whose start time already exists in Clockify are skipped, so it is safe to re-run.

To see a month as a timeline, run `npm run view` and open http://localhost:5173. It lists every `entries.<name>.json` in this folder in the month selector, shows one row per day with hours across, and colours entries by description. It only reads the files, so it needs no API key. Edit a JSON file and switch back to the tab to see the change.

A different file can be passed: `npm run fill -- october.json --send`.

## entries.json

- `workspace` (optional): workspace name. Defaults to your active workspace.
- `timeZone` (optional): IANA zone such as `Europe/Warsaw`. Defaults to your Clockify profile time zone.
- `defaults`: fields applied to every entry (`project`, `task`, `description`, `tags`, `billable`, `start`, `end`, `hours`).
- `workdays` (optional): `{ from, to, skip, blocks }` creates entries for every Monday to Friday in the range, except the `skip` dates. `blocks` is a list of entries (without `date`) to create on each of those days; without it you get one default entry per day.
- `entries`: individual entries, each with a `date` plus any fields that override the defaults. Give either `end` or `hours`.

Times are local `HH:MM`.
