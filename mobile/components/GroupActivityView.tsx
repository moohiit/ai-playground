import { useCallback, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../lib/auth";
import { relativeTime } from "../lib/dates";

type ActivityRow = {
  _id: string;
  actorId: string;
  actorName: string;
  kind: string;
  text: string;
  at: string;
};

/**
 * Who did what in this group, newest first — the answer to "who changed
 * this?" after the notification is gone. Mirrors the web Activity tab.
 */
export function GroupActivityView({ groupId }: { groupId: string }) {
  const { authFetch, user } = useAuth();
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

  if (error) return <Text className="px-1 text-sm text-red-400">{error}</Text>;
  if (!rows) return <ActivityIndicator color="#818cf8" className="mt-6" />;
  if (rows.length === 0) {
    return (
      <View className="items-center rounded-2xl border border-white/10 bg-white/[0.03] py-8">
        <Text className="px-6 text-center text-sm text-zinc-500">
          Nothing yet — adds, edits, payments and member changes show up here.
        </Text>
      </View>
    );
  }
  return (
    <View className="gap-1.5">
      {rows.map((r) => (
        <View
          key={r._id}
          className="flex-row items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
        >
          <Text className="flex-1 text-[13px] text-zinc-300">
            <Text className="font-semibold text-zinc-100">
              {r.actorId === user?.userId ? "You" : r.actorName}
            </Text>{" "}
            {r.text}
          </Text>
          <Text className="text-[11px] text-zinc-500">{relativeTime(r.at)}</Text>
        </View>
      ))}
    </View>
  );
}
