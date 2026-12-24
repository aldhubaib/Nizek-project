"use client";

// A portfolio company's reports of one kind — its financial statement or its
// performance report — by year or by quarter, and the reports behind the table.
//
// A report is one period, a year or one quarter, and the figures the founders
// gave for it. The worked-out lines are read as the figures are typed and again
// whenever the table is drawn, so a margin on screen can never disagree with
// the revenue beside it. Which lines those are is the kind's business.

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { AddButton } from "@/components/add-button";
import { CollapsibleCard } from "@/components/equity/collapsible-card";
import { ConfirmDeleteDialog } from "@/components/equity/confirm-delete-dialog";
import {
  RecordBadge,
  RecordDetail,
  RecordDetails,
  RecordRow,
  RowActions,
} from "@/components/equity/record-row";
import { StatementTable } from "@/components/equity/statement-table";
import { MarketChips } from "@/components/equity/market-chips";
import { MarketPicker } from "@/components/equity/market-picker";
import type { Report, ReportInput, ReportKind } from "@/components/equity/report-kinds";
import { countMarkets } from "@/lib/markets";
import { uploadFileToR2 } from "@/lib/upload";
import { usePasteFiles } from "@/hooks/use-paste-files";
import { formatFileSize } from "@/lib/file-size";
import {
  PERIOD_TYPE_LABEL,
  contextFor,
  defaultPeriodType,
  figureLine,
  figureToText,
  formatLineValue,
  isValidPeriod,
  parseFigure,
  periodLabel,
  periodTypeOf,
  statementTable,
  type Figures,
  type PeriodType,
  type RevenueLookup,
  type StatementDefinition,
} from "@/lib/equity-statement";
import type { EquityPortfolioDTO, ReportDocumentInput } from "@/actions/equity";

const inputCls =
  "w-full h-9 px-3 rounded-lg border border-border bg-card text-s text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40";
const selectCls = cn(inputCls, "appearance-none pe-8");
const labelCls =
  "block text-xs font-medium text-muted-foreground mb-1 uppercase tracking-wide";

// ── The form's working copy ─────────────────────────────────────────────────

type DocumentDraft = ReportDocumentInput & { key: string };

type Draft<F extends string> = {
  type: PeriodType;
  year: string;
  /** "1".."4"; ignored for a yearly report. */
  quarter: string;
  audited: boolean;
  /** As typed — "(22,000)" stays "(22,000)" until it's saved. */
  figures: Record<F, string>;
  /** The markets picked, where the kind has a figure that is one; counted into it. */
  markets: string[];
  notes: string;
  documents: DocumentDraft[];
};

let documentSeq = 0;
function documentKey() {
  documentSeq += 1;
  return `doc-${documentSeq}`;
}

function emptyDraft<F extends string>(
  def: StatementDefinition<F, string>,
  type: PeriodType,
): Draft<F> {
  const now = new Date();
  // The most recently *closed* period is the one most likely being filed: last
  // year for a yearly report, the quarter before this one for a quarterly one.
  const lastQuarter = Math.floor(now.getMonth() / 3); // 0 means Q4 of last year
  return {
    type,
    year: String(type === "YEAR" || lastQuarter === 0 ? now.getFullYear() - 1 : now.getFullYear()),
    quarter: String(lastQuarter === 0 ? 4 : lastQuarter),
    audited: false,
    figures: Object.fromEntries(def.figures.map((key) => [key, ""])) as Record<F, string>,
    markets: [],
    notes: "",
    documents: [],
  };
}

function reportToDraft<F extends string>(
  def: StatementDefinition<F, string>,
  report: Report<F>,
): Draft<F> {
  return {
    type: periodTypeOf(report),
    year: String(report.year),
    quarter: String(report.quarter || 1),
    audited: report.audited === true,
    figures: Object.fromEntries(
      def.figures.map((key) => [key, figureToText(report.figures[key])]),
    ) as Record<F, string>,
    markets: report.markets ?? [],
    notes: report.notes ?? "",
    documents: report.documents.map((d) => ({
      key: documentKey(),
      filename: d.filename,
      url: d.url,
      fileSize: d.fileSize,
      mimeType: d.mimeType,
    })),
  };
}

/** The draft's period as a number pair, however half-typed the year is. */
function draftPeriod<F extends string>(draft: Draft<F>) {
  return {
    year: Number(draft.year),
    quarter: draft.type === "YEAR" ? 0 : Number(draft.quarter),
  };
}

/** How a line's box is read: a count has to be a whole number. */
function parseBox<F extends string>(def: StatementDefinition<F, string>, key: F, raw: string) {
  return parseFigure(raw, { integer: figureLine(def, key).kind === "count" });
}

