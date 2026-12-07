import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOverviewMetrics } from '../src/utils/overviewMetrics.js';
import {
  applyTransferToSettlementPlan,
  allocateSettlementToExpenses,
  buildSettlementSuggestions,
  calculateFinancials,
  createPayerCreditTransfer,
  createSettlementOffsets,
  createSettlementTransactionId,
  getExpenseSettlementProgress,
  getSettlementProgressSummary,
  initializeCreditOwnerShares,
  getSettledMemberIds,
  getUnsettledPayerCredit,
  removeTransactionAtIndex,
  reassignUnsettledPayerCredits,
  shouldConsolidateFullRepayment,
  undoTransferSettlement,
} from '../src/utils/settlement.js';

const sharedExpense = (settledMemberIds) => ({
  id: 'expense-1',
  desc: 'Dinner',
  amount: 100,
  paidBy: 'A',
  payers: [{ member: 'A', amount: 100 }],
  splitWith: ['A', 'B'],
  splitShares: { A: 50, B: 50 },
  ...(settledMemberIds === undefined ? {} : { settledMemberIds }),
});

test('settlement progress summary separates settled shares from partial shares', () => {
  const participants = ['A', 'B', 'C', 'D'];
  assert.deepEqual(
    getSettlementProgressSummary(participants, {
      settledMemberIds: ['A'],
      partialMemberIds: [],
    }),
    {
      settledCount: 1,
      totalCount: 4,
      partialCount: 0,
      partialLabel: '',
    },
  );
  assert.deepEqual(
    getSettlementProgressSummary(participants, {
      settledMemberIds: ['A'],
      partialMemberIds: ['B'],
    }),
    {
      settledCount: 1,
      totalCount: 4,
      partialCount: 1,
      partialLabel: '1 partially settled share',
    },
  );
  assert.deepEqual(
    getSettlementProgressSummary(participants, {
      settledMemberIds: ['A', 'B'],
      partialMemberIds: ['A', 'C', 'D'],
    }),
    {
      settledCount: 2,
      totalCount: 4,
      partialCount: 2,
      partialLabel: '2 partially settled shares',
    },
  );
});

test('member transfers allocate partial and full shares oldest-first and reverse with their record', () => {
  const oldest = {
    id: 'oldest-expense',
    desc: 'Breakfast',
    amount: 100,
    paidBy: 'A',
    payers: [{ member: 'A', amount: 100 }],
    splitWith: ['A', 'B'],
    splitShares: { A: 50, B: 50 },
    settledMemberIds: ['A'],
    datetime: '2026-01-02',
  };
  const newest = {
    ...oldest,
    id: 'newest-expense',
    desc: 'Lunch',
    datetime: '2026-01-03',
  };
  const baseExpenses = [newest, oldest];
  const firstSettlement = {
    id: 'partial-payment',
    amount: 30,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 30 }],
    splitWith: ['A'],
    splitShares: { A: 30 },
    isSettlement: true,
    expenseAllocations: allocateSettlementToExpenses(baseExpenses, 'B', 'A', 30),
  };

  assert.deepEqual(firstSettlement.expenseAllocations, [
    { expenseId: 'oldest-expense', from: 'B', to: 'A', amount: 30 },
  ]);
  let progress = getExpenseSettlementProgress(oldest, [firstSettlement, ...baseExpenses]);
  assert.deepEqual(progress.partialMemberIds, ['B']);
  assert.equal(progress.settledAmountsByMember.B, 30);
  assert.deepEqual(progress.settledMemberIds, ['A']);

  const secondSettlement = {
    id: 'second-payment',
    amount: 30,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 30 }],
    splitWith: ['A'],
    splitShares: { A: 30 },
    isSettlement: true,
    expenseAllocations: allocateSettlementToExpenses(
      [firstSettlement, ...baseExpenses],
      'B',
      'A',
      30,
    ),
  };
  assert.deepEqual(secondSettlement.expenseAllocations, [
    { expenseId: 'oldest-expense', from: 'B', to: 'A', amount: 20 },
    { expenseId: 'newest-expense', from: 'B', to: 'A', amount: 10 },
  ]);

  const activeExpenses = [secondSettlement, firstSettlement, ...baseExpenses];
  progress = getExpenseSettlementProgress(oldest, activeExpenses);
  assert.deepEqual(progress.settledMemberIds, ['A', 'B']);
  assert.equal(progress.settledAmountsByMember.B, 50);
  assert.deepEqual(progress.partialMemberIds, []);
  progress = getExpenseSettlementProgress(newest, activeExpenses);
  assert.deepEqual(progress.partialMemberIds, ['B']);
  assert.equal(progress.settledAmountsByMember.B, 10);

  const afterDeletingSecond = [firstSettlement, ...baseExpenses];
  assert.equal(
    getExpenseSettlementProgress(oldest, afterDeletingSecond).settledAmountsByMember.B,
    30,
  );
  assert.equal(
    getExpenseSettlementProgress(newest, afterDeletingSecond).settledAmountsByMember.B,
    0,
  );
  assert.deepEqual(
    calculateFinancials(['A', 'B'], afterDeletingSecond).balances,
    { A: 70, B: -70 },
  );
});

