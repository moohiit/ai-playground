"use client";

import { useEffect, useMemo, useState } from "react";
import { Bird } from "lucide-react";
import { relativeTime } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";
import { Avatar, DayHeader, EmptyState, SkeletonList, activityIcon, groupByDay } from "../../ui";
import { isGuestId, type ActivityRow } from "./types";

/**
 * Who did what in this group, newest first — the answer to "who changed
 * this?" after the notification is gone. Each row shows the actor's avatar
 * with a badge for the kind of event, under a sticky header per day.
 */
export function GroupActivityView({
  groupId,
  userId,
  refreshKey = 0,
}: {
  groupId: string;
  userId?: string;
  /** Bumped when an expense is saved elsewhere, to load the new entry. */
  refreshKey?: number;
}) {
  const { authFetch } = useAuth();
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    authFetch(`/api/projects/expense-tracker/groups/${groupId}/activity`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) setError(d.error ?? "Couldn't load activity");
        else {
          setError(null);
          setRows(d.activity ?? []);
        }
      })
      .catch(() => {
        if (live) setError("Network error");
      });
    return () => {
      live = false;
    };
  }, [groupId, authFetch, refreshKey]);

  const days = useMemo(() => (rows ? groupByDay(rows, (r) => r.at) : []), [rows]);

  if (error && !rows) return <p className="text-sm text-[#ff6b8a]">{error}</p>;
  if (!rows) return <SkeletonList rows={6} label="Loading activity" />;
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<Bird />}
        title="Nothing yet"
        text="Adds, edits, payments and member changes show up here."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {days.map((day) => (
        <section key={day.key || "none"} aria-label={day.label} className="flex flex-col gap-2">
          <DayHeader label={day.label} />
          <ol className="flex flex-col gap-1.5">
            {day.items.map((r) => {
              const actor = r.actorId === userId ? "You" : r.actorName;
              return (
                <li
                  key={r._id}
                  className="flex items-start gap-3 rounded-2xl bg-white/[0.035] px-3 py-2.5 text-sm"
                >
                  <span className="relative mt-0.5 shrink-0">
                    <Avatar
                      name={r.actorName}
                      id={r.actorId}
                      guest={isGuestId(r.actorId)}
                      size="md"
                      decorative
                    />
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-[#191a2e] text-[11px] leading-none ring-2 ring-[#0b0c18]"
                    >
                      {(() => {
                        const Icon = activityIcon(r.kind);
                        return <Icon className="h-3 w-3" strokeWidth={2.4} />;
                      })()}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 pt-1.5 leading-snug text-zinc-300">
                    <span className="font-semibold text-zinc-100">{actor}</span> {r.text}
                  </span>
                  <time
                    dateTime={r.at}
                    title={new Date(r.at).toLocaleString()}
                    className="shrink-0 pt-2 text-[11px] tabular-nums text-zinc-400"
                  >
                    {day.label === "Today"
                      ? relativeTime(r.at)
                      : new Date(r.at).toLocaleTimeString("en-IN", {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                  </time>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
