"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link2, X } from "lucide-react";
import { cn } from "../../../../lib/utils";
import type { KnownPerson } from "../types";
import { Avatar } from "../ui";

type Member = {
  userId: string;
  email: string;
  name: string;
  isActive: boolean;
  isGuest?: boolean;
};

type DeleteRequest = { userId: string; name: string; requestedAt: string };

type Props = {
  onClose: () => void;
  viewerId?: string;
  creatorId: string;

  // Group name
  groupName: string;
  /** Resolves true once the server accepted the new name. */
  onRename: (name: string) => Promise<boolean>;

  // Members
  members: Member[];
  onRemoveMember: (m: Member) => void;
  removingId: string | null;
  suggestions: KnownPerson[];
  suggestionsOpen: boolean;
  setSuggestionsOpen: (v: boolean) => void;
  newMember: string;
  setNewMember: (v: string) => void;
  onAddMember: () => void;
  addingMember: boolean;
  newGuest: string;
  setNewGuest: (v: string) => void;
  onAddGuest: () => void;
  addingGuest: boolean;

  // Notifications
  muted: boolean;
  muteBusy: boolean;
  onToggleMute: () => void;

  // Share link
  shareId: string | null;
  shareUrl: string;
  shareBusy: boolean;
  onToggleShare: () => void;
  onCopyShare: () => void;
  copied: boolean;

  // Danger zone
  deleteRequests: DeleteRequest[];
  deleteRequestBusy: boolean;
  onDeleteGroup: () => void;
  onRequestDelete: () => void;
  onLeave: () => void;
  /** Invite the real person behind a guest; resolves true when sent. */
  onInviteGuest: (guest: { userId: string; name: string }, email: string) => Promise<boolean>;
  /** Member: withdraws their own request. Creator: dismisses all of them. */
  onClearDeleteRequests: () => void;
};

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function GroupSettingsModal(props: Props) {
  const {
    onClose,
    viewerId,
    creatorId,
    groupName,
    onRename,
    members,
    onRemoveMember,
    removingId,
    suggestions,
    suggestionsOpen,
    setSuggestionsOpen,
    newMember,
    setNewMember,
    onAddMember,
    addingMember,
    newGuest,
    setNewGuest,
    onAddGuest,
    addingGuest,
    muted,
    muteBusy,
    onToggleMute,
    shareId,
    shareUrl,
    shareBusy,
    onToggleShare,
    onCopyShare,
    copied,
    deleteRequests,
    deleteRequestBusy,
    onDeleteGroup,
    onRequestDelete,
    onLeave,
    onInviteGuest,
    onClearDeleteRequests,
  } = props;

  const canManage = !!viewerId && viewerId === creatorId;
  // The guest row whose "Invite to Splitzy" is open, and the email typed.
  const [claimFor, setClaimFor] = useState<string | null>(null);
  const [claimEmail, setClaimEmail] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const creatorName =
    members.find((m) => m.userId === creatorId)?.name ?? "the creator";
  const myRequest = deleteRequests.find((r) => r.userId === viewerId);

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(groupName);
  const [savingName, setSavingName] = useState(false);

  async function saveName() {
    if (savingName) return;
    const next = nameDraft.trim();
    if (!next || next === groupName) {
      setRenaming(false);
      return;
    }
    setSavingName(true);
    const ok = await onRename(next);
    setSavingName(false);
    if (ok) setRenaming(false);
  }

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // An in-app alert/confirm raised from here sits on top and owns Escape;
      // closing the settings underneath it would be a surprise.
      if (document.getElementById("app-dialog-message")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      // Portalled to <body>, so it carries .splitzy itself for the glass
      // styles. On iPhone it is a bottom sheet; centred from sm up.
      className="splitzy fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-settings-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-sheet sheet-safe relative flex max-h-[94dvh] w-full max-w-lg splitzy-sheet-up flex-col overflow-hidden rounded-t-[28px] sm:max-h-[90dvh] sm:rounded-3xl"
      >
        {/* iPhone grab handle */}
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />

        <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/95 px-6 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="truncate text-[11px] uppercase tracking-[0.18em] text-brand-500/90">
              {groupName}
            </div>
            <h2 id="group-settings-title" className="text-lg font-semibold text-zinc-100">
              Group settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {/* a. Group name */}
          <section className="flex flex-col gap-2">
            <SectionLabel>Group name</SectionLabel>
            {renaming ? (
              <div className="flex gap-2">
                <input
                  autoFocus
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveName();
                    if (e.key === "Escape") {
                      // Cancel the edit, not the whole modal.
                      e.stopPropagation();
                      setRenaming(false);
                    }
                  }}
                  aria-label="Group name"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={saveName}
                  disabled={savingName || !nameDraft.trim()}
                  className="min-h-[44px] rounded-xl border border-brand-500/40 bg-brand-500/10 px-3 py-1.5 text-xs font-semibold text-brand-500 transition-colors hover:bg-brand-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingName ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  disabled={savingName}
                  className="min-h-[44px] rounded-xl border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words text-sm text-zinc-100">{groupName}</span>
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(groupName);
                      setRenaming(true);
                    }}
                    className="min-h-[44px] shrink-0 rounded-xl border border-zinc-700 bg-zinc-900/40 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500"
                  >
                    Rename
                  </button>
                ) : (
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    Only {creatorName} can rename
                  </span>
                )}
              </div>
            )}
          </section>

          {/* b. Members */}
          <section className="flex flex-col gap-2">
            <SectionLabel>Members ({members.filter((m) => m.isActive).length})</SectionLabel>
            <ul className="overflow-hidden rounded-2xl bg-white/[0.035]">
              {members.map((m, i) => (
                <li
                  key={m.userId}
                  className={cn(
                    "flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2",
                    i > 0 && "border-t border-zinc-800/60",
                    !m.isActive && "opacity-60"
                  )}
                >
                  <Avatar name={m.name} id={m.userId} guest={m.isGuest} size="md" decorative />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm text-zinc-200">
                      {m.name}
                      {m.userId === viewerId && (
                        <span className="ml-1 text-[11px] text-zinc-400">(you)</span>
                      )}
                    </span>
                    {!m.isGuest && m.email && (
                      <span className="block truncate text-[11px] text-zinc-400">{m.email}</span>
                    )}
                  </span>
                  {m.userId === creatorId && (
                    <span className="rounded-full border border-brand-500/30 bg-brand-500/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-brand-300">
                      creator
                    </span>
                  )}
                  {m.isGuest && (
                    <span className="rounded-full border border-zinc-700 bg-zinc-800/60 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-zinc-400">
                      guest
                    </span>
                  )}
                  {!m.isActive && (
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-amber-400">
                      left
                    </span>
                  )}
                  {canManage && m.isActive && m.userId !== creatorId && (
                    <button
                      type="button"
                      onClick={() => onRemoveMember(m)}
                      disabled={removingId !== null}
                      title={`Remove ${m.name} (their expenses stay)`}
                      aria-label={`Remove ${m.name}`}
                      className="-mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-[#ff6b8a] disabled:opacity-40"
                    >
                      {removingId === m.userId ? "…" : <X aria-hidden="true" className="h-4 w-4" />}
                    </button>
                  )}
                  {m.isGuest && m.isActive && claimFor !== m.userId && (
                    <button
                      type="button"
                      onClick={() => {
                        setClaimFor(m.userId);
                        setClaimEmail("");
                      }}
                      title={`Invite ${m.name} to Splitzy — they take over this guest's expenses`}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-brand-500/15 px-3 text-xs font-semibold text-brand-200 hover:bg-brand-500/25"
                    >
                      Invite to Splitzy
                    </button>
                  )}
                  {claimFor === m.userId && (
                    <form
                      className="flex basis-full flex-wrap items-center gap-2 pt-1"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!claimEmail.trim() || claimBusy) return;
                        setClaimBusy(true);
                        const ok = await onInviteGuest(m, claimEmail.trim());
                        setClaimBusy(false);
                        if (ok) setClaimFor(null);
                      }}
                    >
                      <input
                        type="email"
                        autoFocus
                        value={claimEmail}
                        onChange={(e) => setClaimEmail(e.target.value)}
                        placeholder={`${m.name}'s Splitzy email`}
                        aria-label={`${m.name}'s Splitzy email`}
                        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100 focus:border-brand-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={claimBusy || !claimEmail.trim()}
                        className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {claimBusy ? "…" : "Send invite"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setClaimFor(null)}
                        className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
                      >
                        Cancel
                      </button>
                      <span className="basis-full text-[11px] text-zinc-400">
                        When they accept, everything recorded for {m.name} becomes theirs.
                      </span>
                    </form>
                  )}
                </li>
              ))}
            </ul>

            <div className="flex gap-2">
              <input
                type="email"
                value={newMember}
                onChange={(e) => setNewMember(e.target.value)}
                placeholder="Invite member by email"
                className={inputClass}
                onFocus={() => setSuggestionsOpen(true)}
                // Delayed so a click on a suggestion registers before the list
                // unmounts — otherwise blur removes it mid-click.
                onBlur={() => setTimeout(() => setSuggestionsOpen(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onAddMember();
                  if (e.key === "Escape" && suggestionsOpen && suggestions.length > 0) {
                    // First Escape dismisses the list; the next closes the modal.
                    e.stopPropagation();
                    setSuggestionsOpen(false);
                  }
                }}
              />
              <button
                type="button"
                onClick={onAddMember}
                disabled={addingMember || !newMember.trim()}
                className="min-h-[44px] rounded-xl border border-brand-500/40 bg-brand-500/10 px-3 py-1.5 text-xs font-semibold text-brand-500 transition-all hover:-translate-y-0.5 hover:bg-brand-500/20 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
              >
                {addingMember ? "Inviting..." : "Invite"}
              </button>
            </div>
            {/* Suggestions narrow as you type, so the field still accepts an
                address nobody in your groups has. */}
            {suggestionsOpen && suggestions.length > 0 && (
              <div className="-mt-1 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/90">
                {suggestions.map((p, i) => (
                  <button
                    key={p.userId}
                    type="button"
                    onClick={() => {
                      setNewMember(p.email);
                      setSuggestionsOpen(false);
                    }}
                    className={cn(
                      "flex min-h-[48px] w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-brand-500/10",
                      i > 0 && "border-t border-zinc-800/60"
                    )}
                  >
                    <Avatar name={p.name} id={p.userId} size="sm" decorative />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-zinc-200">{p.name}</span>
                      <span className="block truncate text-[11px] text-zinc-400">
                        {p.email}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {p.sharedGroups} shared
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={newGuest}
                onChange={(e) => setNewGuest(e.target.value)}
                placeholder="Add a guest by name (no account)"
                className={inputClass}
                onKeyDown={(e) => e.key === "Enter" && onAddGuest()}
              />
              <button
                type="button"
                onClick={onAddGuest}
                disabled={addingGuest || !newGuest.trim()}
                className="min-h-[44px] rounded-xl border border-zinc-700 bg-zinc-800/40 px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-all hover:-translate-y-0.5 hover:bg-zinc-800/70 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
              >
                {addingGuest ? "Adding..." : "Add guest"}
              </button>
            </div>
          </section>

          {/* c. Notifications */}
          <section className="flex flex-col gap-2">
            <SectionLabel>Notifications</SectionLabel>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 px-3 py-2.5">
              <div className="min-w-0">
                <div id="group-mute-label" className="text-sm text-zinc-200">
                  Mute this group
                </div>
                <div className="text-[11px] text-zinc-500">
                  {muted
                    ? "You won't be notified about activity in this group."
                    : "You're notified about expenses you're part of, and when the group settles up."}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={muted}
                aria-labelledby="group-mute-label"
                onClick={onToggleMute}
                disabled={muteBusy}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors after:absolute after:-inset-2.5 after:content-[''] disabled:cursor-not-allowed disabled:opacity-50",
                  muted
                    ? "border-brand-500/60 bg-brand-500/40"
                    : "border-zinc-700 bg-zinc-800"
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
                    muted ? "translate-x-6" : "translate-x-1"
                  )}
                />
              </button>
            </div>
          </section>

          {/* d. Share link. Creating and revoking it is creator-only on the
              server; offering it to every member only produced "Couldn't
              create the share link". Members can still copy an existing one,
              as on mobile. */}
          {(canManage || shareId) && (
          <section className="flex flex-col gap-2">
            <SectionLabel>Share link</SectionLabel>
            {shareId ? (
              <div className="rounded-xl border border-brand-500/30 bg-brand-500/[0.06] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                    <Link2 aria-hidden="true" className="h-4 w-4 text-brand-300" />
                    Public split link
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={onToggleShare}
                      disabled={shareBusy}
                      className="-mr-2 min-h-[44px] rounded-xl px-2 text-xs text-[#ff6b8a] hover:bg-white/[0.05] disabled:opacity-50"
                    >
                      {shareBusy ? "Turning off..." : "Turn off"}
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Anyone with this link sees a read-only "who owes whom" — no login, no amounts editable.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.target.select()}
                    aria-label="Public split link"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300"
                  />
                  <button
                    type="button"
                    onClick={onCopyShare}
                    className="shrink-0 rounded-lg bg-gradient-to-r from-brand-600 to-brand-500 min-h-[44px] px-4 py-2 text-xs font-semibold text-white"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 px-3 py-2.5">
                <p className="min-w-0 text-[11px] text-zinc-500">
                  Create a public, read-only "who owes whom" link — no login needed to view it.
                </p>
                <button
                  type="button"
                  onClick={onToggleShare}
                  disabled={shareBusy}
                  className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900/40 min-h-[44px] px-4 py-2 text-sm text-zinc-300 transition-colors hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {shareBusy ? "Creating..." : "Share"}
                </button>
              </div>
            )}
          </section>
          )}

          {/* e. Danger zone */}
          <section className="flex flex-col gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-red-400/90">
              Danger zone
            </div>
            <div className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/[0.04] p-3">
              {canManage ? (
                <>
                  {deleteRequests.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                      <span className="min-w-0 text-xs text-amber-300">
                        {joinNames(deleteRequests.map((r) => r.name))} asked you to
                        delete this group
                      </span>
                      <button
                        type="button"
                        onClick={onClearDeleteRequests}
                        disabled={deleteRequestBusy}
                        className="min-h-[44px] shrink-0 text-xs text-zinc-300 underline-offset-2 hover:text-zinc-200 hover:underline disabled:opacity-50"
                      >
                        {deleteRequestBusy ? "Dismissing..." : "Dismiss requests"}
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 text-[11px] text-zinc-500">
                      Deletes the group and all its expenses. This cannot be undone.
                    </p>
                    <button
                      type="button"
                      onClick={onDeleteGroup}
                      className="shrink-0 rounded-lg border border-red-500/30 bg-red-500/5 min-h-[44px] px-4 py-2 text-sm text-red-400 transition-colors hover:border-red-500/60 hover:bg-red-500/10"
                    >
                      Delete group
                    </button>
                  </div>
                </>
              ) : myRequest ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm text-zinc-500">Deletion requested</span>
                  <button
                    type="button"
                    onClick={onClearDeleteRequests}
                    disabled={deleteRequestBusy}
                    className="min-h-[44px] text-xs text-zinc-300 underline-offset-2 hover:text-zinc-200 hover:underline disabled:opacity-50"
                  >
                    {deleteRequestBusy ? "Withdrawing..." : "Withdraw"}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] text-zinc-500">
                    Only {creatorName} can delete this group. You can ask them to.
                  </p>
                  <button
                    type="button"
                    onClick={onRequestDelete}
                    disabled={deleteRequestBusy}
                    className="w-fit max-w-full rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-2 text-left text-sm text-red-400 transition-colors hover:border-red-500/60 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deleteRequestBusy
                      ? "Sending..."
                      : `Ask ${creatorName} to delete this group`}
                  </button>
                </div>
              )}
              {/* Anyone can leave. The server refuses while they still owe or
                  are owed money, and a creator's group passes to a member. */}
              <button
                type="button"
                onClick={onLeave}
                className="mt-3 w-fit max-w-full rounded-lg border border-zinc-700 px-4 py-2 text-left text-sm text-zinc-300 transition-colors hover:border-zinc-500"
              >
                Leave group
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}

const inputClass =
  "min-h-[44px] min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
      {children}
    </div>
  );
}
