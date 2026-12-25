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

// One emoji per category so lists, chips and charts can be scanned by
// shape as well as colour. The web client uses the same map — keep the two
// in step.
const CATEGORY_ICONS: Record<string, string> = {
  "Food & Groceries": "🛒",
  "Dining Out & Delivery": "🍔",
  "Rent & Housing": "🏠",
  "Home & Household": "🧹",
  Utilities: "💡",
  "Mobile & Internet": "📶",
  Transport: "🚕",
  Fuel: "⛽",
  "Travel & Trips": "✈️",
  Shopping: "🛍️",
  "Clothing & Footwear": "👕",
  "Electronics & Gadgets": "📱",
  "Cosmetics & Personal Care": "💄",
  Health: "💊",
  "Fitness & Sports": "🏋️",
  Insurance: "🛡️",
  Education: "🎓",
  "Kids & Family": "👨‍👩‍👧",
  Pets: "🐾",
  Entertainment: "🎬",
  Subscriptions: "🔁",
  "EMI & Loans": "🏦",
  "Taxes & Fees": "🧾",
  "Gifts & Donations": "🎁",
  Miscellaneous: "✨",
  // Legacy expense rows and the income "Other" share this one.
  Other: "✨",
  Settlement: "🤝",
  // Income
  Salary: "💼",
  Business: "🏢",
  Investments: "📈",
  Freelance: "💻",
  Gifts: "🎁",
  Refunds: "↩️",
};

export function categoryIcon(category: string): string {
  return CATEGORY_ICONS[category] ?? "🏷️";
}

// Group activity timeline kinds (see GroupActivity in the backend models).
const ACTIVITY_ICONS: Record<string, string> = {
  "expense-added": "➕",
  "expense-edited": "✏️",
  "expense-removed": "🗑️",
  payment: "💸",
  settled: "✅",
  reopened: "↩️",
  "member-joined": "👋",
  "member-left": "🚪",
  "member-removed": "🚫",
  "guest-added": "🙋",
};

export function activityIcon(kind: string): string {
  return ACTIVITY_ICONS[kind] ?? "•";
}

// Deep two-stop gradients for initial avatars: dark enough that white
// initials stay readable on every one of them.
const AVATAR_GRADIENTS: readonly (readonly [string, string])[] = [
  ["#6366f1", "#8b5cf6"],
  ["#7c3aed", "#db2777"],
  ["#0891b2", "#6366f1"],
  ["#059669", "#0891b2"],
  ["#d97706", "#e11d48"],
  ["#e11d48", "#9333ea"],
  ["#16a34a", "#2563eb"],
  ["#db2777", "#ea580c"],
  ["#4d7c0f", "#0d9488"],
  ["#2563eb", "#7c3aed"],
];

/** A stable gradient for a person: the same seed always gets the same pair. */
export function avatarGradient(seed: string): readonly [string, string] {
  const key = seed.trim().toLowerCase();
  // FNV-1a: cheap, and spreads similar names across the palette.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return AVATAR_GRADIENTS[(h >>> 0) % AVATAR_GRADIENTS.length];
}
