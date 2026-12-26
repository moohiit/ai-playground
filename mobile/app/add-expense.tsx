import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { showAlert } from "../lib/dialog";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useAuth } from "../lib/auth";
import { localISODate } from "../lib/dates";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  type Account,
  type Direction,
  type Expense,
  type ExpenseItem,
  type ExpenseListResponse,
  type Group,
  type SplitMode,
} from "../lib/types";
import {
  SUPPORTED_CURRENCIES,
  currencySymbol,
  formatMoney,
  parseAmount,
} from "../lib/currency";
import {
  SPLIT_HINT,
  SPLIT_MODES,
  calculateSplits,
  itemsFromScan,
  splitValuesFromItems,
} from "../lib/splits";
import { getBaseCurrency } from "../lib/prefs";
import { suggestCategory, type CategoryMemory } from "../lib/categoryMemory";
import { categoryColor } from "../lib/colors";
import { dayLabel } from "../lib/format";
import { haptic } from "../lib/haptics";
import { showActions } from "../lib/actions";
import { useTheme, type Theme } from "../lib/theme";
import {
  ArrowUp,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from "../lib/icons";
import { AppBackground, GradientButton, KeyboardAwareScreen } from "../components/ui";
import { Glass, GlassSegmented } from "../components/glass";
import { CategoryBadge } from "../components/CategoryBadge";
import { Avatar, AvatarStack } from "../components/Avatar";
import { NumberPad } from "../components/NumberPad";
import { ReviewDraftsSheet } from "../components/add/ReviewDraftsSheet";
import { draftsOf, type ParseResponse, type SmartDraft } from "../components/add/smartDraft";
import { VoiceChip } from "../components/add/VoiceChip";
import { useVoiceInput } from "../lib/speech";

import { Tap } from "../components/Tap";
import {
  ItemSplit,
  ItemSplitOffer,
  cleanItemSplit,
  itemSplitBlocker,
} from "../components/add/ItemSplit";
import type { BillCharge } from "../lib/types";
import { DuplicateWarning, findSimilar, similarKey } from "../components/add/DuplicateWarning";
import { scanFill } from "../components/add/scanResult";
import type { ScanResult, SimilarEntry, SimilarExpense } from "../lib/types";
const todayISO = () => localISODate();
const yesterdayISO = () => {
  const now = new Date();
  return localISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
};

// The picker works in local time, but new Date("YYYY-MM-DD") parses as UTC
// midnight — west of UTC that opens the picker on the previous day, and
// accepting it walks the expense a day backwards on every edit. Build the
// value from the parts so the picker shows the day that is stored.
const pickerDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** The typed amount with lakh grouping, keeping a trailing "." or partial paise. */
function groupTyped(raw: string): string {
  if (!raw) return "0";
  const [whole, frac] = raw.split(".");
  const n = Number(whole || "0");
  const grouped = Number.isFinite(n)
    ? n.toLocaleString("en-IN", { maximumFractionDigits: 0 })
    : whole;
  return frac !== undefined ? `${grouped}.${frac}` : grouped;
}

/** Money for chips: paise only when there are any. */
const chipMoney = (n: number, currency?: string) =>
  formatMoney(n, currency ?? "INR").replace(/\.00$/, "");

// The collapsed category grid shows this many before "All categories".
// Category tiles in the sideways row: width, and the gap between them.
const TILE_W = 84;
const TILE_GAP = 8;
const FOOTER_HEIGHT = 84;

export default function AddExpenseScreen() {
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const params = useLocalSearchParams<{ expense?: string; groupId?: string; prefill?: string }>();

  const editExpense = useMemo<Expense | null>(() => {
    if (!params.expense) return null;
    try {
      return JSON.parse(params.expense) as Expense;
    } catch {
      return null;
    }
  }, [params.expense]);
  // A draft (e.g. parsed from natural language) to pre-populate a NEW entry.
  const pre = useMemo<Partial<Expense> | null>(() => {
    if (!params.prefill) return null;
    try {
      return JSON.parse(params.prefill) as Partial<Expense>;
    } catch {
      return null;
    }
  }, [params.prefill]);
  const isEdit = !!editExpense;
  const preGroupId = typeof params.groupId === "string" ? params.groupId : "";
  // Opened from inside a group ("+" on the group screen): the group is fixed —
  // hide the personal/group toggle and the group picker, and force expense
  // direction (income is personal-only).
  const lockedToGroup = !params.expense && !!preGroupId;

  const [direction, setDirection] = useState<Direction>(
    editExpense?.direction ?? pre?.direction ?? "expense"
  );
  const [type, setType] = useState<"personal" | "group">(
    editExpense?.type ?? pre?.type ?? (preGroupId ? "group" : "personal")
  );
  const categoryList: readonly string[] = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;

  function changeDirection(d: Direction) {
    setDirection(d);
    if (d === "income") {
      setType("personal");
      setCategory((c) =>
        (INCOME_CATEGORIES as readonly string[]).includes(c)
          ? c
          : INCOME_CATEGORIES[0]
      );
    } else {
      setCategory((c) =>
        (CATEGORIES as readonly string[]).includes(c) ? c : CATEGORIES[0]
      );
    }
  }
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState(editExpense?.groupId ?? preGroupId ?? "");
  const [paidById, setPaidById] = useState(
    editExpense?.paidBy?.id ?? user?.userId ?? ""
  );
  const [paidByName, setPaidByName] = useState(editExpense?.paidBy?.name ?? "");
  const [amount, setAmount] = useState(
    editExpense ? String(editExpense.amount) : pre?.amount != null ? String(pre.amount) : ""
  );
  const [currency, setCurrency] = useState(editExpense?.currency ?? pre?.currency ?? "INR");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<string>(editExpense?.accountId ?? "");
  const [description, setDescription] = useState(editExpense?.description ?? pre?.description ?? "");
  const [category, setCategory] = useState<string>(
    editExpense?.category ?? pre?.category ?? CATEGORIES[0]
  );

  // Amount-first: a fresh entry opens on the keypad; an edit or a prefilled
  // draft opens on the whole form, with the keypad a tap on the amount away.
  const [padOpen, setPadOpen] = useState(!editExpense && pre?.amount == null);
  const [showCurrencies, setShowCurrencies] = useState(false);
  // The category row scrolls itself to the selected tile — handy when the
  // history pick or a receipt lands on one further along.
  const categoryRowRef = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    const i = (categoryList as readonly string[]).indexOf(category);
    const idx = i < 0 ? categoryList.length : i;
    categoryRowRef.current?.scrollTo({
      x: Math.max(0, idx * (TILE_W + TILE_GAP) - TILE_W),
      animated: true,
    });
  }, [category, categoryList]);

  // Smarter categories: as the description is typed, pick the category it
  // has always had in this person's history — until they choose one
  // themselves (or a receipt scan / AI draft does). Mirrors the web form.
  const [catMemory, setCatMemory] = useState<CategoryMemory | null>(null);
  const categoryTouched = useRef(isEdit || !!pre?.category);
  const [autoCategory, setAutoCategory] = useState(false);
  useEffect(() => {
    if (categoryTouched.current) return;
    authFetch("/api/projects/expense-tracker/category-memory")
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => m && setCatMemory(m))
      .catch(() => undefined);
  }, [authFetch]);
  useEffect(() => {
    if (categoryTouched.current || direction !== "expense") return;
    const s = suggestCategory(description, catMemory);
    if (s) {
      setCategory(s);
      setAutoCategory(true);
    }
  }, [description, catMemory, direction]);

  function pickCategory(c: string) {
    categoryTouched.current = true;
    setAutoCategory(false);
    setCategory(c);
  }

  // New expenses only: also post it again each period (a recurring rule).
  const [repeat, setRepeat] = useState<"" | "weekly" | "monthly" | "yearly">("");
  const [date, setDate] = useState(
    editExpense
      ? new Date(editExpense.date).toISOString().slice(0, 10)
      : pre?.date ?? todayISO()
  );
  const [present, setPresent] = useState<Set<string>>(
    () => new Set(editExpense?.splitAmong?.map((m) => m.memberId) ?? [])
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    editExpense?.splitMode ?? "equal"
  );
  // Receipt lines, kept so a bill can be divided by what each person had.
  // Scanning used to extract these and throw them away.
  const [items, setItems] = useState<ExpenseItem[]>(
    () => editExpense?.items ?? []
  );
  // Tax, service, tip, fees and discounts from the bill, kept apart from the
  // items and shared by what each person had.
  const [charges, setCharges] = useState<BillCharge[]>(() => editExpense?.charges ?? []);
  // After a scan: offer the item split in a group, never force it.
  const [itemOffer, setItemOffer] = useState(false);
  // Kept as text, keyed by member: a partially typed "1." must survive a
  // re-render, which a number state would round away mid-keystroke.
  const [splitInputs, setSplitInputs] = useState<Record<string, string>>(() => {
    const seed: Record<string, string> = {};
    for (const v of editExpense?.splitValues ?? []) {
      seed[v.memberId] = String(v.value);
    }
    return seed;
  });
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Duplicate warning: the saved expense this new entry seems to repeat,
  // shown in place of the Save button until "Add anyway" or "Cancel".
  // `dupeAccepted` is the entry "Add anyway" was said for, so a retry does
  // not ask again.
  const [dupe, setDupe] = useState<SimilarExpense | null>(null);
  const dupeAccepted = useRef<string | null>(null);
  // The warning is about the entry as it was: change the entry and it goes.
  useEffect(() => {
    setDupe(null);
  }, [amount, description, date, direction, type, groupId, currency]);

  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  // Swiping back would drop whatever has been typed; once the form holds
  // something, only Cancel (which asks) or Save leave the screen.
  const initial = useRef({ amount, description });
  const dirty =
    !saving &&
    (amount !== initial.current.amount || description !== initial.current.description);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/groups")
      .then((r) => r.json())
      .then((d) => setGroups(d.groups ?? []))
      .catch(() => {});
  }, [authFetch]);

  // A new entry's currency: the selected group's (a group's money is kept in
  // one currency, and a USD-based member typing 500 for an INR bill would
  // otherwise record $500), else the user's base. Never overrides a prefill,
  // an edit, or a currency the user picked themselves.
  const currencyTouched = useRef(false);
  const [baseCurrency, setBaseCurrency] = useState("INR");
  const groupCurrency =
    type === "group" ? groups.find((g) => g._id === groupId)?.currency : null;
  useEffect(() => {
    getBaseCurrency(authFetch).then(setBaseCurrency);
  }, [authFetch]);
  useEffect(() => {
    if (isEdit || pre?.currency || currencyTouched.current) return;
    if (groupCurrency) {
      setCurrency(groupCurrency);
      return;
    }
    getBaseCurrency(authFetch).then((c) => {
      if (!currencyTouched.current) setCurrency(c);
    });
  }, [authFetch, isEdit, pre?.currency, groupCurrency]);

  function pickCurrency(c: string) {
    currencyTouched.current = true;
    setCurrency(c);
  }

  // Load accounts so personal entries can be assigned to a wallet.
  useEffect(() => {
    authFetch("/api/projects/expense-tracker/accounts")
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts ?? []))
      .catch(() => {});
  }, [authFetch]);

  // "Recent": the last few things this person entered, one tap to repeat.
  const [recentPool, setRecentPool] = useState<Expense[]>([]);
  useEffect(() => {
    if (isEdit) return;
    let alive = true;
    const q = new URLSearchParams({
      limit: "40",
      settled: "all",
      direction: "all",
      mine: "true",
    });
    authFetch(`/api/projects/expense-tracker/expenses?${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ExpenseListResponse | null) => {
        if (alive && d?.expenses) setRecentPool(d.expenses);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [authFetch, isEdit]);
  const recents = useMemo(() => {
    const seen = new Set<string>();
    const out: Expense[] = [];
    for (const e of recentPool) {
      if (e.isSettlement || (e.direction ?? "expense") !== direction) continue;
      const key = e.description.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(e);
      if (out.length === 8) break;
    }
    return out;
  }, [recentPool, direction]);

  function applyRecent(e: Expense) {
    haptic.select();
    setDescription(e.description);
    setAmount(String(e.amount));
    pickCategory(e.category);
    if (e.currency) pickCurrency(e.currency);
    setPadOpen(false);
    setError(null);
  }

  // The AI box: a note, several entries at once, a shared expense with people
  // from the groups, or a pasted bank SMS. One entry fills this form in place
  // (a group one also picks the group, payer and split, as taps would); more
  // than one opens a review sheet that saves them all.
  const [nlText, setNlText] = useState("");
  const [nlBusy, setNlBusy] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlWarnings, setNlWarnings] = useState<string[]>([]);
  const [review, setReview] = useState<{ id: number; drafts: SmartDraft[]; warnings: string[] } | null>(null);
  // A group draft waits here until its group is the selected one (see the
  // effect after the group's own reset below).
  const pendingGroupDraft = useRef<SmartDraft | null>(null);

  // The payer, the members and the split, with the setters their chips use.
  function applyGroupDraft(d: SmartDraft) {
    if (d.paidBy) {
      setPaidById(d.paidBy.memberId);
      setPaidByName(d.paidBy.name);
    }
    if (d.splitAmong && d.splitAmong.length > 0) {
      setPresent(new Set(d.splitAmong.map((m) => m.memberId)));
    }
    setSplitMode(d.splitMode ?? "equal");
    if (d.splitValues && d.splitValues.length > 0) {
      setSplitInputs(Object.fromEntries(d.splitValues.map((v) => [v.memberId, String(v.value)])));
    }
  }

  function applyDraft(d: SmartDraft) {
    const toGroup =
      d.type === "group" &&
      d.direction !== "income" &&
      !!d.groupId &&
      groups.some((g) => g._id === d.groupId);
    const dir: Direction =
      lockedToGroup || toGroup ? "expense" : d.direction === "income" ? "income" : "expense";
    if (dir !== direction) changeDirection(dir);
    const list: readonly string[] = dir === "income" ? INCOME_CATEGORIES : CATEGORIES;
    if (d.amount != null && d.amount > 0) setAmount(String(d.amount));
    if (d.description) setDescription(d.description);
    if (d.category && list.includes(d.category)) pickCategory(d.category);
    if (d.date) setDate(d.date.slice(0, 10));
    if (toGroup && d.groupId) {
      // The group's own currency, without marking it as the user's pick.
      if (d.currency) setCurrency(d.currency);
      setType("group");
      if (groupId === d.groupId && selectedGroup) applyGroupDraft(d);
      else {
        pendingGroupDraft.current = d;
        setGroupId(d.groupId);
      }
    } else if (d.currency && d.currency !== baseCurrency) {
      // The parser falls back to the base currency when none was said; only a
      // currency actually named should override a group's own.
      pickCurrency(d.currency);
    }
    setPadOpen(false);
  }

  async function handleNlParse(pasted?: string) {
    const text = (pasted ?? nlText).trim().slice(0, 1500);
    if (!text || nlBusy) return;
    setNlBusy(true);
    setNlError(null);
    setNlWarnings([]);
    try {
      const res = await authFetch("/api/projects/expense-tracker/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          // The group this form is on, so "split with everyone" means it.
          groupId: (type === "group" && groupId) || preGroupId || undefined,
          today: todayISO(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ParseResponse;
      const drafts = res.ok ? draftsOf(data) : [];
      if (drafts.length === 0) {
        throw new Error(data?.error ?? "Couldn't understand that — try rephrasing, or fill it in below.");
      }
      const warnings = data.warnings ?? [];
      setNlText("");
      Keyboard.dismiss();
      if (drafts.length > 1) {
        haptic.success();
        setReview({ id: Date.now(), drafts, warnings });
        AccessibilityInfo.announceForAccessibility(`Read ${drafts.length} entries. Review them, then save.`);
        return;
      }
      const draft = drafts[0];
      applyDraft(draft);
      setNlWarnings(warnings);
      if (warnings.length > 0) haptic.warning();
      else haptic.success();
      AccessibilityInfo.announceForAccessibility(
        `Filled in ${draft.description}, ${formatMoney(draft.amount, draft.currency ?? currency)}${
          draft.groupName ? `, in ${draft.groupName}` : ""
        }. ${warnings.join(". ")}${warnings.length ? ". " : ""}Check it and save.`
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "Couldn't understand that";
      haptic.warning();
      setNlError(message);
      AccessibilityInfo.announceForAccessibility(message);
    } finally {
      setNlBusy(false);
    }
  }

  // Paste: read the clipboard (a bank SMS, a UPI message, a list) and parse it.
  async function pasteAndParse() {
    if (nlBusy) return;
    try {
      const clip = (await Clipboard.getStringAsync()).trim();
      if (!clip) {
        setNlError("Nothing to paste. Copy the message first.");
        return;
      }
      setNlText(clip.slice(0, 1500));
      await handleNlParse(clip);
    } catch {
      setNlError("Couldn't read the clipboard. Paste into the box instead.");
    }
  }

  // Speak: say the entry instead of typing it (lib/speech.ts). The words land
  // in the box as they are heard, after anything already there, and stay to
  // be checked. Nothing is sent until the arrow is tapped: a mis-heard
  // sentence would waste an AI request.
  const voiceBase = useRef("");
  const voiceWrote = useRef<string | null>(null);
  const voice = useVoiceInput({
    onTranscript: (spoken) => {
      const base = voiceBase.current;
      const next = `${base}${base ? " " : ""}${spoken}`.slice(0, 1500);
      voiceWrote.current = next;
      setNlText(next);
    },
    onProblem: (message) => {
      haptic.warning();
      setNlError(message);
      AccessibilityInfo.announceForAccessibility(message);
    },
    onEnd: () => {
      haptic.press();
      AccessibilityInfo.announceForAccessibility("Stopped listening. Check the text, then send it.");
    },
  });
  const { cancel: cancelVoice } = voice;

  function toggleVoice() {
    if (voice.listening) {
      voice.stop();
      return;
    }
    if (nlBusy) return;
    Keyboard.dismiss();
    setNlError(null);
    voiceBase.current = nlText.trim();
    voiceWrote.current = null;
    void voice.start();
  }

  // A read in flight empties the box when it lands; stop listening first so
  // late words don't refill it.
  useEffect(() => {
    if (nlBusy) cancelVoice();
  }, [nlBusy, cancelVoice]);

  // Share to Splitzy (Android, lib/shareIntent.tsx). Text shared from another
  // app arrives as ?sharedText= and is read straight away: it was shared on
  // purpose. Reading waits a moment for the groups, so "dinner 1200 with
  // Rahul" can land in the right one.
  const shared = useLocalSearchParams<{
    sharedText?: string;
    sharedImage?: string;
    sharedMime?: string;
    sharedName?: string;
    sharedSize?: string;
  }>();
  const sharedText = typeof shared.sharedText === "string" ? shared.sharedText.trim().slice(0, 1500) : "";
  const sharedTextRead = useRef<string | null>(null);
  const groupsAtOpen = useRef(groups);
  useEffect(() => {
    if (!sharedText || isEdit) return;
    setNlText(sharedText);
    setPadOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedText]);
  useEffect(() => {
    if (!sharedText || isEdit || sharedTextRead.current === sharedText) return;
    const read = () => {
      sharedTextRead.current = sharedText;
      void handleNlParse(sharedText);
    };
    if (groups !== groupsAtOpen.current) {
      read();
      return;
    }
    const id = setTimeout(read, 2500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedText, groups]);

  // A shared picture (a receipt photo, a payment screenshot) arrives as
  // ?sharedImage=<file uri> and is scanned like one picked in the app.
  const sharedImage = typeof shared.sharedImage === "string" ? shared.sharedImage : "";
  const sharedImageRead = useRef<string | null>(null);
  useEffect(() => {
    if (!sharedImage || isEdit || sharedImageRead.current === sharedImage) return;
    sharedImageRead.current = sharedImage;
    setPadOpen(false);
    // The scan endpoint takes up to 5 MB. A picture picked in the app is
    // shrunk first; a shared one arrives as it is.
    if (Number(shared.sharedSize) > 5 * 1024 * 1024) {
      setError(
        "That picture is over 5 MB, too large to read as shared. Tap Scan a receipt or payment and pick it from your photos instead."
      );
      return;
    }
    void scanImageAt(sharedImage, shared.sharedMime || undefined, shared.sharedName || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedImage]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g._id === groupId),
    [groups, groupId]
  );

  useEffect(() => {
    if (!selectedGroup) return;
    // Only auto-select all members when creating; never clobber a saved split.
    if (!isEdit) {
      setPresent(
        new Set(
          selectedGroup.members.filter((m) => m.isActive).map((m) => m.userId)
        )
      );
    }
    const firstActive = selectedGroup.members.find((m) => m.isActive);
    if (!paidById && firstActive) {
      setPaidById(firstActive.userId);
      setPaidByName(firstActive.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroup]);

  // AI box: once a group draft's group is selected, and the reset above has
  // run for it (effects run in order), apply the draft's payer and split.
  useEffect(() => {
    const d = pendingGroupDraft.current;
    if (!d || !selectedGroup || selectedGroup._id !== d.groupId) return;
    pendingGroupDraft.current = null;
    applyGroupDraft(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroup]);

  function toggleMember(memberId: string) {
    setPresent((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  // Scanning reads a receipt, or a payment screenshot (GPay, PhonePe, Paytm,
  // BHIM, a bank's app). This half uploads an image and fills the form from
  // the answer; it stands apart from the picker so an image shared into the
  // app can be read the same way.
  async function scanImageAt(uri: string, mimeType?: string, fileName?: string): Promise<void> {
    setScanning(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", {
        uri,
        name: fileName ?? "receipt.jpg",
        type: mimeType ?? "image/jpeg",
      } as unknown as Blob);

      const res = await authFetch("/api/projects/expense-tracker/scan", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      const r = (data.result ?? {}) as ScanResult;
      // For a payment: who was paid plus the typed note, and which way the
      // money went.
      const fill = scanFill(r);
      // Unit-priced lines and the bill's charges, ready to split by item. A
      // payment has neither, so there is nothing to offer.
      const bill = itemsFromScan(r);
      setItems(bill.items);
      setCharges(bill.charges);
      setItemOffer(!fill.payment && bill.items.length >= 2 && splitMode !== "items");
      if (fill.payment && splitMode === "items") setSplitMode("equal");
      // Money received is income; a form opened inside a group only takes
      // expenses, so there it stays one and says so.
      const dir: Direction = lockedToGroup ? "expense" : fill.direction;
      if (dir !== direction) changeDirection(dir);
      if (typeof r.total === "number" && r.total > 0) setAmount(String(r.total));
      if (fill.description) setDescription(fill.description);
      const scanCategories: readonly string[] = dir === "income" ? INCOME_CATEGORIES : CATEGORIES;
      if (r.category && scanCategories.includes(r.category)) pickCategory(r.category);
      if (r.date) setDate(r.date.slice(0, 10));
      setPadOpen(false);
      haptic.success();
      if (fill.payment && fill.direction === "income" && lockedToGroup) {
        setError("This looks like money received. A group only takes expenses, so check it before you save.");
      } else if (fill.payment) {
        AccessibilityInfo.announceForAccessibility(
          `Payment read: ${fill.description}${
            typeof r.total === "number" ? `, ${formatMoney(r.total, currency)}` : ""
          }${dir === "income" ? ", as income" : ""}. Check it and save.`
        );
      } else if (bill.items.length >= 2 && type === "group") {
        AccessibilityInfo.announceForAccessibility(
          `Receipt read, ${bill.items.length} items. You can split it by item below.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  async function pickAndScan(source: "camera" | "library") {
    try {
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError("Permission denied for " + source);
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.7,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(opts)
          : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      await scanImageAt(asset.uri, asset.mimeType ?? undefined, asset.fileName ?? undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    }
  }

  function onScanPress() {
    showActions(
      "Scan a receipt or payment",
      [
        { label: "Camera", onPress: () => pickAndScan("camera") },
        { label: "Photo library", onPress: () => pickAndScan("library") },
      ],
      "A photo of a bill, or a payment screenshot from GPay, PhonePe or Paytm"
    );
  }

  // Opened with ?scan=1 (the app icon's "Scan receipt" shortcut): go straight
  // to the scan chooser, once, when the screen has settled.
  const { scan: scanOnOpen } = useLocalSearchParams<{ scan?: string }>();
  const scanOpened = useRef(false);
  useEffect(() => {
    if (scanOnOpen !== "1" || isEdit || scanOpened.current) return;
    const id = setTimeout(() => {
      if (scanOpened.current) return;
      scanOpened.current = true;
      onScanPress();
    }, 450);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanOnOpen, isEdit]);

  // The members the split actually applies to, in the order the API will see.
  const splitMembers = useMemo(() => {
    if (!selectedGroup) return [];
    const chosen = selectedGroup.members.filter(
      (m) => m.isActive && present.has(m.userId)
    );
    const list =
      chosen.length > 0
        ? chosen
        : selectedGroup.members.filter((m) => m.isActive);
    return list.map((m) => ({ memberId: m.userId, name: m.name }));
  }, [selectedGroup, present]);

  const splitValues = useMemo(() => {
    if (splitMode === "items") {
      return splitValuesFromItems(
        parseAmount(amount) ?? 0,
        items,
        splitMembers
      );
    }
    return splitMembers.map((m) => ({
      memberId: m.memberId,
      value: parseAmount(splitInputs[m.memberId] ?? "") ?? 0,
    }));
  }, [amount, items, splitMode, splitMembers, splitInputs]);

  // What each member would actually owe, shown live so the numbers are never a
  // surprise after saving — and so a percentage split reads in real money.
  const splitPreview = useMemo(() => {
    const amt = parseAmount(amount) ?? 0;
    const map = new Map<string, string>();
    if (splitMode === "equal" || amt <= 0 || splitMembers.length === 0) return map;
    for (const part of calculateSplits(amt, splitMembers, splitMode, splitValues)) {
      map.set(part.memberId, formatMoney(part.amount, currency));
    }
    return map;
  }, [amount, currency, splitMembers, splitMode, splitValues]);

  // Mirrors the server's rules so the user is told before the round trip.
  const splitStatus = useMemo(() => {
    const total = splitValues.reduce((sum, v) => sum + v.value, 0);
    const amt = parseAmount(amount) ?? 0;
    if (splitMode === "items") {
      // Every item needs someone, and listed charges must add up with them.
      const bill = cleanItemSplit(items, charges);
      const blocker = itemSplitBlocker(
        amt > 0 ? amt : 0,
        bill.items,
        bill.charges,
        splitMembers.map((m) => m.memberId),
        currency
      );
      return { ok: !blocker, message: blocker ?? "Every item is assigned" };
    }
    if (splitMode === "shares") {
      return total > 0
        ? { ok: true, message: `${total} share${total === 1 ? "" : "s"} in total` }
        : { ok: false, message: "At least one share must be above 0" };
    }
    if (splitMode === "percent") {
      const off = Math.round((100 - total) * 100) / 100;
      return Math.abs(off) <= 0.01
        ? { ok: true, message: "Adds up to 100%" }
        : {
            ok: false,
            message: off > 0 ? `${off}% left to assign` : `${-off}% over 100%`,
          };
    }
    const off = Math.round((amt - total) * 100) / 100;
    return Math.abs(off) <= 0.01
      ? { ok: true, message: `Adds up to ${formatMoney(amt, currency)}` }
      : {
          ok: false,
          message:
            off > 0
              ? `${formatMoney(off, currency)} left to assign`
              : `${formatMoney(-off, currency)} over the total`,
        };
  }, [amount, charges, currency, items, splitMembers, splitMode, splitValues]);

  function fail(message: string) {
    haptic.warning();
    setError(message);
  }

  // `addAnyway`: the duplicate warning's own button — save without asking.
  async function handleSave(addAnyway?: boolean) {
    if (saving) return;
    setError(null);
    const amt = parseAmount(amount);
    const effectiveType = direction === "income" ? "personal" : type;
    if (!amt || amt <= 0) return fail("Enter a valid amount");
    if (!description.trim()) return fail("Enter a description");
    if (effectiveType === "group" && !groupId) return fail("Select a group");
    // Saving a group expense before the groups fetch resolves would silently
    // replace the real payer with the current user and drop the saved split
    // (both are derived from selectedGroup below). Block until it's loaded.
    if (effectiveType === "group" && !selectedGroup) {
      return fail("Group details are still loading — try again in a second");
    }
    if (effectiveType === "group" && splitMode !== "equal" && !splitStatus.ok) {
      return fail(splitStatus.message);
    }

    setSaving(true);

    // A new entry: ask first whether it is already there (same amount, a day
    // either side, a similar description, in the same place). A match shows
    // the warning in place of the Save button. No answer within 1.5 s, or an
    // error, and it saves as normal.
    if (!isEdit) {
      const entry: SimilarEntry = {
        amount: amt,
        date,
        description: description.trim(),
        direction,
        groupId: effectiveType === "group" ? groupId : undefined,
        currency,
      };
      const key = similarKey(entry);
      if (addAnyway === true) dupeAccepted.current = key;
      else if (dupeAccepted.current !== key) {
        const [match] = await findSimilar(authFetch, [entry]);
        if (match) {
          Keyboard.dismiss();
          haptic.warning();
          setDupe(match.expense);
          setSaving(false);
          return;
        }
      }
    }

    try {
      const splitAmong =
        effectiveType === "group" && selectedGroup
          ? selectedGroup.members
              .filter((m) => present.has(m.userId))
              .map((m) => ({ memberId: m.userId, name: m.name }))
          : undefined;

      const payer =
        effectiveType === "group" && selectedGroup
          ? {
              id: paidById,
              name:
                selectedGroup.members.find((m) => m.userId === paidById)?.name ??
                paidByName,
            }
          : { id: user?.userId, name: user?.name || paidByName || "Me" };

      const url = isEdit
        ? `/api/projects/expense-tracker/expenses/${editExpense!._id}`
        : "/api/projects/expense-tracker/expenses";
      // Lines and charges as they are stored (blank rows dropped, names filled).
      const bill = cleanItemSplit(items, charges);

      const res = await authFetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: effectiveType,
          direction,
          currency,
          accountId: effectiveType === "personal" ? accountId || null : null,
          groupId: effectiveType === "group" ? groupId : undefined,
          paidBy: payer,
          amount: amt,
          description: description.trim(),
          category,
          date,
          splitAmong,
          // Both sent empty on an edit that removed them all, so they clear.
          items:
            bill.items.length > 0 || (editExpense?.items?.length ?? 0) > 0
              ? bill.items
              : undefined,
          charges:
            bill.charges.length > 0 || (editExpense?.charges?.length ?? 0) > 0
              ? bill.charges
              : undefined,
          splitMode: effectiveType === "group" ? splitMode : undefined,
          splitValues:
            effectiveType === "group" &&
            splitMode !== "equal" &&
            splitMode !== "items"
              ? splitValues
              : undefined,
          repeat: !isEdit && direction === "expense" && repeat ? repeat : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      haptic.success();
      leave();
    } catch (err) {
      haptic.warning();
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
      // Back to the form, where the error shows; "Add anyway" is remembered.
      setDupe(null);
    }
  }

  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace("/dashboard");
  }

  function cancel() {
    if (!dirty) return leave();
    showAlert(isEdit ? "Discard your changes?" : "Discard this entry?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: leave },
    ]);
  }

  function openPad() {
    Keyboard.dismiss();
    if (!padOpen) haptic.select();
    setPadOpen(true);
  }

  const today = todayISO();
  const yesterday = yesterdayISO();
  const otherDay = date !== today && date !== yesterday;

  const allCategories = categoryList.includes(category)
    ? categoryList
    : [...categoryList, category]; // e.g. the retired "Other" on an old entry

  const amountNumber = parseAmount(amount);
  const amountSpoken = amount
    ? formatMoney(Number.isFinite(amountNumber) ? amountNumber : 0, currency)
    : "not set";
  const shownAmount = groupTyped(amount);
  const amountSize = shownAmount.length > 11 ? 40 : shownAmount.length > 8 ? 48 : 58;
  const title = isEdit
    ? direction === "income"
      ? "Edit income"
      : "Edit expense"
    : direction === "income"
      ? "Add income"
      : "Add expense";
  const accent = direction === "income" ? t.money.owed : t.accent.violet;

  return (
    <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
      <Stack.Screen options={{ gestureEnabled: !dirty }} />
      <AppBackground />

      <View style={styles.header}>
        <Pressable
          onPress={cancel}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          style={styles.headerSide}
        >
          <Text style={{ color: t.ink.secondary, fontSize: 15, fontWeight: "600" }}>Cancel</Text>
        </Pressable>
        <Text
          accessibilityRole="header"
          style={{ color: t.ink.primary, fontSize: 17, fontWeight: "700" }}
        >
          {title}
        </Text>
        <View style={styles.headerSide} />
      </View>

      <KeyboardAwareScreen
        bottomOffset={FOOTER_HEIGHT + 16}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 4,
          gap: 16,
          paddingBottom: FOOTER_HEIGHT + insets.bottom + 24,
        }}
      >
        {!isEdit && (
          <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(320)}>
            <Glass
              radius={t.radius.lg}
              tint={t.scheme === "light" ? "rgba(109,40,217,0.06)" : "rgba(139,124,255,0.10)"}
              style={{ padding: 12, gap: 10 }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{ marginLeft: 4 }}
                >
                  <Sparkles size={18} color={t.accent.violet} strokeWidth={2} />
                </View>
                <GlassField
                  t={t}
                  value={nlText}
                  onChangeText={(v) => {
                    // Typing takes over from the mic.
                    if (voice.listening && v !== voiceWrote.current) cancelVoice();
                    setNlText(v);
                    if (nlError) setNlError(null);
                  }}
                  onFocus={() => setPadOpen(false)}
                  onSubmitEditing={() => handleNlParse()}
                  // Grows to about four lines; Return reads it, and pasted
                  // text keeps its line breaks (one entry per line).
                  multiline
                  submitBehavior="submit"
                  maxLength={1500}
                  placeholder="dinner 1200 with Rahul, I paid · or paste a bank SMS"
                  returnKeyType="go"
                  accessibilityLabel="Type the entry in your own words"
                  accessibilityHint="For example, dinner 1200 with Rahul, I paid. Several at once, or a pasted bank SMS, work too. Fills in the form for you."
                  style={{ flex: 1 }}
                  inputStyle={{ maxHeight: 92, lineHeight: 21, textAlignVertical: "top" }}
                />
                <Pressable
                  onPress={() => handleNlParse()}
                  disabled={nlBusy || !nlText.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Fill in from text"
                  accessibilityState={{ disabled: nlBusy || !nlText.trim(), busy: nlBusy }}
                  style={{ opacity: nlBusy || nlText.trim() ? 1 : 0.45 }}
                >
                  <View style={styles.sendButton}>
                    <LinearGradient
                      colors={t.brandGradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    {nlBusy ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <ArrowUp size={20} color={t.ink.onAccent} strokeWidth={2.75} />
                    )}
                  </View>
                </Pressable>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Chip
                  t={t}
                  icon={ClipboardPaste}
                  label="Paste"
                  active={false}
                  accessibilityLabel="Paste and fill in"
                  onPress={pasteAndParse}
                />
                {voice.available && (
                  <VoiceChip t={t} listening={voice.listening} disabled={nlBusy} onPress={toggleVoice} />
                )}
                <Text style={{ flex: 1, color: t.ink.muted, fontSize: 12 }}>
                  {voice.listening
                    ? "Listening. Tap Stop when you're done, then check it and send."
                    : "Several at once work too: coffee 120, uber 340"}
                </Text>
              </View>
              {nlError && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={{ color: t.accent.rose, fontSize: 13, marginLeft: 4 }}
                >
                  {nlError}
                </Text>
              )}
              {nlWarnings.length > 0 && (
                <View accessibilityLiveRegion="polite" style={{ gap: 4, marginLeft: 4 }}>
                  {nlWarnings.map((w) => (
                    <View key={w} style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
                      <View style={{ marginTop: 2 }}>
                        <TriangleAlert size={13} color={t.accent.amber} strokeWidth={2.25} />
                      </View>
                      <Text style={{ flex: 1, color: t.accent.amber, fontSize: 12, lineHeight: 17 }}>
                        {w}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
              {direction === "expense" && (
                <Tap
                  onPress={onScanPress}
                  disabled={scanning}
                  accessibilityRole="button"
                  accessibilityLabel={scanning ? "Reading your image" : "Scan a receipt or payment screenshot"}
                  accessibilityHint="Fills in the amount, who it went to and the date from a photo of a bill, or a GPay, PhonePe or Paytm screenshot"
                  accessibilityState={{ busy: scanning }}
                  style={({ pressed }) => [
                    styles.scanRow,
                    { borderColor: t.glass.stroke, paddingVertical: 8, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  {scanning ? (
                    <ActivityIndicator color={t.accent.violet} />
                  ) : (
                    <Camera size={18} color={t.accent.violet} strokeWidth={2} />
                  )}
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ color: t.ink.primary, fontSize: 14, fontWeight: "600" }}>
                      {scanning ? "Reading your image…" : "Scan a receipt or payment"}
                    </Text>
                    <Text style={{ color: t.ink.muted, fontSize: 12, lineHeight: 16 }}>
                      A bill, or a GPay, PhonePe or Paytm screenshot
                    </Text>
                  </View>
                </Tap>
              )}
            </Glass>
          </Animated.View>
        )}

        {!isEdit && recents.length > 0 && (
          <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(260)} style={{ gap: 8 }}>
            <Label t={t}>Recent</Label>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ marginHorizontal: -16 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
            >
              {recents.map((e) => (
                <Tap
                  key={e._id}
                  onPress={() => applyRecent(e)}
                  accessibilityRole="button"
                  accessibilityLabel={`Repeat ${e.description}, ${formatMoney(e.amount, e.currency ?? "INR")}`}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: t.glass.fill,
                      borderColor: t.glass.stroke,
                      borderTopColor: t.glass.rim,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <CategoryBadge category={e.category} size="sm" />
                  <Text numberOfLines={1} style={{ color: t.ink.primary, fontSize: 13, fontWeight: "600", maxWidth: 140 }}>
                    {e.description}
                  </Text>
                  <Text style={{ color: t.ink.secondary, fontSize: 13, fontVariant: ["tabular-nums"] }}>
                    {chipMoney(e.amount, e.currency)}
                  </Text>
                </Tap>
              ))}
            </ScrollView>
          </Animated.View>
        )}

        {!lockedToGroup && (
          <GlassSegmented
            options={[
              { id: "expense", label: "Expense" },
              { id: "income", label: "Income" },
            ]}
            value={direction}
            onChange={(d) => changeDirection(d)}
          />
        )}

        {lockedToGroup && selectedGroup && (
          <Glass
            radius={t.radius.lg}
            tint={t.scheme === "light" ? "rgba(79,70,229,0.06)" : "rgba(99,102,241,0.10)"}
            style={{ padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <View style={{ flex: 1 }}>
              <Label t={t}>Adding to group</Label>
              <Text style={{ color: t.ink.primary, fontSize: 16, fontWeight: "700", marginTop: 2 }}>
                {selectedGroup.name}
              </Text>
            </View>
            <AvatarStack
              people={selectedGroup.members
                .filter((m) => m.isActive)
                .map((m) => ({ name: m.name, seed: m.userId, guest: m.isGuest }))}
              ring={t.bg}
            />
          </Glass>
        )}

        {/* The amount: one big figure, typed on the keypad below it. */}
        <View style={{ alignItems: "center", gap: 10 }}>
          <Pressable
            onPress={openPad}
            accessibilityRole="button"
            accessibilityLabel={`Amount, ${amountSpoken}`}
            accessibilityHint={padOpen ? "Use the number pad below" : "Opens the number pad"}
            style={styles.amountTap}
          >
            <Text
              style={{
                color: amount ? t.ink.secondary : t.ink.muted,
                fontSize: Math.round(amountSize * 0.55),
                fontWeight: "600",
                marginRight: 4,
                marginTop: Math.round(amountSize * 0.12),
              }}
            >
              {currencySymbol(currency).trim()}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                color: amount ? t.ink.primary : t.ink.muted,
                fontSize: amountSize,
                fontWeight: "800",
                letterSpacing: -1,
                fontVariant: ["tabular-nums"],
                flexShrink: 1,
              }}
            >
              {shownAmount}
            </Text>
            {padOpen && <Caret color={accent} height={Math.round(amountSize * 0.8)} />}
          </Pressable>
          <Pressable
            onPress={() => {
              haptic.select();
              setShowCurrencies((v) => !v);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Currency, ${currency}`}
            accessibilityHint="Shows the currencies to choose from"
            accessibilityState={{ expanded: showCurrencies }}
            style={[styles.currencyPill, { backgroundColor: t.glass.fill, borderColor: t.glass.stroke }]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ color: t.ink.secondary, fontSize: 13, fontWeight: "700" }}>{currency}</Text>
              {showCurrencies ? (
                <ChevronUp size={14} color={t.ink.secondary} strokeWidth={2.5} />
              ) : (
                <ChevronDown size={14} color={t.ink.secondary} strokeWidth={2.5} />
              )}
            </View>
          </Pressable>
          {showCurrencies && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ alignSelf: "stretch", marginHorizontal: -16 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <Chip
                  key={c}
                  t={t}
                  active={currency === c}
                  label={`${currencySymbol(c).trim()}  ${c}`}
                  accessibilityLabel={c}
                  onPress={() => {
                    pickCurrency(c);
                    setShowCurrencies(false);
                  }}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {padOpen && (
          <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(220)}>
            <NumberPad value={amount} onChange={setAmount} />
          </Animated.View>
        )}

        <GlassField
          t={t}
          value={description}
          onChangeText={setDescription}
          onFocus={() => setPadOpen(false)}
          placeholder={direction === "income" ? "What was it? e.g. Salary" : "What was it for? e.g. Groceries"}
          accessibilityLabel="Description"
          returnKeyType="done"
        />

        <View style={{ gap: 10 }}>
          <Label t={t}>Category</Label>
          {/* One sideways row of equal tiles (icon above a two-line name),
              edge to edge; swipe for the rest of the 25. */}
          <ScrollView
            ref={categoryRowRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -16 }}
            contentContainerStyle={{ gap: TILE_GAP, paddingHorizontal: 16 }}
          >
            {allCategories.map((c) => (
              <CategoryTile
                key={c}
                t={t}
                category={c}
                active={category === c}
                onPress={() => pickCategory(c)}
              />
            ))}
          </ScrollView>
          {autoCategory && (
            // The chip may be folded away, so name it here too.
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Sparkles size={12} color={t.accent.violet} strokeWidth={2.25} />
              <Text style={{ flexShrink: 1, color: t.accent.violet, fontSize: 12 }}>
                {category} — picked from your history
              </Text>
            </View>
          )}
        </View>

        {direction === "expense" && !lockedToGroup && (
          <GlassSegmented
            options={[
              { id: "personal", label: "Just me" },
              { id: "group", label: "Split in a group" },
            ]}
            value={type}
            onChange={(v) => setType(v)}
          />
        )}

        {direction === "expense" && type === "group" && (
          <Glass radius={t.radius.lg} style={{ padding: 16, gap: 16 }}>
            {!lockedToGroup && (
              <View style={{ gap: 10 }}>
                <Label t={t}>Group</Label>
                {groups.length === 0 ? (
                  <Text style={{ color: t.ink.muted, fontSize: 13 }}>
                    No groups yet — create one in the Groups tab first.
                  </Text>
                ) : (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {groups.map((g) => (
                      <Chip
                        key={g._id}
                        t={t}
                        active={groupId === g._id}
                        label={`${g.name}  ·  ${g.members.length}`}
                        accessibilityLabel={`${g.name}, ${g.members.length} members`}
                        onPress={() => setGroupId(g._id)}
                      />
                    ))}
                  </View>
                )}
              </View>
            )}

            {selectedGroup && (
              <>
                {itemOffer && splitMode !== "items" && items.length >= 2 && (
                  <ItemSplitOffer
                    count={items.length}
                    onAccept={() => {
                      setSplitMode("items");
                      setItemOffer(false);
                    }}
                    onDismiss={() => setItemOffer(false)}
                  />
                )}

                <View style={{ gap: 10 }}>
                  <Label t={t}>Paid by</Label>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={{ marginHorizontal: -16 }}
                    contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
                  >
                    {selectedGroup.members
                      // Members who left can't pay NEW expenses, but keep the
                      // current payer visible when editing an old one.
                      .filter((m) => m.isActive || m.userId === paidById)
                      .map((m) => (
                        <Chip
                          key={m.userId}
                          t={t}
                          active={paidById === m.userId}
                          label={
                            (m.userId === user?.userId ? "You" : m.name) +
                            (m.isActive ? "" : " (left)")
                          }
                          leading={<Avatar name={m.name} seed={m.userId} size="xs" guest={m.isGuest} decorative />}
                          onPress={() => {
                            setPaidById(m.userId);
                            setPaidByName(m.name);
                          }}
                        />
                      ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 10 }}>
                  <Label t={t}>Split among · tap to include</Label>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {selectedGroup.members
                      .filter((m) => m.isActive)
                      .map((m) => (
                        <Chip
                          key={m.userId}
                          t={t}
                          active={present.has(m.userId)}
                          label={m.userId === user?.userId ? "You" : m.name}
                          leading={<Avatar name={m.name} seed={m.userId} size="xs" guest={m.isGuest} decorative />}
                          trailing={present.has(m.userId) ? Check : undefined}
                          onPress={() => toggleMember(m.userId)}
                        />
                      ))}
                  </View>
                </View>

                <View style={{ gap: 10 }}>
                  <Label t={t}>How to divide it</Label>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={{ marginHorizontal: -16 }}
                    contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
                  >
                    {SPLIT_MODES.map((m) => (
                      <Chip
                        key={m.id}
                        t={t}
                        active={splitMode === m.id}
                        label={m.label}
                        onPress={() => {
                          setSplitMode(m.id);
                          if (m.id === "items") setItemOffer(false);
                        }}
                      />
                    ))}
                  </ScrollView>
                </View>

                {splitMode === "items" && (
                  <ItemSplit
                    items={items}
                    charges={charges}
                    onItemsChange={setItems}
                    onChargesChange={setCharges}
                    people={splitMembers.map((m) => ({
                      memberId: m.memberId,
                      name: m.name,
                      guest: selectedGroup.members.find((x) => x.userId === m.memberId)?.isGuest,
                    }))}
                    meId={user?.userId}
                    amount={parseAmount(amount)}
                    currency={currency}
                    onUseAmount={(n) => setAmount(String(n))}
                    onFieldFocus={() => setPadOpen(false)}
                  />
                )}

                {splitMode !== "equal" && splitMode !== "items" && (
                  <View style={{ gap: 10 }}>
                    <Label t={t}>{SPLIT_HINT[splitMode]}</Label>
                    {splitMembers.map((m) => (
                      <View key={m.memberId} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <Avatar name={m.name} seed={m.memberId} size="sm" decorative />
                        <Text numberOfLines={1} style={{ flex: 1, color: t.ink.primary, fontSize: 14 }}>
                          {m.name}
                        </Text>
                        <GlassField
                          t={t}
                          value={splitInputs[m.memberId] ?? ""}
                          onChangeText={(v) =>
                            setSplitInputs((prev) => ({ ...prev, [m.memberId]: v }))
                          }
                          onFocus={() => setPadOpen(false)}
                          placeholder="0"
                          keyboardType="decimal-pad"
                          accessibilityLabel={`${m.name}, ${SPLIT_HINT[splitMode]}`}
                          style={{ width: 92 }}
                          inputStyle={{ textAlign: "right" }}
                        />
                        <Text
                          numberOfLines={1}
                          style={{ width: 84, textAlign: "right", color: t.ink.muted, fontSize: 12, fontVariant: ["tabular-nums"] }}
                        >
                          {splitPreview.get(m.memberId) ?? ""}
                        </Text>
                      </View>
                    ))}
                    <Text
                      accessibilityLiveRegion="polite"
                      style={{ color: splitStatus.ok ? t.ink.muted : t.accent.amber, fontSize: 12 }}
                    >
                      {splitStatus.message}
                    </Text>
                  </View>
                )}
              </>
            )}
          </Glass>
        )}

        <Glass radius={t.radius.lg} style={{ padding: 16, gap: 16 }}>
          <View style={{ gap: 10 }}>
            <Label t={t}>Date</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Chip t={t} active={date === today} label="Today" onPress={() => { setDate(today); setShowDate(false); }} />
              <Chip t={t} active={date === yesterday} label="Yesterday" onPress={() => { setDate(yesterday); setShowDate(false); }} />
              <Chip
                t={t}
                active={otherDay}
                icon={CalendarDays}
                label={otherDay ? dayLabel(date) : "Pick a day"}
                accessibilityLabel={otherDay ? `Date, ${dayLabel(date)}. Change` : "Pick a day"}
                onPress={() => {
                  Keyboard.dismiss();
                  setShowDate((v) => !v);
                }}
              />
            </View>
            {showDate && (
              <DateTimePicker
                value={date ? pickerDate(date) : new Date()}
                mode="date"
                display={Platform.OS === "ios" ? "inline" : "default"}
                themeVariant={t.scheme}
                accentColor={t.accent.violet}
                onChange={(e, d) => {
                  setShowDate(false);
                  if (e.type === "set" && d) setDate(localISODate(d));
                }}
              />
            )}
          </View>

          {!isEdit && direction === "expense" && (
            <View style={{ gap: 10 }}>
              <Label t={t}>Repeat</Label>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {(
                  [
                    ["", "Never"],
                    ["weekly", "Weekly"],
                    ["monthly", "Monthly"],
                    ["yearly", "Yearly"],
                  ] as const
                ).map(([val, label]) => (
                  <Chip
                    key={label}
                    t={t}
                    active={repeat === val}
                    label={label}
                    onPress={() => setRepeat(val)}
                  />
                ))}
              </View>
              {repeat !== "" && (
                <Text style={{ color: t.ink.muted, fontSize: 12 }}>
                  {type === "group"
                    ? "Posted again into this group with the same payer and split, and the people in it are told. Manage it under Recurring."
                    : "Posted again automatically. Manage it under Recurring."}
                </Text>
              )}
            </View>
          )}

          {(direction === "income" || type === "personal") && accounts.length > 0 && (
            <View style={{ gap: 10 }}>
              <Label t={t}>Account · optional</Label>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -16 }}
                contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
              >
                <Chip t={t} active={accountId === ""} label="None" onPress={() => setAccountId("")} />
                {accounts.map((a) => (
                  <Chip
                    key={a._id}
                    t={t}
                    active={accountId === a._id}
                    label={a.name}
                    onPress={() => setAccountId(a._id)}
                  />
                ))}
              </ScrollView>
            </View>
          )}

          {type === "personal" && (
            <View style={{ gap: 10 }}>
              <Label t={t}>Your name · optional</Label>
              <GlassField
                t={t}
                value={paidByName}
                onChangeText={setPaidByName}
                onFocus={() => setPadOpen(false)}
                placeholder={user?.name ?? "e.g. Mohit"}
                accessibilityLabel="Your name, optional"
              />
            </View>
          )}
        </Glass>

        {error && (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBox,
              { borderColor: `${t.accent.rose}55`, backgroundColor: `${t.accent.rose}1a` },
            ]}
          >
            <Text style={{ color: t.accent.rose, fontSize: 13, fontWeight: "600" }}>{error}</Text>
          </View>
        )}
      </KeyboardAwareScreen>

      {/* Floats over the form and rides up with the keyboard; the fade lets
          the form scroll softly underneath it. */}
      <KeyboardStickyView
        offset={{ opened: Math.max(insets.bottom - 12, 0) }}
        pointerEvents="box-none"
        style={styles.footerWrap}
      >
        <LinearGradient
          pointerEvents="box-none"
          colors={[`${t.bg}00`, `${t.bg}e6`, t.bg]}
          locations={[0, 0.4, 1]}
          style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}
        >
          {dupe ? (
            <DuplicateWarning
              match={dupe}
              busy={saving}
              onAddAnyway={() => handleSave(true)}
              onCancel={() => setDupe(null)}
            />
          ) : (
            <GradientButton
              label={isEdit ? "Save changes" : direction === "income" ? "Add income" : "Add expense"}
              onPress={() => handleSave()}
              loading={saving}
            />
          )}
        </LinearGradient>
      </KeyboardStickyView>

      {/* Several entries from the AI box: reviewed, then saved together.
          Saving all leaves this screen, so the one below refreshes. */}
      {review && (
        <ReviewDraftsSheet
          key={review.id}
          drafts={review.drafts}
          warnings={review.warnings}
          groups={groups}
          me={{ userId: user?.userId, name: user?.name || paidByName || undefined }}
          authFetch={authFetch}
          onClose={() => setReview(null)}
          onSaved={() => {
            setReview(null);
            leave();
          }}
        />
      )}
    </SafeAreaView>
  );
}

/** Small uppercase label over a group of controls. */
function Label({ t, children }: { t: Theme; children: ReactNode }) {
  return (
    <Text
      style={{
        color: t.ink.muted,
        fontSize: 12,
        fontWeight: "700",
        letterSpacing: 0.8,
        textTransform: "uppercase",
      }}
    >
      {children}
    </Text>
  );
}

/** A glass text field; the text colour is pinned in style (NativeWind skips it on Android). */
function GlassField({
  t,
  style,
  inputStyle,
  ...props
}: Omit<TextInputProps, "style"> & {
  t: Theme;
  /** The glass container. */
  style?: StyleProp<ViewStyle>;
  /** The text inside it. */
  inputStyle?: TextInputProps["style"];
}) {
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: t.glass.fill, borderColor: t.glass.stroke, borderTopColor: t.glass.rim },
        style,
      ]}
    >
      <TextInput
        selectionColor={t.accent.indigo}
        keyboardAppearance={t.scheme}
        placeholderTextColor={t.ink.placeholder}
        {...props}
        style={[{ color: t.ink.primary, fontSize: 16, paddingVertical: 0, minHeight: 24 }, inputStyle]}
      />
    </View>
  );
}

/** A selectable glass chip, at least 44pt tall. */
function Chip({
  t,
  label,
  active,
  onPress,
  tone,
  leading,
  trailing: Trailing,
  icon: Icon,
  accessibilityLabel,
}: {
  t: Theme;
  label: string;
  active: boolean;
  onPress: () => void;
  /** Accent when selected. */
  tone?: string;
  leading?: ReactNode;
  /** A small Lucide mark after the label, e.g. a check on an included member. */
  trailing?: LucideIcon;
  /** A small Lucide icon before the label, e.g. a calendar. */
  icon?: LucideIcon;
  accessibilityLabel?: string;
}) {
  const color = tone ?? t.accent.violet;
  return (
    <Tap
      onPress={() => {
        haptic.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? `${color}2e` : t.glass.fill,
          borderColor: active ? `${color}aa` : t.glass.stroke,
          borderTopColor: active ? color : t.glass.rim,
          opacity: pressed ? 0.75 : 1,
          paddingLeft: leading ? 8 : Icon ? 12 : 14,
        },
      ]}
    >
      {leading}
      {Icon ? <Icon size={15} color={active ? color : t.ink.secondary} strokeWidth={2.25} /> : null}
      <Text
        numberOfLines={1}
        style={{
          color: active ? t.ink.primary : t.ink.secondary,
          fontSize: 13,
          fontWeight: active ? "700" : "500",
          maxWidth: 150,
        }}
      >
        {label}
      </Text>
      {Trailing ? <Trailing size={14} color={color} strokeWidth={3} /> : null}
    </Tap>
  );
}

/** One tile of the category row: icon above a two-line name, fixed width. */
function CategoryTile({
  t,
  category,
  active,
  onPress,
  glyph: Glyph,
  accessibilityLabel,
}: {
  t: Theme;
  category: string;
  active: boolean;
  onPress: () => void;
  /** A Lucide icon shown instead of the category icon (the "All 25" tile). */
  glyph?: LucideIcon;
  accessibilityLabel?: string;
}) {
  const color = Glyph ? t.accent.violet : categoryColor(category);
  return (
    <View style={{ width: TILE_W }}>
      <Tap
        onPress={() => {
          haptic.select();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? category}
        accessibilityState={{ selected: active }}
        style={({ pressed }) => ({
          alignItems: "center",
          gap: 6,
          paddingTop: 10,
          paddingBottom: 8,
          paddingHorizontal: 4,
          minHeight: 92,
          borderRadius: 18,
          borderWidth: StyleSheet.hairlineWidth * 2,
          backgroundColor: active ? `${color}2e` : t.glass.fill,
          borderColor: active ? `${color}aa` : t.glass.stroke,
          borderTopColor: active ? color : t.glass.rim,
          opacity: pressed ? 0.75 : 1,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        })}
      >
        {Glyph ? (
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 13,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: `${color}26`,
            }}
          >
            <Glyph size={20} color={color} strokeWidth={2.25} />
          </View>
        ) : (
          <CategoryBadge category={category} size="md" />
        )}
        <Text
          numberOfLines={2}
          style={{
            textAlign: "center",
            color: active ? t.ink.primary : t.ink.secondary,
            fontSize: 11,
            lineHeight: 14,
            fontWeight: active ? "700" : "500",
          }}
        >
          {category}
        </Text>
      </Tap>
    </View>
  );
}

/** The blinking insertion bar after the amount while the keypad is open. */
function Caret({ color, height }: { color: string; height: number }) {
  const reduce = useReducedMotion();
  const on = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    on.value = withRepeat(
      withSequence(withTiming(0, { duration: 480 }), withTiming(1, { duration: 480 })),
      -1
    );
  }, [reduce, on]);
  const style = useAnimatedStyle(() => ({ opacity: on.value }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: 3, height, borderRadius: 2, backgroundColor: color, marginLeft: 6 }, style]}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  headerSide: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  scanRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderStyle: "dashed",
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingRight: 14,
    paddingLeft: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  amountTap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 76,
    paddingHorizontal: 12,
    maxWidth: "100%",
  },
  currencyPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  field: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  previewList: {
    gap: 4,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  errorBox: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  footerWrap: { position: "absolute", left: 0, right: 0, bottom: 0 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
});
