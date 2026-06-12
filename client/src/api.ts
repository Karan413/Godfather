export interface Project {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  locality: string | null;
  reraNumber: string | null;
  status: string;
}

export interface Lead {
  id: string;
  projectId: string;
  phone: string;
  name: string | null;
  email: string | null;
  source: string;
  status: string;
  score: number | null;
  optedOut: boolean;
  nextFollowupAt: string | null;
  createdAt: string;
}

export interface Message {
  id: string;
  direction: "in" | "out";
  sender: string;
  body: string | null;
  templateName: string | null;
  waStatus: string | null;
  createdAt: string;
}

export interface Activity {
  id: string;
  type: string;
  body: string | null;
  outcome: string | null;
  createdAt: string;
}

export interface LeadDetail {
  lead: Lead;
  messages: Message[];
  activities: Activity[];
}

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new ApiError(res.status, body || res.statusText);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (password: string) =>
    request<{ ok: boolean }>("/api/login", { method: "POST", body: JSON.stringify({ password }) }),
  projects: () => request<Project[]>("/api/projects"),
  createProject: (data: { name: string; slug: string; city?: string; reraNumber?: string }) =>
    request<Project>("/api/projects", { method: "POST", body: JSON.stringify(data) }),
  leads: (filters?: { projectId?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set("projectId", filters.projectId);
    if (filters?.status) params.set("status", filters.status);
    return request<Lead[]>(`/api/leads?${params}`);
  },
  leadDetail: (id: string) => request<LeadDetail>(`/api/leads/${id}`),
  quickAdd: (data: { projectId: string; phone: string; name?: string }) =>
    request<{ leadId: string; created: boolean }>("/api/leads", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  importCsv: async (projectId: string, file: File) => {
    const res = await fetch(`/api/leads/import-csv?projectId=${projectId}`, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: await file.text(),
    });
    if (!res.ok) throw new ApiError(res.status, await res.text());
    return res.json() as Promise<{ created: number; duplicates: number; failed: unknown[] }>;
  },
  setStatus: (id: string, status: string, lostReason?: string) =>
    request<{ ok: boolean }>(`/api/leads/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, lostReason }),
    }),
  addNote: (id: string, type: "note" | "call", body: string, outcome?: string) =>
    request<Activity>(`/api/leads/${id}/activities`, {
      method: "POST",
      body: JSON.stringify({ type, body, outcome }),
    }),
};
