import { Stack } from "expo-router";
import { theme, useTheme } from "../../../lib/theme";

/**
 * The More tab is its own stack: the list is the first screen, and Accounts,
 * Goals, Notes, Settings and the rest push on top of it — the tab bar stays,
 * More stays selected, swipe-back works. (Native tabs drop `hidden` routes
 * from the navigator altogether, so as hidden tabs these screens could not
 * be opened at all: tapping one fell back to Home.)
 */
export default function MoreStack() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.bg },
      }}
    />
  );
}