test('member transfers allocate against the expense current credit owner', () => {
  const reassignedExpense = {
    id: 'reassigned-expense',
    amount: 100,
    paidBy: 'A',
    payers: [{ member: 'A', amount: 100 }],
    splitWith: ['A', 'B'],
    splitShares: { A: 50, B: 50 },
    settledMemberIds: ['A'],
    creditOwnerShares: [{ memberId: 'B', creditOwnerId: 'C', amount: 50 }],
    datetime: '2026-01-02',
  };
  const allocations = allocateSettlementToExpenses([reassignedExpense], 'B', 'C', 25);
  assert.deepEqual(allocations, [
    { expenseId: 'reassigned-expense', from: 'B', to: 'C', amount: 25 },
  ]);
  const progress = getExpenseSettlementProgress(
    reassignedExpense,
    [{
      id: 'partial-reassigned-payment',
      isSettlement: true,
      expenseAllocations: allocations,
    }, reassignedExpense],
  );
  assert.equal(progress.settledAmountsByMember.B, 25);
  assert.deepEqual(progress.partialMemberIds, ['B']);
});

function settleSuggestedDebt(members, expenses, debtor) {
  const financials = calculateFinancials(members, expenses);
  const suggestion = financials.settlements.find((entry) => entry.from === debtor);
  assert.ok(suggestion, `Expected a settlement suggestion for ${debtor}`);
  const affected = expenses.filter((expense) => (
    !expense.isSettlement
    && (expense.splitWith || []).includes(debtor)
    && !getSettledMemberIds(expense, expenses).includes(debtor)
  ));
  const movedCredits = reassignUnsettledPayerCredits(expenses, debtor, suggestion.to);
  const updatedExpenses = movedCredits.expenses.map((expense) => {
    if (!affected.some((entry) => String(entry.id) === String(expense.id))) return expense;
    return {
      ...expense,
      settledMemberIds: [...new Set([...getSettledMemberIds(expense, expenses), debtor])],
    };
  });
  const transferId = `transfer-${debtor}`;
  const transfer = {
    id: transferId,
    amount: Number(suggestion.amount),
    paidBy: debtor,
    splitWith: [suggestion.to],
    splitShares: { [suggestion.to]: Number(suggestion.amount) },
    isSettlement: true,
    balanceNeutral: true,
    settledExpenseIds: affected.map((expense) => expense.id),
    creditOwnerChanges: movedCredits.creditOwnerChanges,
    settlementStatusChanges: movedCredits.settlementStatusChanges,
    balanceNeutralChanges: [],
  };
  const offsets = createSettlementOffsets(affected, debtor, suggestion.to, transferId, '2026-11-26');
  const projectedBalance = calculateFinancials(members, [transfer, ...offsets, ...updatedExpenses])
    .balances[debtor];
  const creditTransfer = createPayerCreditTransfer(
    debtor,
    suggestion.to,
    Math.max(0, Math.round(projectedBalance * 100) / 100),
    transferId,
    '2026-11-26',
  );
  return [
    transfer,
    ...offsets,
    ...(creditTransfer ? [creditTransfer] : []),
    ...updatedExpenses,
  ];
}

test('settling participants preserves gross shares while reducing their balances', () => {
  const financials = calculateFinancials(['A', 'B'], [sharedExpense(['A', 'B'])]);

  assert.deepEqual(financials.balances, { A: 0, B: 0 });
  assert.deepEqual(financials.totalShare, { A: 50, B: 50 });
  assert.deepEqual(financials.totalSettled, { A: 50, B: 50 });
});

test('payer is auto-settled for legacy expenses while gross shares remain unchanged', () => {
  const expense = sharedExpense(undefined);
  const financials = calculateFinancials(['A', 'B'], [expense]);

  assert.deepEqual(getSettledMemberIds(expense), ['A']);
  assert.deepEqual(financials.balances, { A: 50, B: -50 });
  assert.deepEqual(financials.totalShare, { A: 50, B: 50 });
  assert.deepEqual(financials.totalSettled, { A: 50, B: 0 });
});

test('settlement progress counts settled non-payer shares and ignores partial cash transfers', () => {
  const expense = {
    id: 'progress-expense',
    amount: 100,
    paidBy: 'A',
    payers: [{ member: 'A', amount: 100 }],
    splitWith: ['A', 'B', 'C'],
    splitShares: { A: 30, B: 30, C: 40 },
    settledMemberIds: ['A', 'B'],
  };
  const partialTransfer = {
    id: 'progress-transfer',
    amount: 15,
    paidBy: 'C',
    splitWith: ['A'],
    splitShares: { A: 15 },
    isSettlement: true,
  };

  assert.deepEqual(
    calculateFinancials(['A', 'B', 'C'], [expense]).settlementProgress,
    { settledAmount: 30, totalAmount: 70, percentage: 43 },
  );
  assert.deepEqual(
    calculateFinancials(['A', 'B', 'C'], [expense, partialTransfer]).settlementProgress,
    { settledAmount: 30, totalAmount: 70, percentage: 43 },
  );
  assert.deepEqual(
    calculateFinancials(['A', 'B', 'C'], [expense, partialTransfer]).memberSettlementProgress,
    {
      A: { settledAmount: 30, totalAmount: 30, percentage: 100 },
      B: { settledAmount: 30, totalAmount: 30, percentage: 100 },
      C: { settledAmount: 0, totalAmount: 40, percentage: 0 },
    },
  );
});

