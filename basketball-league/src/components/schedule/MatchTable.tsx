"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { Match, Team } from "@/db/schema";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MatchRow } from "@/components/schedule/MatchRow";

export function MatchTable({
  matches,
  teams,
  canRemove = false,
  linkPrefix,
  emptyText = "No matches yet.",
}: {
  matches: Match[];
  teams: Team[];
  canRemove?: boolean;
  linkPrefix?: string;
  emptyText?: string;
}) {
  const router = useRouter();
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  // Drop selections for matches no longer on screen (page change, refresh).
  const visibleSelected = matches.filter((m) => selected.has(m.id));
  const allSelected = matches.length > 0 && visibleSelected.length === matches.length;

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(matches.map((m) => m.id)));
  }

  function exitSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  async function deleteSelected() {
    const ids = visibleSelected.map((m) => m.id);
    if (ids.length === 0) return;
    const endedCount = visibleSelected.filter((m) => m.status === "ended").length;
    const noun = `${ids.length} match${ids.length === 1 ? "" : "es"}`;
    const warning = endedCount > 0
      ? ` ${endedCount} ${endedCount === 1 ? "has" : "have"} ended — results will be removed from the standings.`
      : "";
    if (!confirm(`Delete ${noun}?${warning} This can't be undone.`)) return;

    setBusy(true);
    const res = await fetch("/api/matches", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(typeof j.error === "string" ? j.error : "Delete failed");
      return;
    }
    toast.success(`Deleted ${noun}`);
    exitSelecting();
    router.refresh();
  }

  const colSpan = selecting ? 8 : 7;

  return (
    <div className="space-y-3">
      {canRemove && matches.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {selecting ? (
            <>
              <span className="mr-auto text-sm text-muted-foreground">
                {visibleSelected.length} selected
              </span>
              <Button variant="outline" size="sm" onClick={exitSelecting} disabled={busy}>
                <X /> Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={deleteSelected}
                disabled={busy || visibleSelected.length === 0}
              >
                <Trash2 /> {busy ? "Deleting…" : `Delete selected (${visibleSelected.length})`}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setSelecting(true)}>
              <Trash2 /> Remove Items
            </Button>
          )}
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[640px]">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                {selecting && (
                  <th className="w-10 p-3">
                    <input
                      type="checkbox"
                      aria-label="Select all matches"
                      className="size-4 accent-primary cursor-pointer"
                      checked={allSelected}
                      onChange={toggleAll}
                    />
                  </th>
                )}
                <th className="p-3">Date</th>
                <th className="p-3">Time</th>
                <th className="p-3">Matchup</th>
                <th className="p-3">Venue</th>
                <th className="p-3">Status</th>
                <th className="p-3">Score</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {matches.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="p-8 text-center text-sm text-muted-foreground">
                    {emptyText}
                  </td>
                </tr>
              ) : (
                matches.map((m) => (
                  <MatchRow
                    key={m.id}
                    m={m}
                    teamById={teamById}
                    linkPrefix={linkPrefix}
                    select={selecting ? { checked: selected.has(m.id), onToggle: () => toggle(m.id) } : undefined}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
