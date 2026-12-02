import { useState } from 'react';
import { Activity, ArrowLeftRight, Check, PieChart, Plus, Receipt, Trash2, X } from 'lucide-react';
import { CURRENCIES } from '../utils/currency';
import { MEMBER_PALETTE, memberColor } from '../utils/memberColor';
import { cardClass, fieldClass, primaryButton, secondaryButton } from '../utils/uiClasses';
import { CardHeading, MemberTag, ModalFrame } from './roomUi';

function RepaymentRow({ suggestion, currentUser, formatAmount, onOpen, onSettle, locked }) {
  const incoming = suggestion.to === currentUser;
  const label = incoming ? 'Received' : 'Settle';
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-[#d5e3de] bg-white px-2.5 py-1.5">
      <button
        type="button"
        onClick={() => onOpen(suggestion)}
        disabled={locked}
        className="min-w-0 flex-1 basis-[180px] rounded-md text-left text-xs text-[#475569] disabled:opacity-50"
      >
        <strong className="text-[#0f172a]">{suggestion.from}</strong> pays <strong className="text-[#0f172a]">{suggestion.to}</strong>
        <strong className="ml-1 whitespace-nowrap tabular-nums text-[#0f172a]">{formatAmount(suggestion.amount)}</strong>
      </button>
      <button
        type="button"
        disabled={locked}
        onClick={() => onSettle(suggestion)}
        className={`${primaryButton} !px-3 !py-2 !text-xs`}
        aria-label={incoming
          ? `Record receipt of ${formatAmount(suggestion.amount)} from ${suggestion.from}`
          : `Record ${suggestion.from} paying ${formatAmount(suggestion.amount)} to ${suggestion.to}`}
      >
        {label}
      </button>
    </div>
  );
}

