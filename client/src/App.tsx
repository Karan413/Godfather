import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Lead, type Project } from "./api";
import { LeadDrawer } from "./components/LeadDrawer";
import { QuickAddBar } from "./components/QuickAddBar";

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-100 text-blue-800",
  contacted: "bg-sky-100 text-sky-800",
  qualifying: "bg-amber-100 text-amber-800",
  qualified: "bg-green-100 text-green-800",
  unqualified: "bg-gray-200 text-gray-600",
  unresponsive: "bg-gray-100 text-gray-500",
  engaged: "bg-emerald-100 text-emerald-800",
  visit_scheduled: "bg-purple-100 text-purple-800",
  visit_done: "bg-violet-100 text-violet-800",
  negotiation: "bg-orange-100 text-orange-800",
  booked: "bg-lime-100 text-lime-800",
  closed_won: "bg-green-200 text-green-900",
  nurture: "bg-teal-100 text-teal-700",
  lost: "bg-red-100 text-red-700",
};

export function App() {
  const [authed, setAuthed] = useState(true); // flips false on first 401
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [selectedLead, setSelectedLead] = useState<string | null>(null);

  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const leads = useQuery({
    queryKey: ["leads", projectFilter, statusFilter],
    queryFn: () =>
      api.leads({ projectId: projectFilter || undefined, status: statusFilter || undefined }),
  });

  if (projects.error?.message.includes("unauthorized") && authed) setAuthed(false);
  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;

  const projectById = new Map((projects.data ?? []).map((p) => [p.id, p]));

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-gray-900 text-white px-6 py-3 flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-wide">
          GodFather <span className="text-gray-400 text-sm font-normal">· lead pipeline</span>
        </h1>
        <div className="text-sm text-gray-300">
          {leads.data ? `${leads.data.length} leads` : "…"}
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 space-y-4">
        <QuickAddBar projects={projects.data ?? []} />

        <div className="flex gap-2 items-center">
          <select
            className="border rounded px-2 py-1.5 text-sm bg-white"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="">All projects</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            className="border rounded px-2 py-1.5 text-sm bg-white"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.keys(STATUS_COLORS).map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>

        <LeadTable
          leads={leads.data ?? []}
          projectById={projectById}
          onSelect={setSelectedLead}
        />
      </main>

      {selectedLead && (
        <LeadDrawer leadId={selectedLead} onClose={() => setSelectedLead(null)} />
      )}
    </div>
  );
}

function LeadTable({
  leads,
  projectById,
  onSelect,
}: {
  leads: Lead[];
  projectById: Map<string, Project>;
  onSelect: (id: string) => void;
}) {
  if (leads.length === 0) {
    return (
      <div className="bg-white border rounded-lg p-10 text-center text-gray-400 text-sm">
        No leads yet. Add one above, import a CSV, or wait for the webhooks to deliver.
      </div>
    );
  }
  return (
    <div className="bg-white border rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-gray-500 border-b bg-gray-50">
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Phone</th>
            <th className="px-3 py-2 font-medium">Project</th>
            <th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Score</th>
            <th className="px-3 py-2 font-medium">Created</th>
            <th className="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr
              key={lead.id}
              className="border-b last:border-0 hover:bg-gray-50 cursor-pointer"
              onClick={() => onSelect(lead.id)}
            >
              <td className="px-3 py-2 font-medium text-gray-900">{lead.name ?? "—"}</td>
              <td className="px-3 py-2 tabular-nums">{lead.phone}</td>
              <td className="px-3 py-2">{projectById.get(lead.projectId)?.name ?? "?"}</td>
              <td className="px-3 py-2 text-gray-500">{lead.source}</td>
              <td className="px-3 py-2">
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[lead.status] ?? "bg-gray-100"}`}
                >
                  {lead.status.replace(/_/g, " ")}
                </span>
              </td>
              <td className="px-3 py-2 tabular-nums">{lead.score ?? "—"}</td>
              <td className="px-3 py-2 text-gray-500 whitespace-nowrap">
                {new Date(lead.createdAt).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </td>
              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                <a
                  className="text-green-700 hover:underline text-xs font-medium"
                  href={`https://wa.me/${lead.phone.replace("+", "")}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  WhatsApp
                </a>
                <span className="text-gray-300 mx-1">·</span>
                <a className="text-blue-700 hover:underline text-xs font-medium" href={`tel:${lead.phone}`}>
                  Call
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();

  return (
    <div className="min-h-screen grid place-items-center bg-gray-900">
      <form
        className="bg-white rounded-lg p-8 w-80 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.login(password);
            await queryClient.invalidateQueries();
            onSuccess();
          } catch {
            setError("Wrong password");
          }
        }}
      >
        <h1 className="text-xl font-semibold text-center">GodFather</h1>
        <input
          type="password"
          autoFocus
          className="border rounded w-full px-3 py-2"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <button className="w-full bg-gray-900 text-white rounded py-2 font-medium">Sign in</button>
      </form>
    </div>
  );
}
