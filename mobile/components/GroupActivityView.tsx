import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../lib/auth";
import { relativeTime } from "../lib/dates";
import { activityIcon } from "../lib/colors";
import { toDaySections } from "../lib/format";
import { theme, useTheme, type Theme } from "../lib/theme";
import { History } from "../lib/icons";
import { Avatar } from "./Avatar";
import { EmptyState } from "./EmptyState";
import { SkeletonList } from "./Skeleton";

import { Glass } from "./glass";
type ActivityRow = {
  _id: string;
  actorId: string;
  actorName: string;
  kind: string;
  text: string;
  at: string;
};

// A tint per event family, for the little badge on the actor's avatar.
function kindTone(kind: string, t: Theme): string {
  const tones: Record<string, string> = {
    "expense-added": t.accent.indigo,
    "expense-edited": t.accent.cyan,
    "expense-removed": t.money.owe,
    payment: t.money.owed,
    settled: t.money.owed,
    reopened: t.accent.amber,
    "member-joined": t.accent.violet,
    "member-left": t.accent.amber,
    "member-removed": t.money.owe,
    "guest-added": t.accent.violet,
  };
  return tones[kind] ?? t.ink.muted;
}

/** The actor's face with what they did pinned to its corner. */
function ActorBadge({ row }: { row: ActivityRow }) {
  const t = useTheme();
  const tone = kindTone(row.kind, t);
  const KindIcon = activityIcon(row.kind);
  return (
    <View style={{ width: 36, height: 36, marginRight: 4 }}>
      <Avatar name={row.actorName} seed={row.actorId} size="md" decorative />
      <View
        style={{
          position: "absolute",
          right: -7,
          bottom: -5,
          width: 22,
          height: 22,
          borderRadius: 11,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.bg,
          borderWidth: 1.5,
          borderColor: tone,
        }}
      >
        <KindIcon size={12} color={tone} strokeWidth={2.4} />
      </View>
    </View>
  );
}

/**
 * Who did what in this group, newest first — the answer to "who changed
 * this?" after the notification is gone. Mirrors the web Activity tab.
 */
export function GroupActivityView({ groupId }: { groupId: string }) {
  const { authFetch, user } = useAuth();
  const t = useTheme();
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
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
        .catch(() => live && setError("Network error"));
      return () => {
        live = false;
      };
    }, [groupId, authFetch])
  );

  const sections = useMemo(() => toDaySections(rows ?? [], (r) => r.at), [rows]);

  if (error) return <Text className="px-1 text-sm text-red-400">{error}</Text>;
  if (!rows) return <SkeletonList rows={6} header={false} />;
  if (rows.length === 0) {
    return (
      <Glass>
        <EmptyState
          compact
          icon={History}
          title="Nothing yet"
          text="Adds, edits, payments and member changes show up here."
        />
      </Glass>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      {sections.map((sec) => (
        <View key={sec.key || "undated"} style={{ gap: 8 }}>
          <Text
            accessibilityRole="header"
            style={{
              paddingHorizontal: 4,
              color: t.ink.secondary,
              fontSize: 13,
              fontWeight: "700",
            }}
          >
            {sec.title}
          </Text>
          <Glass radius={theme.radius.lg} style={{ paddingHorizontal: 14, paddingVertical: 2 }}>
            {sec.data.map((r, i) => {
              const who = r.actorId === user?.userId ? "You" : r.actorName;
              const when = relativeTime(r.at);
              return (
                <View
                  key={r._id}
                  accessible
                  accessibilityLabel={`${who} ${r.text}, ${when}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 12,
                    borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: t.glass.stroke,
                  }}
                >
                  <ActorBadge row={r} />
                  <Text style={{ flex: 1, color: t.ink.secondary, fontSize: 14, lineHeight: 19 }}>
                    <Text style={{ color: t.ink.primary, fontWeight: "700" }}>{who}</Text>{" "}
                    {r.text}
                  </Text>
                  <Text style={{ color: t.ink.muted, fontSize: 12 }}>{when}</Text>
                </View>
              );
            })}
          </Glass>
        </View>
      ))}
    </View>
  );
}
