import {
  Baby, Banknote, Briefcase, Building2, Car, CircleCheck, CirclePlus, Clapperboard,
  Dot, Dumbbell, Fuel, Gift, GraduationCap, Handshake, HeartPulse, House, Landmark,
  Laptop, Lightbulb, LogOut, PawPrint, Pencil, Plane, ReceiptText, Repeat, RotateCcw,
  Shapes, ShieldCheck, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sofa, SprayCan,
  Tag, Trash2, TrendingUp, Undo2, UserMinus, UserPlus, UserRoundPlus, UtensilsCrossed,
  Wifi, type LucideIcon,
} from "lucide-react";
// Deterministic colors per expense category — color-codes chips, charts and
// accents across the web expense-tracker UI. Mirrors mobile/lib/colors.ts.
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
// One Lucide icon per category (lucide-react) so lists, chips and charts can
// be scanned by shape as well as colour. Mirrors mobile/lib/colors.ts — keep
// the two in step.
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "Food & Groceries": ShoppingCart,
  "Dining Out & Delivery": UtensilsCrossed,
  "Rent & Housing": House,
  "Home & Household": Sofa,
  Utilities: Lightbulb,
  "Mobile & Internet": Wifi,
  Transport: Car,
  Fuel,
  "Travel & Trips": Plane,
  Shopping: ShoppingBag,
  "Clothing & Footwear": Shirt,
  "Electronics & Gadgets": Smartphone,
  "Cosmetics & Personal Care": SprayCan,
  Health: HeartPulse,
  "Fitness & Sports": Dumbbell,
  Insurance: ShieldCheck,
  Education: GraduationCap,
  "Kids & Family": Baby,
  Pets: PawPrint,
  Entertainment: Clapperboard,
  Subscriptions: Repeat,
  "EMI & Loans": Landmark,
  "Taxes & Fees": ReceiptText,
  "Gifts & Donations": Gift,
  Miscellaneous: Shapes,
  // Legacy expense rows and the income "Other" share this one.
  Other: Shapes,
  Settlement: Handshake,
  // Income
  Salary: Briefcase,
  Business: Building2,
  Investments: TrendingUp,
  Freelance: Laptop,
  Gifts: Gift,
  Refunds: Undo2,
};

/** The Lucide icon component for a category (a tag for unknown names). */
export function categoryIcon(category: string): LucideIcon {
  return CATEGORY_ICONS[category] ?? Tag;
}

// Group activity timeline kinds (see GroupActivity in the backend models).
const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  "expense-added": CirclePlus,
  "expense-edited": Pencil,
  "expense-removed": Trash2,
  payment: Banknote,
  settled: CircleCheck,
  reopened: RotateCcw,
  "member-joined": UserPlus,
  "member-left": LogOut,
  "member-removed": UserMinus,
  "guest-added": UserRoundPlus,
};

/** The Lucide icon component for a group activity kind. */
export function activityIcon(kind: string): LucideIcon {
  return ACTIVITY_ICONS[kind] ?? Dot;
}
