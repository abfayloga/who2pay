import { useMemo, useState } from 'react';
import { formatCompactDate, formatDate } from '../utils/formatDate';
import { buildAnalyticsData } from '../utils/analytics';
import { ModalFrame } from './roomUi';

export default function AnalyticsModal({ expenses, currentUser, formatAmount, onClose }) {
  const analytics = useMemo(() => buildAnalyticsData(expenses, currentUser), [expenses, currentUser]);
  const summaryMetrics = [
    { id: 'expenses', label: 'Expenses', primaryLabel: 'Room', primary: analytics.totalExpenses, secondaryLabel: 'Your share', secondary: analytics.viewerShare },
    { id: 'paid', label: 'Paid', primaryLabel: 'You paid', primary: analytics.viewerPaid, secondaryLabel: 'Room paid', secondary: analytics.totalPaid },
    { id: 'settled', label: 'Settled', primaryLabel: 'Room', primary: analytics.totalSettled, secondaryLabel: 'You settled', secondary: analytics.viewerSettled },
  ];
  const comparisonMetrics = [
    { id: 'room-expenses', label: 'Room expenses', value: analytics.totalExpenses, color: '#0f766e' },
    { id: 'your-share', label: 'Your share', value: analytics.viewerShare, color: '#2dd4bf' },
    { id: 'room-paid', label: 'Room paid', value: analytics.totalPaid, color: '#3b82f6' },
    { id: 'you-paid', label: 'You paid', value: analytics.viewerPaid, color: '#93c5fd' },
    { id: 'room-settled', label: 'Room settled', value: analytics.totalSettled, color: '#10b981' },
    { id: 'you-settled', label: 'You settled', value: analytics.viewerSettled, color: '#a855f7' },
  ];
  const [selectedMetricId, setSelectedMetricId] = useState('room-expenses');
  const [selectedDate, setSelectedDate] = useState('');
  const selectedMetric = comparisonMetrics.find((metric) => metric.id === selectedMetricId) || comparisonMetrics[0];
  const selectedDay = analytics.daily.find((day) => day.date === selectedDate)
    || analytics.daily[analytics.daily.length - 1]
    || null;
  const maximumMetric = Math.max(0.01, ...comparisonMetrics.map((metric) => metric.value));
  const maximumDayValue = Math.max(
    0.01,
    ...analytics.daily.flatMap((day) => [
      day.transactionTotal,
      day.viewerPaid,
      day.settledAmount,
      day.viewerSettled,
    ]),
  );

  return (
    <ModalFrame
      titleId="analytics-modal-title"
      title={`Analytics · ${currentUser}`}
      onClose={onClose}
      closeLabel="Close analytics"
      panelClassName="sm:max-w-4xl"
    >
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {summaryMetrics.map((metric) => (
          <div key={metric.id} className="min-w-0 rounded-xl bg-[#faf9f6] p-3">
            <p className="text-xs font-medium text-[#64748b]">{metric.label}</p>
            <p className="mt-1 flex min-w-0 items-baseline justify-between gap-2">
              <span className="truncate text-[10px] font-medium text-[#64748b]">{metric.primaryLabel}</span>
              <strong className="truncate text-base font-bold tabular-nums text-[#0f172a]">{formatAmount(metric.primary)}</strong>
            </p>
            <p className="mt-1 flex min-w-0 items-baseline justify-between gap-2">
              <span className="truncate text-[10px] font-medium text-[#64748b]">{metric.secondaryLabel}</span>
              <span className="truncate text-xs font-semibold tabular-nums text-[#475569]">{formatAmount(metric.secondary)}</span>
            </p>
          </div>
        ))}
      </div>

      <section className="mt-4 rounded-xl bg-[#faf9f6] p-3 sm:p-4" aria-labelledby="analytics-comparison-title">
        <h3 id="analytics-comparison-title" className="text-sm font-semibold text-[#0f172a]">Room and viewer comparison</h3>
        <div className="mt-3 space-y-2">
          {comparisonMetrics.map((metric) => {
            const value = metric.value;
            const selected = metric.id === selectedMetric.id;
            return (
              <button
                key={metric.id}
                type="button"
                aria-pressed={selected}
                aria-label={`${metric.label}: ${formatAmount(value)}`}
                title={`${metric.label}: ${formatAmount(value)}`}
                onClick={() => setSelectedMetricId(metric.id)}
                className={`grid w-full grid-cols-[minmax(84px,auto)_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${selected ? 'bg-[#f0fdfa]' : 'hover:bg-white'}`}
              >
                <span className="font-medium text-[#475569]">{metric.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-[#edf0ee]">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${(value / maximumMetric) * 100}%`,
                      backgroundColor: metric.color,
                    }}
                  />
                </span>
                <span className="whitespace-nowrap text-right font-semibold tabular-nums text-[#0f172a]">
                  {formatAmount(value)}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-[#64748b]" aria-live="polite">Selected: {selectedMetric.label} · {formatAmount(selectedMetric.value)}</p>
      </section>

      <section className="mt-4 rounded-xl bg-[#faf9f6] p-3 sm:p-4" aria-labelledby="analytics-daily-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="analytics-daily-title" className="text-sm font-semibold text-[#0f172a]">Per-Day Analytics</h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#64748b]">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#0f766e]" aria-hidden="true" />Room total</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#3b82f6]" aria-hidden="true" />You paid</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#10b981]" aria-hidden="true" />Room settled</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#a855f7]" aria-hidden="true" />You settled</span>
          </div>
        </div>
        {analytics.daily.length ? (
          <>
            <div className="mt-3 flex min-w-0 items-end gap-2 overflow-x-auto pb-2">
              {analytics.daily.map((day) => {
                const selected = day.date === selectedDay?.date;
                const tooltip = `${formatDate(day.date)} · Transactions: ${day.transactionCount} room, ${day.viewerTransactionCount} you · Room total: ${formatAmount(day.transactionTotal)} · You paid: ${formatAmount(day.viewerPaid)} · Room settled: ${formatAmount(day.settledAmount)} · You settled: ${formatAmount(day.viewerSettled)}`;
                const heightFor = (value) => value > 0 ? Math.max(3, (value / maximumDayValue) * 104) : 0;
                return (
                  <button
                    key={day.date}
                    type="button"
                    aria-pressed={selected}
                    aria-label={tooltip}
                    title={tooltip}
                    onClick={() => setSelectedDate(day.date)}
                    className={`flex w-14 shrink-0 flex-col items-center gap-1 rounded-md px-1 py-1 text-[10px] transition ${selected ? 'bg-[#f0fdfa]' : 'hover:bg-white'}`}
                  >
                    <span className="flex h-28 items-end justify-center gap-0.5">
                      <span className="w-1.5 rounded-t bg-[#0f766e]" style={{ height: `${heightFor(day.transactionTotal)}px` }} />
                      <span className="w-1.5 rounded-t bg-[#3b82f6]" style={{ height: `${heightFor(day.viewerPaid)}px` }} />
                      <span className="w-1.5 rounded-t bg-[#10b981]" style={{ height: `${heightFor(day.settledAmount)}px` }} />
                      <span className="w-1.5 rounded-t bg-[#a855f7]" style={{ height: `${heightFor(day.viewerSettled)}px` }} />
                    </span>
                    <span className="whitespace-nowrap font-medium text-[#475569]">{formatCompactDate(day.date)}</span>
                    <span className="whitespace-nowrap tabular-nums text-[#64748b]">{day.transactionCount} tx</span>
                  </button>
                );
              })}
            </div>
            {selectedDay && (
              <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-white p-3 text-xs sm:grid-cols-5" aria-live="polite">
                <div>
                  <span className="block text-[#64748b]">Date</span>
                  <strong className="mt-0.5 block font-semibold text-[#0f172a]">{formatDate(selectedDay.date)}</strong>
                  <span className="block text-[#64748b]">{selectedDay.transactionCount} room · {selectedDay.viewerTransactionCount} you</span>
                </div>
                <div>
                  <span className="block text-[#64748b]">Room total</span>
                  <strong className="mt-0.5 block font-semibold tabular-nums text-[#0f172a]">{formatAmount(selectedDay.transactionTotal)}</strong>
                </div>
                <div>
                  <span className="block text-[#64748b]">You paid</span>
                  <strong className="mt-0.5 block font-semibold tabular-nums text-[#0f172a]">{formatAmount(selectedDay.viewerPaid)}</strong>
                </div>
                <div>
                  <span className="block text-[#64748b]">Room settled</span>
                  <strong className="mt-0.5 block font-semibold tabular-nums text-[#0f172a]">{formatAmount(selectedDay.settledAmount)}</strong>
                </div>
                <div>
                  <span className="block text-[#64748b]">You settled</span>
                  <strong className="mt-0.5 block font-semibold tabular-nums text-[#0f172a]">{formatAmount(selectedDay.viewerSettled)}</strong>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="mt-3 rounded-lg bg-white p-3 text-xs text-[#64748b]">No dated transactions yet.</p>
        )}
      </section>
    </ModalFrame>
  );
}