export function GroupSummary({
  currency,
  members,
  expenses,
  colors,
  currentUser,
  balances,
  netCashFlow,
  totalPaid,
  totalShare,
  savingCurrency,
  onCurrencyChange,
  onOpenActivity,
  settlements,
  formatAmount,
  onOpenTransfer,
  onSettleSuggestion,
  transferLocked,
}) {
  const [showAllMembers, setShowAllMembers] = useState(false);
  const totalExpenses = expenses.filter((expense) => !expense.isSettlement)
    .reduce((total, expense) => total + (Number(expense.amount) || 0), 0);
  const chartRows = members.map((name) => {
    const spent = Number(totalPaid[name]) || 0;
    const share = Number(totalShare[name]) || 0;
    const cashFlow = Number(netCashFlow[name]) || 0;
    const isCreditor = spent > share;
    const settled = Math.min(
      Math.abs(spent - share),
      Math.max(0, isCreditor ? cashFlow : -cashFlow),
    );
    return { name, spent, share, settled, isCreditor };
  }).sort((first, second) => {
    if (first.name === currentUser) return -1;
    if (second.name === currentUser) return 1;
    return second.spent - first.spent || first.name.localeCompare(second.name);
  });
  const rawMax = Math.max(
    0,
    ...chartRows.flatMap(({ spent, settled, share }) => [spent, settled, share]),
  );
  const maxScaleValue = rawMax > 0 ? rawMax * 1.07 : 1;
  const compactAmount = (value) => {
    try {
      const locale = currency === 'PHP' ? 'en-PH' : undefined;
      const currencySymbol = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currency || 'PHP',
      }).formatToParts(0).find((part) => part.type === 'currency')?.value || '';
      const compactValue = new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(value);
      return `${currencySymbol}${compactValue}`;
    } catch (error) {
      console.warn('Could not format compact chart amount:', error);
      return formatAmount(value);
    }
  };
  const currentUserShare = Number(totalShare[currentUser]) || 0;
  const currentUserSpent = Number(totalPaid[currentUser]) || 0;
  const pendingTotal = settlements
    .filter((entry) => entry.from === currentUser)
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  const receivableTotal = settlements
    .filter((entry) => entry.to === currentUser)
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  const relevantSettlements = settlements.filter((entry) => entry.from === currentUser || entry.to === currentUser);

  return (
    <section id="overview" className={`${cardClass} scroll-mt-24 rounded-[22px]`}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <h2 className="text-base font-bold tracking-tight text-[#0f172a] sm:text-lg">Overview</h2>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-[#64748b] lg:inline">{currency}</span>
          <label htmlFor="overview-currency" className="sr-only">Room currency</label>
          <select
            id="overview-currency"
            value={currency || 'PHP'}
            onChange={(event) => onCurrencyChange(event.target.value)}
            disabled={savingCurrency}
            className="room-currency-select max-w-[94px] rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-[10px] font-medium text-[#334155] disabled:opacity-50 lg:hidden"
          >
            {CURRENCIES.map(({ code }) => <option key={code} value={code}>{code}</option>)}
          </select>
          <button type="button" onClick={onOpenActivity} aria-label="Room activity" title="Room activity" className="rounded-lg p-2 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f766e] lg:hidden">
            <Activity className="h-4 w-4" />
          </button>
        </div>
      </header>
      <div className="space-y-4 p-4 sm:space-y-5 sm:p-5">
        <div className="grid grid-cols-2 gap-3">
          <section className="overview-metric-panel min-w-0 rounded-2xl bg-[#faf9f6] p-3 shadow-sm sm:p-4" aria-label="Your total share">
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#64748b]">Your total share</h3>
            <p className="mt-1 truncate text-lg font-bold tracking-tight tabular-nums text-[#0f172a] sm:text-2xl">{formatAmount(currentUserShare)}</p>
            <span className="mt-2 inline-flex max-w-full items-center rounded-full bg-[#e5f4ed] px-2.5 py-1 text-[10px] font-semibold text-[#17694f] sm:text-xs">
              Paid {formatAmount(currentUserSpent)}
            </span>
          </section>
          <section className="overview-metric-panel overview-metric-total min-w-0 rounded-2xl bg-[#faf9f6] p-3 shadow-sm sm:p-4" aria-label="Total group expenses">
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#64748b]">Total group expenses</h3>
            <p className="mt-1 truncate text-lg font-bold tracking-tight tabular-nums text-[#0f172a] sm:text-2xl">{formatAmount(totalExpenses)}</p>
            <span className="mt-2 inline-flex rounded-full bg-[#e5f4ed] px-2.5 py-1 text-[10px] font-semibold text-[#17694f] sm:text-xs">
              {members.length} members
            </span>
          </section>
        </div>

        <section aria-label="Member spending and settlement progress">
          <h3 className="mb-3 text-sm font-semibold text-[#0f172a]">Spent vs. share</h3>
          <div className="space-y-3">
            {chartRows.map(({ name, spent, share, settled: settledAmount, isCreditor }, index) => {
              const spentWidth = `${Math.min(100, (spent / maxScaleValue) * 100)}%`;
              const sharePosition = `${Math.min(100, (share / maxScaleValue) * 100)}%`;
              const difference = Math.abs(spent - share);
              const cashFlow = Number(netCashFlow[name]) || 0;
              const currentBalance = Math.round((Number(balances[name]) || 0) * 100) / 100;
              const settledStart = isCreditor ? spent - settledAmount : spent;
              const settledWidth = `${Math.min(100, (settledAmount / maxScaleValue) * 100)}%`;
              const settledPosition = `${Math.min(100, (settledStart / maxScaleValue) * 100)}%`;
              const settledLabel = cashFlow > 0.01
                ? `+${formatAmount(cashFlow)} received`
                : cashFlow < -0.01 ? `−${formatAmount(Math.abs(cashFlow))} paid` : formatAmount(0);
              const exactTooltip = `Spent: ${formatAmount(spent)} · Share: ${formatAmount(share)} · Settled: ${settledLabel} · ${formatAmount(Math.abs(currentBalance))} remaining`;
              return (
                <div
                  key={name}
                  title={exactTooltip}
                  aria-label={`${name}. ${exactTooltip}`}
                  tabIndex={0}
                  className={`group relative flex min-w-0 items-center gap-2 rounded-lg text-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] sm:gap-3 ${!showAllMembers && index >= 4 ? 'hidden lg:flex' : ''}`}
                >
                  <span className={`flex w-[5.5rem] min-w-0 shrink-0 items-center gap-1.5 text-[#334155] sm:w-28 ${name === currentUser ? 'font-bold' : 'font-medium'}`}>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: memberColor(name, colors) }} aria-hidden="true" />
                    <span className="truncate">{name}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="relative h-2.5 w-full rounded-full bg-[#edf0ee]">
                      <div className="h-full rounded-full" style={{ width: spentWidth, backgroundColor: memberColor(name, colors) }} />
                      {difference > 0 && settledAmount > 0 && (
                        <span
                          className="absolute inset-y-0 rounded-full bg-[#10b981]"
                          style={{ left: settledPosition, width: settledWidth }}
                        />
                      )}
                      <span className="absolute -top-1 h-[18px] w-[2px] -translate-x-1/2 rounded-full bg-[#334155]" style={{ left: sharePosition }} />
                    </div>
                  </div>
                  <span className="w-24 shrink-0 truncate whitespace-nowrap text-right text-[9px] font-medium tabular-nums text-[#64748b] sm:text-[10px]">
                    {compactAmount(spent)} / {compactAmount(share)}
                  </span>
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden max-w-[calc(100vw-2rem)] whitespace-normal rounded-lg border border-[#e6e3dc] bg-white px-3 py-2 text-xs font-medium text-[#334155] shadow-lg group-hover:block group-focus:block"
                  >
                    {exactTooltip}
                  </span>
                </div>
              );
            })}
          </div>
          {chartRows.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllMembers((showing) => !showing)}
              className="mt-3 text-xs font-semibold text-[#0f766e] hover:underline lg:hidden"
            >
              {showAllMembers ? 'Show fewer' : `Show all ${chartRows.length} members`}
            </button>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[#64748b]">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#0f766e]" />Spent</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-[2px] rounded-full bg-[#334155]" />Share</span>
            <span className="flex items-center gap-1.5"><span className="h-1 w-3 rounded-full bg-[#10b981]" />Settled</span>
          </div>
        </section>

        <section className={`rounded-2xl border p-3 sm:p-4 ${pendingTotal > 0.01 || receivableTotal > 0.01 ? 'border-[#ead4bb] bg-[#fff7ed]' : 'border-[#bbf7d0] bg-[#f0fdf4]'}`} aria-label="Your pending settlements">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={`text-sm font-semibold ${pendingTotal > 0.01 || receivableTotal > 0.01 ? 'text-[#905a28]' : 'text-[#166534]'}`}>Your pending settlements</h3>
            <p className="text-[10px] font-semibold tabular-nums text-[#64748b]">
              To pay {formatAmount(pendingTotal)} · To receive {formatAmount(receivableTotal)}
            </p>
          </div>
          {relevantSettlements.length ? (
            <div className="mt-2 grid gap-2 md:grid-cols-2">
              {relevantSettlements.map((suggestion, index) => {
                const incoming = suggestion.to === currentUser;
                return (
                  <div key={`${suggestion.from}:${suggestion.to}:${index}`} className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#ead4bb] bg-white px-3 py-2">
                    <button type="button" onClick={() => onOpenTransfer(suggestion)} disabled={transferLocked} className="min-w-0 text-left disabled:opacity-50">
                      <span className="block text-[10px] text-[#905a28]">{incoming ? 'To receive from' : 'To pay'}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#75431e]">
                        <MemberTag name={incoming ? suggestion.from : suggestion.to} colors={colors} small />
                        <span className="tabular-nums">{formatAmount(suggestion.amount)}</span>
                      </span>
                    </button>
                    <button type="button" disabled={transferLocked} onClick={() => onSettleSuggestion(suggestion)} className={`${primaryButton} !px-3 !py-2 !text-xs`}>
                      {incoming ? 'Received' : 'Settle'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : <p className="mt-2 text-xs font-medium text-[#166534]">You’re all settled up.</p>}
        </section>
      </div>
    </section>
  );
}

export default function BalancesSidebar({
  members,
  colors,
  balances,
  totalPaid,
  totalShare,
  netCashFlow,
  settlementProgress,
  settlements,
  currentUser,
  formatAmount,
  onOpenTransfer,
  onSettleSuggestion,
  transferLocked,
  onAddMember,
  onRemoveMember,
  onSaveColor,
  onResetColor,
  memberPaymentDetails,
  onSavePaymentDetails,
  colorNotice,
  membersOpen,
  onOpenMembers,
  onCloseMembers,
}) {
  const [newMemberName, setNewMemberName] = useState('');
  const [editingColorMember, setEditingColorMember] = useState(null);
  const [customColor, setCustomColor] = useState(MEMBER_PALETTE[0].hex);
  const [editingPaymentMember, setEditingPaymentMember] = useState(null);
  const [paymentDetailsDraft, setPaymentDetailsDraft] = useState('');

  const toggleColorEditor = (name) => {
    setEditingColorMember((current) => (current === name ? null : name));
    setCustomColor(memberColor(name, colors));
  };

  const handleAddMember = async (event) => {
    event.preventDefault();
    const added = await onAddMember(newMemberName);
    if (added) setNewMemberName('');
  };

  const startEditingPaymentDetails = (name) => {
    setEditingPaymentMember(name);
    setPaymentDetailsDraft(memberPaymentDetails[name] || '');
  };

  const savePaymentDetails = async (name) => {
    if (await onSavePaymentDetails(name, paymentDetailsDraft)) setEditingPaymentMember(null);
  };

  const sortedMembers = [...members].sort((first, second) => {
    const firstBalance = Number(balances[first]) || 0;
    const secondBalance = Number(balances[second]) || 0;
    const firstSettled = Math.abs(firstBalance) <= 0.01;
    const secondSettled = Math.abs(secondBalance) <= 0.01;
    if (firstSettled !== secondSettled) return firstSettled ? 1 : -1;
    return Math.abs(secondBalance) - Math.abs(firstBalance);
  });
  const unsettledMembers = sortedMembers.filter((name) => Math.abs(Number(balances[name]) || 0) > 0.01);
  const settledMembers = sortedMembers.filter((name) => Math.abs(Number(balances[name]) || 0) <= 0.01);

  const renderBalanceCard = (name) => {
    const balance = balances[name] || 0;
    const spent = Number(totalPaid[name]) || 0;
    const share = Number(totalShare[name]) || 0;
    const cashFlow = Number(netCashFlow[name]) || 0;
    const netCashFlowLabel = cashFlow > 0.01
      ? `+${formatAmount(cashFlow)}`
      : cashFlow < -0.01 ? `−${formatAmount(Math.abs(cashFlow))}` : formatAmount(0);
    const cashFlowLabel = cashFlow > 0.01 ? 'Received' : 'Settled';
    const signedBalance = balance > 0.01
      ? `+${formatAmount(balance)}`
      : balance < -0.01 ? `−${formatAmount(Math.abs(balance))}` : formatAmount(0);
    const breakdownTooltip = `Spent: ${formatAmount(spent)} · Share: ${formatAmount(share)} · ${cashFlowLabel}: ${netCashFlowLabel} · Current Balance: ${signedBalance}`;
    const breakdownTooltipId = `balance-breakdown-tooltip-${members.indexOf(name)}`;
    return (
      <div key={name} className="balance-row rounded-lg border border-[#e6e3dc] bg-[#faf9f6] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <MemberTag name={name} colors={colors} small />
          <span className={`text-sm font-semibold tabular-nums ${balance > 0.01 ? 'text-[#047857]' : balance < -0.01 ? 'text-[#be123c]' : 'text-[#64748b]'}`}>
            {balance > 0.01 ? '+' : balance < -0.01 ? '−' : ''}{formatAmount(Math.abs(balance))}
          </span>
        </div>
        {settlements.filter((item) => item.from === name).map((item, index) => (
          <RepaymentRow
            key={`${item.from}:${item.to}:${index}`}
            suggestion={item}
            currentUser={currentUser}
            formatAmount={formatAmount}
            onOpen={onOpenTransfer}
            onSettle={onSettleSuggestion}
            locked={transferLocked}
          />
        ))}
        <div
          title={breakdownTooltip}
          aria-label={breakdownTooltip}
          aria-describedby={breakdownTooltipId}
          tabIndex={0}
          className="group relative mt-1.5 flex max-w-full flex-wrap items-center gap-x-[14px] gap-y-1 whitespace-normal overflow-visible border-t border-[#e6e3dc] pt-1.5 text-[10px] text-[#64748b] tabular-nums"
        >
          <span
            role="group"
            className="flex shrink-0 items-center gap-1"
            title={`Spent: ${formatAmount(spent)}`}
            aria-label={`Spent: ${formatAmount(spent)}`}
          >
            <Receipt aria-hidden="true" className="h-[13px] w-[13px] shrink-0 opacity-75" />
            <span className="font-medium">{formatAmount(spent)}</span>
          </span>
          <span
            role="group"
            className="flex shrink-0 items-center gap-1"
            title={`Share: ${formatAmount(share)}`}
            aria-label={`Share: ${formatAmount(share)}`}
          >
            <PieChart aria-hidden="true" className="h-[13px] w-[13px] shrink-0 opacity-75" />
            <span className="font-medium">{formatAmount(share)}</span>
          </span>
          <span
            role="group"
            className="flex shrink-0 items-center gap-1"
            title={`${cashFlowLabel}: ${netCashFlowLabel}`}
            aria-label={`${cashFlowLabel}: ${netCashFlowLabel}`}
          >
            <ArrowLeftRight aria-hidden="true" className="h-[13px] w-[13px] shrink-0 opacity-75" />
            <span className="font-medium">{netCashFlowLabel}</span>
          </span>
          <span
            id={breakdownTooltipId}
            role="tooltip"
            className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden max-w-[calc(100vw-2rem)] whitespace-normal rounded-md border border-[#e6e3dc] bg-white px-2.5 py-1.5 text-[10px] font-medium text-[#475569] shadow-md group-hover:block group-focus:block"
          >
            {breakdownTooltip}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="min-w-0">
      <section id="balances" className={`${cardClass} scroll-mt-24`}>
        <CardHeading
          title="Balances"
          right={(
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenMembers}
                aria-haspopup="dialog"
                aria-expanded={membersOpen}
                className={`${secondaryButton} !px-2 !py-1.5 !text-xs`}
              >
                Members ({members.length})
              </button>
              <button
                type="button"
                className={`${primaryButton} !px-2.5 !py-1.5 !text-xs`}
                onClick={() => onOpenTransfer()}
                disabled={transferLocked || members.length < 2}
              >
                Settle Up / Transfer
              </button>
            </div>
          )}
        />
        <div className="px-3 pt-3 sm:px-4">
          <div className="mb-1.5 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
            <span className="min-w-0 font-semibold text-[#475569]">Group settlement progress</span>
            <span className="max-w-full tabular-nums text-[#64748b]">
              {settlementProgress.percentage}% settled · {formatAmount(settlementProgress.settledAmount)} / {formatAmount(settlementProgress.totalAmount)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Group settlement progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={settlementProgress.percentage}
            className="h-2 overflow-hidden rounded-full bg-[#f1f5f9]"
          >
            <div className="h-full rounded-full bg-[#0f766e] transition-[width]" style={{ width: `${settlementProgress.percentage}%` }} />
          </div>
        </div>
        <div className="space-y-1.5 p-3 sm:p-4">
          {unsettledMembers.map(renderBalanceCard)}
          {settledMembers.length > 0 && (
            <details className="rounded-lg border border-[#e6e3dc] bg-[#faf9f6]">
              <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-[#64748b]">
                Settled ({settledMembers.length})
              </summary>
              <div className="space-y-2 border-t border-[#e6e3dc] p-2">
                {settledMembers.map(renderBalanceCard)}
              </div>
            </details>
          )}
        </div>
      </section>

      {membersOpen && (
        <ModalFrame
          title={`Members (${members.length})`}
          titleId="members-dialog-title"
          titleClassName="text-xs font-bold tracking-tight text-[#0f172a]"
          onClose={onCloseMembers}
          closeLabel="Close members"
          panelClassName="sm:max-w-2xl"
        >
        <div id="members" className="pt-3">
          {colorNotice && <p role="status" className="mb-3 rounded-md border border-[#e4dccb] bg-[#faf7ef] px-3 py-2 text-xs text-[#6b5e45]">{colorNotice}</p>}
          <form onSubmit={handleAddMember} className="mb-3 flex gap-2">
            <input
              type="text"
              maxLength={60}
              aria-label="New member name"
              placeholder="Add a member"
              value={newMemberName}
              onChange={(event) => setNewMemberName(event.target.value)}
              className={`${fieldClass} flex-1`}
            />
            <button type="submit" className={primaryButton} aria-label="Add member">
              <Plus className="h-4 w-4" /><span className="hidden sm:inline">Add</span>
            </button>
          </form>
          <div className="divide-y divide-[#e2e8f0]">
            {members.map((name) => (
              <div key={name} className="rounded-lg border border-[#e6e3dc] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <MemberTag name={name} colors={colors} small />
                    {name === currentUser && <span className="text-xs text-[#64748b]">You</span>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleColorEditor(name)}
                      aria-expanded={editingColorMember === name}
                      aria-label={`Change color for ${name}`}
                      title={`Change color for ${name}`}
                      className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-[#0f766e] transition hover:bg-[#f0fdfa]"
                    >
                      <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ backgroundColor: memberColor(name, colors) }} /> Color
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditingPaymentDetails(name)}
                      aria-expanded={editingPaymentMember === name}
                      aria-label={`Edit payment details for ${name}`}
                      title={`Edit payment details for ${name}`}
                      className="rounded-lg px-2 py-2 text-xs font-semibold text-[#0f766e] transition hover:bg-[#f0fdfa]"
                    >
                      Payment
                    </button>
                    {members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveMember(name)}
                        aria-label={`Remove ${name}`}
                        title={`Remove ${name}`}
                        className="rounded-lg p-2 text-[#94a3b8] transition hover:bg-[#fff1f2] hover:text-[#be123c]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {editingPaymentMember === name ? (
                  <div className="mt-3 space-y-2 rounded-lg border border-[#e6e3dc] bg-[#faf9f6] p-3">
                    <label htmlFor={`payment-details-${name}`} className="block text-xs font-semibold text-[#475569]">Payment details</label>
                    <textarea
                      id={`payment-details-${name}`}
                      rows={2}
                      maxLength={200}
                      value={paymentDetailsDraft}
                      onChange={(event) => setPaymentDetailsDraft(event.target.value)}
                      placeholder="GCash, Maya, bank details, or QR link"
                      className={fieldClass}
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingPaymentMember(null)} className={secondaryButton}>Cancel</button>
                      <button type="button" onClick={() => savePaymentDetails(name)} className={primaryButton}>Save</button>
                    </div>
                  </div>
                ) : memberPaymentDetails[name] ? (
                  <p className="mt-2 break-words text-xs text-[#64748b]">Payment: {memberPaymentDetails[name]}</p>
                ) : null}
                {editingColorMember === name && (
                  <div className="mt-3 rounded-lg border border-[#e6e3dc] bg-[#faf9f6] p-3">
                    <p className="mb-2 text-xs font-semibold text-[#475569]">Choose a color for {name}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {MEMBER_PALETTE.map(({ label, hex }) => {
                        const selected = memberColor(name, colors).toLowerCase() === hex.toLowerCase();
                        return (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onSaveColor(name, hex)}
                            title={label}
                            aria-label={`${label} for ${name}`}
                            aria-pressed={selected}
                            className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] ${selected ? 'border-[#0f172a]' : 'border-white'}`}
                            style={{ backgroundColor: hex }}
                          >
                            {selected && <Check className="h-4 w-4 text-white" />}
                          </button>
                        );
                      })}
                      <label title="Custom color" className="relative flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-[#cbd5e1] bg-white text-[#334155] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#0f766e]">
                        <span aria-hidden="true" className="text-lg font-medium">+</span>
                        <input
                          type="color"
                          value={customColor}
                          aria-label={`Custom color for ${name}`}
                          onChange={(event) => setCustomColor(event.target.value)}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        />
                      </label>
                      <button type="button" className={`${secondaryButton} !px-2.5 !py-1.5 !text-xs`} onClick={() => onSaveColor(name, customColor)}>Apply custom</button>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button type="button" className="px-2 py-1.5 text-xs font-semibold text-[#64748b] hover:underline" onClick={() => onResetColor(name)}>Reset</button>
                      <button type="button" aria-label="Close color picker" onClick={() => setEditingColorMember(null)} className="ml-auto p-1 text-[#64748b] hover:text-[#0f172a]">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        </ModalFrame>
      )}
    </div>
  );
}