test('a participant outside the split is not marked settled as a payer', () => {
  const expense = {
    id: 'expense-2',
    amount: 100,
    paidBy: 'C',
    splitWith: ['A', 'B'],
    settledMemberIds: [],
  };

  assert.deepEqual(getSettledMemberIds(expense), []);
  assert.deepEqual(calculateFinancials(['A', 'B', 'C'], [expense]).balances, {
    A: -50,
    B: -50,
    C: 100,
  });
});

test('credit ownership initializes for new expenses and survives expense edits', () => {
  const expense = {
    amount: 100,
    paidBy: 'A',
    payers: [{ member: 'A', amount: 100 }],
    splitWith: ['A', 'B'],
    splitShares: { A: 50, B: 50 },
  };
  const initialOwners = initializeCreditOwnerShares(expense);
  assert.deepEqual(initialOwners, [{ memberId: 'B', creditOwnerId: 'A', amount: 50 }]);

  const editedExpense = {
    ...expense,
    amount: 200,
    splitShares: { A: 100, B: 100 },
  };
  const editedOwners = initializeCreditOwnerShares({
    ...editedExpense,
    creditOwnerShares: [{ memberId: 'B', creditOwnerId: 'C', amount: 50 }],
  }, {
    ...expense,
    creditOwnerShares: [{ memberId: 'B', creditOwnerId: 'C', amount: 50 }],
  });
  assert.deepEqual(editedOwners, [{ memberId: 'B', creditOwnerId: 'C', amount: 100 }]);
});

test('partial transfer rows continue to reduce balances without settling the participant', () => {
  const expense = sharedExpense(['A']);
  const partialTransfer = {
    id: 'transfer-1',
    amount: 25,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 25 }],
    splitWith: ['A'],
    splitShares: { A: 25 },
    isSettlement: true,
  };
  const financials = calculateFinancials(['A', 'B'], [expense, partialTransfer]);

  assert.deepEqual(financials.balances, { A: 25, B: -25 });
  assert.deepEqual(financials.totalShare, { A: 50, B: 50 });
  assert.deepEqual(financials.totalSettled, { A: 50, B: 25 });
  assert.deepEqual(getSettledMemberIds(expense), ['A']);
});

test('deleting one duplicate-ID settlement preserves earlier settlements and reverses only its amount', () => {
  const expense = {
    id: 'achi-expense',
    desc: 'Dinner',
    amount: 100,
    paidBy: 'PJ',
    payers: [{ member: 'PJ', amount: 100 }],
    splitWith: ['PJ', 'Achi'],
    splitShares: { PJ: 50, Achi: 50 },
    settledMemberIds: ['PJ'],
  };
  const earlierSettlement = {
    id: 'duplicate-settlement-id',
    desc: 'Earlier settlement',
    amount: 10,
    paidBy: 'Achi',
    splitWith: ['PJ'],
    splitShares: { PJ: 10 },
    isSettlement: true,
  };
  const recentSettlement = {
    ...earlierSettlement,
    desc: 'Recent settlement',
    amount: 15,
    splitShares: { PJ: 15 },
  };
  const expenses = [recentSettlement, earlierSettlement, expense];
  const beforeDeletion = calculateFinancials(['PJ', 'Achi'], expenses);

  const removal = removeTransactionAtIndex(expenses, 0);

  assert.deepEqual(removal.removed, [recentSettlement]);
  assert.deepEqual(removal.expenses.map(({ desc }) => desc), ['Earlier settlement', 'Dinner']);
  assert.deepEqual(beforeDeletion.balances, { PJ: 25, Achi: -25 });
  assert.deepEqual(calculateFinancials(['PJ', 'Achi'], removal.expenses).balances, {
    PJ: 40,
    Achi: -40,
  });
});

test('deleting a legacy settlement preserves previously settled expenses and settlement rows', () => {
  const earlierExpense = {
    id: 'earlier-expense',
    amount: 100,
    paidBy: 'Ayla',
    payers: [{ member: 'Ayla', amount: 100 }],
    splitWith: ['Ayla', 'Jacob'],
    splitShares: { Ayla: 50, Jacob: 50 },
    settledMemberIds: ['Ayla', 'Jacob'],
  };
  const laterExpense = {
    ...earlierExpense,
    id: 'later-expense',
    settledMemberIds: ['Ayla', 'Jacob'],
  };
  const earlierSettlement = {
    id: 'earlier-settlement',
    amount: 50,
    paidBy: 'Jacob',
    splitWith: ['Ayla'],
    splitShares: { Ayla: 50 },
    isSettlement: true,
    balanceNeutral: true,
    settledExpenseIds: ['earlier-expense'],
  };
  const selectedSettlement = {
    id: 'selected-settlement',
    amount: 50,
    paidBy: 'Jacob',
    splitWith: ['Ayla'],
    splitShares: { Ayla: 50 },
    isSettlement: true,
    balanceNeutral: true,
  };
  const expenses = [selectedSettlement, earlierSettlement, laterExpense, earlierExpense];

  const removal = removeTransactionAtIndex(expenses, 0);

  assert.deepEqual(removal.removed, [selectedSettlement]);
  assert.deepEqual(removal.expenses.map(({ id }) => id), [
    'earlier-settlement',
    'later-expense',
    'earlier-expense',
  ]);
  assert.deepEqual(
    removal.expenses
      .filter((expense) => !expense.isSettlement)
      .map((expense) => expense.settledMemberIds),
    [['Ayla'], ['Ayla', 'Jacob']],
  );
  assert.deepEqual(
    calculateFinancials(['Ayla', 'Jacob'], removal.expenses).balances,
    { Ayla: 50, Jacob: -50 },
  );
});