/**
 * Every box read: the figures where they parse, and the first thing wrong
 * where they don't. Worked out on each keystroke so the panel beside the
 * inputs answers as the figures go in. The markets figure is the picked list
 * counted; what was typed for it only stands while nothing is picked, which
 * is a report from before the markets were a list.
 */
function readFigures<F extends string>(
  def: StatementDefinition<F, string>,
  draft: Draft<F>,
  marketsKey: F | undefined,
): { figures: Figures<F>; error: string | null } {
  const figures = {} as Figures<F>;
  let error: string | null = null;
  for (const key of def.figures) {
    if (key === marketsKey && draft.markets.length > 0) {
      figures[key] = countMarkets(draft.markets);
      continue;
    }
    const parsed = parseBox(def, key, draft.figures[key]);
    if ("error" in parsed) {
      figures[key] = null;
      error ??= `${figureLine(def, key).label}: ${parsed.error}`;
    } else {
      figures[key] = parsed.value;
    }
  }
  return { figures, error };
}

// ── The form ────────────────────────────────────────────────────────────────

function ReportForm<F extends string, L extends string>({
  kind,
  initial,
  others,
  revenue,
  currency,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  kind: ReportKind<F, L>;
  initial: Draft<F>;
  /** The company's other reports of this kind — the periods already taken, and where the period before is found. */
  others: Report<F>[];
  revenue: RevenueLookup | undefined;
  currency: string;
  busy: boolean;
  submitLabel: string;
  onSubmit: (draft: Draft<F>, figures: Figures<F>) => void;
  onCancel: () => void;
}) {
  const def = kind.definition;
  const [draft, setDraft] = useState(initial);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploading = uploadPct != null;

  const period = draftPeriod(draft);
  const { figures, error } = readFigures(def, draft, kind.markets);
  const values = def.compute(figures, contextFor(others, period, revenue));
  const anyFigure = def.figures.some((key) => figures[key] != null);
  const duplicate = others.some((t) => t.year === period.year && t.quarter === period.quarter);

  const blocked = !/^\d{4}$/.test(draft.year) || !isValidPeriod(period)
    ? "Enter the year as four digits"
    : error
      ? error
      : duplicate
        ? `A ${periodLabel(period)} report already exists — edit that one instead`
        : !anyFigure
          ? "Enter at least one figure"
          : null;

  function set<K extends keyof Draft<F>>(key: K, value: Draft<F>[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  function setFigure(key: F, raw: string) {
    setDraft((d) => ({ ...d, figures: { ...d.figures, [key]: raw } }));
  }

  async function uploadDocuments(files: File[]) {
    if (files.length === 0) return;
    setUploadPct(0);
    try {
      // One at a time so the counter means something; a failure stops the
      // batch where it happened rather than losing the files already through.
      for (const file of files) {
        const uploaded = await uploadFileToR2(file, setUploadPct);
        setDraft((d) => ({
          ...d,
          documents: [...d.documents, { key: documentKey(), ...uploaded }],
        }));
      }
    } catch (err) {
      alert((err as Error).message || "Upload failed");
    } finally {
      setUploadPct(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const pasteRef = usePasteFiles(
    (files) => {
      void uploadDocuments(files);
    },
    { enabled: !busy && !uploading, capture: true },
  );

  const hasMoney = def.lines.some((line) => line.kind === "money" && !line.formula);
  const hasCount = def.lines.some((line) => line.kind === "count");

  return (
    <div className="rounded-lg border border-primary/30 bg-card p-4 space-y-5 mb-3">
      {/* Which period this is. Yearly or quarterly first, because it decides
          whether the quarter box is there at all. */}
      <div className="grid gap-3 @md/card:grid-cols-[150px_120px_130px_minmax(0,1fr)] items-end">
        <div>
          <label className={labelCls}>Report</label>
          <select
            value={draft.type}
            onChange={(e) => set("type", e.target.value as PeriodType)}
            className={selectCls}
          >
            <option value="YEAR">Yearly</option>
            <option value="QUARTER">Quarterly</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Year</label>
          <input
            type="text"
            inputMode="numeric"
            value={draft.year}
            onChange={(e) => set("year", e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="2025"
            className={inputCls}
          />
        </div>
        {draft.type === "QUARTER" ? (
          <div>
            <label className={labelCls}>Quarter</label>
            <select
              value={draft.quarter}
              onChange={(e) => set("quarter", e.target.value)}
              className={selectCls}
            >
              {[1, 2, 3, 4].map((q) => (
                <option key={q} value={String(q)}>
                  Q{q} · {["Jan–Mar", "Apr–Jun", "Jul–Sep", "Oct–Dec"][q - 1]}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="@max-md/card:hidden" />
        )}
        {kind.audited && (
          <label className="flex h-9 items-center gap-2 text-s text-foreground">
            <input
              type="checkbox"
              checked={draft.audited}
              onChange={(e) => set("audited", e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            Audited figures
          </label>
        )}
      </div>

      {/* The figures on the left; what they work out to on the right, updating
          as they're typed so a wrong sign shows at once. */}
      <div className="grid gap-5 @lg/card:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {hasCount ? (hasMoney ? `Figures · amounts in ${currency}` : "Figures") : `Figures in ${currency}`}
          </p>
          {def.figures.map((key) => {
            const line = figureLine(def, key);
            const parsed = parseBox(def, key, draft.figures[key]);
            const bad = "error" in parsed;
            const count = line.kind === "count";

            if (key === kind.markets) {
              // Picked, not typed. A number typed before there was a list is
              // shown for what it is until the countries behind it are picked.
              const typed = figures[key];
              return (
                <div key={key}>
                  <label className={labelCls} htmlFor={`figure-${kind.id}-${key}`}>
                    {line.label}
                  </label>
                  <MarketPicker
                    id={`figure-${kind.id}-${key}`}
                    value={draft.markets}
                    onChange={(markets) => set("markets", markets)}
                    disabled={busy}
                    placeholder={
                      draft.markets.length === 0 && typed != null
                        ? `${typed} on record as a number — pick the countries`
                        : undefined
                    }
                  />
                  {line.hint && (
                    <p className="mt-1 text-xs text-muted-foreground/80">{line.hint}</p>
                  )}
                </div>
              );
            }

            return (
              <div key={key}>
                <label className={labelCls} htmlFor={`figure-${kind.id}-${key}`}>
                  {line.label}
                </label>
                <div className="relative">
                  <input
                    id={`figure-${kind.id}-${key}`}
                    type="text"
                    inputMode={count ? "numeric" : "decimal"}
                    value={draft.figures[key]}
                    onChange={(e) => setFigure(key, e.target.value)}
                    placeholder="0"
                    className={cn(
                      inputCls,
                      "tabular-nums",
                      !count && "pe-14",
                      bad && "border-destructive/60 focus:ring-destructive/40",
                    )}
                  />
                  {!count && (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      {currency}
                    </span>
                  )}
                </div>
                {line.hint && (
                  <p className="mt-1 text-xs text-muted-foreground/80">{line.hint}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-border bg-muted/20 p-3 self-start">
          <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">
            Worked out
          </p>
          <dl className="space-y-1.5">
            {def.lines.filter((line) => line.formula).map((line) => (
              <div key={line.key} className="flex items-baseline justify-between gap-3">
                <dt className="min-w-0">
                  <span className="text-s text-foreground">{line.label}</span>
                  <span className="block text-xs text-muted-foreground/70">{line.formula}</span>
                </dt>
                <dd
                  className={cn(
                    "shrink-0 text-s tabular-nums",
                    values[line.key] == null ? "text-muted-foreground" : "text-foreground font-medium",
                  )}
                >
                  {formatLineValue(line, values[line.key])}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground/80">{kind.formHint}</p>
        </div>
      </div>

      <div>
        <label className={labelCls}>Note (optional)</label>
        <input
          type="text"
          value={draft.notes}
          onChange={(e) => set("notes", e.target.value)}
          placeholder={
            kind.audited
              ? "e.g. management accounts, unaudited; FX at year-end rate"
              : "e.g. from the founders' board deck; customers counted as accounts, not users"
          }
          className={inputCls}
        />
      </div>

      {/* The documents the figures were read from, kept with the report so a
          figure can always be checked against its source. */}
      <div>
        <label className={labelCls}>Documents</label>
        <div ref={pasteRef} className="space-y-1.5">
          {draft.documents.map((doc) => (
            <div
              key={doc.key}
              className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted/30 px-3"
            >
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              <a
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-s text-foreground no-underline hover:underline"
              >
                {doc.filename}
              </a>
              {formatFileSize(doc.fileSize) && (
                <span className="shrink-0 text-xs text-muted-foreground/60">
                  {formatFileSize(doc.fileSize)}
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    documents: d.documents.filter((x) => x.key !== doc.key),
                  }))
                }
                disabled={busy}
                className="ms-auto grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                title="Remove this document"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || uploading}
            className="flex h-9 w-full items-center gap-2 rounded-lg border border-dashed border-border bg-card px-3 text-s text-muted-foreground transition-colors hover:border-muted-foreground/40 hover:text-foreground disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
            {uploading
              ? `Uploading… ${uploadPct}%`
              : "Upload or paste the report these figures came from (PDF, spreadsheet, image)"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*"
            onChange={(e) => void uploadDocuments(Array.from(e.target.files ?? []))}
            className="hidden"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {blocked && (
          <span className="me-auto text-xs text-muted-foreground">{blocked}</span>
        )}
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="h-9 rounded-lg px-3 text-s text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSubmit(draft, figures)}
          disabled={busy || uploading || blocked != null}
          className="h-9 rounded-lg bg-primary px-3 text-s font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

// ── The section ─────────────────────────────────────────────────────────────

export function PeriodReportSection<F extends string, L extends string>({
  kind,
  portfolio,
  currency,
}: {
  kind: ReportKind<F, L>;
  portfolio: EquityPortfolioDTO;
  currency: string;
}) {
  const router = useRouter();
  const def = kind.definition;
  const reports = useMemo(() => kind.reportsOf(portfolio), [kind, portfolio]);
  const revenue = useMemo(() => kind.revenueFor(portfolio), [kind, portfolio]);

  const [view, setView] = useState<PeriodType | null>(null);
  const shown = view ?? defaultPeriodType(reports);

  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const table = useMemo(
    () => statementTable(def, reports, shown, revenue),
    [def, reports, shown, revenue],
  );
  // Newest first in the list, the other way round from the table: the table
  // reads through time, the list is for finding the report you came to edit.
  const listed = useMemo(() => [...table.columns].reverse(), [table]);
  const counts = useMemo(
    () => ({
      YEAR: reports.filter((s) => s.quarter === 0).length,
      QUARTER: reports.filter((s) => s.quarter !== 0).length,
    }),
    [reports],
  );

  const pendingDelete = deletingId ? reports.find((s) => s.id === deletingId) ?? null : null;

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await action();
      router.refresh();
    } catch (err) {
      alert((err as Error).message || failure);
    } finally {
      setBusy(false);
    }
  }

  function payload(draft: Draft<F>, figures: Figures<F>): ReportInput<F> {
    return {
      ...draftPeriod(draft),
      audited: kind.audited && draft.audited,
      figures,
      ...(kind.markets ? { markets: draft.markets } : {}),
      notes: draft.notes,
      documents: draft.documents.map(({ filename, url, fileSize, mimeType }) => ({
        filename,
        url,
        fileSize,
        mimeType,
      })),
    };
  }

  async function handleDelete(reportId: string, typed: string) {
    await kind.remove(reportId, typed);
    setDeletingId(null);
    router.refresh();
  }

  const hasShare = def.lines.some((line) => line.kind === "percent");
  const growthNote = table.growth
    ? ` ${table.type === "YEAR" ? "YoY" : "QoQ"} growth compares ${table.growth.to.label} with ${table.growth.from.label}${hasShare ? "; percentages move in percentage points" : ""}.`
    : "";

  return (
    <CollapsibleCard
      icon={kind.icon}
      title={kind.title}
      summary={reports.length > 0 ? reports.length : undefined}
      description={kind.description}
      forceOpen={adding || editingId !== null}
      actions={
        <div className="flex shrink-0 items-center gap-2">
          <div
            role="tablist"
            aria-label="Period"
            className="flex h-8 items-center gap-0.5 rounded-lg border border-border bg-card p-0.5"
          >
            {(["YEAR", "QUARTER"] as const).map((type) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={shown === type}
                onClick={() => setView(type)}
                className={cn(
                  "h-full rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                  shown === type
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {PERIOD_TYPE_LABEL[type]}
                {counts[type] > 0 && (
                  <span className={cn("ms-1 tabular-nums", shown === type ? "opacity-70" : "opacity-60")}>
                    {counts[type]}
                  </span>
                )}
              </button>
            ))}
          </div>
          {!adding && (
            <AddButton
              label="Add report"
              onClick={() => {
                setAdding(true);
                setEditingId(null);
              }}
            />
          )}
        </div>
      }
    >
      {adding && (
        <ReportForm
          kind={kind}
          initial={emptyDraft(def, shown)}
          others={reports}
          revenue={revenue}
          currency={currency}
          busy={busy}
          submitLabel="Add report"
          onCancel={() => setAdding(false)}
          onSubmit={(draft, figures) =>
            run(async () => {
              await kind.save(portfolio.id, null, payload(draft, figures));
              // Land on the view the new report belongs to, so it's on screen.
              setView(draft.type);
              setAdding(false);
            }, "Failed to add the report")
          }
        />
      )}

      {table.columns.length === 0 ? (
        !adding && (
          <p className="py-2 text-s text-muted-foreground">
            No {PERIOD_TYPE_LABEL[shown].toLowerCase()} reports yet
            {counts[shown === "YEAR" ? "QUARTER" : "YEAR"] > 0
              ? ` — the ${PERIOD_TYPE_LABEL[shown === "YEAR" ? "QUARTER" : "YEAR"].toLowerCase()} ones are under the other tab.`
              : "."}
          </p>
        )
      ) : (
        <>
          <StatementTable definition={def} table={table} currency={currency} />
          <p className="mt-2 text-xs text-muted-foreground">
            {kind.footnote}
            {growthNote}
          </p>

          <div className="mt-4 space-y-2">
            {listed.map(({ statement: report, label }) =>
              editingId === report.id ? (
                <ReportForm
                  key={report.id}
                  kind={kind}
                  initial={reportToDraft(def, report)}
                  others={reports.filter((s) => s.id !== report.id)}
                  revenue={revenue}
                  currency={currency}
                  busy={busy}
                  submitLabel="Save report"
                  onCancel={() => setEditingId(null)}
                  onSubmit={(draft, figures) =>
                    run(async () => {
                      await kind.save(portfolio.id, report.id, payload(draft, figures));
                      setView(draft.type);
                      setEditingId(null);
                    }, "Failed to save the report")
                  }
                />
              ) : (
                <RecordRow
                  key={report.id}
                  title={`${label} report`}
                  badges={
                    kind.audited ? (
                      <RecordBadge tone={report.audited ? "good" : "neutral"}>
                        {report.audited ? "Audited" : "Unaudited"}
                      </RecordBadge>
                    ) : undefined
                  }
                  meta={reportMeta(def, report)}
                  actions={
                    <RowActions
                      label="Report options"
                      disabled={busy}
                      onEdit={() => {
                        setEditingId(report.id);
                        setAdding(false);
                      }}
                      onDelete={() => setDeletingId(report.id)}
                    />
                  }
                >
                  <RecordDetails>
                    {kind.markets && (report.markets?.length ?? 0) > 0 && (
                      <RecordDetail
                        label={figureLine(def, kind.markets).label}
                        span
                        value={<MarketChips markets={report.markets ?? []} />}
                      />
                    )}
                    {report.notes && (
                      <RecordDetail
                        label="Note"
                        span
                        value={
                          <span className="whitespace-pre-wrap text-muted-foreground">
                            {report.notes}
                          </span>
                        }
                      />
                    )}
                    <RecordDetail
                      label="Documents"
                      span
                      value={
                        report.documents.length === 0 ? (
                          <span className="text-muted-foreground">None uploaded</span>
                        ) : (
                          <span className="flex flex-wrap gap-x-3 gap-y-1">
                            {report.documents.map((doc) => (
                              <a
                                key={doc.id}
                                href={doc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-xs text-foreground no-underline hover:underline"
                              >
                                <Paperclip
                                  className="h-3 w-3 text-muted-foreground"
                                  strokeWidth={1.5}
                                />
                                {doc.filename}
                              </a>
                            ))}
                          </span>
                        )
                      }
                    />
                    <RecordDetail label="Last edited" value={formatDay(report.updatedAt)} />
                  </RecordDetails>
                </RecordRow>
              ),
            )}
          </div>
        </>
      )}

      {pendingDelete && (
        <ConfirmDeleteDialog
          key={pendingDelete.id}
          open
          onOpenChange={(open) => !open && setDeletingId(null)}
          title={`Delete the ${periodLabel(pendingDelete)} report?`}
          description="This removes the report and every figure in it. Unlike a portfolio, a report doesn't go to the trash — it's gone, and the figures have to be asked for again."
          confirmWord={portfolio.project.name}
          confirmLabel="Delete report"
          onConfirm={(typed) => handleDelete(pendingDelete.id, typed)}
        />
      )}
    </CollapsibleCard>
  );
}

/** "5 of 6 figures · 2 documents" — what a report's line says about it. */
function reportMeta<F extends string>(def: StatementDefinition<F, string>, report: Report<F>) {
  const filled = def.figures.filter((key) => report.figures[key] != null).length;
  const figures =
    filled === def.figures.length
      ? `All ${def.figures.length} figures`
      : `${filled} of ${def.figures.length} figures`;
  const docs = report.documents.length;
  return docs > 0 ? `${figures} · ${docs} ${docs === 1 ? "document" : "documents"}` : figures;
}

function formatDay(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
