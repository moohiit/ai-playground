"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Hourglass, Import, ShieldCheck, Trash2 } from "lucide-react";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { formatDay } from "../../../../lib/utils";
import { showAlert, confirmDialog } from "../dialog";
import { EmptyState, RowMenu, SkeletonList } from "../ui";
import {
  ActionButton,
  FormPanel,
  ListLabel,
  TabHeader,
} from "../components/tabs/TabChrome";

type WarrantyEntry = {
  _id: string;
  label: string;
  purchaseDate: string;
  returnByDate: string | null;
  warrantyExpiresAt: string | null;
  notes: string;
  expenseId: string | null;
  daysUntilReturn: number | null;
  daysUntilWarranty: number | null;
  returnStatus: "active" | "return-soon" | "missed-return" | null;
  warrantyStatus: "active" | "warranty-soon" | "warranty-expired" | null;
};

type ReceiptExpense = {
  _id: string;
  description: string;
  date: string;
  itemCount: number;
  itemNames: string[];
};

const EMPTY: Omit<
  WarrantyEntry,
  "_id" | "daysUntilReturn" | "daysUntilWarranty" | "returnStatus" | "warrantyStatus"
> = {
  label: "",
  purchaseDate: localISODate(),
  returnByDate: null,
  warrantyExpiresAt: null,
  notes: "",
  expenseId: null,
};

const inputCls =
  "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";

