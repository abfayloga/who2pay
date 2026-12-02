import { getSettledMemberIds } from './settlement.js';
import { getExpenseShares } from './splitShares.js';
import { getPayers } from './tableTransactions.js';
import { toIsoDate } from './formatDate.js';

function amountInCents(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

function payerAmounts(expense) {
  return getPayers(expense).reduce((total, payer) => total + Math.max(0, amountInCents(payer.amount)), 0);
}

function payerAmountsForMember(expense, member) {
  if (!member) return 0;
  return getPayers(expense).reduce((total, payer) => (
    payer.member === member ? total + Math.max(0, amountInCents(payer.amount)) : total
  ), 0);
}

function settledAmountsFor(expense, expenses, expensesById, viewer) {
  if (expense.isSettlement) {
    if (expense.balanceNeutral) return { room: 0, viewer: 0 };
    const payer = expense.paidBy || expense.payers?.[0]?.member;
    const sourceExpense = expense.sourceExpenseId == null
      ? null
      : expensesById.get(String(expense.sourceExpenseId));
    if (sourceExpense && payer && getSettledMemberIds(sourceExpense, expenses).includes(payer)) {
      return { room: 0, viewer: 0 };
    }

    const shares = getExpenseShares(expense);
    const recipients = new Set([...(expense.splitWith || []), ...Object.keys(shares)]);
    if (!recipients.size) return { room: 0, viewer: 0 };
    return {
      room: payerAmounts(expense),
      viewer: payerAmountsForMember(expense, viewer),
    };
  }

  const shares = getExpenseShares(expense);
  const settledMembers = getSettledMemberIds(expense, expenses);
  const payerNames = new Set(getPayers(expense).map((payer) => payer.member));
  return settledMembers.reduce((amounts, member) => {
    if (payerNames.has(member)) return amounts;
    const settledShare = Math.max(0, amountInCents(shares[member]));
    amounts.room += settledShare;
    if (member === viewer) amounts.viewer += settledShare;
    return amounts;
  }, { room: 0, viewer: 0 });
}

export function buildAnalyticsData(expenses, viewer = '') {
  const transactions = Array.isArray(expenses) ? expenses : [];
  const expensesById = new Map(transactions.map((expense) => [String(expense.id), expense]));
  const dailyByDate = new Map();
  let totalExpensesCents = 0;
  let totalPaidCents = 0;
  let totalSettledCents = 0;
  let viewerShareCents = 0;
  let viewerPaidCents = 0;
  let viewerSettledCents = 0;

  transactions.forEach((expense) => {
    if (expense.internalSettlementOffset) return;

    const amountCents = Math.max(0, amountInCents(expense.amount));
    const isSettlement = Boolean(expense.isSettlement);
    if (!isSettlement) {
      totalExpensesCents += amountCents;
      totalPaidCents += payerAmounts(expense);
      viewerShareCents += Math.max(0, amountInCents(getExpenseShares(expense)[viewer]));
      viewerPaidCents += payerAmountsForMember(expense, viewer);
    }

    const settledAmounts = settledAmountsFor(expense, transactions, expensesById, viewer);
    totalSettledCents += settledAmounts.room;
    viewerSettledCents += settledAmounts.viewer;

    const payerNames = new Set(getPayers(expense).map((payer) => payer.member));
    const involvesViewer = Boolean(viewer) && (
      payerNames.has(viewer) || (expense.splitWith || []).includes(viewer)
    );

    const date = toIsoDate(expense.datetime);
    if (!date) return;
    let daily = dailyByDate.get(date);
    if (!daily) {
      daily = {
        date,
        transactionTotalCents: 0,
        settledAmountCents: 0,
        viewerPaidCents: 0,
        viewerSettledCents: 0,
        transactionCount: 0,
        viewerTransactionCount: 0,
      };
      dailyByDate.set(date, daily);
    }
    daily.transactionTotalCents += amountCents;
    daily.settledAmountCents += settledAmounts.room;
    daily.viewerPaidCents += isSettlement ? 0 : payerAmountsForMember(expense, viewer);
    daily.viewerSettledCents += settledAmounts.viewer;
    daily.transactionCount += 1;
    if (involvesViewer) daily.viewerTransactionCount += 1;
  });

  const daily = [...dailyByDate.values()]
    .sort((first, second) => first.date.localeCompare(second.date))
    .map(({
      date,
      transactionTotalCents,
      settledAmountCents,
      viewerPaidCents: dailyViewerPaidCents,
      viewerSettledCents,
      transactionCount,
      viewerTransactionCount,
    }) => ({
      date,
      transactionTotal: transactionTotalCents / 100,
      settledAmount: settledAmountCents / 100,
      viewerPaid: dailyViewerPaidCents / 100,
      viewerSettled: viewerSettledCents / 100,
      transactionCount,
      viewerTransactionCount,
    }));

  return {
    totalExpenses: totalExpensesCents / 100,
    totalPaid: totalPaidCents / 100,
    totalSettled: totalSettledCents / 100,
    viewerShare: viewerShareCents / 100,
    viewerPaid: viewerPaidCents / 100,
    viewerSettled: viewerSettledCents / 100,
    daily,
  };
}