test('deleting one linked settlement reverses only its expense status changes', () => {
  const earlierExpense = {
    id: 'earlier-expense',
    amount: 100,
    paidBy: 'Ayla',
    payers: [{ member: 'Ayla', amount: 100 }],
    splitWith: ['Ayla', 'Jacob'],
    splitShares: { Ayla: 50, Jacob: 50 },
    settledMemberIds: ['Ayla', 'Jacob'],
  };
  const laterExpense = {
    ...earlierExpense,
    id: 'later-expense',
    settledMemberIds: ['Ayla', 'Jacob'],
  };
  const earlierSettlement = {
    id: 'earlier-settlement',
    amount: 50,
    paidBy: 'Jacob',
    splitWith: ['Ayla'],
    splitShares: { Ayla: 50 },
    isSettlement: true,
    balanceNeutral: true,
    settledExpenseIds: ['earlier-expense'],
  };
  const selectedSettlement = {
    ...earlierSettlement,
    id: 'selected-settlement',
    settledExpenseIds: ['later-expense'],
  };
  const expenses = [selectedSettlement, earlierSettlement, laterExpense, earlierExpense];

  const removal = removeTransactionAtIndex(expenses, 0);

  assert.deepEqual(removal.removed, [selectedSettlement]);
  assert.deepEqual(removal.expenses.map(({ id }) => id), [
    'earlier-settlement',
    'later-expense',
    'earlier-expense',
  ]);
  assert.deepEqual(removal.expenses[1].settledMemberIds, ['Ayla']);
  assert.deepEqual(removal.expenses[2].settledMemberIds, ['Ayla', 'Jacob']);
  assert.deepEqual(
    calculateFinancials(['Ayla', 'Jacob'], removal.expenses).balances,
    { Ayla: 50, Jacob: -50 },
  );
});

test('new settlement transaction IDs avoid collisions with existing room entries', () => {
  const firstId = createSettlementTransactionId([], 123, 0.5);
  const secondId = createSettlementTransactionId([{ id: firstId }], 123, 0.5);

  assert.notEqual(firstId, secondId);
  assert.equal(secondId, `${firstId}-1`);
});

test('default suggestions minimize transfers with deterministic member-order tie breaks', () => {
  const members = ['D2', 'D1', 'C2', 'C1'];
  const suggestions = buildSettlementSuggestions(members, {
    D2: -50,
    D1: -50,
    C2: 50,
    C1: 50,
  });

  assert.deepEqual(suggestions, [
    { from: 'D2', to: 'C2', amount: '50.00' },
    { from: 'D1', to: 'C1', amount: '50.00' },
  ]);
});

test('minimal default pairings remain stable after a settlement and partial payment', () => {
  const members = ['XB', 'Eri', 'Achi', 'Jacob', 'Ayla', 'Wil'];
  const roomExpense = {
    id: 'group-expense',
    amount: 9736.95,
    paidBy: '3 payers',
    payers: [
      { member: 'XB', amount: 4289.04 },
      { member: 'Ayla', amount: 4551.28 },
      { member: 'Wil', amount: 896.63 },
    ],
    splitWith: ['Achi', 'Jacob'],
    splitShares: { Achi: 4942.21, Jacob: 4794.74 },
  };
  const before = calculateFinancials(members, [roomExpense]);
  const payment = {
    id: 'settlement-1',
    amount: 4289.04,
    paidBy: 'Achi',
    payers: [{ member: 'Achi', amount: 4289.04 }],
    splitWith: ['XB'],
    splitShares: { XB: 4289.04 },
    isSettlement: true,
    settlementPlan: applyTransferToSettlementPlan(
      before.settlements,
      'Achi',
      'XB',
      4289.04,
    ),
    settlementPlanUpdatedAt: 1,
  };
  const after = calculateFinancials(members, [payment, roomExpense]);

  assert.deepEqual(before.settlements, [
    { from: 'Achi', to: 'Ayla', amount: '4551.28' },
    { from: 'Achi', to: 'XB', amount: '390.93' },
    { from: 'Jacob', to: 'XB', amount: '3898.11' },
    { from: 'Jacob', to: 'Wil', amount: '896.63' },
  ]);
  assert.deepEqual(after.settlements, [
    { from: 'Achi', to: 'Ayla', amount: '653.17' },
    { from: 'Jacob', to: 'Ayla', amount: '3898.11' },
    { from: 'Jacob', to: 'Wil', amount: '896.63' },
  ]);
  assert.deepEqual(after.balances, {
    XB: 0,
    Eri: 0,
    Achi: -653.17,
    Jacob: -4794.74,
    Ayla: 4551.28,
    Wil: 896.63,
  });

  const partialPayment = {
    id: 'achi-ayla-partial',
    amount: 300,
    paidBy: 'Achi',
    payers: [{ member: 'Achi', amount: 300 }],
    splitWith: ['Ayla'],
    splitShares: { Ayla: 300 },
    isSettlement: true,
    settlementPlan: applyTransferToSettlementPlan(after.settlements, 'Achi', 'Ayla', 300),
    settlementPlanUpdatedAt: 2,
  };
  const afterPartialPayment = calculateFinancials(
    members,
    [partialPayment, payment, roomExpense],
  );
  assert.deepEqual(afterPartialPayment.settlements, [
    { from: 'Achi', to: 'Ayla', amount: '353.17' },
    { from: 'Jacob', to: 'Ayla', amount: '3898.11' },
    { from: 'Jacob', to: 'Wil', amount: '896.63' },
  ]);
  assert.deepEqual(afterPartialPayment.balances, {
    XB: 0,
    Eri: 0,
    Achi: -353.17,
    Jacob: -4794.74,
    Ayla: 4251.28,
    Wil: 896.63,
  });
});

