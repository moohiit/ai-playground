import { StyleSheet, Text, View } from "react-native";
import { Glass } from "../glass";
import { headlineMoney } from "../../lib/format";
import { theme, useTheme, darkTheme, lightTheme, type Theme } from "../../lib/theme";

/**
 * Money in vs money out for the selected scope. Only rendered when there is
 * income to compare against: with none, "net" is just spending with a minus
 * sign, which reads like an alarm.
 */
export function NetFlowCard({
  income,
  spent,
  net,
  base,
}: {
  income: number;
  spent: number;
  net: number;
  base: string;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  const m = (n: number) => headlineMoney(n, base);
  const positive = net >= 0;
  return (
    <Glass radius={theme.radius.lg} style={{ padding: 16 }}>
      <Text accessibilityRole="header" style={styles.title}>
        Money in & out
      </Text>
      <View
        accessible
        accessibilityLabel={`Income ${m(income)}, spent ${m(spent)}, ${positive ? "saved" : "short by"} ${m(Math.abs(net))}`}
        style={{ flexDirection: "row", gap: 10, marginTop: 12 }}
      >
        <Cell label="In" value={`+${m(income)}`} color={theme.money.owed} />
        <Cell label="Out" value={m(spent)} color={theme.ink.primary} />
        <Cell
          label={positive ? "Saved" : "Short by"}
          value={m(Math.abs(net))}
          color={positive ? theme.money.owed : theme.money.owe}
        />
      </View>
    </Glass>
  );
}

function Cell({ label, value, color }: { label: string; value: string; color: string }) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  return (
    <View style={styles.cell}>
      <Text style={styles.label}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.value, { color }]}>
        {value}
      </Text>
    </View>
  );
}

// Built once per appearance; components pick theirs with STYLES[theme.scheme].
const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    title: { color: theme.ink.primary, fontSize: 14, fontWeight: "700" },
    cell: {
      flex: 1,
      padding: 10,
      borderRadius: theme.radius.sm,
      backgroundColor: "rgba(255,255,255,0.04)",
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: theme.glass.stroke,
    },
    label: {
      color: theme.ink.secondary,
      fontSize: 11,
      fontWeight: "600",
      letterSpacing: 0.5,
      textTransform: "uppercase",
    },
    value: { marginTop: 3, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  });
const STYLES = { dark: makeStyles(darkTheme), light: makeStyles(lightTheme) } as const;
