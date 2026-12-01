// Prints your user, workspaces, projects and tasks so you know what names to use in entries.json.
import { Clockify } from "./clockify.js";

const api = Clockify.fromEnv();
const user = await api.getUser();
console.log(`User: ${user.name} <${user.email}>, time zone ${user.settings.timeZone}`);

for (const ws of await api.getWorkspaces()) {
  const marker = ws.id === user.activeWorkspace ? " (active)" : "";
  console.log(`\nWorkspace: ${ws.name}${marker}  [${ws.id}]`);
  for (const project of await api.getProjects(ws.id)) {
    const client = project.clientName ? ` / ${project.clientName}` : "";
    console.log(`  Project: ${project.name}${client}  [${project.id}]`);
    for (const task of await api.getTasks(ws.id, project.id)) {
      console.log(`    Task: ${task.name}  [${task.id}]`);
    }
  }
}
