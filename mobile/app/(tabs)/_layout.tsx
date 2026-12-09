import { Redirect } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { ActivityIndicator, Platform, View } from "react-native";
import { useAuth } from "../../lib/auth";
import { theme } from "../../lib/theme";

/**
 * The tab bar is the platform's own (Liquid Glass redesign, Dec 2026).
 *
 * On iOS 26 NativeTabs is the system's floating Liquid Glass bar, which also
 * shrinks out of the way while a list scrolls down; on older iOS it falls back
 * to a dark material blur. On Android it is the Material 3 navigation bar.
 * Icons are SF Symbols on iOS and Material Symbols on Android, with a filled
 * variant for the selected tab.
 *
 * Secondary screens stay routable but off the bar (`hidden`), reached from
 * More as before.
 */
export default function TabsLayout() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View
        style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.bg }}
      >
        <ActivityIndicator color={theme.accent.indigo} />
      </View>
    );
  }
  if (!user) return <Redirect href="/login" />;

  return (
    <NativeTabs
      tintColor={theme.accent.violet}
      iconColor={{ default: theme.ink.muted, selected: theme.accent.violet }}
      minimizeBehavior="onScrollDown"
      blurEffect="systemChromeMaterialDark"
      backgroundColor={Platform.OS === "android" ? "#0a0b16" : undefined}
      indicatorColor={Platform.OS === "android" ? "rgba(139,124,255,0.22)" : undefined}
      labelStyle={{ fontSize: 11, fontWeight: "600" }}
    >
      <NativeTabs.Trigger name="dashboard">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "square.grid.2x2", selected: "square.grid.2x2.fill" }}
          md="dashboard"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="expenses">
        <NativeTabs.Trigger.Label>Expenses</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "list.bullet.rectangle", selected: "list.bullet.rectangle.fill" }}
          md="receipt_long"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="budgets">
        <NativeTabs.Trigger.Label>Budgets</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "chart.pie", selected: "chart.pie.fill" }}
          md="donut_large"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="groups">
        <NativeTabs.Trigger.Label>Groups</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "person.3", selected: "person.3.fill" }}
          md="group"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "ellipsis.circle", selected: "ellipsis.circle.fill" }}
          md="more_horiz"
        />
      </NativeTabs.Trigger>

      {/* Secondary screens — reachable from More, hidden from the tab bar */}
      <NativeTabs.Trigger name="accounts" hidden />
      <NativeTabs.Trigger name="goals" hidden />
      <NativeTabs.Trigger name="recurring" hidden />
      <NativeTabs.Trigger name="coach" hidden />
      <NativeTabs.Trigger name="reports" hidden />
      <NativeTabs.Trigger name="settings" hidden />
      <NativeTabs.Trigger name="warranty" hidden />
      <NativeTabs.Trigger name="notes" hidden />
    </NativeTabs>
  );
}