export function WarrantyTab() {
  const { authFetch } = useAuth();
  const [items, setItems] = useState<WarrantyEntry[]>([]);
  const [receipts, setReceipts] = useState<ReceiptExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY });

  const load = useCallback(async () => {
    try {
      const [wRes, rRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/warranty"),
        authFetch("/api/projects/expense-tracker/warranty?receipts=1"),
      ]);
      const wData = await wRes.json().catch(() => ({}));
      const rData = await rRes.json().catch(() => ({}));
      setItems(wData.warranties ?? []);
      setReceipts(rData.expenses ?? []);
    } catch {
      // network failure — keep last list
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const [savingAdd, setSavingAdd] = useState(false);

  async function handleAdd() {
    if (savingAdd) return;
    if (!form.label.trim() || !form.purchaseDate) return;
    setSavingAdd(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/warranty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: form.label.trim(),
          purchaseDate: form.purchaseDate,
          returnByDate: form.returnByDate || null,
          warrantyExpiresAt: form.warrantyExpiresAt || null,
          notes: form.notes,
          expenseId: form.expenseId || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Failed to save");
        return; // keep the form open so nothing typed is lost
      }
      setForm({ ...EMPTY });
      setShowAdd(false);
      load();
    } catch {
      showAlert("Network error — the item was not saved.");
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleImport(expenseId: string) {
    if (importingId) return;
    setImportingId(expenseId);
    let res: Response;
    try {
      res = await authFetch(
        "/api/projects/expense-tracker/warranty/from-expense",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expenseId }),
        }
      );
    } catch {
      setImportingId(null);
      showAlert("Network error — nothing was imported.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    setImportingId(null);
    if (res.ok) {
      showAlert(
        `Added ${data.created} ${data.created === 1 ? "item" : "items"}${
          data.skipped ? ` (${data.skipped} already tracked)` : ""
        }.`,
        "Imported"
      );
      setShowImport(false);
      load();
    } else {
      showAlert(data.error ?? "Import failed");
    }
  }

  async function remove(id: string) {
    if (!await confirmDialog("Stop tracking this item? Its dates and notes are removed.")) return;
    await authFetch(`/api/projects/expense-tracker/warranty/${id}`, {
      method: "DELETE",
    });
    load();
  }

  const needsAttention = items.filter(
    (w) =>
      w.returnStatus === "return-soon" ||
      w.returnStatus === "missed-return" ||
      w.warrantyStatus === "warranty-soon" ||
      w.warrantyStatus === "warranty-expired"
  );
  const rest = items.filter((w) => !needsAttention.includes(w));

  function openAdd() {
    setShowImport(false);
    setShowAdd(true);
  }
  function openImport() {
    setShowAdd(false);
    setShowImport(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <TabHeader
        title="Warranties & returns"
        subtitle="Never miss a return window or a warranty claim — we'll flag what's running out."
        actions={
          <>
            {receipts.length > 0 && (
              <ActionButton
                variant="glass"
                onClick={() => (showImport ? setShowImport(false) : openImport())}
                aria-expanded={showImport}
              >
                <Import aria-hidden="true" className="h-4 w-4" /> From a receipt
              </ActionButton>
            )}
            <ActionButton
              onClick={() => (showAdd ? setShowAdd(false) : openAdd())}
              aria-expanded={showAdd}
            >
              <span aria-hidden="true">+</span> Add item
            </ActionButton>
          </>
        }
      />

      {showImport && (
        <FormPanel title="Import from a receipt" onClose={() => setShowImport(false)}>
          <p className="mb-3 text-sm text-zinc-400">
            Pick a scanned receipt and we'll add each item on it.
          </p>
          <ul className="flex flex-col gap-2">
            {receipts.map((r) => (
              <li
                key={r._id}
                className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-200">{r.description}</p>
                  <p className="truncate text-xs text-zinc-400">
                    {formatDay(r.date)} · {r.itemNames.join(", ")}
                  </p>
                </div>
                <ActionButton
                  variant="glass"
                  onClick={() => handleImport(r._id)}
                  disabled={importingId !== null}
                  className="shrink-0 px-3 text-xs"
                  aria-label={`Import ${r.itemCount} ${r.itemCount === 1 ? "item" : "items"} from ${r.description}`}
                >
                  {importingId === r._id ? "Importing…" : `Import ${r.itemCount}`}
                </ActionButton>
              </li>
            ))}
          </ul>
        </FormPanel>
      )}

      {showAdd && (
        <FormPanel
          title="New item"
          onClose={() => {
            setShowAdd(false);
            setForm({ ...EMPTY });
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAdd();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Item name">
                {(id) => (
                  <input
                    id={id}
                    required
                    value={form.label}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="e.g. Laptop, Mixer grinder"
                    className={inputCls}
                  />
                )}
              </Field>
              <Field label="Bought on">
                {(id) => (
                  <input
                    id={id}
                    type="date"
                    required
                    value={form.purchaseDate}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, purchaseDate: e.target.value }))
                    }
                    className={inputCls}
                  />
                )}
              </Field>
              <Field label="Return by (optional)">
                {(id) => (
                  <input
                    id={id}
                    type="date"
                    value={form.returnByDate ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        returnByDate: e.target.value || null,
                      }))
                    }
                    className={inputCls}
                  />
                )}
              </Field>
              <Field label="Warranty ends (optional)">
                {(id) => (
                  <input
                    id={id}
                    type="date"
                    value={form.warrantyExpiresAt ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        warrantyExpiresAt: e.target.value || null,
                      }))
                    }
                    className={inputCls}
                  />
                )}
              </Field>
              <Field label="Notes" className="sm:col-span-2">
                {(id) => (
                  <input
                    id={id}
                    value={form.notes}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, notes: e.target.value }))
                    }
                    placeholder="Store, serial number, invoice no."
                    className={inputCls}
                  />
                )}
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <ActionButton
                variant="glass"
                onClick={() => {
                  setShowAdd(false);
                  setForm({ ...EMPTY });
                }}
              >
                Cancel
              </ActionButton>
              <ActionButton type="submit" disabled={!form.label.trim() || savingAdd}>
                {savingAdd ? "Saving…" : "Save item"}
              </ActionButton>
            </div>
          </form>
        </FormPanel>
      )}

      {loading ? (
        <SkeletonList rows={3} label="Loading warranties" />
      ) : items.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<ShieldCheck />}
            title="Nothing tracked yet"
            text="Add a purchase and we'll remind you before its return window or warranty runs out."
            action={showAdd ? undefined : { label: "Add an item", onClick: openAdd }}
            secondaryAction={
              receipts.length > 0 && !showImport
                ? { label: "Import from a receipt", onClick: openImport }
                : undefined
            }
          />
        </div>
      ) : (
        <>
          {needsAttention.length > 0 && (
            <Section title="Needs attention">
              {needsAttention.map((w) => (
                <WarrantyCard key={w._id} w={w} onDelete={() => remove(w._id)} />
              ))}
            </Section>
          )}
          {rest.length > 0 && (
            <Section title={needsAttention.length > 0 ? "All good" : undefined}>
              {rest.map((w) => (
                <WarrantyCard key={w._id} w={w} onDelete={() => remove(w._id)} />
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      {title && <ListLabel>{title}</ListLabel>}
      <ul className="flex flex-col gap-3">{children}</ul>
    </section>
  );
}

function WarrantyCard({
  w,
  onDelete,
}: {
  w: WarrantyEntry;
  onDelete: () => void;
}) {
  const urgent =
    w.returnStatus === "missed-return" ||
    w.warrantyStatus === "warranty-expired" ||
    w.returnStatus === "return-soon" ||
    w.warrantyStatus === "warranty-soon";
  return (
    <li className="glass rounded-2xl py-3 pl-4 pr-2">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          {urgent ? (
            <Hourglass className="h-5 w-5 text-amber-300" />
          ) : (
            <ShieldCheck className="h-5 w-5 text-brand-300" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-zinc-100">{w.label}</p>
          <p className="truncate text-xs text-zinc-400">
            Bought {formatDay(w.purchaseDate)}
            {w.notes ? ` · ${w.notes}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {w.returnByDate && (
              <Badge
                label="Return by"
                date={w.returnByDate}
                days={w.daysUntilReturn}
                status={w.returnStatus}
              />
            )}
            {w.warrantyExpiresAt && (
              <Badge
                label="Warranty"
                date={w.warrantyExpiresAt}
                days={w.daysUntilWarranty}
                status={w.warrantyStatus}
              />
            )}
            {!w.returnByDate && !w.warrantyExpiresAt && (
              <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-xs text-zinc-400">
                No dates set
              </span>
            )}
          </div>
        </div>
        <RowMenu
          label={`Actions for ${w.label}`}
          title={w.label}
          items={[{ label: "Stop tracking", icon: <Trash2 />, destructive: true, onSelect: onDelete }]}
        />
      </div>
    </li>
  );
}

function Badge({
  label,
  date,
  days,
  status,
}: {
  label: string;
  date: string;
  days: number | null;
  status: string | null;
}) {
  const colors =
    status === "missed-return" || status === "warranty-expired"
      ? "bg-[#ff6b8a]/15 text-[#ff9fb4]"
      : status === "return-soon" || status === "warranty-soon"
      ? "bg-amber-400/15 text-amber-200"
      : "bg-[#5cf2b5]/10 text-[#5cf2b5]";

  const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const countdown =
    days === null
      ? ""
      : days < 0
      ? ` · ended ${plural(Math.abs(days))} ago`
      : days === 0
      ? " · last day today"
      : ` · ${plural(days)} left`;

  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-1 text-xs font-medium",
        colors
      )}
    >
      {label}: {formatDay(date)}{countdown}
    </span>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: (id: string) => React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
        {label}
      </label>
      {children(id)}
    </div>
  );
}