test('sequential Jacob repayments do not reassign the previous Ayla payment to Wil', () => {
  const members = ['XB', 'Eri', 'Achi', 'Jacob', 'Ayla', 'Wil'];
  const baseExpense = {
    id: 'group-expense',
    amount: 9736.95,
    paidBy: 'multiple payers',
    payers: [
      { member: 'XB', amount: 4289.04 },
      { member: 'Ayla', amount: 4551.28 },
      { member: 'Wil', amount: 896.63 },
    ],
    splitWith: ['Achi', 'Jacob'],
    splitShares: { Achi: 4942.21, Jacob: 4794.74 },
  };
  const expense = {
    ...baseExpense,
    creditOwnerShares: initializeCreditOwnerShares(baseExpense),
  };
  const earlierTransfers = [
    {
      id: 'achi-xb',
      amount: 4289.04,
      paidBy: 'Achi',
      payers: [{ member: 'Achi', amount: 4289.04 }],
      splitWith: ['XB'],
      splitShares: { XB: 4289.04 },
      isSettlement: true,
    },
    {
      id: 'achi-ayla',
      amount: 653.17,
      paidBy: 'Achi',
      payers: [{ member: 'Achi', amount: 653.17 }],
      splitWith: ['Ayla'],
      splitShares: { Ayla: 653.17 },
      isSettlement: true,
    },
    {
      id: 'jacob-ayla',
      amount: 3898.11,
      paidBy: 'Jacob',
      payers: [{ member: 'Jacob', amount: 3898.11 }],
      splitWith: ['Ayla'],
      splitShares: { Ayla: 3898.11 },
      isSettlement: true,
    },
  ];
  const beforeWilPayment = calculateFinancials(members, [expense, ...earlierTransfers]);
  const normalizeZeroBalances = (balances) => Object.fromEntries(
    Object.entries(balances).map(([member, balance]) => [member, Object.is(balance, -0) ? 0 : balance]),
  );

  assert.deepEqual(normalizeZeroBalances(beforeWilPayment.balances), {
    XB: 0,
    Eri: 0,
    Achi: 0,
    Jacob: -896.63,
    Ayla: 0,
    Wil: 896.63,
  });
  assert.equal(shouldConsolidateFullRepayment(
    [expense, ...earlierTransfers],
    beforeWilPayment,
    'Jacob',
    'Wil',
    896.63,
  ), false);

  const finalTransfer = {
    id: 'jacob-wil',
    amount: 896.63,
    paidBy: 'Jacob',
    payers: [{ member: 'Jacob', amount: 896.63 }],
    splitWith: ['Wil'],
    splitShares: { Wil: 896.63 },
    isSettlement: true,
  };
  const afterWilPayment = calculateFinancials(
    members,
    [finalTransfer, expense, ...earlierTransfers],
  );

  assert.deepEqual(normalizeZeroBalances(afterWilPayment.balances), {
    XB: 0,
    Eri: 0,
    Achi: 0,
    Jacob: 0,
    Ayla: 0,
    Wil: 0,
  });
  assert.deepEqual(afterWilPayment.settlements, []);
});

