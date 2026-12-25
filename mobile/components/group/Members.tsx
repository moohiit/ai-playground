import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Balance, Member, PairBalance } from "../../lib/types";
import { haptic } from "../../lib/haptics";
import { theme, useTheme, type Theme } from "../../lib/theme";
import { Avatar } from "../Avatar";
import { Glass } from "../glass";

function netColor(net: number, t: Theme): string {
  return net > 0.01 ? t.money.owed : net < -0.01 ? t.money.owe : t.ink.muted;
}

function Badge({ label, tone }: { label: string; tone: "guest" | "left" }) {
  return (
    <Text
      className={
        tone === "left"
          ? "rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] uppercase text-amber-300"
          : "rounded-full border border-zinc-600 bg-zinc-800/60 px-1.5 py-0.5 text-[9px] uppercase text-zinc-300"
      }
    >
      {label}
    </Text>
  );
}

/**
 * Who is in the group and where each of them stands. Read-only — adding and
 * removing people lives in the settings sheet, which "Manage" opens.
 */
export function MembersCard({
  members,
  balances,
  userId,
  money,
  onManage,
}: {
  members: Member[];
  balances: Balance[];
  userId?: string;
  money: (n: number) => string;
  onManage: () => void;
}) {
  const t = useTheme();
  return (
    <Glass className="p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-sm font-semibold text-zinc-100">
          Members <Text className="font-normal text-zinc-500">· {members.length}</Text>
        </Text>
        <Pressable
          onPress={onManage}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Manage members"
          style={{ minHeight: 32, justifyContent: "center" }}
        >
          <Text className="text-xs font-semibold text-brand-300">Manage</Text>
        </Pressable>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {members.map((m) => {
          const bal = balances.find((b) => b.memberId === m.userId);
          const net = bal?.netBalance ?? 0;
          const me = m.userId === userId;
          const standing = !bal
            ? ""
            : net > 0.01
              ? `, is owed ${money(net)}`
              : net < -0.01
                ? `, owes ${money(-net)}`
                : ", all square";
          return (
            <View
              key={m.userId}
              accessible
              accessibilityLabel={`${me ? "You" : m.name}${m.isGuest ? ", guest" : ""}${
                m.isActive ? "" : ", left the group"
              }${standing}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingLeft: 4,
                paddingRight: 12,
                paddingVertical: 4,
                borderRadius: theme.radius.pill,
                backgroundColor: t.glass.fill,
                borderWidth: StyleSheet.hairlineWidth * 2,
                borderColor: t.glass.stroke,
                opacity: m.isActive ? 1 : 0.6,
              }}
            >
              <Avatar name={m.name} seed={m.userId} size="sm" guest={m.isGuest} decorative />
              <Text className="text-sm text-zinc-100" numberOfLines={1}>
                {me ? "You" : m.name}
              </Text>
              {m.isGuest && <Badge label="guest" tone="guest" />}
              {!m.isActive && <Badge label="left" tone="left" />}
              {bal && (
                <Text
                  style={{
                    color: netColor(net, t),
                    fontSize: 12,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {net > 0 ? "+" : ""}
                  {money(net)}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </Glass>
  );
}

/**
 * "Between two members": first tap picks one end, the next the other, and
 * the card shows what those two share and what is directly between them.
 */
export function PairPicker({
  members,
  pairA,
  pairB,
  onSelect,
  pair,
  money,
  userId,
}: {
  /** Active members only. */
  members: Member[];
  pairA: string | null;
  pairB: string | null;
  onSelect: (id: string) => void;
  pair: PairBalance | null;
  money: (n: number) => string;
  userId?: string;
}) {
  const t = useTheme();
  return (
    <Glass className="gap-2 p-4">
      <Text
        accessibilityRole="header"
        className="text-[12px] uppercase tracking-wider text-zinc-400"
      >
        Between two members
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {members.map((m) => {
          const isA = pairA === m.userId;
          const isB = pairB === m.userId;
          const tone = isA ? t.accent.violet : isB ? t.money.owed : null;
          return (
            <Pressable
              key={m.userId}
              onPress={() => {
                haptic.select();
                onSelect(m.userId);
              }}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{ selected: isA || isB }}
              accessibilityLabel={m.userId === userId ? "You" : m.name}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: 40,
                paddingLeft: 4,
                paddingRight: 12,
                borderRadius: theme.radius.pill,
                borderWidth: 1,
                borderColor: tone ? `${tone}99` : t.glass.stroke,
                backgroundColor: tone ? `${tone}24` : t.glass.fill,
              }}
            >
              <Avatar
                name={m.name}
                seed={m.userId}
                size="sm"
                guest={m.isGuest}
                decorative
              />
              <Text
                style={{
                  color: tone ? t.ink.primary : t.ink.secondary,
                  fontSize: 13,
                  fontWeight: tone ? "700" : "500",
                }}
              >
                {m.userId === userId ? "You" : m.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {pair ? (
        <View className="gap-1 border-t border-white/5 pt-2">
          <Text className="text-sm text-zinc-300">
            {pair.expenseCount} {pair.expenseCount === 1 ? "expense" : "expenses"} together
            · {money(pair.total)}
          </Text>
          <Text className="text-[12px] text-zinc-400">
            {pair.memberA.name} {money(pair.shareA)} · {pair.memberB.name}{" "}
            {money(pair.shareB)}
          </Text>
          <Text
            className="mt-1 text-base font-bold"
            style={{
              color: Math.abs(pair.net) < 0.01 ? t.ink.secondary : t.money.owed,
            }}
          >
            {Math.abs(pair.net) < 0.01
              ? "They're square"
              : pair.net > 0
                ? `${pair.memberB.name} owes ${pair.memberA.name} ${money(pair.net)}`
                : `${pair.memberA.name} owes ${pair.memberB.name} ${money(-pair.net)}`}
          </Text>
          {/* The group plan nets debts through other people, so it can
              differ from what is directly between two members. */}
          <Text className="text-[11px] text-zinc-500">
            Only expenses one of them paid for the other. The Settle Up plan
            above may route this through someone else.
          </Text>
        </View>
      ) : (
        <Text className="text-[12px] text-zinc-400">
          Tap two members to see what they have between them.
        </Text>
      )}
    </Glass>
  );
}
