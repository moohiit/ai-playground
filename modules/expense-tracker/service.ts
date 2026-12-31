import { randomBytes } from "crypto";
import { connectDB } from "@/lib/db";
import { vision } from "@/lib/llm";
import type { JWTPayload } from "@/lib/auth";
import { User } from "@/models/User";
import {
  assertNotDemo,
  isDemoUser,
  DEMO_NO_REGISTERED_PEOPLE,
  REAL_ACCOUNTS_ONLY,
} from "@/lib/demo";
import { ApiError } from "@/lib/apiError";
import mongoose from "mongoose";
import {
  Group,
  Expense,
  UserPrefs,
  Account,
  Transfer,
  Budget,
  RecurringRule,
  Goal,
  Warranty,
  MoneyNote,
  Todo,
  GroupInvite,
  GroupSettlement,
  DebtReminder,
  GroupActivity,
  type ExpenseDoc,
  type MemberDoc,
  type GroupDoc,
  type RecurringRuleDoc,
} from "./models";
import {
  notifyGroupInvite,
  getUserPushConfig,
  checkAndNotifyBudget,
  checkAndNotifyAnomaly,
  notifyGroupExpense,
  notifyGroupPayment,
  notifyGroupSettled,
  notifyGroupReopened,
  notifyGroupExpenseEdited,
  notifyGroupExpenseRemoved,
  notifyDebtReminder,
  notifyDebtNudge,
  notifyGroupDeleted,
  notifyGroupDeleteRequest,
  notifyMoneyNote,
  notifyGroupMemberEvent,
  notifyGroupDigest,
  notifySettleUpSuggestion,
  type ExpenseChange,
} from "./push";
import { evaluateBudget } from "./budget";
import { advance, dueOccurrences, isDue, resumeFrom } from "./recurring";
import { goalProgress } from "./goal";
import { CoachChat } from "./coach/model";

/**
 * Group membership, for authorization.
 *
 * removeMember DEACTIVATES a member who appears in the group's expenses rather
 * than deleting them, so their name survives in old splits — which means a
 * plain `members.some(m => m.userId === id)` still matches someone who was
 * removed. Every access check must ask whether they are *active*.
 *
 * `isActive !== false` rather than `=== true`: member subdocuments written
 * before the field existed have it undefined, and those people are still in
 * the group.
 */
function isActiveMember(
  group: { members: { userId: string; isActive?: boolean }[] },
  userId: string
): boolean {
  return group.members.some((m) => m.userId === userId && m.isActive !== false);
}

/** Mongo filter for the groups a user is still an active member of. Someone
 *  removed from a group must stop seeing its expenses, not just its detail page. */
function activeMemberFilter(userId: string) {
  return { members: { $elemMatch: { userId, isActive: { $ne: false } } } };
}

/**
 * Date-range filter bounds.
 *
 * An expense's `date` is stored as UTC midnight of the day it happened, while
 * the clients build dateFrom/dateTo from LOCAL midnight and send an instant.
 * West of UTC that instant lands *after* the stored midnight, so the first day
 * of every range silently dropped out (and east of UTC the previous evening
 * crept in). Snap both ends to whole UTC days so the range means the days the
 * user picked, wherever they are.
 */
const DAY_MS = 86_400_000;

/**
 * Who to push about activity in a group: active, has an account, and has not
 * muted the group. Every "the group hears about it" call site goes through
 * this, so the mute is honoured in one place.
 */
function notifiableMembers(group: {
  members: readonly Pick<MemberDoc, "userId" | "isActive" | "muted">[];
}): string[] {
  return group.members
    .filter(
      (m) => m.isActive !== false && !m.muted && !m.userId.startsWith("guest:")
    )
    .map((m) => m.userId);
}

/** The slice of an expense that says whose money is on it. */
type MoneyParties = {
  paidBy?: { id: string } | null;
  splits?: readonly { memberId: string; amount: number }[];
};

/**
 * Who an expense concerns: whoever paid it, and everyone carrying a share of
 * it. Pass several versions (before and after an edit) to get everyone any of
 * them touched — someone dropped from a split needs to hear their share went
 * to zero as much as someone added to it.
 */
function involvedIn(...versions: MoneyParties[]): Set<string> {
  const ids = new Set<string>();
  for (const v of versions) {
    if (v.paidBy?.id) ids.add(v.paidBy.id);
    for (const sp of v.splits ?? []) if (sp.amount > 0) ids.add(sp.memberId);
  }
  return ids;
}

/**
 * Who to push about one expense: the notifiable members it actually concerns.
 * A member left out of a split has no money riding on it, so "Rahul added
 * Dinner" is noise to them — and noise is what gets a group muted, taking the
 * pushes that do matter with it. Group-wide events (settling up, reopening,
 * members joining or leaving) still go through plain `notifiableMembers`.
 */
function notifiableInvolved(
  group: Parameters<typeof notifiableMembers>[0],
  ...versions: MoneyParties[]
): string[] {
  const involved = involvedIn(...versions);
  return notifiableMembers(group).filter((id) => involved.has(id));
}

/** "900 INR" — amounts in activity lines, in the group's currency. */
function money(n: number, currency: string) {
  return `${(Math.round(n * 100) / 100).toLocaleString("en", { maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * Record one line on a group's activity timeline. Best effort: a failure here
 * must never fail the action it describes.
 */
async function logActivity(
  groupId: mongoose.Types.ObjectId | string,
  actor: { id: string; name: string },
  kind: string,
  text: string
) {
  try {
    await GroupActivity.create({
      groupId: typeof groupId === "string" ? toObjectId(groupId, "groupId") : groupId,
      actorId: actor.id,
      actorName: actor.name,
      kind,
      text,
    });
  } catch {
    /* the timeline is a convenience */
  }
}

/** The newest entries on a group's timeline, for its members. */
export async function listGroupActivity(groupId: string, auth: JWTPayload, limit = 100) {
  await connectDB();
  const group = await Group.findById(groupId).select("members").lean();
  if (!group || !isActiveMember(group as never, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  const rows = await GroupActivity.find({ groupId: group._id })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 200))
    .lean();
  return rows.map((r) => ({
    _id: r._id.toString(),
    actorId: r.actorId,
    actorName: r.actorName,
    kind: r.kind,
    text: r.text,
    at: r.createdAt,
  }));
}

/**
 * A group as one member should see it: every row, but only their own `muted`
 * flag. Who has silenced a group is nobody else's business.
 */
function forViewer<G extends { members: MemberDoc[] }>(group: G, viewerId: string): G {
  const members = group.members.map((m) => {
    if (m.userId === viewerId) return m;
    const { muted: _muted, ...rest } = m;
    return rest as MemberDoc;
  });
  return { ...group, members };
}

function dayStart(iso: string): Date {
  const d = new Date(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function dayEnd(iso: string): Date {
  const d = new Date(iso);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999)
  );
}

function toObjectId(id: string, label = "ID"): mongoose.Types.ObjectId {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(`Invalid ${label}: ${id}`);
  }
  return new mongoose.Types.ObjectId(id);
}

/**
 * A user's display name is denormalized into group memberships, expense payers,
 * and split entries (captured at write time). When the user renames themselves,
 * those copies go stale — e.g. a group keeps showing the old "Michael" instead
 * of the new "Mohit Patel". Call this after a profile-name change to rewrite
 * every copy for that user. Assumes the DB connection is already open.
 */
/**
 * A user changed their email: bring the copies that groups and pending invites
 * keep into line. Without this the old address lived on in every group they
 * had joined, and anything keyed on it — inviting them from a suggestion,
 * linking a money note — failed with "user not found".
 */
export async function propagateUserEmail(userId: string, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return;
  await Promise.all([
    Group.updateMany(
      { "members.userId": userId },
      { $set: { "members.$[m].email": email } },
      { arrayFilters: [{ "m.userId": userId }] }
    ),
    GroupInvite.updateMany(
      { invitedUserId: userId, status: "pending" },
      { $set: { invitedEmail: email } }
    ),
  ]);
}

export async function propagateUserName(userId: string, rawName: string) {
  const name = rawName.trim();
  if (!name) return;
  await Promise.all([
    Group.updateMany(
      { "members.userId": userId },
      { $set: { "members.$[m].name": name } },
      { arrayFilters: [{ "m.userId": userId }] }
    ),
    Expense.updateMany(
      { "paidBy.id": userId },
      { $set: { "paidBy.name": name } }
    ),
    Expense.updateMany(
      { "splitAmong.memberId": userId },
      { $set: { "splitAmong.$[m].name": name } },
      { arrayFilters: [{ "m.memberId": userId }] }
    ),
    // Settlement records keep their own copy of the payer/payee names, so a
    // rename otherwise left the settled-history "settled via" rows showing the
    // old name forever.
    GroupSettlement.updateMany(
      { "transfers.from.id": userId },
      { $set: { "transfers.$[t].from.name": name } },
      { arrayFilters: [{ "t.from.id": userId }] }
    ),
    GroupSettlement.updateMany(
      { "transfers.to.id": userId },
      { $set: { "transfers.$[t].to.name": name } },
      { arrayFilters: [{ "t.to.id": userId }] }
    ),
    Expense.updateMany(
      { "splits.memberId": userId },
      { $set: { "splits.$[m].name": name } },
      { arrayFilters: [{ "m.memberId": userId }] }
    ),
  ]);
}

// Escape user input before using it inside a RegExp (prevents invalid/abusive patterns).
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Quote a CSV field; also neutralises spreadsheet formula injection (=, +, -, @).
function csvField(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function expensesToCsv(expenses: ExpenseDoc[]): string {
  const headers = [
    "Date",
    "Description",
    "Category",
    "Direction",
    "Type",
    "Paid By",
    "Amount",
    "Currency",
    "Amount (base)",
    "Split Among",
    "Settled",
  ];
  const rows = expenses.map((e) => [
    new Date(e.date).toISOString().slice(0, 10),
    e.description,
    e.category,
    e.direction ?? "expense",
    e.type,
    e.paidBy?.name ?? "",
    e.amount.toFixed(2),
    e.currency ?? "INR",
    (e.amountBase ?? e.amount).toFixed(2),
    (e.splitAmong ?? []).map((m) => m.name).join("; "),
    e.settledAt ? "yes" : "no",
  ]);
  return [headers, ...rows]
    .map((cols) => cols.map(csvField).join(","))
    .join("\r\n");
}
import {
  type CreateGroupInput,
  type CreateExpenseInput,
  type ExpenseFilter,
  type ReportFilter,
  type ScannedReceipt,
  type UpdatePrefsInput,
  type CreateAccountInput,
  type UpdateAccountInput,
  type CreateTransferInput,
  type CreateBudgetInput,
  type UpdateBudgetInput,
  type CreateRecurringInput,
  type UpdateRecurringInput,
  type CreateGoalInput,
  type UpdateGoalInput,
  type ContributeGoalInput,
  type CreateMoneyNoteInput,
  type UpdateMoneyNoteInput,
  type CreateTodoInput,
  type UpdateTodoInput,
  geminiReceiptSchema,
  receiptResultSchema,
  CATEGORIES,
  normalizeExpenseCategory,
  DEFAULT_PREFS,
  INCOME_CATEGORIES,
} from "./schemas";
import {
  calculateSplits,
  splitValuesFromItems,
  itemChargesProblem,
  calculateBalances,
  calculateSettlements,
  type MemberBalance,
  type Settlement,
} from "./balance";
import {
  RECEIPT_SYSTEM_PROMPT,
  RECEIPT_PROMPT,
} from "./prompts";
import { normalizeReceipt } from "./receipt";
import { SPLITZY_FALLBACK_MODELS, SPLITZY_MODEL } from "./aiModels";
import {
  findMatches,
  similarWindow,
  type SimilarEntry,
  type SimilarMatch,
} from "./duplicates";
import { parseSmartEntry } from "./smartEntry";
import { convert } from "./rates";
import { isSupportedCurrency } from "./currencies";
import { projectMonthEnd } from "./forecast";
import {
  detectSubscriptions,
  detectAnomalies,
  type InsightExpense,
} from "./insights";

import { buildCategoryMemory } from "./categoryMemory";
// ── Groups ──────────────────────────────────────────

export async function createGroup(input: CreateGroupInput, auth: JWTPayload) {
  await connectDB();

  let allEmails = [...new Set(input.memberEmails.map((e) => e.toLowerCase()))];
  // A demo account can start a group and fill it with guests, but it cannot
  // invite anyone with an account. Its own address is the one it may name.
  if (allEmails.length > 0 && (await isDemoUser(auth.userId))) {
    if (allEmails.some((e) => e !== auth.email.toLowerCase())) {
      throw new ApiError(403, DEMO_NO_REGISTERED_PEOPLE);
    }
    allEmails = [];
  }
  // Nor can anyone invite one: to other people a demo account is not there.
  const users =
    allEmails.length > 0
      ? await User.find({ email: { $in: allEmails }, ...REAL_ACCOUNTS_ONLY }).lean()
      : [];

  const found = new Set(users.map((u) => u.email));
  const notFound = allEmails.filter((e) => !found.has(e));
  if (notFound.length > 0) {
    throw new Error(
      `These emails are not registered: ${notFound.join(", ")}. They need to create an account first.`
    );
  }

  // Use the creator's live name (the JWT copy can be stale after a rename).
  const creator = await User.findById(auth.userId).lean();

  // Only the creator joins outright. Everyone else is INVITED, exactly as
  // addMember does for an existing group — adding them directly meant anyone
  // who knew your email address could put you in a group without asking, and
  // createExpense then included you in splits by default.
  const group = await Group.create({
    name: input.name,
    description: input.description,
    createdBy: auth.userId,
    // Fixed for the life of the group — see groupCurrency.
    currency: await getBaseCurrency(auth.userId),
    members: [
      {
        userId: auth.userId,
        name: creator?.name ?? auth.name,
        email: creator?.email ?? auth.email,
        isActive: true,
      },
    ],
  });

  const invitees = users.filter((u) => u._id.toString() !== auth.userId);
  const inviterName = creator?.name ?? auth.name;
  const invites = await GroupInvite.insertMany(
    invitees.map((u) => ({
      groupId: group._id,
      groupName: group.name,
      invitedUserId: u._id.toString(),
      invitedEmail: u.email,
      invitedBy: { id: auth.userId, name: inviterName },
    }))
  );

  // Best-effort push — the invites work without it.
  await Promise.all(
    invitees.map((u) =>
      notifyGroupInvite(u._id.toString(), group.name, inviterName).catch(
        () => undefined
      )
    )
  );

  return { ...forViewer(group.toObject(), auth.userId), invitedCount: invites.length };
}

export async function listGroups(auth: JWTPayload) {
  await connectDB();
  const groups = await Group.find(activeMemberFilter(auth.userId)).lean();
  if (groups.length === 0) return [];

  // Ordering follows activity, not age: the group someone just added an
  // expense to belongs on top. `createdAt` (when the entry was recorded)
  // rather than `date` — a backdated expense is not fresh activity.
  const rows = await Expense.aggregate<{ _id: mongoose.Types.ObjectId; lastExpenseAt: Date }>([
    { $match: { groupId: { $in: groups.map((g) => g._id) } } },
    { $group: { _id: "$groupId", lastExpenseAt: { $max: "$createdAt" } } },
  ]);
  const lastById = new Map(
    rows.map((r) => [r._id.toString(), r.lastExpenseAt?.getTime() ?? 0])
  );

  return groups
    .map((g) => {
      const last = lastById.get(g._id.toString()) ?? 0;
      return {
        ...forViewer(g, auth.userId),
        // null for a group with no expenses yet — clients show "no expenses yet".
        lastExpenseAt: last ? new Date(last).toISOString() : null,
      };
    })
    .sort((a, b) => {
      // Groups with no expenses fall back to their own creation time, so a
      // brand-new empty group still surfaces above long-dormant ones.
      const at = a.lastExpenseAt ? Date.parse(a.lastExpenseAt) : new Date(a.createdAt).getTime();
      const bt = b.lastExpenseAt ? Date.parse(b.lastExpenseAt) : new Date(b.createdAt).getTime();
      return bt - at;
    });
}

/**
 * People the user has already shared a group with.
 *
 * Adding someone to a group meant typing their full email address every time,
 * even for the flatmate already in four of your groups. These are the
 * candidates worth suggesting, most-shared first.
 *
 * Guests are left out: they are placeholders with no account and no email, so
 * they cannot be invited to anything.
 */
export async function listKnownPeople(
  auth: JWTPayload,
  opts: { excludeGroupId?: string } = {}
) {
  await connectDB();
  const groups = await Group.find(activeMemberFilter(auth.userId)).lean();

  // Anyone already in the target group is not a suggestion for it.
  const alreadyIn = new Set<string>();
  if (opts.excludeGroupId) {
    const target = groups.find((g) => g._id.toString() === opts.excludeGroupId);
    for (const m of target?.members ?? []) {
      if (m.isActive !== false) alreadyIn.add(m.userId);
    }
  }

  const people = new Map<
    string,
    { userId: string; name: string; email: string; sharedGroups: number }
  >();

  for (const group of groups) {
    for (const m of group.members) {
      if (
        m.userId === auth.userId ||
        m.isGuest ||
        !m.email ||
        alreadyIn.has(m.userId)
      ) {
        continue;
      }
      const entry = people.get(m.userId) ?? {
        userId: m.userId,
        // The freshest copy of the name wins — propagateUserName keeps these
        // in step, but an older group can still hold a stale one.
        name: m.name,
        email: m.email,
        sharedGroups: 0,
      };
      entry.name = m.name;
      entry.sharedGroups += 1;
      people.set(m.userId, entry);
    }
  }

  // The group copies say WHO these people are; what to call them and where to
  // reach them comes from their accounts. A group keeps the name and email a
  // member had when they joined, and the email here is not decoration — it is
  // what gets sent back when a suggestion is picked, so a stale one turns into
  // "user not found". People whose account is gone are not suggestions at all.
  const accounts = await User.find({ _id: { $in: Array.from(people.keys()) } })
    .select("name email")
    .lean();
  const live = new Map(accounts.map((u) => [u._id.toString(), u]));

  return Array.from(people.values())
    .flatMap((p) => {
      const account = live.get(p.userId);
      return account ? [{ ...p, name: account.name, email: account.email }] : [];
    })
    .sort(
      (a, b) => b.sharedGroups - a.sharedGroups || a.name.localeCompare(b.name)
    );
}

export async function getGroup(id: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(id).lean();
  if (!group) throw new Error("Group not found");
  if (!isActiveMember(group, auth.userId)) {
    throw new Error("You are not a member of this group");
  }
  return forViewer(group, auth.userId);
}

export async function updateGroup(
  id: string,
  data: { name?: string; description?: string },
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(id);
  if (!group) throw new Error("Group not found");
  if (group.createdBy !== auth.userId) {
    throw new Error("Only the group creator can update it");
  }
  const renamed = typeof data.name === "string" && data.name !== group.name;
  Object.assign(group, data);
  await group.save();

  // Pending invites carry a copy of the name for the invitee's banner.
  if (renamed) {
    await GroupInvite.updateMany(
      { groupId: group._id, status: "pending" },
      { $set: { groupName: group.name } }
    );
  }
  return forViewer(group.toObject(), auth.userId);
}

// Adding a registered user now sends an INVITE they must accept (in-app +
// push) instead of silently adding them. Guests (no account) are exempt and
// still added directly via addGuestMember.
export async function addMember(
  groupId: string,
  email: string,
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group) throw new Error("Group not found");
  if (!isActiveMember(group, auth.userId)) {
    throw new Error("You are not a member of this group");
  }
  await assertNotDemo(auth.userId, DEMO_NO_REGISTERED_PEOPLE);

  const user = await User.findOne({
    email: email.toLowerCase(),
    ...REAL_ACCOUNTS_ONLY,
  }).lean();
  if (!user) throw new Error("User not found. They need to register first.");
  const invitedUserId = user._id.toString();

  const existing = group.members.find((m) => m.userId === invitedUserId);
  if (existing?.isActive) throw new Error("User is already in this group");
  // (An inactive "left" member also goes through an invite — rejoining is
  // their choice; accepting reactivates their original entry.)

  const pending = await GroupInvite.findOne({
    groupId: group._id,
    invitedUserId,
    status: "pending",
  }).lean();
  if (pending) throw new Error("An invite is already pending for this user");

  const inviter = await User.findById(auth.userId).select("name").lean();
  const invite = await GroupInvite.create({
    groupId: group._id,
    groupName: group.name,
    invitedUserId,
    invitedEmail: user.email,
    invitedBy: { id: auth.userId, name: inviter?.name ?? auth.name },
  });

  // Best-effort push — the invite works without it.
  try {
    await notifyGroupInvite(invitedUserId, group.name, inviter?.name ?? auth.name);
  } catch {
    /* push is optional */
  }

  return { invited: true, invite: invite.toObject() };
}

/** Pending invites addressed to the signed-in user (newest first). */
export async function listMyInvites(auth: JWTPayload) {
  await connectDB();
  const invites = await GroupInvite.find({
    invitedUserId: auth.userId,
    status: "pending",
  })
    .sort({ createdAt: -1 })
    .lean();
  return invites.map((i) => ({ ...i, _id: i._id.toString() }));
}

/**
 * Invite the real person behind a guest. Guests stayed placeholders forever:
 * once Ravi signed up, his history was still filed under "guest Ravi" and he
 * could not see any of it. Accepting this invite hands him the guest's place
 * and every row recorded for them (see takeOverGuest). Someone who is already
 * in the group as themselves is refused — merging two identities is not
 * something to do on their behalf.
 */
export async function inviteGuestToClaim(
  groupId: string,
  guestId: string,
  email: string,
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  const guest = group.members.find((m) => m.userId === guestId && m.isGuest);
  if (!guest) throw new Error("Guest not found in this group");
  await assertNotDemo(
    auth.userId,
    "The demo account can't invite registered people. Create a free account to hand a guest's place to a real person."
  );

  const user = await User.findOne({
    email: email.trim().toLowerCase(),
    ...REAL_ACCOUNTS_ONLY,
  })
    .select("name email")
    .lean();
  if (!user) {
    throw Object.assign(
      new Error("No Splitzy account uses that email — they need to sign up first"),
      { status: 400 }
    );
  }
  const userId = user._id.toString();
  if (group.members.some((m) => m.userId === userId && m.isActive !== false)) {
    throw Object.assign(
      new Error(`${user.name} is already in this group as themselves`),
      { status: 400 }
    );
  }
  const pending = await GroupInvite.findOne({
    groupId: group._id,
    invitedUserId: userId,
    status: "pending",
  }).lean();
  if (pending) throw new Error("An invite is already pending for this user");

  const inviter = await User.findById(auth.userId).select("name").lean();
  const inviterName = inviter?.name ?? auth.name;
  const invite = await GroupInvite.create({
    groupId: group._id,
    groupName: group.name,
    invitedUserId: userId,
    invitedEmail: user.email,
    invitedBy: { id: auth.userId, name: inviterName },
    guestId,
    guestName: guest.name,
  });
  try {
    await notifyGroupInvite(userId, group.name, inviterName);
  } catch {
    /* push is optional */
  }
  return { invited: true, invite: invite.toObject() };
}

/**
 * Move a guest's place and history onto a real account, inside one group.
 * Every reference to the guest id — payer, split members, split values, item
 * assignees, recorded payments — is rewritten, then the member row itself.
 */
async function takeOverGuest(
  group: InstanceType<typeof Group>,
  guestId: string,
  user: { id: string; name: string; email: string }
) {
  const gid = group._id;
  const { id: uid, name } = user;
  await Promise.all([
    Expense.updateMany(
      { groupId: gid, "paidBy.id": guestId },
      { $set: { "paidBy.id": uid, "paidBy.name": name } }
    ),
    Expense.updateMany(
      { groupId: gid, "splitAmong.memberId": guestId },
      { $set: { "splitAmong.$[e].memberId": uid, "splitAmong.$[e].name": name } },
      { arrayFilters: [{ "e.memberId": guestId }] }
    ),
    Expense.updateMany(
      { groupId: gid, "splits.memberId": guestId },
      { $set: { "splits.$[e].memberId": uid, "splits.$[e].name": name } },
      { arrayFilters: [{ "e.memberId": guestId }] }
    ),
    Expense.updateMany(
      { groupId: gid, "splitValues.memberId": guestId },
      { $set: { "splitValues.$[e].memberId": uid } },
      { arrayFilters: [{ "e.memberId": guestId }] }
    ),
    Expense.updateMany(
      { groupId: gid, "items.assignedTo": guestId },
      { $set: { "items.$[].assignedTo.$[a]": uid } },
      { arrayFilters: [{ a: guestId }] }
    ),
    GroupSettlement.updateMany(
      { groupId: gid, "transfers.from.id": guestId },
      { $set: { "transfers.$[t].from.id": uid, "transfers.$[t].from.name": name } },
      { arrayFilters: [{ "t.from.id": guestId }] }
    ),
    GroupSettlement.updateMany(
      { groupId: gid, "transfers.to.id": guestId },
      { $set: { "transfers.$[t].to.id": uid, "transfers.$[t].to.name": name } },
      { arrayFilters: [{ "t.to.id": guestId }] }
    ),
  ]);

  // The account may already have an inactive row here (they left once):
  // reactivate it and drop the guest row; otherwise the guest row becomes them.
  const existing = group.members.find((m) => m.userId === uid);
  if (existing) {
    existing.isActive = true;
    existing.name = name;
    existing.email = user.email;
    group.members = group.members.filter((m) => m.userId !== guestId) as typeof group.members;
  } else {
    const row = group.members.find((m) => m.userId === guestId);
    if (row) {
      row.userId = uid;
      row.name = name;
      row.email = user.email;
      row.isGuest = false;
      row.isActive = true;
    }
  }
}

/** Accept or reject an invite. Accepting joins (or reactivates) the member. */
export async function respondToInvite(
  inviteId: string,
  accept: boolean,
  auth: JWTPayload
) {
  await connectDB();
  // Atomically claim the pending invite (double-tap / two devices safe).
  const invite = await GroupInvite.findOneAndUpdate(
    {
      _id: toObjectId(inviteId, "inviteId"),
      invitedUserId: auth.userId,
      status: "pending",
    },
    {
      $set: {
        status: accept ? "accepted" : "rejected",
        respondedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  if (!invite) throw new Error("Invite not found (it may already be answered)");

  if (!accept) return { status: "rejected" as const };

  // The invite is already claimed at this point. If joining fails — the group
  // was deleted, or the write errors — hand the invite back, or the user is
  // left with an error and no invite: it has dropped out of their pending list
  // for good and only the creator can issue another.
  try {
    const group = await Group.findById(invite.groupId);
    if (!group) throw new Error("That group no longer exists");

    const user = await User.findById(auth.userId).select("name email").lean();
    const guestRow = invite.guestId
      ? group.members.find((m) => m.userId === invite.guestId && m.isGuest)
      : undefined;
    const existing = group.members.find((m) => m.userId === auth.userId);
    if (guestRow && !(existing && existing.isActive !== false)) {
      await takeOverGuest(group, guestRow.userId, {
        id: auth.userId,
        name: user?.name ?? auth.name,
        email: user?.email ?? auth.email,
      });
    } else if (existing) {
      existing.isActive = true;
      if (user) {
        existing.name = user.name;
        existing.email = user.email;
      }
    } else {
      group.members.push({
        userId: auth.userId,
        name: user?.name ?? auth.name,
        email: user?.email ?? auth.email,
        isActive: true,
      });
    }
    await group.save();

    // The group hears who arrived; whoever invited them hears it landed.
    await logActivity(
      group._id,
      { id: auth.userId, name: user?.name ?? auth.name },
      "member-joined",
      guestRow && invite.guestName
        ? `joined and took over ${invite.guestName}'s expenses`
        : "joined the group"
    );
    try {
      const joined = user?.name ?? auth.name;
      const inviterId = invite.invitedBy?.id;
      await notifyGroupMemberEvent({
        memberIds: notifiableMembers(group),
        actorId: auth.userId,
        groupName: group.name,
        groupId: group._id.toString(),
        body: (recipientId) =>
          (recipientId === inviterId
            ? `${joined} accepted your invite to ${group.name}`
            : `${joined} joined ${group.name}`) +
          // The row was renamed by the takeover; the invite kept the old name.
          (guestRow && invite.guestName ? ` and took over ${invite.guestName}'s expenses` : ""),
      });
    } catch {
      /* notifications are optional */
    }
    return { status: "accepted" as const, group: forViewer(group.toObject(), auth.userId) };
  } catch (err) {
    await GroupInvite.updateOne(
      { _id: invite._id, status: "accepted" },
      { $set: { status: "pending", respondedAt: null } }
    ).catch(() => undefined);
    throw err;
  }
}