test('deleting a settlement refreshes overview bars and pending totals without changing expense totals', () => {
  const members = ['A', 'B'];
  const expense = {
    ...sharedExpense(['A']),
    amount: 100,
  };
  const settlement = {
    id: 'partial-settlement',
    amount: 20,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 20 }],
    splitWith: ['A'],
    splitShares: { A: 20 },
    isSettlement: true,
  };
  const withSettlement = [settlement, expense];
  const activeFinancials = calculateFinancials(members, withSettlement);
  const removed = removeTransactionAtIndex(withSettlement, 0);
  const deletedFinancials = calculateFinancials(members, removed.expenses);
  const overviewBeforeDelete = buildOverviewMetrics({
    members,
    expenses: withSettlement,
    balances: activeFinancials.balances,
    totalPaid: activeFinancials.totalPaid,
    totalShare: activeFinancials.totalShare,
    settlements: activeFinancials.settlements,
    currentUser: 'B',
  });
  const overviewAfterDelete = buildOverviewMetrics({
    members,
    expenses: removed.expenses,
    balances: deletedFinancials.balances,
    totalPaid: deletedFinancials.totalPaid,
    totalShare: deletedFinancials.totalShare,
    settlements: deletedFinancials.settlements,
    currentUser: 'B',
  });

  assert.deepEqual(
    overviewBeforeDelete.chartRows.map(({ name, settled }) => ({ name, settled })),
    [{ name: 'B', settled: 20 }, { name: 'A', settled: 20 }],
  );
  assert.deepEqual(
    overviewAfterDelete.chartRows.map(({ name, settled }) => ({ name, settled })),
    [{ name: 'B', settled: 0 }, { name: 'A', settled: 0 }],
  );
  assert.equal(overviewBeforeDelete.pendingTotal, 30);
  assert.equal(overviewAfterDelete.pendingTotal, 50);
  assert.equal(overviewAfterDelete.receivableTotal, 0);
  assert.equal(overviewAfterDelete.currentUserShare, 50);
  assert.equal(overviewAfterDelete.currentUserSpent, 0);
  assert.equal(overviewAfterDelete.totalExpenses, 100);
  assert.deepEqual(
    [
      overviewBeforeDelete.currentUserShare,
      overviewBeforeDelete.currentUserSpent,
      overviewBeforeDelete.totalExpenses,
    ],
    [
      overviewAfterDelete.currentUserShare,
      overviewAfterDelete.currentUserSpent,
      overviewAfterDelete.totalExpenses,
    ],
  );
});

test('net cash flow counts receipts and payments, not upfront spending or internal offsets', () => {
  const expense = sharedExpense(['A']);
  const partialTransfer = {
    id: 'cash-transfer',
    amount: 25,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 25 }],
    splitWith: ['A'],
    splitShares: { A: 25 },
    isSettlement: true,
  };
  const internalOffset = {
    id: 'internal-offset',
    amount: 10,
    paidBy: 'Unknown',
    splitWith: ['Missing'],
    splitShares: { Missing: 10 },
    isSettlement: true,
    internalSettlementOffset: true,
  };
  const financials = calculateFinancials(
    ['A', 'B'],
    [expense, partialTransfer, internalOffset],
  );

  assert.deepEqual(financials.totalPaid, { A: 100, B: 0 });
  assert.deepEqual(financials.netCashFlow, { A: 25, B: -25 });
  assert.deepEqual(financials.balances, { A: 25, B: -25 });
  assert.equal(
    financials.totalPaid.A - financials.totalShare.A - financials.netCashFlow.A,
    financials.balances.A,
  );
  assert.equal(
    financials.totalPaid.B - financials.totalShare.B - financials.netCashFlow.B,
    financials.balances.B,
  );
});

test('individual participant settlement events contribute to net cash flow', () => {
  const expense = {
    ...sharedExpense(['A', 'B']),
    settlementCashEvents: [{ from: 'B', to: 'A', amount: 50 }],
  };
  const financials = calculateFinancials(['A', 'B'], [expense]);

  assert.deepEqual(financials.balances, { A: 0, B: 0 });
  assert.deepEqual(financials.netCashFlow, { A: 50, B: -50 });
});

test('a direct payment transaction is included in balance calculations', () => {
  const expense = sharedExpense(['A']);
  const payment = {
    id: 'payment-1',
    amount: 50,
    paidBy: 'B',
    splitWith: ['A'],
    splitShares: { A: 50 },
    isSettlement: true,
  };
  const financials = calculateFinancials(['A', 'B'], [expense, payment]);

  assert.deepEqual(financials.balances, { A: 0, B: 0 });
  assert.deepEqual(financials.totalSettled, { A: 50, B: 50 });
  assert.deepEqual(calculateFinancials(['A', 'B'], [expense]).balances, { A: 50, B: -50 });
});

test('an overpayment is fully reflected without settling unrelated transaction shares', () => {
  const expense = sharedExpense(['A']);
  const overpayment = {
    id: 'overpayment',
    amount: 75,
    paidBy: 'B',
    splitWith: ['A'],
    splitShares: { A: 75 },
    isSettlement: true,
  };
  const financials = calculateFinancials(['A', 'B'], [expense, overpayment]);

  assert.deepEqual(financials.balances, { A: -25, B: 25 });
  assert.deepEqual(financials.settlements, [{ from: 'A', to: 'B', amount: '25.00' }]);
  assert.deepEqual(getSettledMemberIds(expense), ['A']);
});

test('a full transfer represented by participant statuses does not apply twice', () => {
  const expense = sharedExpense(['A', 'B']);
  const transfer = {
    id: 'transfer-2',
    amount: 50,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 50 }],
    splitWith: ['A'],
    splitShares: { A: 50 },
    isSettlement: true,
    balanceNeutral: true,
  };
  const financials = calculateFinancials(['A', 'B'], [expense, transfer]);

  assert.deepEqual(financials.balances, { A: 0, B: 0 });
});

