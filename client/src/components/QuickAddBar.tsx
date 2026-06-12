import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Project } from "../api";

export function QuickAddBar({ projects }: { projects: Project[] }) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [feedback, setFeedback] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [showNewProject, setShowNewProject] = useState(false);

  const addLead = useMutation({
    mutationFn: () => api.quickAdd({ projectId, phone, name: name || undefined }),
    onSuccess: (r) => {
      setFeedback(r.created ? "Lead added — auto-response queued" : "Duplicate: merged into existing lead");
      setPhone("");
      setName("");
      queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e) => setFeedback(`Failed: ${e.message}`),
  });

  const importCsv = useMutation({
    mutationFn: (file: File) => api.importCsv(projectId, file),
    onSuccess: (r) => {
      setFeedback(`CSV: ${r.created} created, ${r.duplicates} duplicates, ${r.failed.length} failed`);
      queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e) => setFeedback(`CSV failed: ${e.message}`),
  });

  return (
    <div className="bg-white border rounded-lg p-3 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <select
          className="border rounded px-2 py-1.5 text-sm"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">Select project…</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          className="border rounded px-2 py-1.5 text-sm w-44"
          placeholder="Phone (10-digit ok)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <input
          className="border rounded px-2 py-1.5 text-sm w-40"
          placeholder="Name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="bg-gray-900 text-white rounded px-3 py-1.5 text-sm font-medium disabled:opacity-40"
          disabled={!projectId || phone.length < 8 || addLead.isPending}
          onClick={() => addLead.mutate()}
        >
          Add lead
        </button>
        <button
          className="border rounded px-3 py-1.5 text-sm disabled:opacity-40"
          disabled={!projectId}
          onClick={() => fileInput.current?.click()}
        >
          Import CSV
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importCsv.mutate(f);
            e.target.value = "";
          }}
        />
        <button
          className="text-sm text-gray-500 hover:text-gray-900 ml-auto"
          onClick={() => setShowNewProject((v) => !v)}
        >
          + New project
        </button>
      </div>
      {feedback && <p className="text-xs text-gray-500">{feedback}</p>}
      {showNewProject && <NewProjectForm onDone={() => setShowNewProject(false)} />}
    </div>
  );
}

function NewProjectForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [rera, setRera] = useState("");
  const [error, setError] = useState("");

  const create = useMutation({
    mutationFn: () =>
      api.createProject({
        name,
        slug: name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, ""),
        city: city || undefined,
        reraNumber: rera || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      onDone();
    },
    onError: (e) => setError(e.message),
  });

  return (
    <div className="flex flex-wrap gap-2 items-center border-t pt-2">
      <input
        className="border rounded px-2 py-1.5 text-sm w-56"
        placeholder="Project name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        className="border rounded px-2 py-1.5 text-sm w-36"
        placeholder="City"
        value={city}
        onChange={(e) => setCity(e.target.value)}
      />
      <input
        className="border rounded px-2 py-1.5 text-sm w-56"
        placeholder="RERA number (required to advertise)"
        value={rera}
        onChange={(e) => setRera(e.target.value)}
      />
      <button
        className="bg-gray-900 text-white rounded px-3 py-1.5 text-sm disabled:opacity-40"
        disabled={!name || create.isPending}
        onClick={() => create.mutate()}
      >
        Create
      </button>
      {error && <p className="text-xs text-red-600 w-full">{error}</p>}
    </div>
  );
}