/** "Mohit added Cal as a guest" — best effort, after the save. */
async function announceGuest(
  group: { _id: { toString(): string }; name: string; members: MemberDoc[] },
  guestName: string,
  auth: JWTPayload
) {
  try {
    const actor = await User.findById(auth.userId).select("name").lean();
    await logActivity(
      group._id.toString(),
      { id: auth.userId, name: actor?.name ?? auth.name },
      "guest-added",
      `added ${guestName} as a guest`
    );
    await notifyGroupMemberEvent({
      memberIds: notifiableMembers(group),
      actorId: auth.userId,
      groupName: group.name,
      groupId: group._id.toString(),
      body: () => `${actor?.name ?? auth.name} added ${guestName} as a guest`,
    });
  } catch {
    /* notifications are optional */
  }
}

export async function addGuestMember(
  groupId: string,
  name: string,
  auth: JWTPayload
) {
  await connectDB();
  const trimmed = name.trim();
  if (!trimmed) throw new Error("A name is required for a guest");

  const group = await Group.findById(groupId);
  if (!group) throw new Error("Group not found");
  if (!isActiveMember(group, auth.userId)) {
    throw new Error("You are not a member of this group");
  }
  // Scoped to GUESTS. Matching on name alone meant that adding a guest called
  // "Rahul" reactivated a removed member of the same name — handing a real
  // account its group access back, silently, from an action that is supposed
  // to create a placeholder.
  const sameName = group.members.find(
    (m) => m.isGuest && m.name.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (sameName) {
    // A guest who "left" (kept for history) can rejoin under the same name.
    if (sameName.isActive) {
      throw new Error("A guest with that name is already in this group");
    }
    sameName.isActive = true;
    await group.save();
    await announceGuest(group, trimmed, auth);
    return forViewer(group.toObject(), auth.userId);
  }

  // A registered member with this name is a different person from a guest of
  // the same name; say so rather than silently creating a confusing duplicate.
  const realMember = group.members.find(
    (m) => !m.isGuest && m.isActive !== false &&
      m.name.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (realMember) {
    throw new Error(
      `${realMember.name} is already a member of this group — add the guest under a different name`
    );
  }

  // Guests have no account: a synthetic userId keyed for splits/balances.
  group.members.push({
    userId: `guest:${randomBytes(9).toString("base64url")}`,
    name: trimmed,
    email: "",
    isActive: true,
    isGuest: true,
  });
  await group.save();
  await announceGuest(group, trimmed, auth);
  return forViewer(group.toObject(), auth.userId);
}

/**
 * A member leaves a group on their own.
 *
 * Only the creator could remove people, so the only way out of a group was to
 * ask them. Leaving is refused while the leaver still owes or is owed money in
 * the active window — walking away from a debt would leave the plan pointing
 * at someone who can no longer settle it. Their past rows stay (as with
 * removeMember they are deactivated, not erased, when they appear in any). A
 * creator who leaves hands the group to the longest-standing active member
 * with an account; if there is none, deleting the group is the way out.
 */
export async function leaveGroup(groupId: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }

  const open = await Expense.find({
    groupId: group._id,
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();
  const mine = calculateBalances(open as ExpenseDoc[]).find(
    (b) => b.memberId === auth.userId
  );
  if (mine && Math.abs(mine.netBalance) > 0.01) {
    const cur = await groupCurrency(group);
    const amt = `${Math.abs(mine.netBalance).toLocaleString("en", { maximumFractionDigits: 2 })} ${cur}`;
    throw Object.assign(
      new Error(
        mine.netBalance < 0
          ? `Settle up before leaving — you still owe ${amt} in this group`
          : `Settle up before leaving — you're still owed ${amt} in this group`
      ),
      { status: 400 }
    );
  }

  let newOwner: { userId: string; name: string } | null = null;
  if (group.createdBy === auth.userId) {
    const heir = group.members.find(
      (m) =>
        m.userId !== auth.userId && m.isActive !== false && !m.userId.startsWith("guest:")
    );
    if (!heir) {
      throw Object.assign(
        new Error("You're the only member with an account — delete the group instead"),
        { status: 400 }
      );
    }
    group.createdBy = heir.userId;
    newOwner = { userId: heir.userId, name: heir.name };
  }

  const leaver = group.members.find((m) => m.userId === auth.userId);
  const leaverName = leaver?.name ?? auth.name;
  const hasExpenses = await Expense.exists({
    groupId: group._id,
    $or: [
      { "paidBy.id": auth.userId },
      { "splitAmong.memberId": auth.userId },
      { "splits.memberId": auth.userId },
    ],
  });
  group.deleteRequests = (group.deleteRequests ?? []).filter(
    (r) => r.userId !== auth.userId
  );
  if (hasExpenses && leaver) {
    leaver.isActive = false;
  } else {
    group.members = group.members.filter(
      (m) => m.userId !== auth.userId
    ) as typeof group.members;
  }
  await group.save();

  await logActivity(
    group._id,
    { id: auth.userId, name: leaverName },
    "member-left",
    newOwner ? `left the group — ${newOwner.name} now manages it` : "left the group"
  );
  try {
    await notifyGroupMemberEvent({
      memberIds: notifiableMembers(group),
      actorId: auth.userId,
      groupName: group.name,
      groupId: group._id.toString(),
      body: (recipientId) =>
        newOwner && recipientId === newOwner.userId
          ? `${leaverName} left ${group.name} — you now manage it`
          : `${leaverName} left ${group.name}`,
    });
  } catch {
    /* notifications are optional */
  }

  return { left: true, newOwnerName: newOwner?.name ?? null };
}

export async function removeMember(
  groupId: string,
  memberId: string,
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group) throw new Error("Group not found");
  if (group.createdBy !== auth.userId) {
    throw new Error("Only the group creator can remove members");
  }
  if (memberId === group.createdBy) {
    throw new Error("The group creator can't be removed — delete the group instead");
  }
  const target = group.members.find((m) => m.userId === memberId);
  if (!target) throw new Error("Member not found in this group");
  const removedName = target.name;
  const removedIsGuest = Boolean(target.isGuest);

  // If the member appears in any of this group's expenses (as payer or in a
  // split), hard-removing them would orphan that history: their name would
  // vanish from Members/balances and editing those expenses would fail
  // validation. Deactivate instead — name & details stay, they're excluded
  // from new splits, and re-adding them reactivates the same entry.
  const hasExpenses = await Expense.exists({
    groupId: group._id,
    $or: [
      { "paidBy.id": memberId },
      { "splitAmong.memberId": memberId },
      { "splits.memberId": memberId },
    ],
  });

  // Someone no longer in the group has no say in whether it is deleted.
  group.deleteRequests = (group.deleteRequests ?? []).filter((r) => r.userId !== memberId);

  if (hasExpenses) {
    const member = group.members.find((m) => m.userId === memberId);
    if (!member) throw new Error("Member not found in this group");
    member.isActive = false;
  } else {
    group.members = group.members.filter(
      (m) => m.userId !== memberId
    ) as typeof group.members;
  }
  await group.save();

  try {
    const actor = await User.findById(auth.userId).select("name").lean();
    const actorName = actor?.name ?? auth.name;
    await logActivity(
      group._id,
      { id: auth.userId, name: actorName },
      "member-removed",
      `removed ${removedName}`
    );
    await Promise.all([
      notifyGroupMemberEvent({
        memberIds: notifiableMembers(group).filter((id) => id !== memberId),
        actorId: auth.userId,
        groupName: group.name,
        groupId: group._id.toString(),
        body: () => `${actorName} removed ${removedName} from ${group.name}`,
      }),
      // Told directly, muted or not: being removed is about them, not the group.
      removedIsGuest
        ? Promise.resolve()
        : notifyGroupMemberEvent({
            memberIds: [memberId],
            actorId: auth.userId,
            groupName: group.name,
            // No groupId: they can no longer open it, so the tap lands on the list.
            body: () => `${actorName} removed you from ${group.name}`,
          }),
    ]);
  } catch {
    /* notifications are optional */
  }
  return forViewer(group.toObject(), auth.userId);
}

export async function deleteGroup(id: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(id);
  if (!group) throw new Error("Group not found");
  if (group.createdBy !== auth.userId) {
    throw new Error("Only the group creator can delete it");
  }
  await Expense.deleteMany({ groupId: id });
  await GroupInvite.deleteMany({ groupId: id });
  await GroupSettlement.deleteMany({ groupId: id });
  await DebtReminder.deleteMany({ groupId: id });
  await GroupActivity.deleteMany({ groupId: id });
  await Group.findByIdAndDelete(id);

  // A group vanishing from someone's list, balances and all, deserves a word.
  try {
    const actor = await User.findById(auth.userId).select("name").lean();
    await notifyGroupDeleted({
      memberIds: group.members.filter((m) => m.isActive !== false).map((m) => m.userId),
      actorId: auth.userId,
      actorName: actor?.name ?? auth.name,
      groupName: group.name,
    });
  } catch {
    /* notifications are optional */
  }
}

// ── Expenses ────────────────────────────────────────

/**
 * Budget-threshold and anomaly notifications for a newly written expense.
 *
 * This used to live in the POST /expenses route, so expenses posted by the
 * recurring cron — rent, EMIs, subscriptions, the largest and most
 * budget-relevant entries there are — silently blew through budgets with no
 * alert. Sitting in the service, every write path gets it.
 *
 * Always best effort: a push failure must never fail the save.
 */
/**
 * Each member's share of an expense, in base currency.
 *
 * Splits are stored in the ENTRY currency, so they are scaled by the same
 * base/entry ratio used everywhere else. Notifications convert from base into
 * each recipient's own currency, so this is the right unit to hand them.
 */
function sharesInBase(expense: {
  amount: number;
  amountBase?: number | null;
  splits?: { memberId: string; amount: number }[];
}): Record<string, number> {
  const baseAmt = expense.amountBase ?? expense.amount;
  const ratio = expense.amount > 0 ? baseAmt / expense.amount : 1;
  const out: Record<string, number> = {};
  for (const sp of expense.splits ?? []) {
    out[sp.memberId] = Math.round(sp.amount * ratio * 100) / 100;
  }
  return out;
}

/**
 * What changed between two versions of an expense.
 *
 * Only fields a group member would care about, and only when they actually
 * moved — "someone edited something" is noise; "amount 700 → 800" is a reason
 * to look. Money stays as raw numbers in the editor's base currency so each
 * recipient's notification can render it in their own. Ordered by significance:
 * the notification only spells out the first few.
 */
function describeExpenseChanges(
  before: {
    amount: number;
    amountBase?: number | null;
    description: string;
    category: string;
    date: Date;
    paidBy?: { id: string; name: string };
    splits?: { memberId: string; name: string }[];
  },
  after: typeof before
): ExpenseChange[] {
  const changes: ExpenseChange[] = [];
  const day = (d: Date) => new Date(d).toISOString().slice(0, 10);

  const beforeBase = before.amountBase ?? before.amount;
  const afterBase = after.amountBase ?? after.amount;
  if (Math.abs(beforeBase - afterBase) > 0.01) {
    changes.push({ kind: "money", label: "amount", from: beforeBase, to: afterBase });
  }
  if (before.description !== after.description) {
    changes.push({
      kind: "text",
      label: "renamed",
      from: before.description,
      to: after.description,
    });
  }
  if (before.paidBy?.id !== after.paidBy?.id) {
    changes.push({
      kind: "text",
      label: "paid by",
      from: before.paidBy?.name ?? "?",
      to: after.paidBy?.name ?? "?",
    });
  }
  const names = (v: typeof before) =>
    (v.splits ?? []).map((sp) => sp.name).sort().join(", ");
  if (names(before) !== names(after)) {
    changes.push({
      kind: "text",
      label: "split",
      from: names(before) || "nobody",
      to: names(after) || "nobody",
    });
  }
  if (before.category !== after.category) {
    changes.push({
      kind: "text",
      label: "category",
      from: before.category,
      to: after.category,
    });
  }
  if (day(before.date) !== day(after.date)) {
    changes.push({ kind: "text", label: "date", from: day(before.date), to: day(after.date) });
  }
  return changes;
}

export async function notifyForExpense(
  userId: string,
  expense: {
    type: string;
    direction?: string;
    category: string;
    amount: number;
    amountBase?: number;
    description: string;
    date?: Date | string;
  }
) {
  if (expense.type !== "personal" || expense.direction !== "expense") return;
  try {
    const config = await getUserPushConfig(userId);
    if (!config) return;
    await Promise.all([
      checkAndNotifyBudget(
        userId,
        config,
        expense.category,
        expense.amountBase ?? expense.amount,
        expense.date ? new Date(expense.date) : new Date()
      ),
      checkAndNotifyAnomaly(
        userId,
        config,
        expense.category,
        expense.amountBase ?? expense.amount,
        expense.description
      ),
    ]);
  } catch {
    /* notifications are optional */
  }
}

export async function createExpense(
  input: CreateExpenseInput,
  auth: JWTPayload
) {
  await connectDB();

  let splitAmong = input.splitAmong ?? [];
  let splits: { memberId: string; name: string; amount: number }[] = [];
  // What the split actually resolved to — for an item split this is derived,
  // so it is not simply what the client sent.
  let resolvedSplitValues: { memberId: string; value: number }[] | undefined;
  // Held beyond the branch so the group can be notified after the write.
  let group: GroupDoc | null = null;

  if (input.type === "group") {
    if (!input.groupId) {
      throw new Error("A group is required for a group expense");
    }
    group = await Group.findById(input.groupId).lean();
    if (!group) throw new Error("Group not found");
    if (!isActiveMember(group, auth.userId)) {
      throw new Error("You are not a member of this group");
    }

    const memberIds = new Set(group.members.map((m) => m.userId));
    if (!memberIds.has(input.paidBy.id)) {
      throw new Error("Payer must be a member of the group");
    }

    if (splitAmong.length === 0) {
      splitAmong = group.members
        .filter((m) => m.isActive)
        .map((m) => ({ memberId: m.userId, name: m.name }));
    } else if (splitAmong.some((s) => !memberIds.has(s.memberId))) {
      throw new Error("Split members must belong to the group");
    }

    // An item split is derived here, never trusted from the client: the
    // values must follow from the lines actually stored on the expense, or the
    // receipt and the division could disagree.
    const mode = input.splitMode ?? "equal";
    // Listed charges make the receipt the whole bill: it has to add up.
    if (mode === "items") {
      const problem = itemChargesProblem(input.amount, input.items ?? [], input.charges);
      if (problem) throw new Error(problem);
    }
    const values =
      mode === "items"
        ? splitValuesFromItems(input.amount, input.items ?? [], splitAmong)
        : input.splitValues;
    splits = calculateSplits(input.amount, splitAmong, mode, values);
    resolvedSplitValues = values;
  } else {
    // Personal expenses never carry a group or splits.
    splitAmong = [];
  }

  // Currency: a group row is kept in the GROUP's currency (so every member's
  // rows add up in one unit); a personal row in the creator's base. The entry
  // currency defaults to whichever of those applies. amountBase is frozen now.
  const { baseCurrency } = await getPrefs(auth);
  const keepIn = group ? await groupCurrency(group) : baseCurrency;
  const currency = input.currency ?? keepIn;
  const amountBase = await convert(input.amount, currency, keepIn);

  // Account (personal-only, D-6): verify it belongs to the user before linking.
  const accountId =
    input.type === "personal"
      ? await resolveAccountId(input.accountId, auth.userId)
      : null;

  const expense = await Expense.create({
    type: input.type,
    direction: input.direction ?? "expense",
    groupId: input.type === "group" ? input.groupId ?? null : null,
    createdBy: auth.userId,
    paidBy: input.paidBy,
    amount: input.amount,
    currency,
    amountBase,
    accountId,
    description: input.description,
    // An older app may still send "Other"; it is stored as Miscellaneous.
    category:
      (input.direction ?? "expense") === "expense"
        ? normalizeExpenseCategory(input.category)
        : input.category,
    date: new Date(input.date),
    splitAmong,
    splits,
    splitMode: input.type === "group" ? input.splitMode ?? "equal" : "equal",
    splitValues: input.type === "group" ? resolvedSplitValues ?? [] : [],
    items: input.items ?? [],
    charges: input.charges ?? [],
  });

  const created = expense.toObject();
  await notifyForExpense(auth.userId, created);

  // Tell the rest of the group. Best effort — a push failure must never fail
  // the save, and the group was already loaded above.
  if (created.type === "group" && group) {
    try {
      // Whoever ADDED it, not whoever paid: Mohit logging a bill Rahul paid
      // should read "Mohit added". The JWT copy of a name can be stale.
      const actor = await User.findById(auth.userId).select("name").lean();
      // Three times the group's recent median, with enough history to have a
      // median at all: an extra zero, or a genuinely big spend, either way
      // worth a second look before anyone reconciles against it.
      let unusual = false;
      const prior = await Expense.find({
        groupId: group._id,
        type: "group",
        isSettlement: { $ne: true },
        _id: { $ne: expense._id },
        createdAt: { $gte: new Date(Date.now() - 90 * DAY_MS) },
      })
        .select("amount amountBase")
        .lean();
      if (prior.length >= 5) {
        const sorted = prior.map((e) => e.amountBase ?? e.amount).sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        unusual = median > 0 && (created.amountBase ?? created.amount) >= 3 * median;
      }
      await logActivity(
        group._id,
        { id: auth.userId, name: actor?.name ?? auth.name },
        "expense-added",
        `added "${created.description}" — ${money(created.amountBase ?? created.amount, keepIn)}`
      );
      await notifyGroupExpense({
        memberIds: notifiableInvolved(group, created),
        actorId: auth.userId,
        actorName: actor?.name ?? auth.name,
        groupName: group.name,
        groupId: group._id.toString(),
        description: created.description,
        amountBase: created.amountBase ?? created.amount,
        currency: keepIn,
        sharesBase: sharesInBase(created),
        unusual,
      });
    } catch {
      /* notifications are optional */
    }
  }

  // "Repeat": the entry also becomes a recurring rule that posts the same
  // expense — for a group, the same payer and split — each period from the
  // next one on. The rule is the creator's; the occurrences are the group's.
  if (input.repeat && created.direction === "expense") {
    const isGroup = created.type === "group";
    const itemsMode = created.splitMode === "items";
    const rule = await RecurringRule.create({
      userId: auth.userId,
      template: {
        amount: created.amount,
        currency: created.currency,
        category: created.category,
        description: created.description,
        direction: "expense",
        accountId: isGroup ? null : created.accountId ?? null,
        groupId: isGroup ? created.groupId : null,
        paidBy: isGroup ? created.paidBy : null,
        splitAmong: isGroup ? created.splitAmong : [],
        // An item split is frozen as the amounts it produced.
        splitMode: !isGroup
          ? "equal"
          : created.splitMode === "items"
            ? "exact"
            : created.splitMode ?? "equal",
        splitValues: isGroup
          ? itemsMode
            ? (created.splits ?? []).map((sp) => ({ memberId: sp.memberId, value: sp.amount }))
            : created.splitValues ?? []
          : [],
      },
      cadence: input.repeat,
      nextRunAt: advance(new Date(created.date), input.repeat),
      autoPost: true,
      endDate: null,
    });
    await Expense.updateOne({ _id: created._id }, { $set: { recurringId: rule._id } });
    return { ...created, recurringId: rule._id };
  }

  return created;
}

// "Only mine": personal entries (always wholly mine) plus group entries I am
// actually split into. A group entry split among other members only costs me
// nothing, so it drops out.
function mineClause(userId: string) {
  return {
    $or: [
      { type: "personal", createdBy: userId },
      { "splits.memberId": userId },
    ],
  };
}

// Smart search amount bounds ("over 500"), inclusive at both ends. They are
// compared with the figure a row shows: amountBase, or amount on rows written
// before amountBase existed (null or absent there). The list, its count, the
// CSV export and getSummary all use this one clause, so they agree.
function amountRangeClause(min?: number, max?: number): Record<string, unknown> | null {
  const range: Record<string, number> = {};
  if (typeof min === "number") range.$gte = min;
  if (typeof max === "number") range.$lte = max;
  if (Object.keys(range).length === 0) return null;
  return { $or: [{ amountBase: range }, { amountBase: null, amount: range }] };
}

// Shared query builder for the expense list + CSV export, so both apply identical
// scoping/filtering. Verifies group access; does NOT page (callers add skip/limit).
type ExpenseQueryFilter = Pick<
  ExpenseFilter,
  | "groupId"
  | "type"
  | "direction"
  | "category"
  | "q"
  | "dateFrom"
  | "dateTo"
  | "amountMin"
  | "amountMax"
  | "settled"
> & { mine?: "true" | "false"; includeSettlements?: "true" | "false" };

async function buildExpenseQuery(
  filter: ExpenseQueryFilter,
  auth: JWTPayload
): Promise<Record<string, unknown>> {
  if (filter.groupId) {
    const group = await Group.findById(filter.groupId).lean();
    if (!group || !isActiveMember(group, auth.userId)) {
      throw new Error("Group not found or access denied");
    }
  }

  const query: Record<string, unknown> = {};

  // Settlement payments are balance entries, not spending. getSummary drops
  // them (`match.isSettlement = { $ne: true }`), so the list, its count and
  // the CSV export must drop them as well — otherwise the header total and
  // the rows underneath describe different sets of entries, and a repayment
  // received shows up as if the recipient had spent it.
  if (filter.includeSettlements !== "true") {
    query.isSettlement = { $ne: true };
  }

  if (filter.groupId) {
    query.groupId = filter.groupId;
  } else if (filter.type === "personal") {
    query.createdBy = auth.userId;
    query.type = "personal";
  } else if (filter.type === "group") {
    const userGroups = await Group.find(
      activeMemberFilter(auth.userId),
      { _id: 1 }
    ).lean();
    query.groupId = { $in: userGroups.map((g) => g._id) };
  } else {
    const userGroups = await Group.find(
      activeMemberFilter(auth.userId),
      { _id: 1 }
    ).lean();
    query.$or = [
      { createdBy: auth.userId, type: "personal" },
      { groupId: { $in: userGroups.map((g) => g._id) } },
    ];
  }

  if (filter.settled === "true") {
    query.settledAt = { $ne: null, $exists: true };
  } else if (filter.settled === "false") {
    query.$and = [
      ...(Array.isArray(query.$and) ? query.$and : []),
      { $or: [{ settledAt: null }, { settledAt: { $exists: false } }] },
    ];
  }

  // Direction filter. Pre-1A rows have no `direction` field, so "expense" also
  // matches missing/null. "all" (or undefined) applies no direction constraint.
  if (filter.direction === "income") {
    query.direction = "income";
  } else if (filter.direction === "expense") {
    query.$and = [
      ...(Array.isArray(query.$and) ? query.$and : []),
      { $or: [{ direction: "expense" }, { direction: { $exists: false } }, { direction: null }] },
    ];
  }

  if (filter.mine === "true") {
    query.$and = [
      ...(Array.isArray(query.$and) ? query.$and : []),
      mineClause(auth.userId),
    ];
  }

  if (filter.category) query.category = filter.category;
  if (filter.q) {
    // Case-insensitive substring search across description, line items, and category.
    // Regex (not a $text index) so partial words match ("coff" → "coffee") with no migration.
    const rx = new RegExp(escapeRegex(filter.q), "i");
    query.$and = [
      ...(Array.isArray(query.$and) ? query.$and : []),
      { $or: [{ description: rx }, { "items.name": rx }, { category: rx }] },
    ];
  }
  if (filter.dateFrom || filter.dateTo) {
    query.date = {};
    if (filter.dateFrom)
      (query.date as Record<string, unknown>).$gte = dayStart(filter.dateFrom);
    if (filter.dateTo)
      (query.date as Record<string, unknown>).$lte = dayEnd(filter.dateTo);
  }
  const amountClause = amountRangeClause(filter.amountMin, filter.amountMax);
  if (amountClause) {
    query.$and = [...(Array.isArray(query.$and) ? query.$and : []), amountClause];
  }

  return query;
}

export async function listExpenses(
  filter: ExpenseFilter,
  auth: JWTPayload
) {
  await connectDB();
  const query = await buildExpenseQuery(filter, auth);

  const skip = (filter.page - 1) * filter.limit;
  const [expenses, total] = await Promise.all([
    Expense.find(query)
      // Newest expense date first; within the same day, most-recently-added
      // first. createdAt (then _id) is a stable tiebreaker so ordering is
      // deterministic and pagination doesn't shuffle same-date rows.
      .sort({ date: -1, createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(filter.limit)
      .lean(),
    Expense.countDocuments(query),
  ]);

  return {
    expenses,
    total,
    page: filter.page,
    totalPages: Math.ceil(total / filter.limit),
  };
}

// Hard cap on a single CSV export to bound memory/response size.
const CSV_EXPORT_LIMIT = 5000;

export async function exportExpensesCsv(
  filter: ExpenseQueryFilter,
  auth: JWTPayload
): Promise<string> {
  await connectDB();
  const query = await buildExpenseQuery(filter, auth);
  const expenses = await Expense.find(query)
    .sort({ date: -1, createdAt: -1, _id: -1 })
    .limit(CSV_EXPORT_LIMIT)
    .lean();
  return expensesToCsv(expenses);
}

export async function updateExpense(
  id: string,
  input: Partial<CreateExpenseInput>,
  auth: JWTPayload
) {
  await connectDB();
  const expense = await Expense.findById(id);
  if (!expense) throw new Error("Expense not found");

  // Snapshot before any field is touched — the notification below reports what
  // moved, and by then the document holds only the new values.
  const beforeGroupId =
    expense.type === "group" && expense.groupId
      ? expense.groupId.toString()
      : null;
  const before = {
    type: expense.type,
    direction: expense.direction,
    amount: expense.amount,
    amountBase: expense.amountBase,
    description: expense.description,
    category: expense.category,
    date: expense.date,
    paidBy: expense.paidBy ? { ...expense.paidBy } : undefined,
    splits: (expense.splits ?? []).map((sp) => ({
      memberId: sp.memberId,
      name: sp.name,
      amount: sp.amount,
    })),
  };

  // 1. Authorize access to the expense as it currently exists.
  if (expense.type === "group" && expense.groupId) {
    const group = await Group.findById(expense.groupId).lean();
    if (!group || !isActiveMember(group, auth.userId)) {
      throw new Error("Access denied");
    }
  } else if (expense.createdBy !== auth.userId) {
    throw new Error("Access denied");
  }

  // Settled rows are part of a recorded settlement — editing them would
  // silently rewrite settlement history (getSettlementHistory re-reads live
  // rows) without resetting settledAt.
  if (expense.settledAt) {
    throw new Error(
      "This expense is already settled — settled records can't be edited"
    );
  }

  // 2. Determine the effective target (direction/type/group) after this update.
  // Income is personal-only (D-6), so it always forces type "personal".
  const newDirection = input.direction ?? expense.direction ?? "expense";
  const newType =
    newDirection === "income" ? "personal" : input.type ?? expense.type;
  const currentGroupId = expense.groupId ? expense.groupId.toString() : null;
  const newGroupId =
    input.groupId !== undefined ? input.groupId || null : currentGroupId;
  const movingOrConverting =
    newType !== expense.type || (newGroupId ?? null) !== currentGroupId;

  // Only the original creator may move/convert an expense across personal/groups.
  if (movingOrConverting && expense.createdBy !== auth.userId) {
    throw new Error("Only the creator can move this expense");
  }

  if (newType === "group") {
    if (!newGroupId) throw new Error("A group is required for a group expense");
    // 3. Re-authorize against the TARGET group + validate payer/split members.
    const target = await Group.findById(newGroupId).lean();
    if (!target || !isActiveMember(target, auth.userId)) {
      throw new Error("Access denied");
    }
    const memberIds = new Set(target.members.map((m) => m.userId));

    const splitAmong = (input.splitAmong ??
      (expense.splitAmong as { memberId: string; name: string }[])) as {
      memberId: string;
      name: string;
    }[];
    const payer = input.paidBy ?? expense.paidBy;
    if (payer && !memberIds.has(payer.id)) {
      throw new Error("Payer must be a member of the group");
    }
    for (const s of splitAmong ?? []) {
      if (!memberIds.has(s.memberId)) {
        throw new Error("Split members must belong to the group");
      }
    }

    const amount = input.amount ?? expense.amount;
    // A partial update may change the amount, the members, the mode or the
    // values independently — fall back to what is stored for whatever it does
    // not carry, then recompute from the combination. Editing the amount of a
    // percentage split has to redistribute; editing it on an EXACT split
    // cannot, because the stored amounts no longer add up, so that falls back
    // to an equal division rather than silently keeping stale numbers.
    const splitMode = input.splitMode ?? expense.splitMode ?? "equal";
    const amountChanged =
      input.amount !== undefined && input.amount !== expense.amount;

    let effectiveMode = splitMode;
    let effectiveValues: { memberId: string; value: number }[] | undefined;

    if (splitMode === "items") {
      // Always re-derived from the lines being stored, so editing an item's
      // price or reassigning it redistributes without the client resending
      // anything.
      const items = (input.items ??
        (expense.items as { price: number; quantity?: number; assignedTo?: string[] }[])) ??
        [];
      // Charges sent with the edit must add up with the lines. Stored ones
      // the request didn't mention may have been outdated by it — an app
      // that predates charges changing the amount or a line — and then no
      // longer describe the bill: they are dropped, and the lines divide the
      // amount as they did before charges existed.
      const charges = input.charges ?? (expense.charges as { label: string; amount: number }[] | undefined);
      const problem = itemChargesProblem(amount, items, charges);
      if (problem && input.charges !== undefined) throw new Error(problem);
      if (problem) expense.charges = [] as typeof expense.charges;
      effectiveValues = splitValuesFromItems(amount, items, splitAmong ?? []);
    } else {
      const stored = expense.splitValues as
        | { memberId: string; value: number }[]
        | undefined;
      const splitValues = input.splitValues ?? stored;
      // Changing the amount of an EXACT split without resending the values
      // leaves numbers that no longer add up, so fall back to an equal
      // division rather than keeping them.
      const staleExact =
        splitMode === "exact" && amountChanged && input.splitValues === undefined;
      effectiveMode = staleExact ? "equal" : splitMode;
      effectiveValues = staleExact ? undefined : splitValues;

      // The schema only checks exact amounts against the total when the
      // request carries `amount`. An edit that sends new values alone, or
      // changes who is in the split, slipped past it and saved shares that
      // never net to zero. Check what will actually be stored.
      if (effectiveMode === "exact") {
        const inSplit = new Set((splitAmong ?? []).map((m) => m.memberId));
        const total = (effectiveValues ?? [])
          .filter((v) => inSplit.has(v.memberId))
          .reduce((sum, v) => sum + v.value, 0);
        if (Math.abs(total - amount) > 0.01 + 1e-9) {
          throw new Error(
            `The amounts must add up to ${amount} (they add up to ${
              Math.round(total * 100) / 100
            })`
          );
        }
      }
    }

    expense.splitAmong = splitAmong as typeof expense.splitAmong;
    expense.splits = calculateSplits(
      amount,
      splitAmong ?? [],
      effectiveMode,
      effectiveValues
    );
    expense.splitMode = effectiveMode;
    expense.splitValues = (effectiveValues ??
      []) as typeof expense.splitValues;
    expense.groupId = toObjectId(newGroupId, "groupId");
  } else {
    // Personal expenses carry no group / splits.
    expense.groupId = null;
    expense.splitAmong = [] as typeof expense.splitAmong;
    expense.splits = [];
    expense.splitMode = "equal";
    expense.splitValues = [] as typeof expense.splitValues;
  }

  if (input.amount !== undefined) expense.amount = input.amount;
  // The lines (with who had them) and charges are stored as sent, so the
  // next edit reopens the split that was saved. Lines used to be read for
  // the shares and then dropped, leaving the old assignments behind.
  if (input.items !== undefined) expense.items = input.items as typeof expense.items;
  if (input.charges !== undefined) expense.charges = input.charges as typeof expense.charges;
  if (input.description !== undefined) expense.description = input.description;
  if (input.category !== undefined)
    expense.category =
      newDirection === "expense" ? normalizeExpenseCategory(input.category) : input.category;
  if (input.date !== undefined) expense.date = new Date(input.date);
  if (input.paidBy !== undefined) expense.paidBy = input.paidBy;
  expense.type = newType;
  expense.direction = newDirection;

  // Re-freeze amountBase whenever the amount, currency or home of the row
  // changes (or backfill a pre-1B row). A group row is kept in its group's
  // currency, a personal row in the CREATOR's base — never the editor's, as
  // any member can edit a group row. Moving a row between groups, or between
  // personal and a group, changes the currency it is kept in.
  const keepIn =
    newType === "group" && newGroupId
      ? await groupCurrency(
          (await Group.findById(newGroupId).select("createdBy currency").lean()) ?? {
            _id: toObjectId(newGroupId, "groupId"),
            createdBy: expense.createdBy,
          }
        )
      : await getBaseCurrency(expense.createdBy);
  const newCurrency = input.currency ?? expense.currency ?? keepIn;
  expense.currency = newCurrency;
  if (
    input.amount !== undefined ||
    input.currency !== undefined ||
    movingOrConverting ||
    expense.amountBase == null
  ) {
    expense.amountBase = await convert(expense.amount, newCurrency, keepIn);
  }

  // Account link (personal-only). Group expenses never carry an account.
  if (newType !== "personal") {
    expense.accountId = null;
  } else if (input.accountId !== undefined) {
    expense.accountId = await resolveAccountId(input.accountId, auth.userId);
  }

  // Guard: a row marked income must carry an income category (covers partial
  // PATCHes that flip direction without resending a matching category).
  if (
    newDirection === "income" &&
    !(INCOME_CATEGORIES as readonly string[]).includes(expense.category)
  ) {
    throw new Error("Income must use an income category");
  }
  // Mirror guard: flipping income → expense used to keep the income category
  // (e.g. a "Salary" spending row), polluting byCategory and never matching
  // any category budget.
  if (
    newDirection === "expense" &&
    !(CATEGORIES as readonly string[]).includes(expense.category)
  ) {
    throw new Error("Spending must use an expense category");
  }

  await expense.save();
  const saved = expense.toObject();

  // Tell the group(s) what moved. An edit is arguably more disruptive than a
  // new expense: the number someone already reconciled against just changed.
  await notifyExpenseEdit(auth, before, beforeGroupId, saved);

  // A personal expense edited past a budget line is as much news as a new
  // one; only the change is judged, so a typo fix never re-alerts.
  if (saved.type === "personal" && saved.direction === "expense") {
    try {
      const config = await getUserPushConfig(saved.createdBy);
      if (config) {
        await checkAndNotifyBudget(
          saved.createdBy,
          config,
          saved.category,
          saved.amountBase ?? saved.amount,
          new Date(saved.date),
          {
            category: before.category,
            date: before.date,
            amountBase: before.amountBase ?? before.amount,
            counted:
              before.type === "personal" && (before.direction ?? "expense") === "expense",
          }
        );
      }
    } catch {
      /* notifications are optional */
    }
  }

  return saved;
}

/**
 * Best effort; never fails the save. Three shapes of edit, as a group sees it:
 *  - still in the same group -> "edited": what changed, and by whom
 *  - left the group          -> "moved out", so the balances it leaves behind
 *                               are explained (to personal, or to another
 *                               group, which is then told "added")
 *  - arrived from personal   -> "added"
 */
async function notifyExpenseEdit(
  auth: JWTPayload,
  before: Parameters<typeof describeExpenseChanges>[0] & {
    splits?: { memberId: string; name: string; amount: number }[];
  },
  beforeGroupId: string | null,
  saved: Parameters<typeof describeExpenseChanges>[1] & {
    type: string;
    groupId?: { toString(): string } | null;
    createdBy: string;
    splits?: { memberId: string; name: string; amount: number }[];
  }
) {
  const afterGroupId =
    saved.type === "group" && saved.groupId ? saved.groupId.toString() : null;
  if (!beforeGroupId && !afterGroupId) return;

  try {
    // amountBase and the split shares are kept in each GROUP's currency, so
    // that is what the notifications convert from for each reader.
    const actor = await User.findById(auth.userId).select("name").lean();
    const actorName = actor?.name ?? auth.name;

    if (beforeGroupId && beforeGroupId === afterGroupId) {
      const group = await Group.findById(afterGroupId).lean();
      if (!group) return;
      {
        const cur = await groupCurrency(group);
        const parts = describeExpenseChanges(before, saved)
          .slice(0, 4)
          .map((c) =>
            c.kind === "money"
              ? `${c.label} ${money(c.from, cur)} → ${money(c.to, cur)}`
              : `${c.label} ${c.from} → ${c.to}`
          );
        if (parts.length > 0) {
          await logActivity(
            group._id,
            { id: auth.userId, name: actorName },
            "expense-edited",
            `edited "${saved.description}": ${parts.join(", ")}`
          );
        }
      }
      await notifyGroupExpenseEdited({
        // Before AND after: whoever the edit dropped from the split hears that
        // their share went to zero; whoever it added hears what they now owe.
        memberIds: notifiableInvolved(group, before, saved),
        actorId: auth.userId,
        actorName,
        groupName: group.name,
        groupId: group._id.toString(),
        description: saved.description,
        changes: describeExpenseChanges(before, saved),
        amountBase: saved.amountBase ?? saved.amount,
        currency: await groupCurrency(group),
        sharesBefore: sharesInBase(before),
        sharesAfter: sharesInBase(saved),
      });
      return;
    }

    if (beforeGroupId) {
      const old = await Group.findById(beforeGroupId).lean();
      if (old) {
        await logActivity(
          old._id,
          { id: auth.userId, name: actorName },
          "expense-removed",
          `moved "${before.description}" out of the group`
        );
        await notifyGroupExpenseRemoved({
          memberIds: notifiableInvolved(old, before),
          actorId: auth.userId,
          actorName,
          groupName: old.name,
          groupId: old._id.toString(),
          description: before.description,
          amountBase: before.amountBase ?? before.amount,
          currency: await groupCurrency(old),
          sharesBase: sharesInBase(before),
          reason: "moved",
        });
      }
    }

    if (afterGroupId) {
      const target = await Group.findById(afterGroupId).lean();
      if (target) {
        await logActivity(
          target._id,
          { id: auth.userId, name: actorName },
          "expense-added",
          `added "${saved.description}" — ${money(saved.amountBase ?? saved.amount, await groupCurrency(target))}`
        );
        await notifyGroupExpense({
          memberIds: notifiableInvolved(target, saved),
          actorId: auth.userId,
          actorName,
          groupName: target.name,
          groupId: target._id.toString(),
          description: saved.description,
          amountBase: saved.amountBase ?? saved.amount,
          currency: await groupCurrency(target),
          sharesBase: sharesInBase(saved),
        });
      }
    }
  } catch {
    /* notifications are optional */
  }
}

export async function deleteExpense(id: string, auth: JWTPayload) {
  await connectDB();
  const expense = await Expense.findById(id);
  if (!expense) throw new Error("Expense not found");

  if (expense.type === "group" && expense.groupId) {
    const group = await Group.findById(expense.groupId).lean();
    if (!group || !isActiveMember(group, auth.userId)) {
      throw new Error("Access denied");
    }
  } else if (expense.createdBy !== auth.userId) {
    throw new Error("Access denied");
  }

  // Settled rows belong to a recorded settlement batch. Editing one is already
  // refused (updateExpense); deleting one silently rewrote the same history,
  // because getSettlementHistory re-reads the live rows to rebuild each batch's
  // Paid/Share table.
  if (expense.settledAt) {
    throw new Error(
      "This expense is already settled — settled records can't be deleted"
    );
  }

  const removed = expense.toObject();
  await Expense.findByIdAndDelete(id);

  // A vanished expense changes everyone's balance as surely as a new one.
  if (removed.type === "group" && removed.groupId) {
    try {
      const group = await Group.findById(removed.groupId).lean();
      if (group) {
        const keptIn = await groupCurrency(group);
        const actor = await User.findById(auth.userId).select("name").lean();
        await logActivity(
          group._id,
          { id: auth.userId, name: actor?.name ?? auth.name },
          "expense-removed",
          `deleted "${removed.description}" (${money(removed.amountBase ?? removed.amount, keptIn)})`
        );
        await notifyGroupExpenseRemoved({
          memberIds: notifiableInvolved(group, removed),
          actorId: auth.userId,
          actorName: actor?.name ?? auth.name,
          groupName: group.name,
          groupId: group._id.toString(),
          description: removed.description,
          amountBase: removed.amountBase ?? removed.amount,
          currency: keptIn,
          sharesBase: sharesInBase(removed),
          reason: "deleted",
        });
      }
    } catch {
      /* notifications are optional */
    }
  }
}

// ── Duplicate warning ───────────────────────────────

const SIMILAR_CANDIDATE_LIMIT = 300;

/**
 * For each entry about to be saved, the saved expense it seems to repeat (at
 * most one, the closest). The rule itself lives in duplicates.ts; this loads
 * the rows it can apply to: the caller's own personal entries, and the groups
 * named that the caller is an active member of. A group they are not in (or
 * an id that isn't one) simply has no match: the check is advisory, and it
 * must not say whether such a group exists.
 */
export async function findSimilarExpenses(
  entries: SimilarEntry[],
  auth: JWTPayload
): Promise<SimilarMatch[]> {
  await connectDB();

  const askedGroups = [
    ...new Set(
      entries
        .map((e) => e.groupId)
        .filter((id): id is string => !!id && mongoose.isValidObjectId(id))
    ),
  ];
  const groups =
    askedGroups.length > 0
      ? await Group.find(
          { _id: { $in: askedGroups }, ...activeMemberFilter(auth.userId) },
          { name: 1 }
        ).lean()
      : [];
  const groupNames = new Map(groups.map((g) => [String(g._id), g.name]));

  // One clause per entry: its scope, its amount and the three days around it.
  // Direction, currency and the description are left to the rule.
  const clauses: Record<string, unknown>[] = [];
  for (const e of entries) {
    const window = similarWindow(e.date);
    if (!window) continue;
    if (e.groupId && !groupNames.has(e.groupId)) continue;
    clauses.push({
      ...(e.groupId
        ? { groupId: toObjectId(e.groupId, "group") }
        : { type: "personal", createdBy: auth.userId }),
      amount: { $gte: e.amount - 0.015, $lte: e.amount + 0.015 },
      date: { $gte: window.from, $lte: window.to },
    });
  }
  if (clauses.length === 0) return [];

  const rows = await Expense.find(
    { isSettlement: { $ne: true }, $or: clauses },
    {
      type: 1,
      direction: 1,
      groupId: 1,
      createdBy: 1,
      amount: 1,
      currency: 1,
      description: 1,
      date: 1,
      isSettlement: 1,
      createdAt: 1,
    }
  )
    .sort({ date: -1, createdAt: -1 })
    .limit(SIMILAR_CANDIDATE_LIMIT)
    .lean();

  return findMatches(entries, rows, {
    userId: auth.userId,
    groupIds: new Set(groupNames.keys()),
  }).map(({ index, expense }) => {
    const groupName =
      expense.type === "group" && expense.groupId
        ? groupNames.get(String(expense.groupId))
        : undefined;
    return {
      index,
      expense: {
        _id: String(expense._id),
        description: expense.description,
        amount: expense.amount,
        currency: expense.currency ?? "INR",
        date: new Date(expense.date).toISOString(),
        type: expense.type,
        ...(groupName ? { groupName } : {}),
      },
    };
  });
}

// ── Receipt scanning ────────────────────────────────

// One model call per image, whether it turns out to be a receipt or a payment
// confirmation screen (Google Pay, PhonePe, Paytm, BHIM, a bank's app): the
// reply says which.
export async function scanReceipt(
  imageBase64: string,
  mimeType: string
): Promise<ScannedReceipt> {
  const raw = await vision({
    prompt: RECEIPT_PROMPT,
    imageBase64,
    mimeType,
    system: RECEIPT_SYSTEM_PROMPT,
    responseSchema: geminiReceiptSchema,
    model: SPLITZY_MODEL,
    fallbackModels: SPLITZY_FALLBACK_MODELS,
  });

  let jsonData: unknown;
  try {
    jsonData = JSON.parse(raw);
  } catch {
    throw new Error("Failed to parse receipt — AI returned invalid JSON. Try a clearer image.");
  }
  const parsed = receiptResultSchema.safeParse(jsonData);
  if (!parsed.success) {
    throw new Error(`Failed to parse receipt: ${parsed.error.message}`);
  }

  // Unit prices, charges apart from items, our categories, a real date; for
  // a payment screenshot, who was paid, how much and which way the money
  // went; and nothing private in any string — see receipt.ts.
  return normalizeReceipt(parsed.data, new Date().toISOString().slice(0, 10));
}

// ── Reports ─────────────────────────────────────────

export async function getSummary(
  filter: ReportFilter,
  auth: JWTPayload
) {
  await connectDB();

  const match: Record<string, unknown> = {};
  const groupNameById = new Map<string, string>();

  // One group's report stays in that group's currency; anything wider is in
  // the viewer's base. Set below.
  let singleGroupCurrency: string | null = null;

  if (filter.groupId) {
    const group = await Group.findById(filter.groupId).lean();
    if (!group || !isActiveMember(group, auth.userId)) {
      throw new Error("Group not found or access denied");
    }
    match.groupId = group._id;
    groupNameById.set(group._id.toString(), group.name);
    singleGroupCurrency = await groupCurrency(group);
  } else {
    const userGroups = await Group.find(
      activeMemberFilter(auth.userId),
      { _id: 1, name: 1 }
    ).lean();
    for (const g of userGroups) groupNameById.set(g._id.toString(), g.name);

    if (filter.scope === "personal") {
      match.createdBy = auth.userId;
      match.type = "personal";
    } else if (filter.scope === "group") {
      match.groupId = { $in: userGroups.map((g) => g._id) };
    } else {
      match.$or = [
        { createdBy: auth.userId, type: "personal" },
        { groupId: { $in: userGroups.map((g) => g._id) } },
      ];
    }
  }

  // Settlement payments (member repaying member) are balance entries, not
  // spending — keep them out of every summary/report figure.
  match.isSettlement = { $ne: true };

  if (filter.mine === "true") {
    match.$and = [...((match.$and as unknown[]) ?? []), mineClause(auth.userId)];
  }

  if (filter.category) match.category = filter.category;
  if (filter.q) {
    const rx = new RegExp(escapeRegex(filter.q), "i");
    match.$and = [
      ...((match.$and as unknown[]) ?? []),
      { $or: [{ description: rx }, { "items.name": rx }, { category: rx }] },
    ];
  }

  if (filter.dateFrom || filter.dateTo) {
    match.date = {};
    if (filter.dateFrom)
      (match.date as Record<string, unknown>).$gte = dayStart(filter.dateFrom);
    if (filter.dateTo)
      (match.date as Record<string, unknown>).$lte = dayEnd(filter.dateTo);
  }

  // Same clause as the list (buildExpenseQuery), so the totals above a
  // filtered list add up exactly the rows under them.
  const amountClause = amountRangeClause(filter.amountMin, filter.amountMax);
  if (amountClause) {
    match.$and = [...((match.$and as unknown[]) ?? []), amountClause];
  }

  if (filter.settled === "true") {
    match.settledAt = { $ne: null, $exists: true };
  } else if (filter.settled === "false") {
    match.$and = [
      ...((match.$and as unknown[]) ?? []),
      { $or: [{ settledAt: null }, { settledAt: { $exists: false } }] },
    ];
  }

  const expenses = await Expense.find(match).lean();
  const userId = auth.userId;
  const { weekStart, baseCurrency: viewerBase } = await getPrefs(auth);
  const round = (n: number) => Math.round(n * 100) / 100;

  // Group rows are kept in their group's currency. Outside a single group's
  // report, convert each into the viewer's base so they add up with personal
  // rows (which are already in it) and with other groups.
  const rateByGroup = new Map<string, number>();
  if (!singleGroupCurrency) {
    const gids = Array.from(
      new Set(
        expenses
          .filter((e) => e.type === "group" && e.groupId)
          .map((e) => e.groupId!.toString())
      )
    );
    if (gids.length > 0) {
      const gs = await Group.find({ _id: { $in: gids } })
        .select("createdBy currency")
        .lean();
      for (const g of gs) {
        const cur = await groupCurrency(g);
        rateByGroup.set(
          g._id.toString(),
          cur === viewerBase ? 1 : await convert(1, cur, viewerBase).catch(() => 1)
        );
      }
    }
  }

  let totalAmount = 0; // spending only (excludes income)
  let incomeAmount = 0;
  let incomeCount = 0;
  let myShare = 0;
  let myCount = 0;
  let paidByMe = 0;
  let personalTotal = 0;
  let groupTotal = 0;
  let largest: {
    description: string;
    amount: number;
    date: string;
    paidBy: string;
    category: string;
  } | null = null;

  const byCategoryMap = new Map<
    string,
    { category: string; total: number; myShare: number; count: number }
  >();
  const byMonthMap = new Map<
    string,
    { year: number; month: number; total: number; myShare: number; count: number }
  >();
  const byDayOfWeek = Array.from({ length: 7 }, (_, i) => ({
    day: i,
    total: 0,
    count: 0,
  }));
  const byGroupMap = new Map<
    string,
    {
      groupId: string;
      groupName: string;
      total: number;
      myShare: number;
      count: number;
    }
  >();
  const topPayersMap = new Map<
    string,
    { id: string; name: string; total: number; count: number }
  >();

  let minDate = Infinity;
  let maxDate = -Infinity;

  for (const e of expenses) {
    // All aggregation is in one currency: the group's for a single-group
    // report, otherwise the viewer's base. `amountBase` is frozen at write;
    // pre-1B rows fall back to `amount`. Split amounts are stored in the entry
    // currency, so scale them by the same ratio.
    const k =
      e.type === "group" && e.groupId
        ? rateByGroup.get(e.groupId.toString()) ?? 1
        : 1;
    const baseAmt = (e.amountBase ?? e.amount) * k;
    const ratio = e.amount > 0 ? baseAmt / e.amount : 1;

    // Income is tracked separately and never counts toward spending aggregates,
    // breakdowns, or the spending date range (used for averagePerDay).
    if (e.direction === "income") {
      incomeAmount += baseAmt;
      incomeCount += 1;
      continue;
    }

    totalAmount += baseAmt;

    if (e.paidBy?.id === userId) paidByMe += baseAmt;

    // What this entry cost the viewer: personal entries in full, group
    // entries only for their split. Tracked per row so breakdowns can report
    // my share the same way the headline figures do.
    let mine = 0;
    if (e.type === "personal") {
      personalTotal += baseAmt;
      mine = baseAmt;
    } else {
      groupTotal += baseAmt;
      const myPart = (e.splits ?? []).find((s) => s.memberId === userId);
      if (myPart) mine = myPart.amount * ratio;
    }
    myShare += mine;
    // Entries the viewer is actually part of — the denominator for their own
    // per-transaction average. A group entry split only among other members
    // costs them nothing and must not dilute it.
    if (mine > 0) myCount += 1;

    if (!largest || baseAmt > largest.amount) {
      largest = {
        description: e.description,
        amount: baseAmt,
        date: new Date(e.date).toISOString(),
        paidBy: e.paidBy?.name ?? "-",
        category: e.category,
      };
    }

    const cat = byCategoryMap.get(e.category) ?? {
      category: e.category,
      total: 0,
      myShare: 0,
      count: 0,
    };
    cat.total += baseAmt;
    cat.myShare += mine;
    cat.count += 1;
    byCategoryMap.set(e.category, cat);

    const d = new Date(e.date);
    const t = d.getTime();
    if (t < minDate) minDate = t;
    if (t > maxDate) maxDate = t;

    const monthKey = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
    const m = byMonthMap.get(monthKey) ?? {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      total: 0,
      myShare: 0,
      count: 0,
    };
    m.total += baseAmt;
    m.myShare += mine;
    m.count += 1;
    byMonthMap.set(monthKey, m);

    byDayOfWeek[d.getUTCDay()].total += baseAmt;
    byDayOfWeek[d.getUTCDay()].count += 1;

    if (e.type === "group" && e.groupId && !filter.groupId) {
      const gid = e.groupId.toString();
      const gname = groupNameById.get(gid) ?? "Unknown";
      const g = byGroupMap.get(gid) ?? {
        groupId: gid,
        groupName: gname,
        total: 0,
        myShare: 0,
        count: 0,
      };
      g.total += baseAmt;
      const myPart = (e.splits ?? []).find((s) => s.memberId === userId);
      if (myPart) g.myShare += myPart.amount * ratio;
      g.count += 1;
      byGroupMap.set(gid, g);
    }

    if (filter.groupId && e.paidBy) {
      const pid = e.paidBy.id;
      const p = topPayersMap.get(pid) ?? {
        id: pid,
        name: e.paidBy.name,
        total: 0,
        count: 0,
      };
      p.total += baseAmt;
      p.count += 1;
      topPayersMap.set(pid, p);
    }
  }

  let days = 1;
  if (filter.dateFrom && filter.dateTo) {
    // Same whole-day snapping the filter itself uses, or a range built from
    // local midnight counted a fractional day and skewed averagePerDay.
    days = Math.max(
      1,
      Math.round(
        (dayStart(filter.dateTo).getTime() - dayStart(filter.dateFrom).getTime()) /
          86400000
      ) + 1
    );
  } else if (expenses.length > 0 && isFinite(minDate) && isFinite(maxDate)) {
    days = Math.max(1, Math.round((maxDate - minDate) / 86400000) + 1);
  }

  const totalCount = expenses.length - incomeCount; // spending entries only
  const paidByOthers = totalAmount - paidByMe;
  const averagePerTransaction = totalCount > 0 ? totalAmount / totalCount : 0;
  const averagePerDay = days > 0 ? totalAmount / days : 0;
  // The same two averages restricted to the viewer's own share. Per-day spans
  // the same window as the overall figure so the two are directly comparable;
  // per-transaction divides by the entries that include them, not by all of them.
  const myAveragePerTransaction = myCount > 0 ? myShare / myCount : 0;
  const myAveragePerDay = days > 0 ? myShare / days : 0;

  return {
    // What every figure below is in — label with this, not a guess.
    currency: singleGroupCurrency ?? viewerBase,
    totalAmount: round(totalAmount),
    totalCount,
    incomeAmount: round(incomeAmount),
    incomeCount,
    netAmount: round(incomeAmount - totalAmount),
    myShare: round(myShare),
    myCount,
    paidByMe: round(paidByMe),
    paidByOthers: round(paidByOthers),
    personalTotal: round(personalTotal),
    groupTotal: round(groupTotal),
    averagePerDay: round(averagePerDay),
    averagePerTransaction: round(averagePerTransaction),
    myAveragePerDay: round(myAveragePerDay),
    myAveragePerTransaction: round(myAveragePerTransaction),
    daysCovered: days,
    largest: largest
      ? { ...largest, amount: round(largest.amount) }
      : null,
    byCategory: Array.from(byCategoryMap.values())
      .sort((a, b) => b.total - a.total)
      .map((c) => ({ ...c, total: round(c.total) })),
    byMonth: Array.from(byMonthMap.values())
      .sort((a, b) => a.year - b.year || a.month - b.month)
      .map((m) => ({ ...m, total: round(m.total) })),
    // Ordered from the user's chosen first day. The preference was stored,
    // validated and settable on both clients but read by nothing, so the
    // Settings toggle moved and no chart ever changed. Rotating here fixes
    // both clients at once; labels follow each entry's own `day` index.
    byDayOfWeek: [
      ...byDayOfWeek.slice(weekStart),
      ...byDayOfWeek.slice(0, weekStart),
    ].map((d) => ({ ...d, total: round(d.total) })),
    byGroup: Array.from(byGroupMap.values())
      .sort((a, b) => b.total - a.total)
      .map((g) => ({
        ...g,
        total: round(g.total),
        myShare: round(g.myShare),
      })),
    topPayers: Array.from(topPayersMap.values())
      .sort((a, b) => b.total - a.total)
      .map((p) => ({ ...p, total: round(p.total) })),
  };
}

export async function getGroupBalances(
  groupId: string,
  auth: JWTPayload
): Promise<{
  balances: MemberBalance[];
  settlements: (Settlement & { remindedAt?: string | null; toUpi?: string })[];
  currency: string;
}> {
  await connectDB();

  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }

  const oid = toObjectId(groupId, "groupId");
  const expenses = await Expense.find({
    groupId: oid,
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();
  const balances = calculateBalances(expenses as ExpenseDoc[]);
  const plan = calculateSettlements(balances);

  // When the viewer is owed, say when they last pressed "Remind" on each
  // debtor, so the client can show "Reminded" instead of offering it again.
  const reminders = await DebtReminder.find({
    groupId: oid,
    creditorId: auth.userId,
  }).lean();
  const manualByDebtor = new Map(reminders.map((r) => [r.debtorId, r.manualAt]));
  const currency = await groupCurrency(group);

  // "Pay via UPI": the creditor's UPI ID, but only on the rows where the
  // VIEWER is the one paying, and only for rupee groups (UPI moves rupees).
  // Nobody else in the group learns it.
  const creditorIds = plan
    .filter((s) => s.from.id === auth.userId && !s.to.id.startsWith("guest:"))
    .map((s) => s.to.id);
  const upiById = new Map<string, string>();
  if (currency === "INR" && creditorIds.length > 0) {
    const rows = await UserPrefs.find({ userId: { $in: creditorIds }, upiId: { $ne: null } })
      .select("userId upiId")
      .lean();
    for (const r of rows) if (r.upiId) upiById.set(r.userId, r.upiId);
  }

  const settlements = plan.map((s) => {
    const row: Settlement & { remindedAt?: string | null; toUpi?: string } =
      s.to.id === auth.userId
        ? { ...s, remindedAt: manualByDebtor.get(s.from.id)?.toISOString() ?? null }
        : { ...s };
    if (s.from.id === auth.userId && upiById.has(s.to.id)) row.toUpi = upiById.get(s.to.id);
    return row;
  });

  // Every figure above is in the group's currency; clients label with this.
  return { balances, settlements, currency };
}

/**
 * "Do I owe anyone anything right now?" — across every group at once.
 *
 * Balances have always been computed one group at a time, so the app could
 * answer "what is my position in Room B4" but never the question people
 * actually open it with. Each group's minimal-transfer plan is computed as
 * usual and the rows involving the viewer are netted BY PERSON across groups,
 * so a flatmate who owes you in one group and is owed in another shows up once
 * with the difference, not twice with two halves that need mental arithmetic.
 *
 * Everything is in the viewer's base currency (calculateBalances works on
 * amountBase), which is what makes netting across groups meaningful at all.
 */
export async function getMyBalances(auth: JWTPayload) {
  const fromGroups = await getGroupBalancesForMe(auth);
  const base = await getBaseCurrency(auth.userId);

  // Open money notes are debts too: the ones the viewer wrote, and the ones
  // written about them. A linked person is keyed by their user id so a
  // flatmate who owes on a note and is owed in a group nets to one line.
  const [own, aboutMe] = await Promise.all([
    MoneyNote.find({ userId: auth.userId, settledAt: null }).lean(),
    MoneyNote.find({
      linkedUserId: auth.userId,
      hiddenByLinked: { $ne: true },
      // Someone else's note counts against the viewer only once they have
      // accepted it — nobody can put a debt on another person's books.
      linkPending: { $ne: true },
      settledAt: null,
    }).lean(),
  ]);
  if (own.length === 0 && aboutMe.length === 0) {
    return { ...fromGroups, notes: { owedToMe: 0, iOwe: 0 } };
  }

  const owners = aboutMe.length
    ? await User.find({ _id: { $in: aboutMe.map((n) => n.userId) } }).select("name").lean()
    : [];
  const ownerName = new Map(owners.map((u) => [u._id.toString(), u.name]));

  const perPerson = new Map(fromGroups.byPerson.map((p) => [p.id, { ...p }]));
  const notes = { owedToMe: 0, iOwe: 0 };
  const add = async (id: string, name: string, amount: number, currency: string, owedToViewer: boolean) => {
    const value = await convert(amount, currency || base, base).catch(() => amount);
    const delta = owedToViewer ? value : -value;
    if (owedToViewer) notes.owedToMe += value;
    else notes.iOwe += value;
    const row = perPerson.get(id) ?? { id, name, net: 0 };
    row.net += delta;
    perPerson.set(id, row);
  };
  for (const n of own) {
    await add(
      n.linkedUserId ?? `note:${n.personName.trim().toLowerCase()}`,
      n.personName,
      n.amount,
      n.currency,
      n.direction === "lent"
    );
  }
  for (const n of aboutMe) {
    // Their "lent" is money the viewer took.
    await add(n.userId, ownerName.get(n.userId) ?? "Someone", n.amount, n.currency, n.direction !== "lent");
  }

  const round = (v: number) => Math.round(v * 100) / 100;
  const people = Array.from(perPerson.values())
    .map((p) => ({ ...p, net: round(p.net) }))
    .filter((p) => Math.abs(p.net) > 0.01)
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  const owedToMe = people.filter((p) => p.net > 0).reduce((t, p) => t + p.net, 0);
  const iOwe = people.filter((p) => p.net < 0).reduce((t, p) => t - p.net, 0);
  return {
    owedToMe: round(owedToMe),
    iOwe: round(iOwe),
    net: round(owedToMe - iOwe),
    byPerson: people,
    byGroup: fromGroups.byGroup,
    notes: { owedToMe: round(notes.owedToMe), iOwe: round(notes.iOwe) },
  };
}

/** The group half of getMyBalances: every group's transfer plan, netted by person. */
async function getGroupBalancesForMe(auth: JWTPayload) {
  await connectDB();

  const groups = await Group.find(activeMemberFilter(auth.userId)).lean();
  if (groups.length === 0) {
    return { owedToMe: 0, iOwe: 0, net: 0, byPerson: [], byGroup: [] };
  }

  const expenses = await Expense.find({
    groupId: { $in: groups.map((g) => g._id) },
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();

  const byGroupExpenses = new Map<string, ExpenseDoc[]>();
  for (const e of expenses) {
    const key = e.groupId?.toString();
    if (!key) continue;
    const list = byGroupExpenses.get(key) ?? [];
    list.push(e as ExpenseDoc);
    byGroupExpenses.set(key, list);
  }

  const perPerson = new Map<string, { id: string; name: string; net: number }>();
  const byGroup: {
    groupId: string;
    groupName: string;
    net: number;
    owedToMe: number;
    iOwe: number;
  }[] = [];

  // Each group's plan is in that group's currency; netting across groups is
  // only meaningful in one, so everything is converted to the viewer's base.
  const viewerBase = await getBaseCurrency(auth.userId);

  for (const group of groups) {
    const gid = group._id.toString();
    const plan = calculateSettlements(
      calculateBalances(byGroupExpenses.get(gid) ?? [])
    );
    const cur = await groupCurrency(group);
    const k =
      cur === viewerBase ? 1 : await convert(1, cur, viewerBase).catch(() => 1);

    let owedToMe = 0;
    let iOwe = 0;
    for (const t of plan) {
      // Positive = they owe me, negative = I owe them.
      const delta =
        t.to.id === auth.userId
          ? t.amount * k
          : t.from.id === auth.userId
            ? -t.amount * k
            : 0;
      if (delta === 0) continue;

      const other = t.to.id === auth.userId ? t.from : t.to;
      const entry = perPerson.get(other.id) ?? {
        id: other.id,
        name: other.name,
        net: 0,
      };
      entry.net = Math.round((entry.net + delta) * 100) / 100;
      perPerson.set(other.id, entry);

      if (delta > 0) owedToMe += delta;
      else iOwe += -delta;
    }

    if (owedToMe > 0.01 || iOwe > 0.01) {
      byGroup.push({
        groupId: gid,
        groupName: group.name,
        net: Math.round((owedToMe - iOwe) * 100) / 100,
        owedToMe: Math.round(owedToMe * 100) / 100,
        iOwe: Math.round(iOwe * 100) / 100,
      });
    }
  }

  // A person can net to zero across groups — that is a real answer ("you two
  // are square"), but it does not belong in a list of outstanding debts.
  const people = Array.from(perPerson.values())
    .filter((p) => Math.abs(p.net) > 0.01)
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

  const owedToMe = people
    .filter((p) => p.net > 0)
    .reduce((s, p) => s + p.net, 0);
  const iOwe = people.filter((p) => p.net < 0).reduce((s, p) => s - p.net, 0);

  return {
    owedToMe: Math.round(owedToMe * 100) / 100,
    iOwe: Math.round(iOwe * 100) / 100,
    net: Math.round((owedToMe - iOwe) * 100) / 100,
    byPerson: people,
    byGroup: byGroup.sort((a, b) => Math.abs(b.net) - Math.abs(a.net)),
  };
}

// ── Shareable bill-split link (Phase 4B) ────────────

export async function enableGroupShare(groupId: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group) throw new Error("Group not found");
  if (group.createdBy !== auth.userId) {
    throw new Error("Only the group creator can share it");
  }
  // A share link is a public page; a throwaway account does not get to
  // publish one.
  await assertNotDemo(
    auth.userId,
    "The demo account can't create public share links. Create a free account to share a group."
  );
  if (!group.shareId) {
    group.shareId = randomBytes(12).toString("base64url");
    await group.save();
  }
  return { shareId: group.shareId };
}

export async function disableGroupShare(groupId: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group) throw new Error("Group not found");
  if (group.createdBy !== auth.userId) {
    throw new Error("Only the group creator can manage sharing");
  }
  group.shareId = null;
  await group.save();
  return { disabled: true };
}

// PUBLIC (no auth): read-only "who owes whom" for a shared group. Exposes only display
// names + balances + the settlement plan — no emails, user ids, or raw transactions.
export async function getSharedGroup(shareId: string) {
  await connectDB();
  const group = await Group.findOne({ shareId }).lean();
  if (!group) throw new Error("Share link not found");

  const expenses = await Expense.find({
    groupId: group._id,
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();

  // Balances need the settle-up payments (that is how the nets offset), but
  // the headline total and count must not: a repayment is money moving
  // between members, not group spending. Counting it made the public link
  // disagree with what members see inside the app.
  const balances = calculateBalances(expenses as ExpenseDoc[]);
  const settlements = calculateSettlements(balances);
  const spend = expenses.filter((e) => !e.isSettlement);

  // Balances, the plan and the total are all in base-currency terms
  // (amountBase), so they carry that currency's label. Labelling them with
  // the most common ENTRY currency showed a euro trip logged by an INR user
  // as "Rahul → Mohit €4,500" for a rupee figure, and summing raw `amount`
  // added euros to rupees.
  const currency = await groupCurrency(group);
  const total = spend.reduce((s, e) => s + (e.amountBase ?? e.amount), 0);

  return {
    groupName: group.name,
    currency,
    expenseCount: spend.length,
    total: Math.round(total * 100) / 100,
    members: balances.map((b) => ({
      name: b.name,
      paid: b.totalPaid,
      owed: b.totalOwed,
      net: b.netBalance,
    })),
    settlements: settlements.map((s) => ({
      from: s.from.name,
      to: s.to.name,
      amount: s.amount,
    })),
  };
}

/**
 * Individual settle-up: record that one member paid another. Modeled as a
 * settlement entry — payer's "paid" rises, receiver's "share" rises by the
 * same amount, so their nets offset and the derived transfer plan drops (or
 * shrinks) that row. Original expenses are untouched; the entry is excluded
 * from spending summaries (isSettlement) and gets swept into settled history
 * with the batch when the group is fully settled.
 */
export async function recordSettlementPayment(
  groupId: string,
  input: { fromMemberId: string; toMemberId: string; amount: number },
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId).lean();
  if (!group) throw new Error("Group not found");
  if (!isActiveMember(group, auth.userId)) {
    throw new Error("You are not a member of this group");
  }
  const from = group.members.find((m) => m.userId === input.fromMemberId);
  const to = group.members.find((m) => m.userId === input.toMemberId);
  if (!from || !to) {
    throw new Error("Both people must be members of this group");
  }
  if (from.userId === to.userId) {
    throw new Error("Payer and receiver must be different members");
  }
  if (!(input.amount > 0)) throw new Error("Amount must be positive");

  // The plan is in the group's currency, so the payment is too.
  const baseCurrency = await groupCurrency(group);
  const amount = Math.round(input.amount * 100) / 100;

  const expense = await Expense.create({
    type: "group",
    direction: "expense",
    groupId: group._id,
    createdBy: auth.userId,
    paidBy: { id: from.userId, name: from.name },
    amount,
    currency: baseCurrency,
    amountBase: amount,
    description: `${from.name} paid ${to.name}`,
    category: "Settlement",
    date: new Date(),
    splitAmong: [{ memberId: to.userId, name: to.name }],
    splits: [{ memberId: to.userId, name: to.name, amount }],
    isSettlement: true,
  });

  {
    const me = await User.findById(auth.userId).select("name").lean();
    await logActivity(
      group._id,
      { id: auth.userId, name: me?.name ?? auth.name },
      "payment",
      `recorded that ${from.name} paid ${to.name} ${money(amount, baseCurrency)}`
    );
  }

  // Tell the two people it is between — best effort. Nobody else's balance
  // moved, so nobody else needs the push.
  try {
    await notifyGroupPayment({
      memberIds: notifiableInvolved(group, {
        paidBy: { id: from.userId },
        splits: [{ memberId: to.userId, amount }],
      }),
      actorId: auth.userId,
      fromName: from.name,
      toName: to.name,
      groupName: group.name,
      groupId: group._id.toString(),
      amountBase: amount,
      currency: baseCurrency,
    });
  } catch {
    /* notifications are optional */
  }

  // Settling the last outstanding transfer leaves everyone square, and there
  // was no way to then close the window short of also pressing "Mark as
  // Settled". Once nobody owes anybody, close it automatically.
  const active = await Expense.find({
    groupId: group._id,
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();

  const balances = calculateBalances(active as ExpenseDoc[]);
  const squared =
    balances.length > 0 && balances.every((b) => Math.abs(b.netBalance) < 0.01);
  // A window holding nothing but settle-up payments has no spend to settle.
  const hasSpend = active.some((e) => !e.isSettlement);

  if (squared && hasSpend) {
    const settlement = await closeActiveWindow(group, auth);
    return { expense: expense.toObject(), autoSettled: true, settlement };
  }

  return { expense: expense.toObject(), autoSettled: false };
}

/**
 * Close the group's active window: real expenses move into a settled batch,
 * and the individual settle-up payments recorded along the way are lifted out
 * of the expense list into a GroupSettlement record.
 *
 * Keeping those payment rows in the batch made the history table lie — a
 * member who paid ₹612 and was repaid ₹612 showed Paid and Share both
 * inflated and a net of zero, hiding what the group actually spent. The
 * payments are still preserved, just as transfers rather than expenses.
 */
async function closeActiveWindow(
  group: { _id: mongoose.Types.ObjectId },
  auth: JWTPayload
) {
  const oid = group._id;
  const settlementId = `settle_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date();

  // Claim the window atomically before reading it. Two members pressing
  // Settle at the same moment (or a settle racing the auto-close that fires
  // on the last settle-up payment) would otherwise both read the same rows
  // and write two settlement records for one batch.
  const claim = await Expense.updateMany(
    {
      groupId: oid,
      type: "group",
      isSettlement: { $ne: true },
      $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
    },
    { $set: { settledAt: now, settlementId } }
  );

  if (claim.modifiedCount === 0) {
    throw new Error("No unsettled expenses in this group");
  }

  const spend = await Expense.find({ settlementId }).lean();
  // Payments are claimed separately: whoever won the spend rows takes them.
  const payments = await Expense.find({
    groupId: oid,
    type: "group",
    isSettlement: true,
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();

  const transfers = payments.map((p) => ({
    from: { id: p.paidBy.id, name: p.paidBy.name },
    to: {
      id: p.splits?.[0]?.memberId ?? "",
      name: p.splits?.[0]?.name ?? "-",
    },
    amount: p.amountBase ?? p.amount,
    paidAt: p.date,
  }));

  // The spend rows are already stamped (that was the claim). Record the batch
  // before dropping the payment rows, so a failure between the two leaves the
  // transfers recorded rather than lost.
  await GroupSettlement.create({
    groupId: oid,
    settlementId,
    settledAt: now,
    settledBy: auth.userId,
    transfers,
  });

  if (payments.length > 0) {
    await Expense.deleteMany({ _id: { $in: payments.map((p) => p._id) } });
  }

  const balances = calculateBalances(spend as ExpenseDoc[]);
  const settlementPlan = calculateSettlements(balances);

  // Closing the window affects everyone's ledger, so everyone hears about it.
  try {
    const full = await Group.findById(oid).lean();
    if (full) {
      const actor = await User.findById(auth.userId).select("name").lean();
      await logActivity(
        full._id,
        { id: auth.userId, name: actor?.name ?? auth.name },
        "settled",
        `settled the group — ${spend.length} ${spend.length === 1 ? "expense" : "expenses"} moved to settled history`
      );
      await notifyGroupSettled({
        memberIds: notifiableMembers(full),
        actorId: auth.userId,
        actorName: actor?.name ?? auth.name,
        groupName: full.name,
        groupId: full._id.toString(),
        expenseCount: spend.length,
      });
    }
  } catch {
    /* notifications are optional */
  }

  return {
    settlementId,
    settledAt: now,
    expenseCount: spend.length,
    balances,
    settlements: settlementPlan,
    transfers,
  };
}

export async function settleGroup(groupId: string, auth: JWTPayload) {
  await connectDB();

  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }

  // Settling closes the books on whatever is still owed. With debts open,
  // that is a decision for someone who is OWED (they are writing the money
  // off, or were paid outside the app) or the creator — never for the person
  // who owes, who could otherwise wipe their own debt with one tap. Once
  // everyone is square, any member may close the window.
  const open = await Expense.find({
    groupId: group._id,
    type: "group",
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  }).lean();
  const plan = calculateSettlements(calculateBalances(open as ExpenseDoc[]));
  if (
    plan.length > 0 &&
    group.createdBy !== auth.userId &&
    !plan.some((t) => t.to.id === auth.userId)
  ) {
    throw new Error(
      "Only the group creator or someone who is owed money can mark the group as settled while debts are open"
    );
  }

  return closeActiveWindow(group, auth);
}

/**
 * The five summary variants the dashboard renders, plus the personal settle
 * history, resolved together.
 *
 * The clients fired these as six separate requests on every focus — six round
 * trips before the first figure appeared. They still run as six queries here,
 * but in parallel inside one request, so the client waits for the slowest
 * rather than the sum.
 */
export async function getDashboardSummaries(auth: JWTPayload) {
  const [all, active, settled, personalActive, groupActive, history] =
    await Promise.all([
      getSummary({ scope: "all", settled: "all", mine: "false" }, auth),
      getSummary({ scope: "all", settled: "false", mine: "false" }, auth),
      getSummary({ scope: "all", settled: "true", mine: "false" }, auth),
      getSummary({ scope: "personal", settled: "false", mine: "false" }, auth),
      getSummary({ scope: "group", settled: "false", mine: "false" }, auth),
      getPersonalSettlementHistory(auth),
    ]);

  return {
    all,
    active,
    settled,
    personalActive,
    groupActive,
    lastPersonalSettle: history[0]?.settledAt ?? null,
  };
}

/**
 * Undo the most recent settlement of a group.
 *
 * Settling was a one-way door, and the auto-close that fires when the last
 * transfer is paid made it easy to walk through by accident. This puts the
 * batch back: its expenses return to the active window and the settle-up
 * payments recorded at the time are recreated, because without them the
 * balances come back wrong — whoever already paid would appear to owe it again.
 *
 * Only the LATEST batch can be reopened. Reviving an older one while newer
 * settlements exist would interleave two closed periods into one active window
 * and leave the history unreadable.
 *
 * Any active member may do it — this is shared money, and waiting for whoever
 * happened to press Settle is not a real constraint — so the whole group is
 * notified.
 */
export async function reopenSettlement(groupId: string, auth: JWTPayload) {
  await connectDB();

  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }

  const oid = toObjectId(groupId, "groupId");
  const latest = await GroupSettlement.findOne({
    groupId: oid,
    reopenedAt: null,
  })
    .sort({ settledAt: -1 })
    .lean();

  if (!latest) throw new Error("This group has no settled batch to reopen");

  const rows = await Expense.find({ settlementId: latest.settlementId }).lean();
  if (rows.length === 0) {
    throw new Error("That settlement's expenses are no longer available");
  }

  // Back into the active window.
  await Expense.updateMany(
    { settlementId: latest.settlementId },
    { $set: { settledAt: null, settlementId: null } }
  );

  // Recreate the settle-up payments. They were deleted when the window closed
  // and survive only as `transfers` here; the rebuilt rows get new ids, but
  // amount, direction and date are faithful. `transfers[].amount` is already a
  // base-currency figure, so amount and amountBase agree and the balance maths
  // reads it exactly as it did before.
  const { baseCurrency } = await getPrefs(auth);
  if (latest.transfers.length > 0) {
    await Expense.insertMany(
      latest.transfers.map((t) => ({
        type: "group",
        direction: "expense",
        groupId: oid,
        createdBy: auth.userId,
        paidBy: { id: t.from.id, name: t.from.name },
        amount: t.amount,
        currency: baseCurrency,
        amountBase: t.amount,
        description: `${t.from.name} paid ${t.to.name}`,
        category: "Settlement",
        date: t.paidAt ?? latest.settledAt,
        splitAmong: [{ memberId: t.to.id, name: t.to.name }],
        splits: [{ memberId: t.to.id, name: t.to.name, amount: t.amount }],
        isSettlement: true,
      }))
    );
  }

  await GroupSettlement.updateOne(
    { _id: latest._id },
    { $set: { reopenedAt: new Date(), reopenedBy: auth.userId } }
  );

  const total = rows.reduce((sum, e) => sum + (e.amountBase ?? e.amount), 0);

  try {
    const actor = await User.findById(auth.userId).select("name").lean();
    await logActivity(
      group._id,
      { id: auth.userId, name: actor?.name ?? auth.name },
      "reopened",
      `reopened the last settlement — ${rows.length} ${rows.length === 1 ? "expense" : "expenses"} active again`
    );
    await notifyGroupReopened({
      memberIds: notifiableMembers(group),
      actorId: auth.userId,
      actorName: actor?.name ?? auth.name,
      groupName: group.name,
      groupId: group._id.toString(),
      expenseCount: rows.length,
    });
  } catch {
    /* notifications are optional */
  }

  return {
    expenseCount: rows.length,
    total: Math.round(total * 100) / 100,
    paymentsRestored: latest.transfers.length,
  };
}

/**
 * The expenses two members are both part of, and what that leaves between them.
 *
 * The group view answers "what do I owe the group"; this answers "what is
 * between me and Rahul specifically" — the question that actually comes up
 * when two flatmates want to square off without settling the whole group.
 *
 * An expense belongs here only when ONE OF THEM PAID and the other is in the
 * split. If a third member paid for a dinner they both ate, they each owe that
 * third member, not each other — so it is not between them and is left out
 * entirely. Everything listed therefore moves the balance; nothing is shown
 * that the figure below does not account for.
 *
 * Settle-up payments between the pair are included and count, because that is
 * exactly what repaying looks like: it offsets the debt in the other direction.
 */
export async function getExpensesBetween(
  groupId: string,
  memberA: string,
  memberB: string,
  auth: JWTPayload,
  opts: { settled?: "true" | "false" | "all" } = {}
) {
  await connectDB();

  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  if (memberA === memberB) throw new Error("Pick two different members");

  const known = new Set(group.members.map((m) => m.userId));
  if (!known.has(memberA) || !known.has(memberB)) {
    throw new Error("Both people must be members of this group");
  }

  const match: Record<string, unknown> = {
    groupId: toObjectId(groupId, "groupId"),
    type: "group",
  };
  const settled = opts.settled ?? "false";
  if (settled === "true") match.settledAt = { $ne: null, $exists: true };
  else if (settled === "false") {
    match.$or = [{ settledAt: null }, { settledAt: { $exists: false } }];
  }

  const rows = await Expense.find(match).sort({ date: -1, _id: -1 }).lean();

  const inSplit = (e: (typeof rows)[number], id: string) =>
    (e.splits ?? []).some((sp) => sp.memberId === id);

  // One of them paid, the other is in the split — in either direction.
  const between = rows.filter(
    (e) =>
      (e.paidBy?.id === memberA && inSplit(e, memberB)) ||
      (e.paidBy?.id === memberB && inSplit(e, memberA))
  );

  const shareOf = (e: (typeof rows)[number], id: string, ratio: number) =>
    ((e.splits ?? []).find((sp) => sp.memberId === id)?.amount ?? 0) * ratio;

  let total = 0;
  let shareA = 0;
  let shareB = 0;
  // Positive = B owes A.
  let net = 0;

  for (const e of between) {
    const baseAmt = e.amountBase ?? e.amount;
    const ratio = e.amount > 0 ? baseAmt / e.amount : 1;
    const a = shareOf(e, memberA, ratio);
    const b = shareOf(e, memberB, ratio);

    // Repayments are not spending; they only move the balance.
    if (!e.isSettlement) {
      total += baseAmt;
      shareA += a;
      shareB += b;
    }

    if (e.paidBy?.id === memberA) net += b;
    else if (e.paidBy?.id === memberB) net -= a;
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const nameOf = (id: string) =>
    group.members.find((m) => m.userId === id)?.name ?? "Unknown";

  return {
    memberA: { id: memberA, name: nameOf(memberA) },
    memberB: { id: memberB, name: nameOf(memberB) },
    expenseCount: between.filter((e) => !e.isSettlement).length,
    total: round(total),
    shareA: round(shareA),
    shareB: round(shareB),
    net: round(net),
    expenses: between.map((e) => ({ ...e, _id: e._id.toString() })),
  };
}

export async function getSettlementHistory(groupId: string, auth: JWTPayload) {
  await connectDB();

  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }

  const oid = toObjectId(groupId, "groupId");

  const settled = await Expense.find({
    groupId: oid,
    type: "group",
    settledAt: { $ne: null },
  })
    .sort({ settledAt: -1, date: -1, createdAt: -1, _id: -1 })
    .lean();

  const grouped = new Map<
    string,
    { settlementId: string; settledAt: Date; expenses: typeof settled }
  >();

  for (const exp of settled) {
    const sid = exp.settlementId ?? "unknown";
    if (!grouped.has(sid)) {
      grouped.set(sid, {
        settlementId: sid,
        settledAt: exp.settledAt!,
        expenses: [],
      });
    }
    grouped.get(sid)!.expenses.push(exp);
  }

  // How the group actually squared up, for batches closed after the payment
  // rows were lifted out. Older batches have no record and fall back to the
  // plan the clients recompute from Paid − Share.
  const records = await GroupSettlement.find({
    settlementId: { $in: Array.from(grouped.keys()) },
    reopenedAt: null,
  }).lean();
  const transfersById = new Map(records.map((r) => [r.settlementId, r.transfers]));

  return Array.from(grouped.values()).map((batch) => ({
    ...batch,
    transfers: transfersById.get(batch.settlementId) ?? [],
  }));
}

// ── Account deletion ────────────────────────────────

export async function deleteAccount(auth: JWTPayload) {
  await connectDB();
  const userId = auth.userId;

  // Groups the user created. Deleting them outright took every other
  // member's shared history and balances with them, without so much as the
  // push deleteGroup sends. A group with anyone else still in it (an active
  // member with an account) is handed to the longest-standing of them; only
  // a group nobody else is left in is deleted.
  const ownGroups = await Group.find({ createdBy: userId }).lean();
  const me = await User.findById(userId).select("name").lean();
  const orphanedIds: mongoose.Types.ObjectId[] = [];
  for (const g of ownGroups) {
    const heir = g.members.find(
      (m) =>
        m.userId !== userId && m.isActive !== false && !m.userId.startsWith("guest:")
    );
    if (!heir) {
      orphanedIds.push(g._id);
      continue;
    }
    await Group.updateOne({ _id: g._id }, { $set: { createdBy: heir.userId } });
    try {
      await notifyGroupMemberEvent({
        memberIds: [heir.userId],
        actorId: userId,
        groupName: g.name,
        groupId: g._id.toString(),
        body: () =>
          `${me?.name ?? auth.name} deleted their account — you now manage "${g.name}".`,
      });
    } catch {
      /* notifications are optional */
    }
  }

  // Delete the user's personal expenses + everything in groups nobody else
  // is left in. Their rows in handed-over groups stay, as in groups owned by
  // others, so those balances remain right.
  await Expense.deleteMany({
    $or: [
      { createdBy: userId, type: "personal" },
      { groupId: { $in: orphanedIds } },
    ],
  });

  await GroupSettlement.deleteMany({ groupId: { $in: orphanedIds } });
  await GroupActivity.deleteMany({ groupId: { $in: orphanedIds } });
  await Group.deleteMany({ _id: { $in: orphanedIds } });

  // Remove the user's accounts/wallets, transfers, budgets, recurring, goals,
  // warranties, prefs. (Warranties were previously missed — orphaned personal
  // data surviving account deletion is a privacy defect.)
  await Account.deleteMany({ userId });
  await Transfer.deleteMany({ userId });
  await Budget.deleteMany({ userId });
  await RecurringRule.deleteMany({ userId });
  await Goal.deleteMany({ userId });
  await Warranty.deleteMany({ userId });
  await MoneyNote.deleteMany({ userId });
  // Notes other people linked to this account go back to being plain notes.
  await MoneyNote.updateMany({ linkedUserId: userId }, { $set: { linkedUserId: null } });
  await Todo.deleteMany({ userId });
  await GroupInvite.deleteMany({
    $or: [{ invitedUserId: userId }, { "invitedBy.id": userId }],
  });
  await UserPrefs.deleteMany({ userId });
  await CoachChat.deleteMany({ userId });
  await (await import("./checkin/model")).WeeklyCheckin.deleteMany({ userId });

  // Deactivate the user in groups owned by others. Their past group expenses
  // stay for those groups' balance accuracy (per the privacy policy), and
  // those expenses still name them in splits — hard-pulling the member left
  // those rows referencing someone the group no longer knows, which breaks
  // editing them and erases the name from every balance table.
  await Group.updateMany(
    { "members.userId": userId },
    { $set: { "members.$[m].isActive": false } },
    { arrayFilters: [{ "m.userId": userId }] }
  );

  // Finally, delete the account itself.
  // What still carries this person outside the tracker's own collections:
  // browser push subscriptions, error reports, their id on the AI usage log
  // (the counts stay, without the id) and their profile photo. Each is
  // best-effort so one failing never leaves the account half-deleted.
  try {
    const { WebPushSubscription, ClientError } = await import("./models");
    await WebPushSubscription.deleteMany({ userId });
    await ClientError.deleteMany({ userId });
    const { Usage } = await import("@/models/Usage");
    await Usage.updateMany({ userId }, { $unset: { userId: 1 } });
    const account = await User.findById(userId).select("profilePhotoPublicId").lean();
    if (account?.profilePhotoPublicId) {
      const { deleteProfilePhoto } = await import("@/lib/cloudinary");
      await deleteProfilePhoto(account.profilePhotoPublicId);
    }
  } catch (err) {
    console.error("[deleteAccount] leftover cleanup failed", err instanceof Error ? err.message : err);
  }

  await User.findByIdAndDelete(userId);

  return { deleted: true };
}

// ── Personal settlement ─────────────────────────────

export async function settlePersonal(auth: JWTPayload) {
  await connectDB();

  const settlementId = `psettle_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date();

  const unsettledFilter = {
    createdBy: auth.userId,
    type: "personal" as const,
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  };

  const updateResult = await Expense.updateMany(unsettledFilter, {
    $set: { settledAt: now, settlementId },
  });

  if (updateResult.modifiedCount === 0) {
    throw new Error("No unsettled personal expenses");
  }

  return {
    settlementId,
    settledAt: now,
    expenseCount: updateResult.modifiedCount,
  };
}

export async function getPersonalSettlementHistory(auth: JWTPayload) {
  await connectDB();

  const settled = await Expense.find({
    createdBy: auth.userId,
    type: "personal",
    settledAt: { $ne: null },
  })
    .sort({ settledAt: -1, date: -1, createdAt: -1, _id: -1 })
    .lean();

  const grouped = new Map<
    string,
    { settlementId: string; settledAt: Date; expenses: typeof settled }
  >();

  for (const exp of settled) {
    const sid = exp.settlementId ?? "unknown";
    if (!grouped.has(sid)) {
      grouped.set(sid, {
        settlementId: sid,
        settledAt: exp.settledAt!,
        expenses: [],
      });
    }
    grouped.get(sid)!.expenses.push(exp);
  }

  return Array.from(grouped.values());
}

// ── Preferences ─────────────────────────────────────

export async function getPrefs(auth: JWTPayload) {
  await connectDB();
  let prefs = await UserPrefs.findOne({ userId: auth.userId }).lean();

  // A base-currency switch that was cut short leaves a marker. Finish it here
  // so the next request repairs it, rather than leaving the user's money half
  // converted until they happen to try again.
  if (prefs?.pendingBaseCurrency) {
    try {
      await resumeBaseCurrencyMigration({
        userId: auth.userId,
        baseCurrency: prefs.baseCurrency,
        pendingBaseCurrency: prefs.pendingBaseCurrency,
      });
      prefs = await UserPrefs.findOne({ userId: auth.userId }).lean();
    } catch {
      // Rates still unavailable — report the currency the money is actually
      // in and try again on the next read.
    }
  }

  // No row yet → return defaults without persisting; first write upserts.
  return {
    baseCurrency: prefs?.baseCurrency ?? DEFAULT_PREFS.baseCurrency,
    locale: prefs?.locale ?? DEFAULT_PREFS.locale,
    weekStart: prefs?.weekStart ?? DEFAULT_PREFS.weekStart,
    upiId: prefs?.upiId ?? null,
    weeklyCheckinPush: prefs?.weeklyCheckinPush ?? true,
  };
}

// Base currency by userId (for server-side flows like recurring/cron without a JWT).
async function getBaseCurrency(userId: string): Promise<string> {
  const prefs = await UserPrefs.findOne({ userId }).select("baseCurrency").lean();
  return prefs?.baseCurrency ?? DEFAULT_PREFS.baseCurrency;
}

/**
 * The currency a group's money is kept in.
 *
 * Group rows used to freeze amountBase in each CREATOR's base currency, and
 * balances then added those figures together: in an INR group, a member whose
 * base is USD had every expense counted ~83x too small, and changing one's own
 * base currency rewrote the group's history. A group now has one currency,
 * fixed when it is created. Groups from before get it on first use — their
 * creator's base at that moment — and keep it from then on.
 */
async function groupCurrency(group: {
  _id: mongoose.Types.ObjectId;
  createdBy: string;
  currency?: string | null;
}): Promise<string> {
  if (group.currency) return group.currency;
  const currency = await getBaseCurrency(group.createdBy);
  // Only fills a gap; never overwrites a currency someone else just set.
  await Group.updateOne(
    { _id: group._id, $or: [{ currency: null }, { currency: { $exists: false } }] },
    { $set: { currency } }
  );
  return currency;
}

export async function updatePrefs(input: UpdatePrefsInput, auth: JWTPayload) {
  await connectDB();
  const prev = await UserPrefs.findOne({ userId: auth.userId }).lean();
  const prevBase = prev?.baseCurrency ?? DEFAULT_PREFS.baseCurrency;

  const changingBase = !!input.baseCurrency && input.baseCurrency !== prevBase;

  if (changingBase) {
    // Record the intent BEFORE touching any money, and leave baseCurrency
    // alone until the conversion has finished. If this dies halfway, the
    // preference still says the old currency and the marker says what was in
    // flight — so nothing is left claiming to be something it is not, and
    // getPrefs finishes the job on the next read.
    await UserPrefs.findOneAndUpdate(
      { userId: auth.userId },
      {
        $set: {
          ...input,
          baseCurrency: prevBase,
          pendingBaseCurrency: input.baseCurrency,
        },
      },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
    );

    await migrateBaseCurrency(auth.userId, prevBase, input.baseCurrency!);
  }

  const prefs = await UserPrefs.findOneAndUpdate(
    { userId: auth.userId },
    {
      $set: changingBase
        ? { ...input, pendingBaseCurrency: null }
        : input,
    },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  ).lean();

  return {
    baseCurrency: prefs!.baseCurrency,
    locale: prefs!.locale,
    weekStart: prefs!.weekStart,
    upiId: prefs!.upiId ?? null,
    weeklyCheckinPush: prefs!.weeklyCheckinPush ?? true,
  };
}

/**
 * Finish a base-currency switch that was cut short.
 *
 * Called from getPrefs, so the very next request self-heals rather than
 * leaving the user's money half-converted until they happen to try again.
 * Safe to call at any time: migrateBaseCurrency skips whatever is already in
 * the target currency.
 */
async function resumeBaseCurrencyMigration(prefs: {
  userId: string;
  baseCurrency?: string;
  pendingBaseCurrency?: string | null;
}) {
  const target = prefs.pendingBaseCurrency;
  if (!target) return;
  const from = prefs.baseCurrency ?? DEFAULT_PREFS.baseCurrency;
  await migrateBaseCurrency(prefs.userId, from, target);
  await UserPrefs.updateOne(
    { userId: prefs.userId },
    { $set: { baseCurrency: target, pendingBaseCurrency: null } }
  );
}

/**
 * Re-denominate everything the user owns into `toBase`.
 *
 * This used to write the new preference FIRST and then convert document by
 * document — hundreds of round trips under a 15-second route cap. A timeout
 * mid-loop left the preference saying USD while an arbitrary prefix of the
 * user's money was still in INR, with nothing recording how far it got.
 *
 * Two changes make that unreachable:
 *
 * 1. Every write is a single bulk update per currency, computed by Mongo from
 *    a fixed multiplier, so the whole migration is a handful of queries rather
 *    than one per row.
 * 2. It is IDEMPOTENT, so an interrupted run is fixed by running it again.
 *    Expenses re-derive `amountBase` from `amount` + `currency`, which never
 *    change. Accounts, transfers, budgets and goals now record the currency
 *    their figure is stored in, and are only touched when it differs from the
 *    target — a converted row is skipped on a second pass instead of being
 *    converted twice.
 */
/** The slice of a Mongoose model the currency migration uses. Structural, so
 *  one loop can drive five collections without casting between model types. */
type BulkModel = {
  distinct(field: string, filter: Record<string, unknown>): Promise<unknown[]>;
  countDocuments(filter: Record<string, unknown>): Promise<number>;
  updateMany(
    filter: Record<string, unknown>,
    update: Record<string, unknown>[],
    options: { updatePipeline: true }
  ): Promise<unknown>;
};

async function migrateBaseCurrency(
  userId: string,
  fromBase: string,
  toBase: string
) {
  if (fromBase === toBase) return;

  // Rows are grouped by the currency their figure is in, so one bulk update
  // covers every row sharing one.
  //
  // `distinct` cannot drive this: it omits documents where the field is
  // ABSENT, which is most of them. Expenses predating multi-currency have no
  // `currency`, and the field is new on budgets/goals/transfers, so relying on
  // distinct silently skipped exactly the rows most in need of converting —
  // they would have kept a stale figure under the new currency's name.
  // The absent/null rows get their own bucket, treated as the base we are
  // leaving, which is what they are denominated in.
  const LEGACY = { $or: [{ currency: null }, { currency: { $exists: false } }] };

  const buckets = async (
    model: BulkModel,
    scope: Record<string, unknown>
  ): Promise<{ currency: string; match: Record<string, unknown> }[]> => {
    const named = (await model.distinct("currency", {
      ...scope,
      currency: { $type: "string" },
    })) as string[];
    const list = named.map((c) => ({
      currency: c,
      match: { ...scope, currency: c } as Record<string, unknown>,
    }));
    if (await model.countDocuments({ ...scope, ...LEGACY })) {
      list.push({ currency: fromBase, match: { ...scope, ...LEGACY } });
    }
    return list;
  };

  // ── Expenses: amountBase = amount converted from the ENTRY currency ──
  // Personal rows only: a group row is kept in its group's currency, and one
  // member changing their own base must not rewrite the group's history.
  for (const b of await buckets(Expense, { createdBy: userId, type: "personal" })) {
    const rate = await convert(1, b.currency, toBase);
    // An update pipeline (it reads $amount); mongoose 9 refuses those unless asked.
    await Expense.updateMany(
      b.match,
      [{ $set: { amountBase: { $round: [{ $multiply: ["$amount", rate] }, 2] } } }],
      { updatePipeline: true }
    );
  }

  // ── Documents stored directly in the base currency ──
  const rebase = async (model: BulkModel, fields: string[]) => {
    for (const b of await buckets(model, { userId })) {
      // Already in the target — skip, so a second pass cannot double-convert.
      if (b.currency === toBase) continue;
      const rate = await convert(1, b.currency, toBase);
      const set: Record<string, unknown> = { currency: toBase };
      for (const f of fields) {
        set[f] = {
          $round: [{ $multiply: [{ $ifNull: [`$${f}`, 0] }, rate] }, 2],
        };
      }
      await model.updateMany(b.match, [{ $set: set }], { updatePipeline: true });
    }
  };

  await rebase(Account, ["openingBalance"]);
  await rebase(Transfer, ["amount"]);
  await rebase(Budget, ["amount"]);
  await rebase(Goal, ["target", "savedAmount"]);
}


// ── Accounts / wallets (Phase 1C) ───────────────────

// Validate that an account id (if given) belongs to the user; returns the ObjectId
// or null. Throws if the id is malformed or not the user's account.
async function resolveAccountId(
  accountId: string | null | undefined,
  userId: string
): Promise<mongoose.Types.ObjectId | null> {
  if (!accountId) return null;
  const acc = await Account.findOne({
    _id: toObjectId(accountId, "accountId"),
    userId,
  })
    .select("_id")
    .lean();
  if (!acc) throw new Error("Account not found");
  return acc._id;
}

// Per-account balance delta from transactions + transfers (excludes openingBalance).
// All sums are in the base currency (amountBase). Returns accountId → delta.
async function computeBalanceDeltas(
  userId: string
): Promise<Map<string, number>> {
  const map = new Map<string, number>();

  const grouped = await Expense.aggregate<{
    _id: { acc: mongoose.Types.ObjectId; dir: string | null };
    total: number;
  }>([
    { $match: { createdBy: userId, accountId: { $ne: null } } },
    {
      $group: {
        _id: { acc: "$accountId", dir: "$direction" },
        total: { $sum: { $ifNull: ["$amountBase", "$amount"] } },
      },
    },
  ]);
  for (const row of grouped) {
    const acc = row._id.acc.toString();
    const signed = (row._id.dir ?? "expense") === "income" ? row.total : -row.total;
    map.set(acc, (map.get(acc) ?? 0) + signed);
  }

  const transfers = await Transfer.find({ userId })
    .select("fromAccountId toAccountId amount")
    .lean();
  for (const t of transfers) {
    const from = t.fromAccountId.toString();
    const to = t.toAccountId.toString();
    map.set(from, (map.get(from) ?? 0) - t.amount);
    map.set(to, (map.get(to) ?? 0) + t.amount);
  }

  return map;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function listAccounts(
  auth: JWTPayload,
  opts: { includeArchived?: boolean } = {}
) {
  await connectDB();
  const filter: Record<string, unknown> = { userId: auth.userId };
  if (!opts.includeArchived) filter.archived = false;

  const [accounts, deltas] = await Promise.all([
    Account.find(filter).sort({ createdAt: 1 }).lean(),
    computeBalanceDeltas(auth.userId),
  ]);

  return accounts.map((a) => ({
    ...a,
    balance: round2(a.openingBalance + (deltas.get(a._id.toString()) ?? 0)),
  }));
}

export async function createAccount(input: CreateAccountInput, auth: JWTPayload) {
  await connectDB();
  const { baseCurrency } = await getPrefs(auth);
  const account = await Account.create({
    userId: auth.userId,
    name: input.name,
    kind: input.kind,
    currency: input.currency ?? baseCurrency,
    openingBalance: input.openingBalance,
  });
  return { ...account.toObject(), balance: round2(input.openingBalance) };
}

export async function updateAccount(
  id: string,
  input: UpdateAccountInput,
  auth: JWTPayload
) {
  await connectDB();
  const account = await Account.findOne({
    _id: toObjectId(id, "accountId"),
    userId: auth.userId,
  });
  if (!account) throw new Error("Account not found");
  Object.assign(account, input);
  await account.save();
  return account.toObject();
}

// Unlink the account from any transactions and remove its transfers, then delete it.
export async function removeAccount(id: string, auth: JWTPayload) {
  await connectDB();
  const account = await Account.findOne({
    _id: toObjectId(id, "accountId"),
    userId: auth.userId,
  });
  if (!account) throw new Error("Account not found");
  await Expense.updateMany(
    { createdBy: auth.userId, accountId: account._id },
    { $set: { accountId: null } }
  );
  await Transfer.deleteMany({
    userId: auth.userId,
    $or: [{ fromAccountId: account._id }, { toAccountId: account._id }],
  });
  await Goal.updateMany(
    { userId: auth.userId, linkedAccountId: account._id },
    { $set: { linkedAccountId: null } }
  );
  // Recurring templates that paid from this account would otherwise keep
  // stamping new expenses with a dead accountId — those rows silently vanish
  // from every account balance.
  await RecurringRule.updateMany(
    { userId: auth.userId, "template.accountId": account._id },
    { $set: { "template.accountId": null } }
  );
  await Account.findByIdAndDelete(account._id);
  return { deleted: true };
}

export async function createTransfer(
  input: CreateTransferInput,
  auth: JWTPayload
) {
  await connectDB();
  const [from, to] = await Promise.all([
    Account.findOne({
      _id: toObjectId(input.fromAccountId, "fromAccountId"),
      userId: auth.userId,
    }).select("_id"),
    Account.findOne({
      _id: toObjectId(input.toAccountId, "toAccountId"),
      userId: auth.userId,
    }).select("_id"),
  ]);
  if (!from || !to) throw new Error("Account not found");

  const transfer = await Transfer.create({
    userId: auth.userId,
    fromAccountId: from._id,
    toAccountId: to._id,
    amount: input.amount,
    currency: await getBaseCurrency(auth.userId),
    date: new Date(input.date),
    note: input.note,
  });
  return transfer.toObject();
}

// A transfer row reads as gibberish without the two account names, and the
// clients can't fill them in from their own account list: that list hides
// archived accounts, which an older transfer may well point at.
export async function listTransfers(auth: JWTPayload) {
  await connectDB();
  const [transfers, accounts] = await Promise.all([
    Transfer.find({ userId: auth.userId }).sort({ date: -1 }).lean(),
    Account.find({ userId: auth.userId }).select("name").lean(),
  ]);
  const nameById = new Map(accounts.map((a) => [a._id.toString(), a.name]));
  return transfers.map((t) => ({
    ...t,
    fromName: nameById.get(t.fromAccountId.toString()) ?? "Unknown account",
    toName: nameById.get(t.toAccountId.toString()) ?? "Unknown account",
  }));
}

// Balances are derived on every read by computeBalanceDeltas, which sums the
// surviving Transfer rows — so dropping the row is all it takes for both the
// sending and the receiving account to go back to their pre-transfer figures.
export async function removeTransfer(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await Transfer.deleteOne({
    _id: toObjectId(id, "transferId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("Transfer not found");
  return { deleted: true };
}

// ── Budgets (Phase 2A) ──────────────────────────────

function monthBounds(month?: string) {
  let y: number;
  let m: number; // 0-based
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [yy, mm] = month.split("-").map(Number);
    y = yy;
    m = mm - 1;
  } else {
    const now = new Date();
    y = now.getUTCFullYear();
    m = now.getUTCMonth();
  }
  return {
    start: new Date(Date.UTC(y, m, 1)),
    end: new Date(Date.UTC(y, m + 1, 1)),
    month: `${y}-${String(m + 1).padStart(2, "0")}`,
  };
}

// Personal expense spending (base currency) for one month, grouped by category.
async function monthlySpendingByCategory(
  userId: string,
  start: Date,
  end: Date
): Promise<{ byCategory: Map<string, number>; total: number }> {
  const rows = await Expense.aggregate<{ _id: string; total: number }>([
    {
      $match: {
        createdBy: userId,
        type: "personal",
        date: { $gte: start, $lt: end },
        $or: [
          { direction: "expense" },
          { direction: { $exists: false } },
          { direction: null },
        ],
      },
    },
    {
      $group: {
        _id: "$category",
        total: { $sum: { $ifNull: ["$amountBase", "$amount"] } },
      },
    },
  ]);

  const byCategory = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    byCategory.set(r._id, r.total);
    total += r.total;
  }
  return { byCategory, total };
}

export async function getBudgets(month: string | undefined, auth: JWTPayload) {
  await connectDB();
  const { start, end, month: resolved } = monthBounds(month);

  const [budgets, spending] = await Promise.all([
    Budget.find({ userId: auth.userId }).sort({ scope: 1, category: 1 }).lean(),
    monthlySpendingByCategory(auth.userId, start, end),
  ]);

  const items = budgets.map((b) => {
    const spent =
      b.scope === "overall"
        ? spending.total
        : spending.byCategory.get(b.category ?? "") ?? 0;
    return {
      _id: b._id.toString(),
      scope: b.scope,
      category: b.category,
      amount: b.amount,
      rollover: b.rollover,
      ...evaluateBudget(b.amount, spent),
    };
  });

  return {
    month: resolved,
    budgets: items,
    totalSpent: Math.round(spending.total * 100) / 100,
  };
}

export async function createBudget(input: CreateBudgetInput, auth: JWTPayload) {
  await connectDB();
  const category =
    input.scope === "category" ? normalizeExpenseCategory(input.category ?? null) : null;
  try {
    const budget = await Budget.create({
      userId: auth.userId,
      scope: input.scope,
      category,
      amount: input.amount,
      currency: await getBaseCurrency(auth.userId),
      rollover: input.rollover,
    });
    return budget.toObject();
  } catch (err) {
    if (err instanceof Error && err.message.includes("E11000")) {
      throw new Error(
        input.scope === "overall"
          ? "You already have an overall budget"
          : `You already have a budget for ${category}`
      );
    }
    throw err;
  }
}

export async function updateBudget(
  id: string,
  input: UpdateBudgetInput,
  auth: JWTPayload
) {
  await connectDB();
  const budget = await Budget.findOne({
    _id: toObjectId(id, "budgetId"),
    userId: auth.userId,
  });
  if (!budget) throw new Error("Budget not found");
  if (input.amount !== undefined) budget.amount = input.amount;
  if (input.rollover !== undefined) budget.rollover = input.rollover;
  await budget.save();
  return budget.toObject();
}

export async function removeBudget(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await Budget.deleteOne({
    _id: toObjectId(id, "budgetId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("Budget not found");
  return { deleted: true };
}

// ── Recurring rules (Phase 2B) ──────────────────────

// Create one expense from a recurring rule for a given date (used by manual post +
// the autoPost cron). Reuses the FX conversion; links back via recurringId.
async function createExpenseFromRule(rule: RecurringRuleDoc, date: Date) {
  if (rule.template.groupId) return createGroupExpenseFromRule(rule, date);
  const base = await getBaseCurrency(rule.userId);
  const currency = rule.template.currency || base;
  const amountBase = await convert(rule.template.amount, currency, base);
  const user = await User.findById(rule.userId).select("name").lean();

  const expense = await Expense.create({
    type: "personal",
    direction: rule.template.direction,
    createdBy: rule.userId,
    paidBy: { id: rule.userId, name: user?.name ?? "Me" },
    amount: rule.template.amount,
    currency,
    amountBase,
    accountId: rule.template.accountId ?? null,
    recurringId: rule._id,
    description: rule.template.description,
    category: rule.template.category,
    date,
    splitAmong: [],
    splits: [],
    items: [],
  });

  await notifyForExpense(rule.userId, expense.toObject());
}

/**
 * One occurrence of a group rule (D-9): the same payer and split, posted into
 * the group and announced to the people it involves. If the group is gone, the
 * rule's owner has left it, or nobody in the split is still there, the rule is
 * paused instead of failing on every run.
 */
async function createGroupExpenseFromRule(rule: RecurringRuleDoc, date: Date) {
  const t = rule.template;
  const pause = () =>
    RecurringRule.updateOne({ _id: rule._id }, { $set: { active: false } });
  const group = await Group.findById(t.groupId).lean();
  if (!group || !isActiveMember(group, rule.userId)) {
    await pause();
    return;
  }
  const active = new Set(
    group.members.filter((m) => m.isActive !== false).map((m) => m.userId)
  );
  const splitAmong = (t.splitAmong ?? [])
    .filter((m) => active.has(m.memberId))
    .map((m) => ({ memberId: m.memberId, name: m.name }));
  if (splitAmong.length === 0) {
    await pause();
    return;
  }
  const owner = group.members.find((m) => m.userId === rule.userId);
  const payer =
    t.paidBy && active.has(t.paidBy.id)
      ? { id: t.paidBy.id, name: t.paidBy.name }
      : { id: rule.userId, name: owner?.name ?? "Someone" };

  // Exact amounts only hold while everyone they name is still in the split
  // and they still add up (the amount may have been edited since).
  let mode: "equal" | "shares" | "exact" | "percent" = t.splitMode ?? "equal";
  let values = (t.splitValues ?? []).map((v) => ({ memberId: v.memberId, value: v.value }));
  if (mode === "exact") {
    const inSplit = new Set(splitAmong.map((m) => m.memberId));
    const sum = values
      .filter((v) => inSplit.has(v.memberId))
      .reduce((acc, v) => acc + v.value, 0);
    if (Math.abs(sum - t.amount) > 0.01) {
      mode = "equal";
      values = [];
    }
  }

  const keepIn = await groupCurrency(group);
  const currency = t.currency || keepIn;
  const amountBase = await convert(t.amount, currency, keepIn);
  const created = (
    await Expense.create({
      type: "group",
      direction: "expense",
      groupId: group._id,
      createdBy: rule.userId,
      paidBy: payer,
      amount: t.amount,
      currency,
      amountBase,
      recurringId: rule._id,
      description: t.description,
      category: t.category,
      date,
      splitAmong,
      splits: calculateSplits(t.amount, splitAmong, mode, values),
      splitMode: mode,
      splitValues: values,
      items: [],
    })
  ).toObject();

  const ownerName = owner?.name ?? "Someone";
  await logActivity(
    group._id,
    { id: rule.userId, name: ownerName },
    "expense-added",
    `added "${t.description}" — ${money(amountBase, keepIn)} (repeats ${rule.cadence})`
  );
  try {
    await notifyGroupExpense({
      memberIds: notifiableInvolved(group, created),
      actorId: rule.userId,
      actorName: ownerName,
      groupName: group.name,
      groupId: group._id.toString(),
      description: t.description,
      amountBase,
      currency: keepIn,
      sharesBase: sharesInBase(created),
    });
  } catch {
    /* notifications are optional */
  }
}

export async function createRecurring(
  input: CreateRecurringInput,
  auth: JWTPayload
) {
  await connectDB();
  const accountId = await resolveAccountId(input.accountId, auth.userId);

  const rule = await RecurringRule.create({
    userId: auth.userId,
    template: {
      amount: input.amount,
      currency: input.currency ?? (await getBaseCurrency(auth.userId)),
      category:
        input.direction === "expense" ? normalizeExpenseCategory(input.category) : input.category,
      description: input.description,
      direction: input.direction,
      accountId,
    },
    cadence: input.cadence,
    nextRunAt: new Date(input.startDate),
    autoPost: input.autoPost,
    endDate: input.endDate ? new Date(input.endDate) : null,
  });
  return rule.toObject();
}

// Generate due autoPost occurrences as expenses and advance nextRunAt. Scoped to one
// user (lazy-on-open) or all users (daily cron). `now` is injected for testability.
export async function runDueRecurring(
  now: Date,
  opts: { userId?: string } = {}
): Promise<{ created: number; rules: number }> {
  await connectDB();
  const filter: Record<string, unknown> = {
    autoPost: true,
    active: true,
    nextRunAt: { $lte: now },
  };
  if (opts.userId) filter.userId = opts.userId;

  const rules = await RecurringRule.find(filter);
  let created = 0;
  for (const rule of rules) {
    const { dates, nextRunAt } = dueOccurrences(
      rule.nextRunAt,
      rule.cadence,
      now,
      rule.endDate
    );
    if (dates.length === 0) {
      // A rule whose endDate passed before nextRunAt yields no occurrences
      // but still matches the cron filter (active, nextRunAt <= now) — it
      // would be re-scanned every day forever. Retire it.
      if (rule.endDate && rule.endDate.getTime() < rule.nextRunAt.getTime()) {
        await RecurringRule.updateOne(
          { _id: rule._id, active: true },
          { $set: { active: false } }
        );
      }
      continue;
    }
    // Atomically CLAIM the batch before creating expenses: advance nextRunAt
    // only if it still holds the value we read. Concurrent invocations (daily
    // cron overlapping a lazy-on-open run, or two devices) then can't both
    // post the same occurrences — the loser's compare-and-swap misses and it
    // skips. Claiming first also means a crash mid-run can at worst miss a
    // posting (recoverable) instead of double-charging (silent corruption).
    const claim = await RecurringRule.findOneAndUpdate(
      { _id: rule._id, active: true, nextRunAt: rule.nextRunAt },
      {
        $set: {
          nextRunAt,
          lastRunAt: dates[dates.length - 1],
          ...(rule.endDate && nextRunAt.getTime() > rule.endDate.getTime()
            ? { active: false }
            : {}),
        },
      }
    );
    if (!claim) continue;
    for (const d of dates) {
      await createExpenseFromRule(rule, d);
      created += 1;
    }
  }
  return { created, rules: rules.length };
}

// List rules with a computed `due` flag. Materializes any due autoPost rules first
// (lazy-on-open), so opening the Recurring screen posts bills without waiting on cron.
export async function getRecurring(auth: JWTPayload) {
  await connectDB();
  const now = new Date();
  await runDueRecurring(now, { userId: auth.userId });

  const rules = await RecurringRule.find({ userId: auth.userId })
    .sort({ nextRunAt: 1 })
    .lean();

  // Group rules say which group they post into.
  const gids = rules.map((r) => r.template.groupId).filter((id): id is mongoose.Types.ObjectId => !!id);
  const names = gids.length
    ? new Map(
        (await Group.find({ _id: { $in: gids } }).select("name").lean()).map((g) => [
          g._id.toString(),
          g.name,
        ])
      )
    : new Map<string, string>();

  return {
    recurring: rules.map((r) => ({
      ...r,
      groupName: r.template.groupId ? names.get(r.template.groupId.toString()) ?? null : null,
      due: isDue(r.nextRunAt, now, r.active, r.endDate),
    })),
  };
}

// Manually post the current occurrence of a rule (for autoPost:false rules), then
// advance to the next period.
export async function postRecurring(id: string, auth: JWTPayload) {
  await connectDB();
  const rule = await RecurringRule.findOne({
    _id: toObjectId(id, "recurringId"),
    userId: auth.userId,
  });
  if (!rule) throw new Error("Recurring rule not found");
  if (!rule.active) throw new Error("This recurring rule is paused");

  const date = rule.nextRunAt;
  const next = advance(date, rule.cadence);
  // Claim the occurrence atomically (same compare-and-swap as runDueRecurring)
  // so a double-tap on "Post now" or a concurrent cron run can't post it twice.
  const claim = await RecurringRule.findOneAndUpdate(
    { _id: rule._id, userId: auth.userId, active: true, nextRunAt: date },
    {
      $set: {
        lastRunAt: date,
        nextRunAt: next,
        ...(rule.endDate && next.getTime() > rule.endDate.getTime()
          ? { active: false }
          : {}),
      },
    },
    { returnDocument: "after" }
  );
  if (!claim) throw new Error("This occurrence was already posted");
  await createExpenseFromRule(rule, date);
  return claim.toObject();
}

export async function updateRecurring(
  id: string,
  input: UpdateRecurringInput,
  auth: JWTPayload
) {
  await connectDB();
  const rule = await RecurringRule.findOne({
    _id: toObjectId(id, "recurringId"),
    userId: auth.userId,
  });
  if (!rule) throw new Error("Recurring rule not found");

  if (input.amount !== undefined) rule.template.amount = input.amount;
  if (input.description !== undefined) rule.template.description = input.description;
  if (input.category !== undefined)
    rule.template.category =
      rule.template.direction === "expense"
        ? normalizeExpenseCategory(input.category)
        : input.category;
  if (input.cadence !== undefined) rule.cadence = input.cadence;
  if (input.autoPost !== undefined) rule.autoPost = input.autoPost;
  if (input.active !== undefined) {
    // Resuming: start again from the next occurrence instead of letting the
    // next read back-post every period that fell inside the pause.
    if (input.active && !rule.active) {
      rule.nextRunAt = resumeFrom(rule.nextRunAt, rule.cadence, new Date());
    }
    rule.active = input.active;
  }
  if (input.endDate !== undefined)
    rule.endDate = input.endDate ? new Date(input.endDate) : null;

  await rule.save();
  return rule.toObject();
}

export async function removeRecurring(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await RecurringRule.deleteOne({
    _id: toObjectId(id, "recurringId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("Recurring rule not found");
  return { deleted: true };
}

// ── AI: natural-language entry + forecast (Phase 3) ──

// Parse free text — a note, several entries, a shared expense, or a pasted
// bank SMS — into up to 10 drafts (NOT saved: the client confirms them). The
// logic lives in smartEntry.ts; this only supplies the user's data, read-only.
export async function parseNaturalExpense(
  text: string,
  auth: JWTPayload,
  opts: { groupId?: string; today?: string } = {}
) {
  const { baseCurrency } = await getPrefs(auth);
  return parseSmartEntry({
    text,
    userId: auth.userId,
    baseCurrency,
    currentGroupId: opts.groupId,
    today: opts.today,
    loadGroups: () => listGroups(auth),
    // An older group without a stored currency is in its creator's base;
    // read it without filling the gap, as parsing must not write.
    currencyOf: (g) => g.currency || getBaseCurrency(g.createdBy),
  });
}

// Month-end spend projection: run-rate from month-to-date personal spending, plus the
// known upcoming recurring bills and overall-budget comparison.
/**
 * @param today The caller's local date as "YYYY-MM-DD". The server runs in UTC
 * and cannot know the user's timezone, so on the 1st of a month an IST user
 * (before 05:30) was shown last month's projection, and a user west of UTC saw
 * next month's empty one late on the last day. The clients send their own date;
 * anything missing or malformed falls back to the server's.
 */
export async function getForecast(auth: JWTPayload, today?: string) {
  await connectDB();
  const local = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : null;
  const now = local ? new Date(`${local}T00:00:00.000Z`) : new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const start = new Date(Date.UTC(y, m, 1));
  const end = new Date(Date.UTC(y, m + 1, 1));
  const todayMidnight = new Date(Date.UTC(y, m, now.getUTCDate()));
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const daysElapsed = now.getUTCDate();

  const { total: monthToDate } = await monthlySpendingByCategory(
    auth.userId,
    start,
    end
  );
  const forecast = projectMonthEnd(monthToDate, daysElapsed, daysInMonth);

  const baseCurrency = await getBaseCurrency(auth.userId);
  const upcomingRules = await RecurringRule.find({
    userId: auth.userId,
    active: true,
    "template.direction": "expense",
    nextRunAt: { $gte: todayMidnight, $lt: end },
  }).lean();
  let upcomingRecurring = 0;
  for (const rule of upcomingRules) {
    upcomingRecurring += await convert(
      rule.template.amount,
      rule.template.currency || baseCurrency,
      baseCurrency
    );
  }
  upcomingRecurring = Math.round(upcomingRecurring * 100) / 100;

  const overallBudgetDoc = await Budget.findOne({
    userId: auth.userId,
    scope: "overall",
  })
    .select("amount")
    .lean();
  const overallBudget = overallBudgetDoc?.amount ?? null;

  return {
    ...forecast,
    upcomingRecurring,
    overallBudget,
    projectedVsBudget:
      overallBudget != null
        ? Math.round((forecast.projectedTotal - overallBudget) * 100) / 100
        : null,
  };
}

// Smart insights: likely subscriptions (not already tracked) + spend anomalies, over
// the user's personal expense history (base currency).
export async function getInsights(auth: JWTPayload) {
  await connectDB();
  const DAY = 86400000;
  const since = new Date(Date.now() - 365 * DAY);

  const rows = await Expense.find({
    createdBy: auth.userId,
    type: "personal",
    date: { $gte: since },
    $or: [
      { direction: "expense" },
      { direction: { $exists: false } },
      { direction: null },
    ],
  })
    .select("description category amount amountBase date recurringId")
    .lean();

  const mapped: InsightExpense[] = rows.map((r) => ({
    _id: r._id.toString(),
    description: r.description,
    category: r.category,
    amount: r.amountBase ?? r.amount,
    date: new Date(r.date).toISOString(),
    recurringId: r.recurringId ? r.recurringId.toString() : null,
  }));

  const rules = await RecurringRule.find({ userId: auth.userId })
    .select("template.description")
    .lean();
  const trackedKeys = new Set(
    rules.map((r) =>
      r.template.description.trim().toLowerCase().replace(/\s+/g, " ")
    )
  );

  const subscriptions = detectSubscriptions(mapped, trackedKeys);
  const recentCutoff = Date.now() - 90 * DAY;
  const anomalies = detectAnomalies(
    mapped.filter((e) => Date.parse(e.date) >= recentCutoff)
  );

  return { subscriptions, anomalies };
}

// ── Spending Coach chat (Phase 3) ───────────────────

// A compact financial summary the model answers from — reuses existing analytics so
// we never hand raw transactions to the LLM.
export async function buildCoachContext(auth: JWTPayload): Promise<string> {
  const [all, budgets, forecast, insights, accounts] = await Promise.all([
    getSummary({ scope: "all", settled: "all", mine: "false" }, auth),
    getBudgets(undefined, auth),
    getForecast(auth),
    getInsights(auth),
    listAccounts(auth),
  ]);
  const base = await getBaseCurrency(auth.userId);
  const m = (n: number) => `${base} ${Math.round(n)}`;

  const topCats = all.byCategory
    .slice(0, 6)
    .map((c) => `${c.category} ${m(c.total)} (${c.count})`)
    .join(", ");
  const months = all.byMonth
    .slice(-4)
    .map((mo) => `${mo.year}-${String(mo.month).padStart(2, "0")} ${m(mo.total)}`)
    .join(", ");
  const budgetLines =
    budgets.budgets
      .map((b) => `${b.scope === "overall" ? "Overall" : b.category} ${m(b.spent)}/${m(b.limit)} (${b.status})`)
      .join("; ") || "none set";
  const subs =
    insights.subscriptions.slice(0, 8).map((s) => `${s.description} ${m(s.amount)}/${s.cadence}`).join(", ") ||
    "none detected";
  const anomalies =
    insights.anomalies.slice(0, 5).map((a) => `${a.description} ${m(a.amount)} (${a.ratio}x usual ${a.category})`).join(", ") ||
    "none";
  const netWorth = accounts.reduce((s, a) => s + a.balance, 0);

  return [
    `Total spend (all time): ${m(all.totalAmount)} over ${all.totalCount} entries.`,
    `Income (all time): ${m(all.incomeAmount)}. Net (income - spend): ${m(all.netAmount)}.`,
    `Top spend categories: ${topCats}.`,
    `Recent monthly spend: ${months}.`,
    `This month so far ${m(forecast.monthToDate)}; projected month-end ${m(forecast.projectedTotal)}${forecast.overallBudget != null ? `; overall budget ${m(forecast.overallBudget)}` : ""}.`,
    `Budgets: ${budgetLines}.`,
    all.largest ? `Largest single expense: ${all.largest.description} ${m(all.largest.amount)} (${all.largest.category}).` : "",
    `Detected subscriptions: ${subs}.`,
    `Spend anomalies: ${anomalies}.`,
    `Accounts net worth: ${m(netWorth)} across ${accounts.length} account(s).`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ── Savings goals (Phase 4) ─────────────────────────

export async function listGoals(
  auth: JWTPayload,
  opts: { includeArchived?: boolean } = {}
) {
  await connectDB();
  // Mirrors listAccounts. Without a way to read archived goals back, archiving
  // one would hide it permanently — which is why neither client offered the
  // action even though updateGoalSchema accepts the flag.
  const filter: Record<string, unknown> = { userId: auth.userId };
  if (!opts.includeArchived) filter.archived = false;

  const goals = await Goal.find(filter).sort({ createdAt: 1 }).lean();

  // Account-linked goals track that account's live balance. Include archived
  // accounts — archiving an account shouldn't zero a linked goal's progress
  // (the money didn't move, only the visibility flag).
  const needBalances = goals.some((g) => g.linkedAccountId);
  const balanceById = new Map<string, number>();
  if (needBalances) {
    const accounts = await listAccounts(auth, { includeArchived: true });
    for (const a of accounts) balanceById.set(a._id.toString(), a.balance);
  }

  const now = new Date();
  return goals.map((g) => {
    const linkedId = g.linkedAccountId?.toString() ?? null;
    const saved = linkedId ? balanceById.get(linkedId) ?? 0 : g.savedAmount;
    return {
      _id: g._id.toString(),
      name: g.name,
      deadline: g.deadline ? new Date(g.deadline).toISOString().slice(0, 10) : null,
      linkedAccountId: linkedId,
      ...goalProgress(g.target, saved, g.deadline ?? null, now),
    };
  });
}

export async function createGoal(input: CreateGoalInput, auth: JWTPayload) {
  await connectDB();
  const linkedAccountId = await resolveAccountId(input.linkedAccountId, auth.userId);
  const goal = await Goal.create({
    userId: auth.userId,
    name: input.name,
    target: input.target,
    currency: await getBaseCurrency(auth.userId),
    savedAmount: linkedAccountId ? 0 : input.savedAmount,
    deadline: input.deadline ? new Date(input.deadline) : null,
    linkedAccountId,
  });
  return goal.toObject();
}

export async function updateGoal(
  id: string,
  input: UpdateGoalInput,
  auth: JWTPayload
) {
  await connectDB();
  const goal = await Goal.findOne({
    _id: toObjectId(id, "goalId"),
    userId: auth.userId,
  });
  if (!goal) throw new Error("Goal not found");
  if (input.name !== undefined) goal.name = input.name;
  if (input.target !== undefined) goal.target = input.target;
  if (input.savedAmount !== undefined) goal.savedAmount = input.savedAmount;
  if (input.deadline !== undefined)
    goal.deadline = input.deadline ? new Date(input.deadline) : null;
  if (input.archived !== undefined) goal.archived = input.archived;
  await goal.save();
  return goal.toObject();
}

// Top up (or withdraw with a negative amount) a manual goal's saved balance.
export async function contributeGoal(
  id: string,
  input: ContributeGoalInput,
  auth: JWTPayload
) {
  await connectDB();
  const goal = await Goal.findOne({
    _id: toObjectId(id, "goalId"),
    userId: auth.userId,
  });
  if (!goal) throw new Error("Goal not found");
  if (goal.linkedAccountId) {
    // "must" → handleRouteError maps this to 400, not a 500.
    throw new Error("A linked goal must be funded through its account, not a contribution.");
  }
  goal.savedAmount = Math.max(0, goal.savedAmount + input.amount);
  await goal.save();
  return goal.toObject();
}

export async function removeGoal(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await Goal.deleteOne({
    _id: toObjectId(id, "goalId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("Goal not found");
  return { deleted: true };
}

// ── Money notes (informal lent/borrowed) ────────────

/** Resolve the email on a note form to a registered user other than the caller. */
async function resolveLinkedUser(email: string, auth: JWTPayload) {
  await assertNotDemo(
    auth.userId,
    "The demo account can't link a note to a registered person. Save it with just their name, or create a free account."
  );
  const user = await User.findOne({
    email: email.trim().toLowerCase(),
    ...REAL_ACCOUNTS_ONLY,
  })
    .select("name email")
    .lean();
  // Carries its own status: handleRouteError keys on the words "not found",
  // which this message does not contain, and it would surface as a 500.
  if (!user) {
    throw Object.assign(new Error("No Splitzy user found with that email"), { status: 404 });
  }
  const id = user._id.toString();
  if (id === auth.userId) {
    throw Object.assign(new Error("You can't link a note to yourself"), { status: 400 });
  }
  return { id, name: user.name };
}

/**
 * The viewer's money notes: the ones they wrote, plus the ones other people
 * wrote ABOUT them and linked to their account.
 *
 * A linked note is one fact seen from two sides, so the second kind is
 * mirrored before it leaves the server: "Mohit lent Rahul 500" reaches Rahul
 * as a borrowed note from Mohit. It stays Mohit's note — Rahul cannot edit,
 * settle or delete it, only hide it from his own list.
 */
export async function listMoneyNotes(auth: JWTPayload) {
  await connectDB();
  const [own, aboutMe] = await Promise.all([
    MoneyNote.find({ userId: auth.userId }).lean(),
    MoneyNote.find({
      linkedUserId: auth.userId,
      hiddenByLinked: { $ne: true },
    }).lean(),
  ]);

  const otherIds = Array.from(
    new Set([
      ...own.map((n) => n.linkedUserId).filter((id): id is string => !!id),
      ...aboutMe.map((n) => n.userId),
    ])
  );
  const users = otherIds.length
    ? await User.find({ _id: { $in: otherIds } }).select("name email").lean()
    : [];
  const userById = new Map(users.map((u) => [u._id.toString(), u]));

  const notes = [
    ...own.map((n) => {
      const linked = n.linkedUserId ? userById.get(n.linkedUserId) : undefined;
      return {
        ...n,
        mirrored: false,
        ownerName: null as string | null,
        linkedName: linked?.name ?? null,
        linkedEmail: linked?.email ?? null,
      };
    }),
    ...aboutMe.map((n) => {
      const owner = userById.get(n.userId);
      return {
        ...n,
        mirrored: true,
        direction: n.direction === "lent" ? ("borrowed" as const) : ("lent" as const),
        personName: owner?.name ?? "Someone",
        ownerName: owner?.name ?? "Someone",
        linkedName: null as string | null,
        linkedEmail: null as string | null,
      };
    }),
  ];

  const now = Date.now();
  // Outstanding first (soonest due at the top, no-due-date last), then
  // settled ones newest-first.
  const open = notes
    .filter((n) => !n.settledAt)
    .sort((a, b) => {
      const ad = a.dueBy ? new Date(a.dueBy).getTime() : Infinity;
      const bd = b.dueBy ? new Date(b.dueBy).getTime() : Infinity;
      return ad - bd;
    });
  const settled = notes
    .filter((n) => n.settledAt)
    .sort(
      (a, b) =>
        new Date(b.settledAt!).getTime() - new Date(a.settledAt!).getTime()
    );
  return [...open, ...settled].map((n) => ({
    ...n,
    _id: n._id.toString(),
    // A note is overdue only AFTER its due date, not on it. dueBy is stored at
    // UTC midnight, so comparing it to "now" flagged the note as overdue from
    // the first moment of the day it was actually due.
    overdue:
      !n.settledAt &&
      !!n.dueBy &&
      new Date(n.dueBy).getTime() + 86_400_000 <= now,
  }));
}

export async function createMoneyNote(
  input: CreateMoneyNoteInput,
  auth: JWTPayload
) {
  await connectDB();
  const currency = input.currency ?? (await getBaseCurrency(auth.userId));
  const linked = input.linkedEmail
    ? await resolveLinkedUser(input.linkedEmail, auth)
    : null;
  const note = await MoneyNote.create({
    userId: auth.userId,
    direction: input.direction,
    personName: input.personName.trim(),
    amount: input.amount,
    currency,
    description: input.description,
    givenOn: new Date(input.givenOn),
    dueBy: input.dueBy ? new Date(input.dueBy) : null,
    linkedUserId: linked?.id ?? null,
    // A link is a request: the other person accepts it before it counts.
    linkPending: !!linked,
  });
  if (linked) await tellLinkedUser(note.toObject(), "created", auth);
  return note.toObject();
}

/** Best effort: a note about someone should not reach them as a surprise. */
async function tellLinkedUser(
  note: {
    linkedUserId?: string | null;
    hiddenByLinked?: boolean;
    direction: "lent" | "borrowed";
    amount: number;
    currency: string;
    description: string;
    dueBy: Date | null;
  },
  kind: "created" | "reminder" | "settled",
  auth: JWTPayload
) {
  if (!note.linkedUserId) return;
  // Hidden means "leave me out of this one" — except a reminder, which the
  // owner sends on purpose and expects to land.
  if (note.hiddenByLinked && kind !== "reminder") return;
  try {
    const me = await User.findById(auth.userId).select("name").lean();
    await notifyMoneyNote({
      recipientId: note.linkedUserId,
      actorName: me?.name ?? auth.name,
      kind,
      direction: note.direction,
      amount: note.amount,
      currency: note.currency,
      description: note.description,
      dueBy: note.dueBy,
    });
  } catch {
    /* notifications are optional */
  }
}

export async function updateMoneyNote(
  id: string,
  input: UpdateMoneyNoteInput,
  auth: JWTPayload
) {
  await connectDB();
  const note = await MoneyNote.findOne({
    _id: toObjectId(id, "noteId"),
    userId: auth.userId,
  });
  if (!note) throw new Error("Money note not found");

  if (input.direction !== undefined) note.direction = input.direction;
  if (input.personName !== undefined) note.personName = input.personName.trim();
  if (input.amount !== undefined) note.amount = input.amount;
  if (input.currency !== undefined) note.currency = input.currency;
  if (input.description !== undefined) note.description = input.description;
  if (input.givenOn !== undefined) note.givenOn = new Date(input.givenOn);
  if (input.dueBy !== undefined)
    note.dueBy = input.dueBy ? new Date(input.dueBy) : null;
  // settled: true stamps now (idempotent); false re-opens the note.
  const wasSettled = !!note.settledAt;
  if (input.settled !== undefined)
    note.settledAt = input.settled ? note.settledAt ?? new Date() : null;

  // Linking to someone new starts that person off fresh: not hidden, not
  // recently reminded.
  const previousLink = note.linkedUserId ?? null;
  if (input.linkedEmail !== undefined) {
    const linked = input.linkedEmail
      ? await resolveLinkedUser(input.linkedEmail, auth)
      : null;
    if ((linked?.id ?? null) !== previousLink) {
      note.linkedUserId = linked?.id ?? null;
      note.hiddenByLinked = false;
      note.remindedAt = null;
      note.linkPending = !!linked;
    }
  }

  await note.save();
  const saved = note.toObject();
  if (saved.linkedUserId && saved.linkedUserId !== previousLink) {
    await tellLinkedUser(saved, "created", auth);
  } else if (!wasSettled && saved.settledAt) {
    await tellLinkedUser(saved, "settled", auth);
  }
  return saved;
}

/** The owner nudges the linked person about money they took. Once a day. */
export async function remindMoneyNote(id: string, auth: JWTPayload) {
  await connectDB();
  const note = await MoneyNote.findOne({
    _id: toObjectId(id, "noteId"),
    userId: auth.userId,
  });
  if (!note) throw new Error("Money note not found");
  if (!note.linkedUserId) {
    throw Object.assign(
      new Error("Link this note to a Splitzy user to send reminders"),
      { status: 400 }
    );
  }
  if (note.linkPending) {
    throw Object.assign(
      new Error("They haven't accepted this note yet, so it can't be reminded about"),
      { status: 400 }
    );
  }
  if (note.settledAt) throw new Error("This note is already settled");
  if (note.direction !== "lent") {
    throw Object.assign(
      new Error("Reminders are for money you gave, not money you took"),
      { status: 400 }
    );
  }
  const DAY = 86_400_000;
  if (note.remindedAt && Date.now() - new Date(note.remindedAt).getTime() < DAY) {
    throw new Error("Already reminded in the last 24 hours");
  }
  note.remindedAt = new Date();
  await note.save();
  await tellLinkedUser(note.toObject(), "reminder", auth);
  return { ok: true, remindedAt: note.remindedAt.toISOString() };
}

/**
 * The linked person agrees the note is right. From then on it counts in their
 * balances and the owner can send reminders. Declining is hiding: the note
 * stays pending, out of their list and out of their balances.
 */
export async function acceptMoneyNote(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await MoneyNote.updateOne(
    { _id: toObjectId(id, "noteId"), linkedUserId: auth.userId },
    { $set: { linkPending: false, hiddenByLinked: false } }
  );
  if (res.matchedCount === 0) throw new Error("Money note not found");
  return { accepted: true };
}

/** The linked person removes someone else's note from their own list. */
export async function hideMoneyNote(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await MoneyNote.updateOne(
    { _id: toObjectId(id, "noteId"), linkedUserId: auth.userId },
    { $set: { hiddenByLinked: true } }
  );
  if (res.matchedCount === 0) throw new Error("Money note not found");
  return { hidden: true };
}

export async function removeMoneyNote(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await MoneyNote.deleteOne({
    _id: toObjectId(id, "noteId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("Money note not found");
  return { deleted: true };
}

// ── To-dos ──────────────────────────────────────────

export async function listTodos(auth: JWTPayload) {
  await connectDB();
  // Open items first (oldest due first, then newest created), done items last.
  const todos = await Todo.find({ userId: auth.userId })
    .sort({ done: 1, dueDate: 1, createdAt: -1 })
    .lean();
  return todos.map((t) => ({ ...t, _id: t._id.toString() }));
}

export async function createTodo(input: CreateTodoInput, auth: JWTPayload) {
  await connectDB();
  const todo = await Todo.create({
    userId: auth.userId,
    text: input.text.trim(),
    dueDate: input.dueDate ? new Date(input.dueDate) : null,
  });
  return todo.toObject();
}

export async function updateTodo(
  id: string,
  input: UpdateTodoInput,
  auth: JWTPayload
) {
  await connectDB();
  const todo = await Todo.findOne({
    _id: toObjectId(id, "todoId"),
    userId: auth.userId,
  });
  if (!todo) throw new Error("To-do not found");

  if (input.text !== undefined) todo.text = input.text.trim();
  if (input.dueDate !== undefined)
    todo.dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (input.done !== undefined) {
    todo.done = input.done;
    todo.doneAt = input.done ? todo.doneAt ?? new Date() : null;
  }

  await todo.save();
  return todo.toObject();
}

export async function removeTodo(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await Todo.deleteOne({
    _id: toObjectId(id, "todoId"),
    userId: auth.userId,
  });
  if (res.deletedCount === 0) throw new Error("To-do not found");
  return { deleted: true };
}

// ── Group notification controls ─────────────────────

/** Switch pushes about this group's activity on or off for the caller. */
/**
 * A member asks the creator to delete the group.
 *
 * Deleting is the creator's alone — it takes every member's history with it —
 * so everyone else gets a way to ask instead of a button that only errors.
 * One open request per member; the creator is told each time.
 */
export async function requestGroupDeletion(groupId: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  if (group.createdBy === auth.userId) {
    // handleRouteError maps messages to statuses by keyword and this one has
    // none, so it carries its own rather than surfacing as a 500.
    throw Object.assign(
      new Error("You created this group — you can delete it yourself"),
      { status: 400 }
    );
  }
  const requests = group.deleteRequests ?? [];
  if (requests.some((r) => r.userId === auth.userId)) {
    throw new Error("You already asked for this group to be deleted");
  }

  const me = await User.findById(auth.userId).select("name").lean();
  const name = me?.name ?? auth.name;
  group.deleteRequests = [...requests, { userId: auth.userId, name, requestedAt: new Date() }];
  await group.save();

  try {
    await notifyGroupDeleteRequest({
      creatorId: group.createdBy,
      requesterId: auth.userId,
      requesterName: name,
      groupName: group.name,
      groupId: group._id.toString(),
    });
  } catch {
    /* notifications are optional */
  }
  return { deleteRequests: group.toObject().deleteRequests ?? [] };
}

/** A member withdraws their own request; the creator dismisses all of them. */
export async function clearGroupDeletionRequest(groupId: string, auth: JWTPayload) {
  await connectDB();
  const group = await Group.findById(groupId);
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  group.deleteRequests =
    group.createdBy === auth.userId
      ? []
      : (group.deleteRequests ?? []).filter((r) => r.userId !== auth.userId);
  await group.save();
  return { deleteRequests: group.toObject().deleteRequests ?? [] };
}

export async function setGroupMuted(
  groupId: string,
  muted: boolean,
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  await Group.updateOne(
    { _id: group._id, "members.userId": auth.userId },
    { $set: { "members.$.muted": muted } }
  );
  return { muted };
}

/**
 * "Remind": the caller, who is owed, asks one debtor to settle. Only a debt
 * the current plan actually contains can be reminded, and only once a day
 * per debtor — the button is a nudge, not a channel for pestering.
 */
export async function remindDebt(
  groupId: string,
  debtorId: string,
  auth: JWTPayload
) {
  await connectDB();
  const group = await Group.findById(groupId).lean();
  if (!group || !isActiveMember(group, auth.userId)) {
    throw new Error("Group not found or access denied");
  }
  if (debtorId.startsWith("guest:")) {
    throw new Error("Guests have no account to notify");
  }
  if (!isActiveMember(group, debtorId)) {
    throw new Error("Member not found in this group");
  }

  const { settlements } = await getGroupBalances(groupId, auth);
  const row = settlements.find(
    (t) => t.from.id === debtorId && t.to.id === auth.userId
  );
  if (!row) throw new Error("Nothing outstanding from them to you");

  const recent = await DebtReminder.findOne({
    groupId: group._id,
    debtorId,
    creditorId: auth.userId,
    manualAt: { $gte: new Date(Date.now() - DAY_MS) },
  }).lean();
  if (recent) throw new Error("Already reminded in the last 24 hours");

  // Transfers are in the group's currency (calculateBalances works on
  // amountBase), so that is what the amount is converted from.
  const [currency, me] = await Promise.all([
    groupCurrency(group),
    User.findById(auth.userId).select("name").lean(),
  ]);
  await notifyDebtReminder({
    debtorId,
    creditorId: auth.userId,
    creditorName: me?.name ?? auth.name,
    groupName: group.name,
    groupId: group._id.toString(),
    amountBase: row.amount,
    currency,
  });

  const sentAt = new Date();
  await DebtReminder.updateOne(
    { groupId: group._id, debtorId, creditorId: auth.userId },
    { $set: { manualAt: sentAt } },
    { upsert: true }
  );
  return { ok: true as const, remindedAt: sentAt.toISOString() };
}

// ── Daily group jobs (cron) ─────────────────────────

/**
 * Runs once a day from the cron route. Three nudges, each rate-limited so a
 * dormant group is not pestered:
 *  - Monday digest: to each member who was part of last week's expenses,
 *    how many, their own share of them, and where they stand. No group
 *    totals; members untouched by last week hear nothing.
 *  - Debt nudge: after 7 quiet days each debtor hears what they owe — one
 *    push per group listing everyone they owe in it — at most once a week
 *    per creditor (a person's own "Remind" counts too).
 *  - Settle-up suggestion: after 30 quiet days with money outstanding, every
 *    member who owes or is owed hears their own figure once, then not for
 *    another 30 days. Members already square are not told.
 * "Quiet" is measured from the newest unsettled row, payments included, so
 * any movement resets the clock. Muted members hear none of these.
 */
export type PlannedPush = {
  kind: "digest" | "nudge" | "settleUp";
  group: string;
  to: string;
  amount?: number;
  days?: number;
};

export async function runDailyGroupJobs(
  now = new Date(),
  opts: { dryRun?: boolean } = {}
) {
  await connectDB();
  // Dry run: say what would go out and touch nothing — the rules can be
  // checked against real data without a single push leaving.
  const dry = opts.dryRun === true;
  const planned: PlannedPush[] = [];
  const unsettled = {
    $or: [{ settledAt: null }, { settledAt: { $exists: false } }],
  };
  const open = await Expense.aggregate<{
    _id: mongoose.Types.ObjectId;
    lastAt: Date;
  }>([
    { $match: { type: "group", groupId: { $ne: null }, ...unsettled } },
    { $group: { _id: "$groupId", lastAt: { $max: "$createdAt" } } },
  ]);
  const lastById = new Map(open.map((r) => [r._id.toString(), r.lastAt]));

  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const digestDay = now.getUTCDay() === 1;
  const activeThisWeek = new Set<string>(
    digestDay
      ? (
          await Expense.distinct("groupId", {
            type: "group",
            isSettlement: { $ne: true },
            createdAt: { $gte: weekAgo },
          })
        )
          .filter(Boolean)
          .map((id) => String(id))
      : []
  );

  const ids = new Set<string>([...lastById.keys(), ...activeThisWeek]);
  // Demo accounts get no pushes, and each one comes with groups of its own:
  // leave those out up front, or a busy day of demos adds a query or two per
  // group to this run for nothing. A demo account cannot be invited anywhere,
  // so the groups it is in are exactly the ones it created.
  const demoIds = (await User.find({ isDemo: true }).select("_id").lean()).map((u) =>
    u._id.toString()
  );
  const groups = await Group.find({
    _id: { $in: Array.from(ids).map((id) => new mongoose.Types.ObjectId(id)) },
    ...(demoIds.length > 0 ? { createdBy: { $nin: demoIds } } : {}),
  }).lean();

  const done = { digests: 0, nudges: 0, settleUps: 0 };
  for (const group of groups) {
    try {
      const gid = group._id.toString();
      const recipients = notifiableMembers(group);
      if (recipients.length === 0) continue;

      const currency = await groupCurrency(group);
      const openRows = await Expense.find({
        groupId: group._id,
        type: "group",
        ...unsettled,
      }).lean();
      const balances = calculateBalances(openRows as ExpenseDoc[]);
      const settlements = calculateSettlements(balances);

      if (digestDay && activeThisWeek.has(gid)) {
        const week = await Expense.find({
          groupId: group._id,
          type: "group",
          isSettlement: { $ne: true },
          createdAt: { $gte: weekAgo },
        }).lean();
        // Per member: the expenses they were part of and their share of them.
        // The group-wide total is not what anyone owes, so it is not sent.
        const shares: Record<string, number> = {};
        const counts: Record<string, number> = {};
        for (const e of week) {
          for (const [id, v] of Object.entries(sharesInBase(e))) {
            shares[id] = (shares[id] ?? 0) + v;
          }
          for (const id of involvedIn(e)) counts[id] = (counts[id] ?? 0) + 1;
        }
        const digestTo = recipients.filter((id) => (counts[id] ?? 0) > 0);
        if (dry) {
          for (const to of digestTo) {
            planned.push({ kind: "digest", group: group.name, to, amount: shares[to] ?? 0 });
          }
        } else {
          await Promise.all(
            digestTo.map((recipientId) =>
              notifyGroupDigest({
                recipientId,
                groupName: group.name,
                groupId: group._id.toString(),
                count: counts[recipientId],
                shareBase: shares[recipientId] ?? 0,
                netBase:
                  balances.find((b) => b.memberId === recipientId)?.netBalance ?? 0,
                currency,
              })
            )
          );
        }
        if (digestTo.length > 0) done.digests += 1;
      }

      if (settlements.length === 0) continue;
      const lastAt = lastById.get(gid);
      if (!lastAt) continue;
      const quietDays = Math.floor(
        (now.getTime() - new Date(lastAt).getTime()) / DAY_MS
      );
      if (quietDays < 7) continue;

      const lastSuggested = group.settleNudgedAt
        ? new Date(group.settleNudgedAt).getTime()
        : 0;
      if (quietDays >= 30 && now.getTime() - lastSuggested >= 30 * DAY_MS) {
        // Each member's own position, not the group's outstanding total;
        // members already square have nothing to settle and are skipped.
        const nets: Record<string, number> = {};
        for (const id of recipients) {
          const net = balances.find((b) => b.memberId === id)?.netBalance ?? 0;
          if (Math.abs(net) > 0.01) nets[id] = net;
        }
        if (dry) {
          for (const [to, net] of Object.entries(nets)) {
            planned.push({ kind: "settleUp", group: group.name, to, amount: net, days: quietDays });
          }
        } else {
          await notifySettleUpSuggestion({
            nets,
            groupName: group.name,
            groupId: group._id.toString(),
            currency,
            daysQuiet: quietDays,
          });
          await Group.updateOne({ _id: group._id }, { $set: { settleNudgedAt: now } });
          // The suggestion already covers every debt in the group; hold the
          // individual nudges for a week rather than doubling up.
          await Promise.all(
            settlements.map((t) =>
              DebtReminder.updateOne(
                { groupId: group._id, debtorId: t.from.id, creditorId: t.to.id },
                { $set: { autoAt: now } },
                { upsert: true }
              )
            )
          );
        }
        done.settleUps += 1;
        continue;
      }

      // Collect each debtor's still-unreminded debts first, then send one
      // push per debtor that names everyone they owe.
      const weekAgoMs = now.getTime() - 7 * DAY_MS;
      const byDebtor = new Map<string, typeof settlements>();
      for (const t of settlements) {
        if (!recipients.includes(t.from.id)) continue;
        const prior = await DebtReminder.findOne({
          groupId: group._id,
          debtorId: t.from.id,
          creditorId: t.to.id,
        }).lean();
        const lastSent = Math.max(
          prior?.manualAt ? new Date(prior.manualAt).getTime() : 0,
          prior?.autoAt ? new Date(prior.autoAt).getTime() : 0
        );
        if (lastSent >= weekAgoMs) continue;
        byDebtor.set(t.from.id, [...(byDebtor.get(t.from.id) ?? []), t]);
      }
      for (const [debtorId, owed] of byDebtor) {
        const total = owed.reduce((sum, t) => sum + t.amount, 0);
        if (dry) {
          planned.push({ kind: "nudge", group: group.name, to: debtorId, amount: total, days: quietDays });
        } else {
          await notifyDebtNudge({
            debtorId,
            groupName: group.name,
            groupId: group._id.toString(),
            currency,
            daysQuiet: quietDays,
            creditors: owed.map((t) => ({ name: t.to.name, amount: t.amount })),
          });
          await Promise.all(
            owed.map((t) =>
              DebtReminder.updateOne(
                { groupId: group._id, debtorId, creditorId: t.to.id },
                { $set: { autoAt: now } },
                { upsert: true }
              )
            )
          );
        }
        done.nudges += 1;
      }
    } catch (err) {
      console.error("[group-jobs]", group._id.toString(), err);
    }
  }
  return { ...done, planned };
}

// ── Category memory ─────────────────────────────────

/**
 * The person's own description → category habits, from their last year of
 * spending (newest 2,000 entries). The add-expense forms use it to pick the
 * category as the description is typed.
 */
export async function getCategoryMemory(auth: JWTPayload) {
  await connectDB();
  const rows = await Expense.find({
    createdBy: auth.userId,
    $or: [{ direction: "expense" }, { direction: { $exists: false } }, { direction: null }],
    isSettlement: { $ne: true },
    date: { $gte: new Date(Date.now() - 365 * DAY_MS) },
  })
    .sort({ createdAt: -1 })
    .limit(2000)
    .select("description category")
    .lean();
  return buildCategoryMemory(
    rows.map((r) => ({
      description: r.description ?? "",
      category: normalizeExpenseCategory(r.category),
    })),
    CATEGORIES
  );
}
