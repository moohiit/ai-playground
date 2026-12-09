// Deterministic colors per expense category, used to color-code chips,
// charts and accents across the app.
const CATEGORY_COLORS: Record<string, string> = {
  "Food & Groceries": "#34d399",
  "Dining Out & Delivery": "#fb7185",
  "Rent & Housing": "#818cf8",
  "Home & Household": "#a3e635",
  Utilities: "#22d3ee",
  "Mobile & Internet": "#38bdf8",
  Transport: "#fbbf24",
  Fuel: "#f59e0b",
  "Travel & Trips": "#60a5fa",
  Shopping: "#f472b6",
  "Clothing & Footwear": "#e879f9",
  "Electronics & Gadgets": "#67e8f9",
  "Cosmetics & Personal Care": "#c084fc",
  Health: "#f87171",
  "Fitness & Sports": "#4ade80",
  Insurance: "#93c5fd",
  Education: "#2dd4bf",
  "Kids & Family": "#fda4af",
  Pets: "#fcd34d",
  Entertainment: "#fb923c",
  Subscriptions: "#a78bfa",
  "EMI & Loans": "#f43f5e",
  "Taxes & Fees": "#d4d4d8",
  "Gifts & Donations": "#f9a8d4",
  Miscellaneous: "#94a3b8",
  // Retired Dec 2026 (became Miscellaneous); kept for rows saved before.
  Other: "#94a3b8",
};

const FALLBACK = [
  "#818cf8", "#34d399", "#fbbf24", "#f87171", "#a78bfa",
  "#f472b6", "#22d3ee", "#fb923c", "#2dd4bf", "#c084fc",
];

export function categoryColor(category: string): string {
  const known = CATEGORY_COLORS[category];
  if (known) return known;
  let h = 0;
  for (let i = 0; i < category.length; i++) h += category.charCodeAt(i);
  return FALLBACK[h % FALLBACK.length];
}

export function typeColor(type: "personal" | "group"): string {
  return type === "group" ? "#818cf8" : "#94a3b8";
}

// Personal vs Group slices for the donut charts. Personal spend is mine by
// definition, so only the group slice splits into my share and the part the
// other members carry. Zero-value slices are dropped by the caller's filter.
export function personalVsGroupSlices(summary: {
  personalTotal: number;
  groupTotal: number;
  myShare: number;
}): { label: string; value: number; color: string }[] {
  const groupMine = Math.max(0, summary.myShare - summary.personalTotal);
  return [
    { label: "Personal", value: summary.personalTotal, color: "#34d399" },
    { label: "Group · mine", value: groupMine, color: "#818cf8" },
    {
      label: "Group · others",
      value: Math.max(0, summary.groupTotal - groupMine),
      color: "#3730a3",
    },
  ].filter((d) => d.value > 0);
}
