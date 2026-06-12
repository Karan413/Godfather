import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";

// Human-settable targets per current status (mirrors the server state machine,
// which remains the enforcer — a 422 here means the UI got out of sync).
const HUMAN_ACTIONS: Record<string, string[]> = {
  qualified: ["engaged", "nurture", "lost"],
  unqualified: ["qualifying", "nurture", "lost"],
  engaged: ["visit_scheduled", "nurture", "lost"],
  visit_scheduled: ["visit_done", "visit_no_show", "lost"],
  visit_no_show: ["visit_scheduled", "lost"],
  visit_done: ["negotiation", "visit_scheduled", "nurture", "lost"],
  negotiation: ["booked", "lost"],
  booked: ["closed_won", "lost"],
  nurture: ["qualifying", "lost"],
  lost: ["qualifying"],
  new: ["lost"],
  contacted: ["nurture", "lost"],
  qualifying: ["unqualified", "nurture", "lost"],
  unresponsive: ["nurture", "lost"],
};

export function LeadDrawer({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ["lead", leadId], queryFn: () => api.leadDetail(leadId) });
  const [note, setNote] = useState("");

  const setStatus = useMutation({
    mutationFn: ({ status }: { status: string }) => {
      const lostReason = status === "lost" ? prompt("Lost reason (required):") || "" : undefined;
      if (status === "lost" && !lostReason) return Promise.reject(new Error("lost reason required"));
      return api.setStatus(leadId, status, lostReason);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead", leadId] });
      queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
  });

  const addNote = useMutation({
    mutationFn: () => api.addNote(leadId, "note", note),
    onSuccess: () => {
      setNote("");
      queryClient.invalidateQueries({ queryKey: ["lead", leadId] });
    },
  });

  const lead = detail.data?.lead;

  return (
    <div className="fixed inset-0 z-10 flex justify-end bg-black/30" onClick={onClose}>
      <div
        className="bg-white w-full max-w-lg h-full overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {!lead ? (
          <div className="p-6 text-gray-400">Loading…</div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold">{lead.name ?? lead.phone}</h2>
                <p className="text-sm text-gray-500 tabular-nums">
                  {lead.phone}
                  {lead.email ? ` · ${lead.email}` : ""} · via {lead.source}
                  {lead.optedOut && <span className="text-red-600 font-medium"> · OPTED OUT</span>}
                </p>
              </div>
              <button className="text-gray-400 hover:text-gray-900 text-xl leading-none" onClick={onClose}>
                ×
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-xs uppercase tracking-wide text-gray-400 mr-1">
                {lead.status.replace(/_/g, " ")} →
              </span>
              {(HUMAN_ACTIONS[lead.status] ?? []).map((s) => (
                <button
                  key={s}
                  className="border rounded-full px-2.5 py-1 text-xs hover:bg-gray-900 hover:text-white disabled:opacity-40"
                  disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate({ status: s })}
                >
                  {s.replace(/_/g, " ")}
                </button>
              ))}
              {setStatus.error && (
                <span className="text-xs text-red-600 w-full">{setStatus.error.message}</span>
              )}
            </div>

            <section>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">Conversation</h3>
              <div className="space-y-1.5 max-h-72 overflow-y-auto border rounded p-2 bg-gray-50">
                {detail.data!.messages.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-4">No messages yet</p>
                )}
                {detail.data!.messages.map((m) => (
                  <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`rounded-lg px-3 py-1.5 text-sm max-w-[80%] ${
                        m.direction === "out" ? "bg-green-100" : "bg-white border"
                      }`}
                    >
                      {m.body ?? <em className="text-gray-400">{m.templateName ?? "media"}</em>}
                      <div className="text-[10px] text-gray-400 mt-0.5">
                        {m.sender} · {new Date(m.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        {m.waStatus ? ` · ${m.waStatus}` : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">Add note</h3>
              <div className="flex gap-2">
                <input
                  className="border rounded px-2 py-1.5 text-sm flex-1"
                  placeholder="Call outcome, context…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && note && addNote.mutate()}
                />
                <button
                  className="bg-gray-900 text-white rounded px-3 text-sm disabled:opacity-40"
                  disabled={!note || addNote.isPending}
                  onClick={() => addNote.mutate()}
                >
                  Save
                </button>
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">Timeline</h3>
              <ul className="space-y-1.5">
                {detail.data!.activities.map((a) => (
                  <li key={a.id} className="text-sm flex gap-2">
                    <span className="text-gray-400 text-xs whitespace-nowrap tabular-nums pt-0.5">
                      {new Date(a.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span>
                      <span className="text-gray-400 text-xs uppercase mr-1">{a.type}</span>
                      {a.body}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