test('deleting a full transfer restores the payer settlement status and balance', () => {
  const expense = sharedExpense(['A', 'B']);
  const transfer = {
    id: 'transfer-3',
    amount: 50,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 50 }],
    splitWith: ['A'],
    splitShares: { A: 50 },
    isSettlement: true,
    balanceNeutral: true,
    settledExpenseIds: [expense.id],
  };
  const expenses = [expense, transfer];
  const afterDelete = undoTransferSettlement(expenses, transfer)
    .filter((entry) => entry.id !== transfer.id);

  assert.deepEqual(getSettledMemberIds(afterDelete[0], afterDelete), ['A']);
  assert.deepEqual(calculateFinancials(['A', 'B'], afterDelete).balances, { A: 50, B: -50 });
});

test('consolidated settlements preserve third-party payers with internal offsets', () => {
  const creditorExpense = {
    id: 'creditor-expense',
    amount: 100,
    paidBy: 'PJ',
    payers: [{ member: 'PJ', amount: 100 }],
    splitWith: ['PJ', 'Achi'],
    splitShares: { PJ: 50, Achi: 50 },
    settledMemberIds: ['PJ'],
  };
  const thirdPartyExpense = {
    id: 'third-party-expense',
    amount: 100,
    paidBy: 'Chons',
    payers: [{ member: 'Chons', amount: 100 }],
    splitWith: ['Chons', 'Achi'],
    splitShares: { Chons: 50, Achi: 50 },
    settledMemberIds: ['Chons'],
  };
  const before = calculateFinancials(
    ['PJ', 'Chons', 'Achi'],
    [creditorExpense, thirdPartyExpense],
  );
  const offsets = createSettlementOffsets(
    [thirdPartyExpense],
    'Achi',
    'PJ',
    'group-transfer',
    '2026-11-26',
  );
  const after = calculateFinancials(
    ['PJ', 'Chons', 'Achi'],
    [
      { ...creditorExpense, settledMemberIds: ['PJ', 'Achi'] },
      { ...thirdPartyExpense, settledMemberIds: ['Chons', 'Achi'] },
      ...offsets,
    ],
  );

  assert.equal(offsets.length, 1);
  assert.equal(offsets[0].amount, 50);
  assert.equal(before.balances.Chons, after.balances.Chons);
  assert.equal(after.balances.Achi, 0);
  assert.equal(after.balances.PJ, -50);
});

test('a debtor-payer credit is transferred to the consolidated creditor', () => {
  const members = ['PJ', 'Chons', 'Achi', 'Santino', 'Emman', 'Member 6', 'Member 7', 'Member 8'];
  const payerExpense = {
    id: 'red-horse',
    amount: 1680,
    paidBy: 'Chons',
    payers: [{ member: 'Chons', amount: 1680 }],
    splitWith: ['Chons', 'Achi', 'Santino', 'Emman', 'Member 6', 'Member 7', 'Member 8'],
    splitShares: {
      Chons: 240,
      Achi: 240,
      Santino: 240,
      Emman: 240,
      'Member 6': 240,
      'Member 7': 240,
      'Member 8': 240,
    },
    settledMemberIds: ['Chons'],
  };
  const debtorExpense = {
    id: 'pj-expense',
    amount: 8040.96,
    paidBy: 'PJ',
    payers: [{ member: 'PJ', amount: 8040.96 }],
    splitWith: ['PJ', 'Chons'],
    splitShares: { PJ: 4020.48, Chons: 4020.48 },
    settledMemberIds: ['PJ'],
  };
  const expenses = [payerExpense, debtorExpense];
  const before = calculateFinancials(members, expenses);
  const payerCredit = getUnsettledPayerCredit(expenses, 'Chons');
  const payerCreditMove = reassignUnsettledPayerCredits(expenses, 'Chons', 'PJ');
  const creditTransfer = createPayerCreditTransfer(
    'Chons',
    'PJ',
    payerCreditMove.amount,
    'chons-pj',
    '2026-11-26',
  );
  const groupTransfer = {
    id: 'chons-pj',
    amount: 2580.48,
    paidBy: 'Chons',
    splitWith: ['PJ'],
    splitShares: { PJ: 2580.48 },
    isSettlement: true,
    balanceNeutral: true,
    settledExpenseIds: [debtorExpense.id],
  };
  const settledExpenses = [
    ...payerCreditMove.expenses.map((expense) => (
      expense.id === debtorExpense.id
        ? { ...expense, settledMemberIds: ['PJ', 'Chons'] }
        : expense
    )),
    groupTransfer,
    creditTransfer,
  ];
  const after = calculateFinancials(members, [
    ...settledExpenses,
  ]);
  const restoredExpenses = undoTransferSettlement(settledExpenses, groupTransfer)
    .filter((expense) => (
      String(expense.id) !== String(groupTransfer.id)
      && String(expense.sourceTransferId) !== String(groupTransfer.id)
    ));
  const restored = calculateFinancials(members, restoredExpenses);
  const unchangedSuggestions = (financials) => financials.settlements
    .filter((entry) => entry.from !== 'Chons')
    .map(({ from, to, amount }) => ({ from, to, amount }));

  assert.equal(payerCredit, 1440);
  assert.equal(payerCreditMove.amount, 1440);
  assert.equal(creditTransfer.amount, 1440);
  assert.equal(before.balances.Chons, -2580.48);
  assert.equal(after.balances.Chons, 0);
  assert.equal(after.netCashFlow.Chons, -2580.48);
  assert.equal(after.netCashFlow.PJ, 2580.48);
  assert.equal(Math.round((before.balances.PJ - after.balances.PJ) * 100) / 100, 2580.48);
  assert.deepEqual(unchangedSuggestions(after), unchangedSuggestions(before));
  assert.deepEqual(restored.balances, before.balances);
  assert.deepEqual(restored.settlements, before.settlements);
});

