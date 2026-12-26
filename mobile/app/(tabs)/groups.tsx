import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/auth";
import type { Group, KnownPerson } from "../../lib/types";
import { AppBackground, GradientButton, Input } from "../../components/ui";
import { getBaseCurrency } from "../../lib/prefs";
import { theme } from "../../lib/theme";
import { Users } from "../../lib/icons";
import { Glass, GlassButton } from "../../components/glass";
import { Avatar } from "../../components/Avatar";
import { EmptyState } from "../../components/EmptyState";
import { GroupCard, GroupCardSkeleton } from "../../components/group/GroupCard";

type Invite = {
  _id: string;
  groupName: string;
  invitedBy: { id: string; name: string };
  /** Set when accepting takes over a guest's place and expenses. */
  guestName?: string | null;
};

export default function GroupsTab() {
  const { authFetch } = useAuth();
  const router = useRouter();

  const [groups, setGroups] = useState<Group[]>([]);
  // Net position per group, so a card answers "am I owed here?" without
  // opening it.
  const [netByGroup, setNetByGroup] = useState<Record<string, number>>({});
  const [base, setBase] = useState("INR");
  const [invites, setInvites] = useState<Invite[]>([]);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [emails, setEmails] = useState("");
  // People you already share a group with, so a new group of the usual
  // flatmates is a few taps rather than a few addresses typed from memory.
  const [people, setPeople] = useState<KnownPerson[]>([]);
  const [error, setError] = useState<string | null>(null);

  const fetchGroups = useCallback(async () => {
    try {
      const [res, iRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/groups"),
        authFetch("/api/projects/expense-tracker/invites"),
      ]);
      const data = await res.json().catch(() => ({}));
      const iData = await iRes.json().catch(() => ({}));
      setGroups(data.groups ?? []);
      setInvites(iData.invites ?? []);

      const [bRes, baseCur] = await Promise.all([
        authFetch("/api/projects/expense-tracker/reports/my-balances"),
        getBaseCurrency(authFetch),
      ]);
      setBase(baseCur);
      const pRes = await authFetch("/api/projects/expense-tracker/people");
      if (pRes.ok) {
        const pData = await pRes.json().catch(() => ({}));
        setPeople(pData.people ?? []);
      }
      if (bRes.ok) {
        const b = await bRes.json().catch(() => null);
        if (b && Array.isArray(b.byGroup)) {
          setNetByGroup(
            Object.fromEntries(
              (b.byGroup as { groupId: string; net: number }[]).map((g) => [
                g.groupId,
                g.net,
              ])
            )
          );
        }
      }
    } catch {
      // keep last good state
    }
  }, [authFetch]);

  async function respondInvite(id: string, accept: boolean) {
    if (respondingId) return;
    setRespondingId(id);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/invites/${id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accept }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert("Error", data.error ?? "Couldn't respond to the invite");
      }
      await fetchGroups();
    } catch {
      showAlert("Error", "Network error — try again.");
    } finally {
      setRespondingId(null);
    }
  }

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchGroups().finally(() => setLoading(false));
    }, [fetchGroups])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchGroups();
    setRefreshing(false);
  }, [fetchGroups]);

  /** Append to the comma-separated field the form already uses. */
  function addPerson(email: string) {
    setEmails((prev) => {
      const parts = prev.split(/[,\s]+/).map((e) => e.trim()).filter(Boolean);
      if (parts.includes(email)) return prev;
      return [...parts, email].join(", ");
    });
  }

  async function handleCreate() {
    if (creating) return;
    setError(null);
    const memberEmails = emails
      .split(/[,\s]+/)
      .map((e) => e.trim())
      .filter(Boolean);
    // Invitees are optional: a group can start with just you, and people
    // without an account are added as guests afterwards.
    if (!name.trim()) return setError("Enter a group name");

    setCreating(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: "", memberEmails }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create group");
      setName("");
      setEmails("");
      setShowForm(false);
      fetchGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create group");
    } finally {
      setCreating(false);
    }
  }

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 pb-2 pt-2">
        <Text accessibilityRole="header" className="text-xl font-bold text-zinc-50">
          Groups
        </Text>
        <GlassButton
          prominent={!showForm}
          label={showForm ? "Close" : "+ New group"}
          accessibilityLabel={showForm ? "Close the new group form" : "New group"}
          onPress={() => setShowForm((s) => !s)}
        />
      </View>

      <FlatList
        data={groups}
        keyExtractor={(g) => g._id}
        contentContainerStyle={{ padding: 16, paddingTop: 8, paddingBottom: 132, gap: 10 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#6366f1"
          />
        }
        ListHeaderComponent={
          <>
          {invites.length > 0 && (
            <View className="mb-3 gap-2">
              {invites.map((inv) => (
                <Glass
                  key={inv._id}
                  radius={theme.radius.lg}
                  tint="rgba(99,102,241,0.14)"
                  style={{ padding: 16 }}
                >
                  <View className="flex-row items-center gap-3">
                    <Avatar
                      name={inv.invitedBy.name}
                      seed={inv.invitedBy.id}
                      size="lg"
                      decorative
                    />
                    <View className="flex-1">
                      <Text className="text-sm text-zinc-200">
                        <Text className="font-semibold text-zinc-50">{inv.invitedBy.name}</Text>
                        {" invited you to join "}
                        <Text className="font-semibold text-brand-300">
                          {inv.groupName}
                        </Text>
                      </Text>
                      {!!inv.guestName && (
                        <Text className="mt-1 text-xs text-zinc-400">
                          as {inv.guestName} — you'll take over the expenses recorded for them
                        </Text>
                      )}
                    </View>
                  </View>
                  <View className="mt-3 flex-row gap-2">
                    <Pressable
                      onPress={() => respondInvite(inv._id, true)}
                      disabled={respondingId !== null}
                      accessibilityRole="button"
                      accessibilityLabel={`Accept invite to ${inv.groupName}`}
                      className={`flex-1 items-center justify-center rounded-full bg-brand-600 ${
                        respondingId !== null ? "opacity-50" : ""
                      }`}
                      style={{ minHeight: 44 }}
                    >
                      <Text className="text-sm font-semibold text-white">
                        {respondingId === inv._id ? "…" : "Accept"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => respondInvite(inv._id, false)}
                      disabled={respondingId !== null}
                      accessibilityRole="button"
                      accessibilityLabel={`Decline invite to ${inv.groupName}`}
                      className={`flex-1 items-center justify-center rounded-full border border-white/15 ${
                        respondingId !== null ? "opacity-50" : ""
                      }`}
                      style={{ minHeight: 44 }}
                    >
                      <Text className="text-sm font-medium text-zinc-300">
                        Decline
                      </Text>
                    </Pressable>
                  </View>
                </Glass>
              ))}
            </View>
          )}
          {showForm ? (
            <Glass className="mb-3 gap-3 p-4">
              <Input
                value={name}
                onChangeText={setName}
                placeholder="Group name (e.g. Room B4)"
                placeholderTextColor="#71717a"
                className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
              />
              <Input
                value={emails}
                onChangeText={setEmails}
                placeholder="Invite by email (optional, comma separated)"
                placeholderTextColor="#71717a"
                autoCapitalize="none"
                keyboardType="email-address"
                className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
              />
              {people.length > 0 && (
                <View className="gap-2">
                  <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
                    People you split with
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {people
                      .filter((p) => !emails.includes(p.email))
                      .slice(0, 8)
                      .map((p) => (
                        <Pressable
                          key={p.userId}
                          onPress={() => addPerson(p.email)}
                          accessibilityRole="button"
                          accessibilityLabel={`Add ${p.name}`}
                          className="flex-row items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] py-1.5 pl-1.5 pr-3"
                        >
                          <Avatar name={p.name} seed={p.userId} size="sm" decorative />
                          <View>
                            <Text className="text-[13px] text-zinc-100">
                              {p.name}
                            </Text>
                            <Text className="text-[11px] text-zinc-400">
                              {p.sharedGroups} shared{" "}
                              {p.sharedGroups === 1 ? "group" : "groups"}
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                  </View>
                </View>
              )}
              <Text className="text-[13px] text-zinc-400">
                Members must already have an account.
              </Text>
              {error && (
                <Text className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                  {error}
                </Text>
              )}
              <GradientButton
                label="Create group"
                onPress={handleCreate}
                loading={creating}
              />
            </Glass>
          ) : null}
          </>
        }
        renderItem={({ item, index }) => (
          <Animated.View entering={FadeInDown.duration(300).delay(Math.min(index, 8) * 50)}>
            <GroupCard
              group={item}
              net={netByGroup[item._id]}
              currency={base}
              onPress={() =>
                router.push({ pathname: "/group/[id]", params: { id: item._id } })
              }
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          loading ? (
            <GroupCardSkeleton />
          ) : (
            <EmptyState
              icon={Users}
              title="No groups yet"
              text="Split bills with friends and flatmates and see who owes whom."
              action={
                showForm
                  ? undefined
                  : { label: "Create your first group", onPress: () => setShowForm(true) }
              }
            />
          )
        }
      />
    </SafeAreaView>
  );
}
