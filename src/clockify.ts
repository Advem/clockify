const BASE_URL = "https://api.clockify.me/api/v1";

export interface User {
  id: string;
  name: string;
  email: string;
  activeWorkspace: string;
  defaultWorkspace: string;
  settings: { timeZone: string };
}

export interface Workspace {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  clientName?: string;
  archived: boolean;
}

export interface Task {
  id: string;
  name: string;
}

export interface Tag {
  id: string;
  name: string;
}

export interface TimeEntry {
  id: string;
  description: string;
  projectId: string | null;
  timeInterval: { start: string; end: string | null };
}

export interface NewTimeEntry {
  start: string;
  end: string;
  description?: string;
  projectId?: string;
  taskId?: string;
  tagIds?: string[];
  billable?: boolean;
}

export class Clockify {
  constructor(private apiKey: string) {}

  static fromEnv(): Clockify {
    const key = process.env.CLOCKIFY_API_KEY;
    if (!key) throw new Error("CLOCKIFY_API_KEY is missing. Put it in .env.");
    return new Clockify(key);
  }

  private async request<T>(method: string, path: string, body?: unknown, attempt = 1): Promise<T> {
    const res = await fetch(BASE_URL + path, {
      method,
      headers: { "X-Api-Key": this.apiKey, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Clockify allows ~20 requests per second; back off and retry when rate limited.
    if (res.status === 429 && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      return this.request<T>(method, path, body, attempt + 1);
    }
    if (!res.ok) {
      throw new Error(`${method} ${path} failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  getUser() {
    return this.request<User>("GET", "/user");
  }

  getWorkspaces() {
    return this.request<Workspace[]>("GET", "/workspaces");
  }

  getProjects(workspaceId: string) {
    return this.request<Project[]>("GET", `/workspaces/${workspaceId}/projects?archived=false&page-size=5000`);
  }

  getTasks(workspaceId: string, projectId: string) {
    return this.request<Task[]>("GET", `/workspaces/${workspaceId}/projects/${projectId}/tasks?page-size=5000`);
  }

  getTags(workspaceId: string) {
    return this.request<Tag[]>("GET", `/workspaces/${workspaceId}/tags?page-size=5000`);
  }

  getTimeEntries(workspaceId: string, userId: string, start: string, end: string) {
    const query = new URLSearchParams({ start, end, "page-size": "5000" });
    return this.request<TimeEntry[]>("GET", `/workspaces/${workspaceId}/user/${userId}/time-entries?${query}`);
  }

  createTimeEntry(workspaceId: string, entry: NewTimeEntry) {
    return this.request<TimeEntry>("POST", `/workspaces/${workspaceId}/time-entries`, entry);
  }
}