test('credit ownership keeps settled debtors at zero in any order across seven members', () => {
  const members = ['PJ', 'Chons', 'Achi', 'Santino', 'Emman', 'Trish', 'Tres'];
  const expenses = [
    {
      id: 'red-horse',
      amount: 1680,
      paidBy: 'Chons',
      payers: [{ member: 'Chons', amount: 1680 }],
      splitWith: ['Chons', 'Achi', 'Santino', 'Emman', 'Trish', 'PJ', 'Tres'],
      splitShares: {
        Chons: 240,
        Achi: 240,
        Santino: 240,
        Emman: 240,
        Trish: 240,
        PJ: 240,
        Tres: 240,
      },
      settledMemberIds: ['Chons'],
    },
    {
      id: 'pj-expense',
      amount: 8040.96,
      paidBy: 'PJ',
      payers: [{ member: 'PJ', amount: 8040.96 }],
      splitWith: ['PJ', 'Chons'],
      splitShares: { PJ: 4020.48, Chons: 4020.48 },
      settledMemberIds: ['PJ'],
    },
  ];
  const initialFinancials = calculateFinancials(members, expenses);
  assert.equal(initialFinancials.balances.Chons, -2580.48);
  assert.deepEqual(initialFinancials.settlements.find((entry) => entry.from === 'Chons'), {
    from: 'Chons',
    to: 'PJ',
    amount: '2580.48',
  });

  let chonsFirst = settleSuggestedDebt(members, expenses, 'Chons');
  let financials = calculateFinancials(members, chonsFirst);
  assert.equal(financials.balances.Chons, 0);
  assert.equal(financials.balances.PJ, 1200);
  assert.deepEqual(
    financials.settlements.find((entry) => entry.from === 'Santino'),
    { from: 'Santino', to: 'PJ', amount: '240.00' },
  );
  const chonsTransfer = chonsFirst.find((expense) => expense.id === 'transfer-Chons');
  const undone = undoTransferSettlement(chonsFirst, chonsTransfer).filter((expense) => (
    String(expense.id) !== String(chonsTransfer.id)
    && String(expense.sourceTransferId) !== String(chonsTransfer.id)
  ));
  assert.deepEqual(calculateFinancials(members, undone).balances, initialFinancials.balances);
  assert.ok(
    undone.find((expense) => expense.id === 'red-horse')
      .creditOwnerShares.every((share) => share.creditOwnerId === 'Chons'),
  );

  ['Achi', 'Santino', 'Emman', 'Trish', 'Tres'].forEach((member) => {
    chonsFirst = settleSuggestedDebt(members, chonsFirst, member);
    financials = calculateFinancials(members, chonsFirst);
    assert.equal(financials.balances.Chons, 0, `${member}'s settlement must not revive Chons`);
  });
  assert.ok(Object.values(financials.balances).every((balance) => balance === 0));

  let membersFirst = expenses;
  ['Achi', 'Santino', 'Emman', 'Trish', 'Tres', 'Chons'].forEach((member) => {
    membersFirst = settleSuggestedDebt(members, membersFirst, member);
    financials = calculateFinancials(members, membersFirst);
    if (member !== 'Chons') assert.ok(financials.balances.Chons < 0);
  });
  assert.ok(Object.values(financials.balances).every((balance) => balance === 0));
});

test('legacy full transfers can be removed without leaving settled participant states', () => {
  const expense = sharedExpense(['A', 'B']);
  const legacyTransfer = {
    id: 'legacy-transfer',
    amount: 50,
    paidBy: 'B',
    splitWith: ['A'],
    splitShares: { A: 50 },
    isSettlement: true,
    balanceNeutral: true,
  };
  const expenses = [expense, legacyTransfer];
  const afterDelete = undoTransferSettlement(expenses, legacyTransfer)
    .filter((entry) => entry.id !== legacyTransfer.id);

  assert.deepEqual(getSettledMemberIds(afterDelete[0], afterDelete), ['A']);
  assert.deepEqual(calculateFinancials(['A', 'B'], afterDelete).balances, { A: 50, B: -50 });
});

test('legacy individual settlement records are reflected without double counting', () => {
  const expense = sharedExpense(undefined);
  const legacySettlement = {
    id: 'legacy-settlement',
    amount: 50,
    paidBy: 'B',
    payers: [{ member: 'B', amount: 50 }],
    splitWith: ['A'],
    splitShares: { A: 50 },
    isSettlement: true,
    sourceExpenseId: expense.id,
    sourceTransferIndex: 0,
  };
  const entries = [expense, legacySettlement];

  assert.deepEqual(getSettledMemberIds(expense, entries), ['A', 'B']);
  assert.deepEqual(calculateFinancials(['A', 'B'], entries).balances, { A: 0, B: 0 });
});
