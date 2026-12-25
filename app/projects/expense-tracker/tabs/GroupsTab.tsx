"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Users, X } from "lucide-react";
import type { KnownPerson, MyBalances } from "../types";
import { useAuth } from "../../../../lib/authContext";
import { GroupDetail } from "../components/GroupDetail";
import { relativeTime } from "../../../../lib/utils";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { getBaseCurrency } from "../prefs";
import { showAlert } from "../dialog";
import { Avatar, AvatarStack, EmptyState, Skeleton, withViewTransition } from "../ui";
import { MINT, ROSE, bigMoney } from "../components/group/types";

type Group = {
  _id: string;
  name: string;
  description: string;
  members: { userId: string; email: string; name: string; isActive: boolean; isGuest?: boolean }[];
  // Newest expense recorded in the group; null when it has none yet. The list
  // API sorts on this, so the most recently used group comes back first.
  lastExpenseAt?: string | null;
};

type Invite = {
  _id: string;
  groupName: string;
  invitedBy: { id: string; name: string };
  /** Set when accepting takes over a guest's place and expenses. */
  guestName?: string | null;
  createdAt: string;
};

export function GroupsTab({
  openGroupId,
  onOpened,
}: {
  /** A group to open straight away — set when a notification was clicked. */
  openGroupId?: string | null;
  onOpened?: () => void;
} = {}) {
  const { authFetch } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  // Net position per group, so a card answers "am I owed here?" without
  // opening it. null until /my-balances answers (or if it fails), so a card
  // never claims "settled up" on missing data.
  const [netByGroup, setNetByGroup] = useState<Record<string, number> | null>(null);
  const [base, setBase] = useState("INR");
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);

  useEffect(() => {
    if (!openGroupId) return;
    setSelectedId(openGroupId);
    onOpened?.();
  }, [openGroupId, onOpened]);

  async function fetchGroups() {
    setLoading(true);
    try {
      const [gRes, iRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/groups"),
        authFetch("/api/projects/expense-tracker/invites"),
      ]);
      const data = await gRes.json().catch(() => ({}));
      const iData = await iRes.json().catch(() => ({}));
      setGroups(data.groups ?? []);
      setInvites(iData.invites ?? []);
    } catch {
      // network failure — keep last list; the empty state renders if none
    } finally {
      setLoading(false);
    }
    // Balances come second: the cards render without them, then fill in.
    try {
      const [bRes, baseCur] = await Promise.all([
        authFetch("/api/projects/expense-tracker/reports/my-balances"),
        getBaseCurrency(authFetch),
      ]);
      setBase(baseCur);
      const b = bRes.ok ? ((await bRes.json().catch(() => null)) as MyBalances | null) : null;
      if (b && Array.isArray(b.byGroup)) {
        setNetByGroup(Object.fromEntries(b.byGroup.map((g) => [g.groupId, g.net])));
      }
    } catch {
      // keep the cards without a balance line
    }
  }

  async function respondInvite(id: string, accept: boolean) {
    if (respondingId) return;
    setRespondingId(id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/invites/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accept }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn't respond to the invite");
      }
      await fetchGroups();
    } catch {
      showAlert("Network error — try again.");
    } finally {
      setRespondingId(null);
    }
  }

  useEffect(() => {
    fetchGroups();
  }, []);

  if (selectedId) {
    return (
      <GroupDetail
        groupId={selectedId}
        onBack={() => {
          withViewTransition(() => setSelectedId(null));
          fetchGroups();
        }}
      />
    );
  }

  // Across every group, in the viewer's base currency.
  const nets = netByGroup ? Object.values(netByGroup) : [];
  const owedToMe = nets.filter((n) => n > 0.01).reduce((a, n) => a + n, 0);
  const iOwe = nets.filter((n) => n < -0.01).reduce((a, n) => a - n, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-[0.18em] text-brand-300">
            Shared
          </div>
          <h2 className="text-[28px] font-bold leading-tight tracking-tight text-zinc-50">Groups</h2>
        </div>
        {!showCreate && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="group relative inline-flex min-h-[44px] items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-4 text-sm font-semibold text-white shadow-lg shadow-brand-500/30 transition-transform hover:scale-[1.03] active:scale-[0.97]"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            <span className="relative">+ New group</span>
          </button>
        )}
      </div>

      {!loading && groups.length > 0 && netByGroup && (owedToMe > 0 || iOwe > 0) && (
        <dl className="grid grid-cols-2 gap-3">
          <div className="glass rounded-2xl px-4 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">You owe</dt>
            <dd
              className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight"
              style={{ color: iOwe > 0 ? ROSE : undefined }}
              title={formatMoney(iOwe, base)}
            >
              {bigMoney(iOwe, base)}
            </dd>
          </div>
          <div className="glass rounded-2xl px-4 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">You&rsquo;re owed</dt>
            <dd
              className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight"
              style={{ color: owedToMe > 0 ? MINT : undefined }}
              title={formatMoney(owedToMe, base)}
            >
              {bigMoney(owedToMe, base)}
            </dd>
          </div>
        </dl>
      )}

      {invites.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Group invites">
          {invites.map((inv) => (
            <li
              key={inv._id}
              className="glass-strong splitzy-pop-in flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={inv.invitedBy.name} id={inv.invitedBy.id} size="md" decorative />
                <div className="min-w-0 text-sm text-zinc-200">
                  <span className="font-semibold">{inv.invitedBy.name}</span>{" "}
                  invited you to join{" "}
                  <span className="font-semibold text-brand-300">{inv.groupName}</span>
                  {inv.guestName && (
                    <span className="block text-xs text-zinc-400">
                      as {inv.guestName} — you&rsquo;ll take over the expenses recorded for them
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => respondInvite(inv._id, true)}
                  disabled={respondingId !== null}
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {respondingId === inv._id ? "…" : "Accept"}
                </button>
                <button
                  type="button"
                  onClick={() => respondInvite(inv._id, false)}
                  disabled={respondingId !== null}
                  className="inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50"
                >
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {showCreate && (
        <CreateGroupForm
          onCreated={() => {
            setShowCreate(false);
            fetchGroups();
          }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {loading && groups.length === 0 ? (
        <div role="status" aria-label="Loading groups" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="glass flex flex-col gap-4 rounded-3xl p-5" style={{ opacity: 1 - i * 0.2 }}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <div className="flex">
                {Array.from({ length: 4 }, (_, j) => (
                  <Skeleton key={j} circle className={j > 0 ? "-ml-2 h-7 w-7" : "h-7 w-7"} />
                ))}
              </div>
            </div>
          ))}
          <span className="sr-only">Loading groups…</span>
        </div>
      ) : groups.length === 0 ? (
        !showCreate && (
          <div className="glass rounded-3xl">
            <EmptyState
              icon={<Users />}
              title="No groups yet"
              text="Split trips, rent and dinners with friends — Splitzy works out who owes whom."
              action={{ label: "Create your first group", onClick: () => setShowCreate(true) }}
            />
          </div>
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Your groups">
          {groups.map((g, i) => {
            const active = g.members.filter((m) => m.isActive !== false);
            // A group with no expenses yet has no position to show.
            const net = netByGroup && g.lastExpenseAt !== null ? (netByGroup[g._id] ?? 0) : null;
            return (
              <li key={g._id}>
                <button
                  type="button"
                  onClick={() => withViewTransition(() => setSelectedId(g._id))}
                  className="glass splitzy-pop-in group relative flex h-full w-full flex-col gap-4 overflow-hidden rounded-3xl p-5 text-left transition-all hover:-translate-y-1 hover:shadow-[0_20px_50px_-15px_rgba(99,102,241,0.45)] active:scale-[0.99]"
                  style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-400/70 to-transparent opacity-0 transition-opacity group-hover:opacity-100"
                  />
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block break-words text-lg font-semibold leading-snug text-zinc-50">
                        {g.name}
                      </span>
                      {g.description && (
                        <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-400">
                          {g.description}
                        </span>
                      )}
                    </span>
                    {net !== null && <NetPill net={net} base={base} />}
                  </span>
                  <span className="mt-auto flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <AvatarStack
                        people={active.map((m) => ({ name: m.name, id: m.userId, guest: m.isGuest }))}
                        max={4}
                        size="sm"
                      />
                      <span className="truncate text-xs text-zinc-400">
                        {active.length} {active.length === 1 ? "member" : "members"}
                        {/* undefined = an older API build that doesn't send the
                            field; say nothing rather than claim the group is empty. */}
                        {g.lastExpenseAt !== undefined &&
                          (g.lastExpenseAt
                            ? ` · active ${relativeTime(g.lastExpenseAt)}`
                            : " · no expenses yet")}
                      </span>
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-zinc-500 transition-transform group-hover:translate-x-1 group-hover:text-brand-300"
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** "You owe ₹362" / "You're owed ₹1,525" / "Settled up" for a group card. */
function NetPill({ net, base }: { net: number; base: string }) {
  if (Math.abs(net) < 0.01) {
    return (
      <span className="shrink-0 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-400">
        Settled up
      </span>
    );
  }
  const owed = net > 0;
  return (
    <span
      className="shrink-0 rounded-full px-2.5 py-1 text-right text-[11px] font-semibold leading-tight"
      style={{
        color: owed ? MINT : ROSE,
        background: owed ? "rgba(92, 242, 181, 0.12)" : "rgba(255, 107, 138, 0.12)",
      }}
      title={formatMoney(Math.abs(net), base)}
    >
      {owed ? "You're owed" : "You owe"}{" "}
      <span className="tabular-nums">{bigMoney(Math.abs(net), base)}</span>
    </span>
  );
}

function CreateGroupForm({
  onCreated,
  onCancel,
}: {
  onCreated: () => void;
  onCancel: () => void;
}) {
  const { authFetch } = useAuth();
  const [name, setName] = useState("");
  const [memberEmails, setMemberEmails] = useState(["", ""]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // People you already share a group with, so a new group of the usual
  // flatmates is a few clicks rather than a few addresses typed from memory.
  const [people, setPeople] = useState<KnownPerson[]>([]);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/people")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPeople(d?.people ?? []))
      .catch(() => {});
  }, [authFetch]);

  /** Fill the first empty field, or append one if they are all taken. */
  function addPerson(email: string) {
    setMemberEmails((prev) => {
      if (prev.includes(email)) return prev;
      const idx = prev.findIndex((v) => !v.trim());
      if (idx === -1) return [...prev, email];
      const next = [...prev];
      next[idx] = email;
      return next;
    });
  }

  function addMemberField() {
    setMemberEmails([...memberEmails, ""]);
  }

  function removeMemberField(i: number) {
    setMemberEmails(memberEmails.filter((_, idx) => idx !== i));
  }

  function updateMember(i: number, value: string) {
    const next = [...memberEmails];
    next[i] = value;
    setMemberEmails(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const emails = memberEmails.map((n) => n.trim()).filter(Boolean);

    // Invitees are optional: a group can start with just you, and people
    // without an account are added as guests afterwards.

    setSaving(true);
    setError(null);

    try {
      const res = await authFetch("/api/projects/expense-tracker/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, memberEmails: emails }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby="create-group-title"
      className="glass-strong splitzy-pop-in relative overflow-hidden rounded-3xl p-5"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />
      <h3 id="create-group-title" className="mb-4 text-base font-semibold text-zinc-100">New group</h3>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="create-group-name" className="mb-1 block text-xs uppercase tracking-wider text-zinc-400">
            Name
          </label>
          <input
            id="create-group-name"
            autoFocus
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Group name (e.g. Room 301)"
            required
            className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>

        <div>
          <label htmlFor="create-group-member-0" className="mb-1 block text-xs uppercase tracking-wider text-zinc-400">
            Invite by email{" "}
            <span className="normal-case text-zinc-500">
              (optional · registered users; add guests after creating)
            </span>
          </label>
          <div className="flex flex-col gap-2">
            {memberEmails.map((m, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900/80 text-[10px] font-semibold text-zinc-400">
                  {i + 1}
                </span>
                <input
                  id={`create-group-member-${i}`}
                  type="email"
                  value={m}
                  onChange={(e) => updateMember(i, e.target.value)}
                  placeholder={`Member ${i + 1} email`}
                  aria-label={i === 0 ? undefined : `Member ${i + 1} email`}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
                {memberEmails.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeMemberField(i)}
                    aria-label={`Remove member ${i + 1} field`}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-[#ff6b8a]"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addMemberField}
            className="mt-1 inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-brand-300 transition-colors hover:text-brand-200"
          >
            + Add member
          </button>

          {people.length > 0 && (
            <div className="mt-3">
              <div className="mb-1.5 text-[11px] uppercase tracking-wider text-zinc-400">
                People you split with
              </div>
              <div className="flex flex-wrap gap-2">
                {people
                  .filter((p) => !memberEmails.includes(p.email))
                  .slice(0, 8)
                  .map((p) => (
                    <button
                      key={p.userId}
                      type="button"
                      onClick={() => addPerson(p.email)}
                      className="flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.05] py-1 pl-1 pr-3 text-left transition-colors hover:bg-brand-500/15 active:scale-[0.97]"
                    >
                      <Avatar name={p.name} id={p.userId} size="sm" decorative />
                      <span>
                        <span className="block text-xs text-zinc-200">{p.name}</span>
                        <span className="block text-[10px] text-zinc-400">
                          {p.sharedGroups} shared{" "}
                          {p.sharedGroups === 1 ? "group" : "groups"}
                        </span>
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {error && (
          <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="group relative inline-flex min-h-[44px] items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 text-sm font-semibold text-white shadow-lg shadow-brand-500/30 transition-transform hover:scale-[1.03] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            <span className="relative">
              {saving ? "Creating…" : "Create group"}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}
