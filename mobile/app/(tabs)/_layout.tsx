import { Redirect, usePathname, useRouter } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { ActivityIndicator, Platform, View } from "react-native";
import { AddFab } from "../../components/AddFab";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";

// Screens with their own bottom-anchored controls (the coach's message box,
// the settings form) where a floating "+" would sit on top of them.
const FAB_HIDDEN = new Set(["/more/coach", "/more/settings", "/more/notes"]);

/**
 * The tab bar is the platform's own (Liquid Glass redesign, Dec 2026).
 *
 * On iOS 26 NativeTabs is the system's floating Liquid Glass bar; on older
 * iOS it falls back to a material blur. On Android it is the Material 3
 * navigation bar. Icons are SF Symbols on iOS and Material Symbols on
 * Android, with a filled variant for the selected tab.
 *
 * The add button floats over the tabs as an overlay (components/AddFab.tsx).
 * The bar does not minimise on scroll: iOS reports neither the minimised
 * state nor its animation to JS, so a "+" pinned above the full bar would be
 * left hanging mid-screen once the bar shrank into its corner pill. Keeping
 * the bar full height keeps the button anchored to it on every screen.
 *
 * Secondary screens (Accounts, Goals, Notes, Settings…) live in the More
 * tab's own stack — app/(tabs)/more/_layout.tsx.
 */
export default function TabsLayout() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTheme();
  const light = t.scheme === "light";

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
        <ActivityIndicator color={t.accent.indigo} />
      </View>
    );
  }
  if (!user) return <Redirect href="/login" />;

  // Light mode's violet is darkened for contrast; indigo reads better on white frost.
  const selected = light ? t.accent.indigo : t.accent.violet;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <NativeTabs
        tintColor={selected}
        iconColor={{ default: t.ink.muted, selected }}
        minimizeBehavior="never"
        blurEffect={light ? "systemChromeMaterialLight" : "systemChromeMaterialDark"}
        backgroundColor={Platform.OS === "android" ? (light ? "#ffffff" : "#0a0b16") : undefined}
        indicatorColor={
          Platform.OS === "android"
            ? light
              ? "rgba(99,102,241,0.16)"
              : "rgba(139,124,255,0.22)"
            : undefined
        }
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
      </NativeTabs>

      <AddFab hidden={FAB_HIDDEN.has(pathname)} onPress={() => router.push("/add-expense")} />
    </View>
  );
}
