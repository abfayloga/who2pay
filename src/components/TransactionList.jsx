import { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { formatCompactDate, formatDate, todayIsoDate, toIsoDate } from '../utils/formatDate';
import { getExpenseSettlementProgress, getSettlementProgressSummary } from '../utils/settlement';
import { sortTransactionsByDate } from '../utils/sortTransactions.js';
import { getExpenseShares } from '../utils/splitShares';
import { EXPORT_HEADERS, TABLE_HEADERS, exportRowForTransaction, parseImportedTransactions, tableRowForTransaction, getPayers } from '../utils/tableTransactions';
import { cardClass, fieldClass, primaryButton, secondaryButton } from '../utils/uiClasses';
import DateField from './DateField';
import ParticipantSettlementPopover from './ParticipantSettlementPopover';
import TransactionDetailsModal from './TransactionDetailsModal';
import { CardHeading, MemberTag, ModalFrame } from './roomUi';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const csvCell = (value) => {
  const original = String(value ?? '');
  const safe = /^[\s]*[=+@\-\t\r]/.test(original) ? `'${original}` : original;
  return `"${safe.replace(/"/g, '""')}"`;
};

const fileSlug = (value) => (
  String(value || 'room').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'room'
);

export default function TransactionList({
  roomName,
  currency,
  members,
  expenses,
  colors,
  editingExpenseId,
  formatAmount,
  settlingKey,
  onEdit,
  onDelete,
  onImport,
  onSetParticipantsSettled,
  currentUser,
  onAddExpense,
  inlineForm,
}) {
  const expenseFormRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [payerFilter, setPayerFilter] = useState('ALL');
  const [participantFilter, setParticipantFilter] = useState('ALL');
  const [settlementStatusFilter, setSettlementStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('EXPENSE');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minimumAmount, setMinimumAmount] = useState('');
  const [maximumAmount, setMaximumAmount] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importSaving, setImportSaving] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [viewingExpenseId, setViewingExpenseId] = useState(null);
  const [splitBreakdownExpenseId, setSplitBreakdownExpenseId] = useState(null);
  const [mobileMenuExpenseId, setMobileMenuExpenseId] = useState(null);
  const [participantPopover, setParticipantPopover] = useState(null);
  const [showSettled, setShowSettled] = useState(true);
  const [viewAll, setViewAll] = useState(false);

  useEffect(() => {
    if (editingExpenseId == null) return undefined;
    const frameId = window.requestAnimationFrame(() => {
      expenseFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [editingExpenseId]);

  const isExpenseSettled = (expense) => {
    if (expense.isSettlement) return false;
    const participants = [...new Set(expense.splitWith || [])];
    if (!participants.length) return false;
    const settledMembers = new Set(getExpenseSettlementProgress(expense, expenses).settledMemberIds);
    return participants.every((member) => settledMembers.has(member));
  };

  const activeFilterCount = [
    payerFilter !== 'ALL',
    participantFilter !== 'ALL',
    settlementStatusFilter !== 'ALL',
    typeFilter !== 'EXPENSE',
    Boolean(startDate),
    Boolean(endDate),
    Boolean(minimumAmount),
    Boolean(maximumAmount),
    !showSettled,
  ].filter(Boolean).length;
  const hasFilters = Boolean(searchQuery || activeFilterCount);
  const filteredExpenses = sortTransactionsByDate(expenses).filter((expense) => {
    if (expense.internalSettlementOffset) return false;
    const payers = getPayers(expense).map((payer) => payer.member);
    const splitMembers = expense.splitWith || [];
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || [expense.desc || '', ...payers, ...splitMembers]
      .some((value) => String(value).toLowerCase().includes(query));
    const matchesPayer = payerFilter === 'ALL' || payers.includes(payerFilter);
    const matchesParticipant = participantFilter === 'ALL' || splitMembers.includes(participantFilter);
    const matchesType = typeFilter === 'ALL' || (typeFilter === 'SETTLEMENT' ? expense.isSettlement : !expense.isSettlement);
    const settled = Boolean(expense.isSettlement) || isExpenseSettled(expense);
    const matchesSettlementStatus = settlementStatusFilter === 'ALL'
      || (settlementStatusFilter === 'SETTLED' ? settled : !settled);
    const date = toIsoDate(expense.datetime);
    const amount = Number(expense.amount) || 0;
    return matchesSearch && matchesPayer && matchesParticipant && matchesType && matchesSettlementStatus
      && (showSettled || expense.isSettlement || !settled || settlementStatusFilter === 'SETTLED')
      && (!startDate || (date && date >= startDate))
      && (!endDate || (date && date <= endDate))
      && (!minimumAmount || amount >= Number(minimumAmount))
      && (!maximumAmount || amount <= Number(maximumAmount));
  });
  const visibleExpenses = viewAll ? filteredExpenses : filteredExpenses.slice(0, 8);
  const settledTransactionCount = filteredExpenses.filter(
    (expense) => expense.isSettlement || isExpenseSettled(expense),
  ).length;

  const clearFilters = () => {
    setSearchQuery('');
    setPayerFilter('ALL');
    setParticipantFilter('ALL');
    setSettlementStatusFilter('ALL');
    setTypeFilter('EXPENSE');
    setStartDate('');
    setEndDate('');
    setMinimumAmount('');
    setMaximumAmount('');
    setShowSettled(true);
    setViewAll(false);
  };

  const importPreview = parseImportedTransactions(importText, members);
  const viewingExpense = expenses.find((entry) => String(entry.id) === String(viewingExpenseId)) || null;
  const splitBreakdownExpense = expenses.find((entry) => String(entry.id) === String(splitBreakdownExpenseId)) || null;
  const splitBreakdownShares = splitBreakdownExpense ? getExpenseShares(splitBreakdownExpense) : {};
  const participantPopoverExpense = expenses.find(
    (entry) => !entry.isSettlement && String(entry.id) === String(participantPopover?.expenseId),
  ) || null;
  const participantPopoverProgress = participantPopoverExpense
    ? getExpenseSettlementProgress(participantPopoverExpense, expenses)
    : null;

  const payerMoreButtonClass = 'payer-more-button shrink-0 rounded-full border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-[#475569] hover:bg-[#e2e8f0]';
  const renderPayerSummary = (expense) => {
    const payers = getPayers(expense);
    const payerBreakdown = payers
      .map(({ member, amount }) => `${member}: ${formatAmount(amount)}`)
      .join(' · ');

    return (
      <>
        <MemberTag name={payers[0]?.member || 'Unknown'} colors={colors} small />
        {payers.length > 1 && (
          <button
            type="button"
            onClick={() => setViewingExpenseId(expense.id)}
            title={payerBreakdown}
            aria-label={`View payer contributions: ${payerBreakdown}`}
            className={payerMoreButtonClass}
          >
            +{payers.length - 1}
          </button>
        )}
      </>
    );
  };

  const renderSplitMembers = (expense) => {
    const splitNames = [...new Set(expense.splitWith || [])];
    const shares = getExpenseShares(expense);
    const breakdown = splitNames.map((name) => `${name}: ${formatAmount(shares[name] || 0)}`).join('\n');
    const openBreakdown = () => setSplitBreakdownExpenseId(expense.id);
    const breakdownButtonClass = 'max-w-full whitespace-normal break-words rounded-full border border-[#99f6e4] bg-[#f0fdfa] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#0f766e] hover:bg-[#ccfbf1]';
    const everyoneIncluded = members.length > 0
      && splitNames.length === members.length
      && members.every((name) => splitNames.includes(name));
    if (everyoneIncluded) {
      return (
        <button type="button" onClick={openBreakdown} title={breakdown} className={`${breakdownButtonClass} shrink-0`}>
          Everyone ({members.length})
        </button>
      );
    }

    const excludedMember = members.length >= 4 && splitNames.length === members.length - 1
      ? members.find((name) => !splitNames.includes(name))
      : null;
    if (excludedMember) {
      return (
        <button type="button" onClick={openBreakdown} title={breakdown} className={breakdownButtonClass}>
          Excl. {excludedMember}
        </button>
      );
    }

    const orderedNames = splitNames.length >= 4 && splitNames.includes(currentUser)
      ? [currentUser, ...splitNames.filter((name) => name !== currentUser)]
      : splitNames;
    const renderPills = (limit) => (
      <>
        {orderedNames.slice(0, limit).map((name) => (
          <div
            key={name}
            className={orderedNames.length > limit ? 'min-w-0 shrink overflow-hidden' : 'shrink-0'}
          >
            <MemberTag name={name} colors={colors} small />
          </div>
        ))}
        {orderedNames.length > limit && (
          <button type="button" onClick={openBreakdown} title={breakdown} className={`${breakdownButtonClass} shrink-0`}>
            +{orderedNames.length - limit}
          </button>
        )}
      </>
    );

    return (
      <>
        <div className="hidden min-w-0 flex-nowrap items-center gap-1 overflow-hidden md:flex">
          {renderPills(orderedNames.length <= 3 ? 3 : 2)}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1 overflow-visible md:hidden">
          {renderPills(1)}
        </div>
      </>
    );
  };

  const handleImport = async () => {
    if (importSaving || !importPreview.transactions.length || importPreview.issues.length) return;
    setImportSaving(true);
    setImportMessage('');
    try {
      const saved = await onImport(importPreview.transactions, importPreview.newMembers);
      if (!saved) {
        setImportMessage('Could not save the import. No rows were added.');
        return;
      }
      setImportMessage(`Imported ${importPreview.transactions.length} transaction(s).`);
      setImportText('');
      setImportOpen(false);
    } finally {
      setImportSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (!filteredExpenses.length) return;
    const rows = [EXPORT_HEADERS, ...filteredExpenses.map(exportRowForTransaction)];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${fileSlug(roomName)}-transactions.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPdf = () => {
    if (!filteredExpenses.length) return;
    const printWindow = window.open('', '_blank', 'width=1100,height=800');
    if (!printWindow) {
      window.alert('Please allow pop-ups to open the PDF print view.');
      return;
    }
    const rows = filteredExpenses.map((expense) => (
      `<tr>${exportRowForTransaction(expense).map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
    )).join('');
    const generatedOn = formatDate(todayIsoDate());
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" />
      <title>${escapeHtml(roomName)} – Transactions</title>
      <style>
        @page { size: A4 landscape; margin: 14mm; }
        body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; padding: 16px; }
        h1 { margin: 0 0 8px; font-size: 22px; }
        .meta { font-size: 12px; color: #64748b; margin: 0 0 20px; }
        table { width: 100%; border-collapse: collapse; font-size: 10px; table-layout: fixed; }
        th { text-align: left; background: #f1f5f9; color: #334155; }
        th, td { border: 1px solid #cbd5e1; padding: 8px 6px; vertical-align: top; overflow-wrap: anywhere; }
        tr { break-inside: avoid; }
        th:nth-child(1) { width: 12%; } th:nth-child(2) { width: 33%; }
        th:nth-child(3) { width: 15%; } th:nth-child(4) { width: 20%; }
        th:nth-child(5) { width: 20%; }
        @media screen { body { max-width: 1100px; margin: auto; } }
      </style></head><body>
      <h1>${escapeHtml(roomName)} — Transaction report</h1>
      <p class="meta">${filteredExpenses.length} transaction(s) · Generated ${escapeHtml(generatedOn)} · Current table filters applied · Currency: ${escapeHtml(currency || 'PHP')}</p>
      <table><thead><tr>${EXPORT_HEADERS.map((heading) => `<th>${escapeHtml(heading)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table></body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.addEventListener('load', () => {
      printWindow.focus();
      printWindow.print();
    }, { once: true });
    printWindow.document.close();
  };

  const actionsFor = (expense, rowKey) => {
    const participants = [...new Set(expense.splitWith || [])];
    const progress = getExpenseSettlementProgress(expense, expenses);
    const progressSummary = getSettlementProgressSummary(participants, progress);
    const { settledCount, totalCount, partialLabel } = progressSummary;
    const complete = totalCount > 0 && settledCount === totalCount;
    const openParticipantPopover = (anchor) => {
      if (settlingKey !== null || !participants.length) return;
      setParticipantPopover({ expenseId: expense.id, anchor });
    };
    const settlementControl = !expense.isSettlement && participants.length > 0
      ? (
        <button
          type="button"
          onClick={(event) => openParticipantPopover(event.currentTarget)}
          disabled={settlingKey !== null}
          aria-label={complete
            ? `Review settled transaction, ${settledCount} of ${totalCount}`
            : `Settle transaction, ${settledCount} of ${totalCount} participants settled${partialLabel ? `, ${partialLabel}` : ''}`}
          title={complete ? 'Review or undo participant settlements' : 'Settle this individual transaction'}
          className={`inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-3.5 py-1 text-[11px] font-semibold disabled:opacity-50 md:min-h-[28px] md:px-1 md:text-[10px] ${complete ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]' : 'min-w-[64px] border-[#99f6e4] bg-[#f0fdfa] text-[#0f766e] transition hover:bg-[#ccfbf1]'}`}
        >
          {complete ? (
            <>Settled ({settledCount}/{totalCount})</>
          ) : (
            <>
              <span>Settle</span>
              <span className="settlement-fraction-badge rounded-full border border-[#cbd5e1] bg-white/70 px-1 py-0.5 text-[9px] font-semibold leading-none tabular-nums text-[#475569]">
                {settledCount}/{totalCount}
              </span>
            </>
          )}
        </button>
      )
      : null;

    const closeMenu = (action) => {
      setMobileMenuExpenseId(null);
      action();
    };
    const visibleExpenseIndex = Number(rowKey.slice(rowKey.lastIndexOf(':') + 1));
    const opensMenuAbove = visibleExpenseIndex >= visibleExpenses.length - 3;
    const moreActionsMenu = (
      <div
        role="menu"
        className={`absolute right-0 z-30 min-w-40 rounded-lg border border-[#e6e3dc] bg-white p-1 shadow-lg ${opensMenuAbove ? 'bottom-full mb-1' : 'top-full mt-1'}`}
      >
        <button type="button" role="menuitem" onClick={() => closeMenu(() => setViewingExpenseId(expense.id))} className="action-menu-hover flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[#334155]">
          <Eye className="h-4 w-4" /> View details
        </button>
        {!expense.isSettlement && (
          <button type="button" role="menuitem" onClick={() => closeMenu(() => onEdit(expense))} className="action-menu-hover flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[#334155]">
            <Pencil className="h-4 w-4" /> Edit
          </button>
        )}
        <button type="button" role="menuitem" onClick={() => closeMenu(() => onDelete(expense))} className="action-menu-danger flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[#be123c]">
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      </div>
    );

    return (
      <>
        <div className="hidden items-center gap-0.5 md:flex">
          <button
            type="button"
            onClick={() => setViewingExpenseId(expense.id)}
            aria-label="View details"
            title="View details"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[#64748b] transition hover:bg-[#f0fdfa] hover:text-[#0f766e]"
          >
            <Eye className="h-3.5 w-3.5" />
          </button>
          {settlementControl}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMobileMenuExpenseId((current) => current === rowKey ? null : rowKey)}
              aria-label={`More actions for ${expense.desc || 'transaction'}`}
              aria-expanded={mobileMenuExpenseId === rowKey}
              title="More actions"
              className="action-menu-hover inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[#64748b] hover:text-[#0f172a]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {mobileMenuExpenseId === rowKey && moreActionsMenu}
          </div>
        </div>
        <div className="relative flex items-center gap-1 md:hidden">
          <button
            type="button"
            onClick={() => setViewingExpenseId(expense.id)}
            aria-label="View details"
            title="View details"
            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f766e]"
          >
            <Eye className="h-4 w-4" />
          </button>
          {settlementControl}
          <button
            type="button"
            onClick={() => setMobileMenuExpenseId((current) => current === rowKey ? null : rowKey)}
            aria-label={`More actions for ${expense.desc || 'transaction'}`}
            aria-expanded={mobileMenuExpenseId === rowKey}
            title="More actions"
            className="action-menu-hover inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg text-[#64748b] hover:text-[#0f172a]"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
          {mobileMenuExpenseId === rowKey && moreActionsMenu}
        </div>
      </>
    );
  };

  return (
    <div className="min-w-0 max-w-full space-y-3">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94a3b8]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search transactions..."
            aria-label="Search transactions"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        <button
          type="button"
          aria-label="Toggle transaction filters"
          title="Filters"
          aria-expanded={filtersOpen}
          aria-controls="transaction-filters"
          onClick={() => setFiltersOpen((open) => !open)}
          className={`inline-flex h-10 shrink-0 translate-y-px items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition ${filtersOpen || activeFilterCount ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]' : 'border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#f8fafc]'}`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Filter</span>
          {activeFilterCount > 0 && <span className="tabular-nums">{activeFilterCount}</span>}
        </button>
        <button type="button" onClick={onAddExpense} className={`${primaryButton} col-span-2 w-full whitespace-nowrap sm:ml-auto sm:w-auto`}>
          <Plus className="h-4 w-4" /> Add expense
        </button>
      </div>
      {filtersOpen && (
        <div id="transaction-filters" className="grid gap-3 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
          <select aria-label="Filter by payer" value={payerFilter} onChange={(event) => setPayerFilter(event.target.value)} className={fieldClass}>
            <option value="ALL">All payers</option>
            {members.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Filter by participant" value={participantFilter} onChange={(event) => setParticipantFilter(event.target.value)} className={fieldClass}>
            <option value="ALL">All participants</option>
            {members.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Filter by settlement status" value={settlementStatusFilter} onChange={(event) => setSettlementStatusFilter(event.target.value)} className={fieldClass}>
            <option value="ALL">Any settlement status</option>
            <option value="UNSETTLED">Unsettled</option>
            <option value="SETTLED">Settled</option>
          </select>
          <select aria-label="Filter by transaction type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className={fieldClass}>
            <option value="ALL">All transactions</option>
            <option value="EXPENSE">Expenses only</option>
            <option value="SETTLEMENT">Settlements only</option>
          </select>
          <DateField id="filter-start" label="From" value={startDate} onChange={setStartDate} />
          <DateField id="filter-end" label="To" value={endDate} onChange={setEndDate} />
          <input
            type="number"
            min="0"
            step="0.01"
            value={minimumAmount}
            onChange={(event) => setMinimumAmount(event.target.value)}
            placeholder="Minimum amount"
            aria-label="Minimum transaction amount"
            className={fieldClass}
          />
          <input
            type="number"
            min="0"
            step="0.01"
            value={maximumAmount}
            onChange={(event) => setMaximumAmount(event.target.value)}
            placeholder="Maximum amount"
            aria-label="Maximum transaction amount"
            className={fieldClass}
          />
          <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
            <button type="button" onClick={clearFilters} disabled={!hasFilters} className="text-xs font-semibold text-[#0f766e] hover:underline disabled:opacity-40">Reset filters</button>
            <button type="button" onClick={() => setFiltersOpen(false)} className="text-xs font-medium text-[#475569] hover:underline">Done</button>
          </div>
        </div>
      )}
      {inlineForm && (
        <div id="expense-edit-form" ref={expenseFormRef} className="scroll-mt-24">
          {inlineForm}
        </div>
      )}
      <section id="transactions" className={`${cardClass} min-w-0 max-w-full scroll-mt-24`}>
        <CardHeading
          title={`Transactions (${filteredExpenses.length})`}
          right={(
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setImportOpen((open) => !open); setImportMessage(''); }} className={secondaryButton} aria-expanded={importOpen}>
                <ClipboardPaste className="h-4 w-4" /> Import table
              </button>
              <button type="button" onClick={handleExportCsv} disabled={!filteredExpenses.length} className={secondaryButton} title="Download a CSV of filtered transactions">
                <FileSpreadsheet className="h-4 w-4" /> CSV
              </button>
              <button type="button" onClick={handleExportPdf} disabled={!filteredExpenses.length} className={secondaryButton} title="Open a print view and select Save as PDF">
                <FileText className="h-4 w-4" /> PDF
              </button>
            </div>
          )}
        />
        <div className="flex items-center justify-between gap-2 px-4 py-2">
          <button
            type="button"
            role="switch"
            aria-checked={showSettled}
            onClick={() => setShowSettled((visible) => !visible)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#475569]"
          >
            <span className={`relative h-5 w-9 rounded-full transition ${showSettled ? 'bg-[#0f766e]' : 'bg-[#cbd5e1]'}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${showSettled ? 'left-[18px]' : 'left-0.5'}`} />
            </span>
            Show settled
          </button>
          <button
            type="button"
            onClick={() => setViewAll((expanded) => !expanded)}
            disabled={filteredExpenses.length <= 8 && !viewAll}
            className="text-xs font-semibold text-[#0f766e] hover:underline disabled:cursor-default disabled:text-[#94a3b8] disabled:no-underline"
          >
            {viewAll ? 'Show less' : 'View all'}
          </button>
        </div>
      {importOpen && (
        <div className="space-y-2 border-b border-[#e6e3dc] bg-[#faf9f6] px-3 py-3 sm:px-4 sm:py-4">
          <h3 className="text-sm font-semibold text-[#0f172a]">Import table</h3>
          <textarea
            rows={7}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            className={`${fieldClass} font-mono text-xs`}
            placeholder={'Description\tAmount\tPaid By\tSplit Between\nTeam lunch\t1200.00\tAlex\tAlex, Jamie, Sam\nTaxi fare\t450.00\tSam\tAlex, Sam'}
            aria-label="Paste transaction table"
          />
          {importText.trim() && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#334155]">Preview: {importPreview.transactions.length} valid of {importPreview.rowCount} rows</p>
              {importPreview.newMembers.length > 0 && <p className="text-[#92400e]">New room members to add: {importPreview.newMembers.join(', ')}</p>}
              {importPreview.issues.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-[#b91c1c]">
                  {importPreview.issues.map((issue, index) => <li key={index}>{issue}</li>)}
                </ul>
              )}
              {importPreview.transactions.length > 0 && (
                <div className="max-h-52 overflow-auto rounded-md border border-[#dedbd4] bg-white">
                  <table className="w-full min-w-[550px] text-left text-xs">
                    <thead>
                      <tr>{TABLE_HEADERS.map((heading) => <th key={heading} className="border-b border-[#dedbd4] p-2">{heading}</th>)}</tr>
                    </thead>
                    <tbody>
                      {importPreview.transactions.slice(0, 10).map((entry, index) => (
                        <tr key={index} className="border-t border-[#eeeeea]">
                          {tableRowForTransaction(entry).map((cell, column) => <td key={column} className="p-2">{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {importPreview.transactions.length > 10 && <p className="p-2 text-[#64748b]">Showing the first 10 rows.</p>}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleImport}
              disabled={importSaving || !importPreview.transactions.length || Boolean(importPreview.issues.length)}
              className={primaryButton}
            >
              {importSaving ? 'Importing…' : `Import ${importPreview.transactions.length} transactions`}
            </button>
            <button type="button" onClick={() => setImportOpen(false)} className={secondaryButton}>Cancel</button>
          </div>
        </div>
      )}
      {importMessage && <p role="status" className="px-5 py-3 text-xs text-[#0f766e]">{importMessage}</p>}
      {!filteredExpenses.length ? (
        <div className="px-5 py-12 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#f1f5f9] text-[#94a3b8]">
            <Download className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold">No transactions found</p>
          <p className="mt-1 text-sm text-[#64748b]">{hasFilters ? 'Try adjusting your filters.' : 'Add an expense to get started.'}</p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <div role="table" aria-label="Transactions" className="transaction-grid text-left text-xs">
              <div role="rowgroup">
                <div role="row" className="transaction-grid-row transaction-grid-header bg-[#faf9f6] text-[#64748b]">
                  <div role="columnheader" className="py-2.5 font-semibold">Date</div>
                  <div role="columnheader" className="py-2.5 font-semibold">Transaction</div>
                  <div role="columnheader" className="py-2.5 font-semibold">Paid by</div>
                  <div role="columnheader" className="min-w-0 overflow-hidden py-2.5 font-semibold">Split between</div>
                  <div role="columnheader" className="transaction-grid-amount py-2.5 font-semibold">Amount</div>
                  <div role="columnheader" className="py-2.5 text-right font-semibold">Actions</div>
                </div>
              </div>
              <div role="rowgroup">
                  {visibleExpenses.map((expense, index) => {
                  const rowKey = `${String(expense.id)}:${index}`;
                  const settled = isExpenseSettled(expense);
                  const fullDate = formatDate(expense.datetime);
                  return (
                  <div
                    role="row"
                    key={rowKey}
                    className={`transaction-grid-row align-center border-b border-[#e2e8f0] bg-white transition hover:bg-[#faf9f6] ${settled ? 'text-[#64748b]' : ''} ${editingExpenseId === expense.id ? 'ring-1 ring-inset ring-[#0f766e]' : ''}`}
                  >
                    <div role="cell" title={fullDate || undefined} className="min-w-0 py-2.5 text-[#64748b]">{formatCompactDate(expense.datetime) || '—'}</div>
                    <div role="cell" className="min-w-0 py-2.5">
                      <div className={`break-words font-semibold ${settled ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>{expense.desc}</div>
                    </div>
                    <div role="cell" className="min-w-0 overflow-hidden py-2.5">
                      <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
                        {renderPayerSummary(expense)}
                      </div>
                    </div>
                    <div role="cell" className="min-w-0 overflow-hidden py-2.5">
                      <div className="min-w-0 overflow-hidden">
                        {renderSplitMembers(expense)}
                      </div>
                    </div>
                    <div role="cell" className={`transaction-grid-amount py-2.5 font-bold ${settled ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>{formatAmount(expense.amount)}</div>
                    <div role="cell" className="min-w-0 py-2"><div className="flex justify-end">{actionsFor(expense, rowKey)}</div></div>
                  </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="transaction-mobile-list divide-y divide-[#e2e8f0] md:hidden">
            {visibleExpenses.map((expense, index) => {
              const rowKey = `${String(expense.id)}:${index}`;
              const settled = isExpenseSettled(expense);
              return (
                <article key={rowKey} className={`bg-white px-3 py-2.5 ${settled ? 'text-[#64748b]' : ''} ${editingExpenseId === expense.id ? 'ring-1 ring-inset ring-[#0f766e]' : ''}`}>
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={`flex min-w-0 text-sm font-semibold leading-5 ${settled ? 'text-[#64748b]' : 'text-[#0f172a]'}`} title={expense.desc}>
                        <span className="min-w-0 truncate">{expense.desc}</span>
                        <span className="ml-1 hidden shrink-0 whitespace-nowrap font-normal text-[10px] text-[#64748b] md:inline">· {formatDate(expense.datetime) || '—'}</span>
                        <span className="ml-1 shrink-0 whitespace-nowrap font-normal text-[10px] text-[#64748b] md:hidden">· {formatCompactDate(expense.datetime) || '—'}</span>
                      </p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-right text-sm font-bold tabular-nums">{formatAmount(expense.amount)}</span>
                  </div>
                  <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 whitespace-nowrap text-[10px] text-[#64748b]">
                      {renderPayerSummary(expense)}
                      <span aria-hidden="true" className="shrink-0 text-[#94a3b8]">→</span>
                      <div className="min-w-0 max-w-full">{renderSplitMembers(expense)}</div>
                    </div>
                    {actionsFor(expense, rowKey)}
                  </div>
                </article>
              );
            })}
          </div>
          {!viewAll && filteredExpenses.length > visibleExpenses.length && (
            <div className="flex justify-center px-4 py-3">
              <button
                type="button"
                onClick={() => setViewAll(true)}
                className="rounded-md px-3 py-2 text-xs font-semibold text-[#0f766e] transition hover:bg-[#f0fdfa]"
              >
                View all {filteredExpenses.length} transactions
              </button>
            </div>
          )}
          {viewAll && filteredExpenses.length > 0 && (
            <p role="status" className="px-4 pb-3 pt-1 text-center text-xs text-[#64748b]">
              End of transactions · {settledTransactionCount} out of {filteredExpenses.length} transactions settled
            </p>
          )}
        </>
      )}

      {viewingExpense && (
        <TransactionDetailsModal
          expense={viewingExpense}
          colors={colors}
          formatAmount={formatAmount}
          onClose={() => setViewingExpenseId(null)}
        />
      )}

      {splitBreakdownExpense && (
        <ModalFrame
          titleId="split-breakdown-title"
          title="Split breakdown"
          onClose={() => setSplitBreakdownExpenseId(null)}
          closeLabel="Close split breakdown"
        >
          <div className="mt-4 space-y-2">
            {(splitBreakdownExpense.splitWith || []).map((name) => (
              <div key={name} className="flex items-center justify-between gap-3 rounded-md border border-[#e6e3dc] bg-[#faf9f6] px-3 py-2">
                <MemberTag name={name} colors={colors} small />
                <span className="shrink-0 text-sm font-semibold tabular-nums text-[#0f172a]">
                  {formatAmount(splitBreakdownShares[name] || 0)}
                </span>
              </div>
            ))}
          </div>
        </ModalFrame>
      )}

      {participantPopoverExpense && participantPopover?.anchor?.isConnected && (
        <ParticipantSettlementPopover
          expense={{
            ...participantPopoverExpense,
            settledMemberIds: participantPopoverProgress.settledMemberIds,
            partialMemberIds: participantPopoverProgress.partialMemberIds,
            settledAmountsByMember: participantPopoverProgress.settledAmountsByMember,
            paymentSettledMemberIds: participantPopoverProgress.paymentSettledMemberIds,
          }}
          anchor={participantPopover.anchor}
          colors={colors}
          currentUser={currentUser}
          formatAmount={formatAmount}
          saving={settlingKey !== null}
          onSetParticipant={(member, shouldSettle) => onSetParticipantsSettled(participantPopoverExpense.id, [member], shouldSettle)}
          onSetParticipants={(names, shouldSettle) => onSetParticipantsSettled(participantPopoverExpense.id, names, shouldSettle)}
          onClose={() => setParticipantPopover(null)}
        />
      )}
      </section>
    </div>
  );
}
