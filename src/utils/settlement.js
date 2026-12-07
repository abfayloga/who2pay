import { getExpenseShares, cents, allocateCents } from './splitShares.js';
import { toIsoDate } from './formatDate.js';

export function createSettlementTransactionId(expenses, timestamp = Date.now(), randomValue = Math.random()) {
  const baseId = `settlement-${timestamp}-${randomValue.toString(36).slice(2) || '0'}`;
  const existingIds = new Set(expenses.map((expense) => String(expense.id)));
  let candidate = baseId;
  let suffix = 1;
  while (existingIds.has(candidate)) {
    candidate = `${baseId}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export function buildSettlementSuggestions(members, balances) {
  const debtors = [];
  const creditors = [];
  const memberOrder = new Map(members.map((person, index) => [person, index]));

  members.forEach((person) => {
    const balanceCents = Math.round((Number(balances[person]) || 0) * 100);
    if (balanceCents < -1) debtors.push({ person, cents: -balanceCents });
    else if (balanceCents > 1) creditors.push({ person, cents: balanceCents });
  });
  debtors.sort((first, second) => (
    second.cents - first.cents || memberOrder.get(first.person) - memberOrder.get(second.person)
  ));
  creditors.sort((first, second) => (
    second.cents - first.cents || memberOrder.get(first.person) - memberOrder.get(second.person)
  ));

  const settlements = [];
  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const matchCents = Math.min(
      debtors[debtorIndex].cents,
      creditors[creditorIndex].cents,
    );
    if (matchCents > 0) {
      settlements.push({
        from: debtors[debtorIndex].person,
        to: creditors[creditorIndex].person,
        amount: (matchCents / 100).toFixed(2),
      });
    }

    debtors[debtorIndex].cents -= matchCents;
    creditors[creditorIndex].cents -= matchCents;
    if (debtors[debtorIndex].cents === 0) debtorIndex += 1;
    if (creditors[creditorIndex].cents === 0) creditorIndex += 1;
  }

  return settlements;
}

export function applyTransferToSettlementPlan(plan, from, to, amount) {
  let remainingPaymentCents = Math.max(0, Math.round(Number(amount) * 100));
  const updatedPlan = [];

  plan.forEach((pairing) => {
    let pairingCents = Math.max(0, Math.round(Number(pairing.amount) * 100));
    if (pairing.from === from && pairing.to === to && remainingPaymentCents > 0) {
      const appliedCents = Math.min(pairingCents, remainingPaymentCents);
      pairingCents -= appliedCents;
      remainingPaymentCents -= appliedCents;
    }
    if (pairingCents > 0) {
      updatedPlan.push({
        ...pairing,
        amount: (pairingCents / 100).toFixed(2),
      });
    }
  });

  return updatedPlan;
}

function getLatestSettlementPlan(expenses) {
  let latestPlan = null;
  expenses.forEach((expense, index) => {
    if (!Array.isArray(expense.settlementPlan)) return;
    const updatedAt = Number(expense.settlementPlanUpdatedAt) || 0;
    if (!latestPlan
      || updatedAt > latestPlan.updatedAt
      || (updatedAt === latestPlan.updatedAt && index > latestPlan.index)) {
      latestPlan = { plan: expense.settlementPlan, updatedAt, index };
    }
  });
  return latestPlan?.plan || null;
}

function reconcileSettlementSuggestions(members, balances, plan) {
  if (!Array.isArray(plan) || !plan.length) {
    return buildSettlementSuggestions(members, balances);
  }

  const remainingCents = new Map(members.map((person) => [
    person,
    Math.round((Number(balances[person]) || 0) * 100),
  ]));
  const reconciled = [];
  const addPairing = (from, to, amountCents) => {
    const existing = reconciled.find((pairing) => pairing.from === from && pairing.to === to);
    if (existing) existing.cents += amountCents;
    else reconciled.push({ from, to, cents: amountCents });
  };

  plan.forEach((pairing) => {
    if (!remainingCents.has(pairing.from) || !remainingCents.has(pairing.to)) return;
    const plannedCents = Math.round(Number(pairing.amount) * 100);
    const debtorCents = -(remainingCents.get(pairing.from) || 0);
    const creditorCents = remainingCents.get(pairing.to) || 0;
    if (!Number.isSafeInteger(plannedCents) || plannedCents <= 0
      || debtorCents <= 1 || creditorCents <= 1) return;

    const amountCents = Math.min(plannedCents, debtorCents, creditorCents);
    addPairing(pairing.from, pairing.to, amountCents);
    remainingCents.set(pairing.from, remainingCents.get(pairing.from) + amountCents);
    remainingCents.set(pairing.to, remainingCents.get(pairing.to) - amountCents);
  });

  const remainingBalances = Object.fromEntries(members.map((person) => [
    person,
    (remainingCents.get(person) || 0) / 100,
  ]));
  buildSettlementSuggestions(members, remainingBalances).forEach((pairing) => {
    addPairing(pairing.from, pairing.to, Math.round(Number(pairing.amount) * 100));
  });

  const memberOrder = new Map(members.map((person, index) => [person, index]));
  reconciled.sort((first, second) => (
    memberOrder.get(first.from) - memberOrder.get(second.from)
    || (Number(balances[second.to]) || 0) - (Number(balances[first.to]) || 0)
    || memberOrder.get(first.to) - memberOrder.get(second.to)
  ));

  return reconciled.map(({ from, to, cents: amountCents }) => ({
    from,
    to,
    amount: (amountCents / 100).toFixed(2),
  }));
}

export function calculateFinancials(members, expenses) {
  const balances = {};
  const totalPaid = {};
  const totalShare = {};
  const totalSettled = {};
  const settledExpenseShare = {};
  const netCashFlow = {};
  let settleableShareCents = 0;
  let settledShareCents = 0;
  const expensesById = new Map(expenses.map((expense) => [String(expense.id), expense]));

  members.forEach((member) => {
    balances[member] = 0;
    totalPaid[member] = 0;
    totalShare[member] = 0;
    totalSettled[member] = 0;
    settledExpenseShare[member] = 0;
    netCashFlow[member] = 0;
  });

  const addNetCashFlowCents = (member, amountCents) => {
    if (netCashFlow[member] !== undefined) netCashFlow[member] += amountCents;
  };
  const recordCashTransfer = (from, to, amount) => {
    const amountCents = Math.round(Number(amount) * 100);
    if (!from || !to || from === to || !Number.isSafeInteger(amountCents) || amountCents <= 0) return;
    addNetCashFlowCents(from, -amountCents);
    addNetCashFlowCents(to, amountCents);
  };

  expenses.forEach((exp) => {
    const amount = Number(exp.amount) || 0;
    if (exp.isSettlement) {
      if (!exp.internalSettlementOffset) {
        const payers = Array.isArray(exp.payers) && exp.payers.length
          ? exp.payers
          : exp.paidBy ? [{ member: exp.paidBy, amount }] : [];
        payers.forEach((payer) => {
          const paidCents = Math.round(Number(payer.amount) * 100);
          if (Number.isSafeInteger(paidCents) && paidCents > 0) {
            addNetCashFlowCents(payer.member, -paidCents);
          }
        });
        const shares = getExpenseShares(exp);
        [...new Set(exp.splitWith || [])].forEach((recipient) => {
          const receivedCents = Math.round((Number(shares[recipient]) || 0) * 100);
          if (receivedCents > 0) addNetCashFlowCents(recipient, receivedCents);
        });
      }
    } else {
      (exp.settlementCashEvents || []).forEach((event) => {
        recordCashTransfer(event.from, event.to, event.amount);
      });
    }

    if (!(amount > 0)) return;

    if (exp.isSettlement && exp.balanceNeutral) return;

    if (exp.isSettlement && exp.sourceExpenseId != null) {
      const sourceExpense = expensesById.get(String(exp.sourceExpenseId));
      const payer = exp.paidBy || exp.payers?.[0]?.member;
      if (sourceExpense && payer && getSettledMemberIds(sourceExpense, expenses).includes(payer)) return;
    }

    const shares = getExpenseShares(exp);
    const recipients = exp.isSettlement
      ? [...new Set([...(exp.splitWith || []), ...Object.keys(shares || {})])]
      : (exp.splitWith || []);
    if (!recipients.length) return;

    if (exp.isSettlement && exp.internalSettlementOffset) {
      // Reverse the automatic payer-credit reduction for a consolidated third-party share.
      if (balances[exp.paidBy] !== undefined) balances[exp.paidBy] -= amount;
      recipients.forEach((person) => {
        if (balances[person] !== undefined) balances[person] += Number(shares[person]) || 0;
      });
      return;
    }

    if (Array.isArray(exp.payers) && exp.payers.length > 0) {
      exp.payers.forEach((payer) => {
        const paid = Number(payer.amount) || 0;
        if (balances[payer.member] !== undefined) balances[payer.member] += paid;
        if (totalPaid[payer.member] !== undefined && !exp.isSettlement) totalPaid[payer.member] += paid;
        if (totalSettled[payer.member] !== undefined && exp.isSettlement) totalSettled[payer.member] += paid;
      });
    } else if (exp.paidBy) {
      if (balances[exp.paidBy] !== undefined) balances[exp.paidBy] += amount;
      if (totalPaid[exp.paidBy] !== undefined && !exp.isSettlement) totalPaid[exp.paidBy] += amount;
      if (totalSettled[exp.paidBy] !== undefined && exp.isSettlement) totalSettled[exp.paidBy] += amount;
    }

    if (exp.isSettlement) {
      recipients.forEach((person) => {
        const share = Number(shares[person]) || 0;
        if (balances[person] !== undefined) balances[person] -= share;
      });
      return;
    }

    const splitMembers = [...new Set(exp.splitWith || [])];
    const settledMembers = new Set(getSettledMemberIds(exp, expenses));
    const payerNames = new Set((Array.isArray(exp.payers) && exp.payers.length
      ? exp.payers.map((payer) => payer.member)
      : [exp.paidBy]).filter(Boolean));
    const transfers = transfersForExpense(exp);

    splitMembers.forEach((person) => {
      const share = Number(shares[person]) || 0;
      if (totalShare[person] !== undefined) totalShare[person] += share;
      if (!payerNames.has(person)) {
        const shareCents = Math.round(share * 100);
        settleableShareCents += shareCents;
        if (settledMembers.has(person)) settledShareCents += shareCents;
      }
      if (balances[person] !== undefined) balances[person] -= share;
      if (settledMembers.has(person)) {
        if (settledExpenseShare[person] !== undefined) settledExpenseShare[person] += share;
        if (totalSettled[person] !== undefined) totalSettled[person] += share;
        if (payerNames.has(person)) return;

        if (balances[person] !== undefined) balances[person] += share;
        const matchingCredits = getCreditOwnerShares(exp).filter((share) => share.memberId === person);
        if (matchingCredits.length) {
          matchingCredits.forEach((share) => {
            if (balances[share.creditOwnerId] !== undefined) balances[share.creditOwnerId] -= share.amount;
          });
        } else {
          const matchingTransfers = transfers.filter((transfer) => transfer.from === person);
          matchingTransfers.forEach((transfer) => {
            if (balances[transfer.to] !== undefined) balances[transfer.to] -= transfer.amount;
          });
        }
        return;
      }
    });
  });

  members.forEach((member) => {
    balances[member] = Math.round(balances[member] * 100) / 100;
    totalPaid[member] = Math.round(totalPaid[member] * 100) / 100;
    totalShare[member] = Math.round(totalShare[member] * 100) / 100;
    totalSettled[member] = Math.round(totalSettled[member] * 100) / 100;
    settledExpenseShare[member] = Math.round(settledExpenseShare[member] * 100) / 100;
    netCashFlow[member] = netCashFlow[member] / 100;
  });

  const memberSettlementProgress = Object.fromEntries(members.map((member) => {
    const totalAmount = totalShare[member] || 0;
    const settledAmount = settledExpenseShare[member] || 0;
    return [member, {
      settledAmount,
      totalAmount,
      percentage: totalAmount > 0
        ? Math.min(100, Math.round((settledAmount / totalAmount) * 100))
        : 0,
    }];
  }));

  const settlementProgress = {
    settledAmount: settledShareCents / 100,
    totalAmount: settleableShareCents / 100,
    percentage: settleableShareCents > 0
      ? Math.min(100, Math.round((settledShareCents / settleableShareCents) * 100))
      : 100,
  };

  const settlements = reconcileSettlementSuggestions(
    members,
    balances,
    getLatestSettlementPlan(expenses),
  );

  return {
    balances,
    totalPaid,
    totalShare,
    totalSettled,
    memberSettlementProgress,
    netCashFlow,
    settlementProgress,
    settlements,
  };
}

export function shouldConsolidateFullRepayment(expenses, financials, from, to, amount) {
  const priorTransferInvolvingMember = expenses.some((expense) => {
    if (!expense.isSettlement || expense.internalSettlementOffset) return false;
    const payers = Array.isArray(expense.payers) && expense.payers.length
      ? expense.payers.map((payer) => payer.member)
      : [expense.paidBy];
    return payers.includes(from) || (expense.splitWith || []).includes(from);
  });
  if (priorTransferInvolvingMember) return false;

  const remainingDebt = Math.max(0, -(Number(financials.balances[from]) || 0));
  const settlesFullRepayment = financials.settlements.some((suggestion) => (
    suggestion.from === from
    && suggestion.to === to
    && Math.abs(Number(suggestion.amount) - remainingDebt) < 0.01
  ));
  const hasUnsettledShares = expenses.some((expense) => (
    !expense.isSettlement
    && (expense.splitWith || []).includes(from)
    && !getSettledMemberIds(expense, expenses).includes(from)
  ));

  return hasUnsettledShares
    && settlesFullRepayment
    && remainingDebt > 0.01
    && Math.abs(Number(amount) - remainingDebt) < 0.01;
}

export function getSettledMemberIds(expense, entries = []) {
  const participants = [...new Set(expense?.splitWith || [])];
  if (!participants.length) return [];

  if (Array.isArray(expense.settledMemberIds)) {
    return [...new Set(expense.settledMemberIds.filter((member) => participants.includes(member)))];
  }

  const settledMembers = new Set();
  const payers = Array.isArray(expense.payers) && expense.payers.length
    ? expense.payers.map((payer) => payer.member)
    : [expense.paidBy];
  payers.filter((member) => participants.includes(member)).forEach((member) => settledMembers.add(member));

  const transfers = repaymentsForExpense(expense, entries);
  participants.forEach((member) => {
    const obligations = transfers.filter((transfer) => transfer.from === member);
    if (obligations.length && obligations.every((transfer) => transfer.paid)) settledMembers.add(member);
  });
  return [...settledMembers];
}

export function getCreditOwnerShares(expense) {
  if (Array.isArray(expense?.creditOwnerShares)) {
    return expense.creditOwnerShares.filter((share) => (
      share?.memberId && share?.creditOwnerId && Number(share.amount) > 0
    )).map((share) => ({
      memberId: share.memberId,
      creditOwnerId: share.creditOwnerId,
      amount: Number(share.amount),
    }));
  }
  return transfersForExpense(expense).map((transfer) => ({
    memberId: transfer.from,
    creditOwnerId: transfer.to,
    amount: transfer.amount,
  }));
}

function expenseRepaymentTransfers(expense) {
  return getCreditOwnerShares(expense)
    .filter((share) => share.memberId !== share.creditOwnerId)
    .map((share) => ({
      from: share.memberId,
      to: share.creditOwnerId,
      amount: Number(share.amount),
    }));
}

export function initializeCreditOwnerShares(expense, previousExpense = null) {
  const initialShares = transfersForExpense(expense).map((transfer) => ({
    memberId: transfer.from,
    creditOwnerId: transfer.to,
    amount: transfer.amount,
  }));
  if (!previousExpense) return initialShares;

  const previousShares = getCreditOwnerShares(previousExpense);
  const nextShares = [];
  const currentShares = getExpenseShares(expense);
  const splitMembers = [...new Set(expense.splitWith || [])];

  splitMembers.forEach((memberId) => {
    const previousMemberShares = previousShares.filter((share) => share.memberId === memberId);
    if (!previousMemberShares.length) {
      nextShares.push(...initialShares.filter((share) => share.memberId === memberId));
      return;
    }

    const targetCents = cents(currentShares[memberId] || 0);
    const previousTotalCents = previousMemberShares.reduce((sum, share) => sum + cents(share.amount), 0);
    if (targetCents <= 0 || previousTotalCents <= 0) return;

    let remainingCents = targetCents;
    previousMemberShares.forEach((share, index) => {
      const allocatedCents = index === previousMemberShares.length - 1
        ? remainingCents
        : Math.floor((targetCents * cents(share.amount)) / previousTotalCents);
      remainingCents -= allocatedCents;
      if (allocatedCents > 0) {
        nextShares.push({
          memberId,
          creditOwnerId: share.creditOwnerId,
          amount: allocatedCents / 100,
        });
      }
    });
  });

  return nextShares;
}

export function getTransferSettledExpenseIds(settlement, expenses) {
  if (!settlement?.isSettlement || !settlement.balanceNeutral || settlement.sourceExpenseId != null) return [];
  const member = settlement.paidBy || settlement.payers?.[0]?.member;
  if (!member) return [];

  const recordedExpenseIds = [
    ...(Array.isArray(settlement.settledExpenseIds) ? settlement.settledExpenseIds : []),
    ...(settlement.creditOwnerChanges || []).map((change) => change.expenseId),
    ...(settlement.settlementStatusChanges || []).map((change) => change.expenseId),
    ...(settlement.balanceNeutralChanges || []).map((change) => change.expenseId),
  ];
  const hasRecordedChanges = Array.isArray(settlement.settledExpenseIds)
    || Array.isArray(settlement.creditOwnerChanges)
    || Array.isArray(settlement.settlementStatusChanges)
    || Array.isArray(settlement.balanceNeutralChanges);
  if (hasRecordedChanges) {
    return [...new Set(recordedExpenseIds)].filter((id) => expenses.some(
      (expense) => !expense.isSettlement && String(expense.id) === String(id),
    ));
  }

  const expensesTrackedByOtherSettlements = new Set(expenses
    .filter((entry) => (
      entry !== settlement
      && entry.isSettlement
      && entry.balanceNeutral
      && (entry.paidBy || entry.payers?.[0]?.member) === member
    ))
    .flatMap((entry) => [
      ...(Array.isArray(entry.settledExpenseIds) ? entry.settledExpenseIds : []),
      ...(entry.creditOwnerChanges || []).map((change) => change.expenseId),
      ...(entry.settlementStatusChanges || []).map((change) => change.expenseId),
      ...(entry.balanceNeutralChanges || []).map((change) => change.expenseId),
    ])
    .map(String));
  const legacyCandidates = expenses.filter((expense) => {
    if (expense.isSettlement || !(expense.splitWith || []).includes(member)) return false;
    if (expensesTrackedByOtherSettlements.has(String(expense.id))) return false;
    const payers = Array.isArray(expense.payers) && expense.payers.length
      ? expense.payers.map((payer) => payer.member)
      : [expense.paidBy];
    return !payers.includes(member) && getSettledMemberIds(expense, expenses).includes(member);
  });
  return legacyCandidates.length === 1 ? [legacyCandidates[0].id] : [];
}

export function undoTransferSettlement(expenses, settlement) {
  const member = settlement?.paidBy || settlement?.payers?.[0]?.member;
  if (!member) return expenses;
  const ownerChanges = Array.isArray(settlement.creditOwnerChanges)
    ? settlement.creditOwnerChanges
    : [];
  const statusChanges = Array.isArray(settlement.settlementStatusChanges)
    ? settlement.settlementStatusChanges
    : [];
  const balanceNeutralChanges = Array.isArray(settlement.balanceNeutralChanges)
    ? settlement.balanceNeutralChanges
    : [];
  const affectedExpenseIds = new Set(getTransferSettledExpenseIds(settlement, expenses).map(String));
  if (!affectedExpenseIds.size) return expenses;

  return expenses.map((expense) => {
    if (!affectedExpenseIds.has(String(expense.id))) return expense;
    if (expense.isSettlement) {
      const neutralChange = balanceNeutralChanges.find(
        (change) => String(change.expenseId) === String(expense.id),
      );
      if (!neutralChange) return expense;
      if (neutralChange.hadValue) {
        return { ...expense, balanceNeutral: neutralChange.previousValue };
      }
      const restored = { ...expense };
      delete restored.balanceNeutral;
      return restored;
    }

    let restored = expense;
    const membersToUnsettle = new Set(statusChanges
      .filter((change) => String(change.expenseId) === String(expense.id))
      .map((change) => change.memberId));
    if (Array.isArray(settlement.settledExpenseIds)
      && settlement.settledExpenseIds.some((id) => String(id) === String(expense.id))) {
      membersToUnsettle.add(member);
    } else if (!Array.isArray(settlement.settledExpenseIds)
      && (expense.splitWith || []).includes(member)
      && getSettledMemberIds(expense, expenses).includes(member)) {
      membersToUnsettle.add(member);
    }
    if (membersToUnsettle.size) {
      restored = {
        ...restored,
        settledMemberIds: getSettledMemberIds(expense, expenses)
          .filter((name) => !membersToUnsettle.has(name)),
      };
    }

    const changesForExpense = ownerChanges.filter(
      (change) => String(change.expenseId) === String(expense.id),
    );
    if (changesForExpense.length) {
      const creditOwnerShares = getCreditOwnerShares(restored).map((share) => {
        const change = changesForExpense.find((candidate) => (
          candidate.memberId === share.memberId
          && candidate.creditOwnerIdTo === share.creditOwnerId
          && Math.abs(Number(candidate.amount) - share.amount) < 0.005
        ));
        return change ? { ...share, creditOwnerId: change.creditOwnerIdFrom } : share;
      });
      restored = { ...restored, creditOwnerShares };
    }
    return restored;
  });
}

export function removeTransactionAtIndex(expenses, index) {
  if (!Number.isInteger(index) || index < 0 || index >= expenses.length) return null;

  const transaction = expenses[index];
  const removedIndexes = new Set([index]);
  const matchingIds = expenses.filter((expense) => String(expense.id) === String(transaction.id));
  if (transaction.isSettlement && matchingIds.length === 1) {
    expenses.forEach((expense, expenseIndex) => {
      if (String(expense.sourceTransferId) === String(transaction.id)) {
        removedIndexes.add(expenseIndex);
      }
    });
  }

  const removed = [...removedIndexes]
    .sort((first, second) => first - second)
    .map((expenseIndex) => expenses[expenseIndex]);
  const restoredExpenses = transaction.isSettlement
    ? undoTransferSettlement(expenses, transaction)
    : expenses;

  return {
    transaction,
    removed,
    expenses: restoredExpenses.filter((_, expenseIndex) => !removedIndexes.has(expenseIndex)),
  };
}

export function createSettlementOffsets(expenses, debtor, creditor, transferId, datetime) {
  let offsetIndex = 0;
  return expenses.flatMap((expense) => getCreditOwnerShares(expense)
    .filter((share) => (
      share.memberId === debtor
      && share.creditOwnerId !== debtor
      && share.creditOwnerId !== creditor
    ))
    .map((share) => {
      offsetIndex += 1;
      return {
        id: `${transferId}-offset-${offsetIndex}`,
        desc: `Settlement offset: ${creditor} → ${share.creditOwnerId}`,
        amount: share.amount,
        paidBy: creditor,
        payers: [{ member: creditor, amount: share.amount }],
        splitWith: [share.creditOwnerId],
        splitShares: { [share.creditOwnerId]: share.amount },
        datetime,
        isSettlement: true,
        internalSettlementOffset: true,
        sourceTransferId: transferId,
      };
    }));
}

export function getUnsettledPayerCredit(expenses, member) {
  let totalCents = 0;
  expenses.forEach((expense) => {
    if (expense.isSettlement) return;
    const settledMembers = new Set(getSettledMemberIds(expense, expenses));
    getCreditOwnerShares(expense).forEach((share) => {
      if (share.creditOwnerId === member
        && share.memberId !== member
        && !settledMembers.has(share.memberId)) {
        totalCents += Math.round(share.amount * 100);
      }
    });
  });
  return totalCents / 100;
}

export function reassignUnsettledPayerCredits(expenses, debtor, creditor) {
  let totalCents = 0;
  const creditOwnerChanges = [];
  const settlementStatusChanges = [];
  const changedExpenseIds = [];
  const updatedExpenses = expenses.map((expense) => {
    if (expense.isSettlement) return expense;
    const settledMembers = new Set(getSettledMemberIds(expense, expenses));
    const shares = getExpenseShares(expense);
    const creditOwnerShares = getCreditOwnerShares(expense);
    const memberRows = new Map();
    creditOwnerShares.forEach((share) => {
      if (!memberRows.has(share.memberId)) memberRows.set(share.memberId, []);
      memberRows.get(share.memberId).push(share);
    });

    let changed = false;
    const updatedCreditOwnerShares = creditOwnerShares.map((share) => {
      if (share.creditOwnerId !== debtor
        || share.memberId === debtor
        || settledMembers.has(share.memberId)) return share;
      changed = true;
      const amountCents = Math.round(share.amount * 100);
      totalCents += amountCents;
      creditOwnerChanges.push({
        expenseId: expense.id,
        memberId: share.memberId,
        creditOwnerIdFrom: debtor,
        creditOwnerIdTo: creditor,
        amount: amountCents / 100,
      });
      return { ...share, creditOwnerId: creditor };
    });
    if (!changed) {
      return Array.isArray(expense.creditOwnerShares)
        ? expense
        : { ...expense, creditOwnerShares };
    }

    const nextSettledMembers = new Set(settledMembers);
    const creditorShares = memberRows.get(creditor) || [];
    if (creditorShares.length
      && creditorShares.every((share) => share.creditOwnerId === debtor && !settledMembers.has(creditor))
      && creditorShares.reduce((sum, share) => sum + Math.round(share.amount * 100), 0)
        === Math.round(Number(shares[creditor] || 0) * 100)) {
      nextSettledMembers.add(creditor);
      settlementStatusChanges.push({ expenseId: expense.id, memberId: creditor });
    }
    changedExpenseIds.push(expense.id);
    return {
      ...expense,
      creditOwnerShares: updatedCreditOwnerShares,
      ...(nextSettledMembers.size !== settledMembers.size
        ? { settledMemberIds: [...nextSettledMembers] }
        : {}),
    };
  });

  return {
    expenses: updatedExpenses,
    amount: totalCents / 100,
    creditOwnerChanges,
    settlementStatusChanges,
    changedExpenseIds,
  };
}

export function createPayerCreditTransfer(debtor, creditor, amount, transferId, datetime) {
  if (amount <= 0) return null;

  return {
    id: `${transferId}-credit`,
    desc: `Settlement credit transfer: ${debtor} → ${creditor}`,
    amount,
    paidBy: debtor,
    payers: [{ member: debtor, amount }],
    splitWith: [creditor],
    splitShares: { [creditor]: amount },
    datetime,
    isSettlement: true,
    internalSettlementOffset: true,
    sourceTransferId: transferId,
  };
}

// Build expense-specific repayments in integer cents to avoid rounding errors.
// These entries follow the same semantics as the app's regular settlements.
export function transfersForExpense(expense) {
  if (!expense || expense.isSettlement) return [];
  const participants = [...new Set(expense.splitWith || [])];
  const totalCents = Math.round(Number(expense.amount) * 100);
  if (!participants.length || !Number.isSafeInteger(totalCents) || totalCents <= 0) return [];
  const balances = new Map();
  const allocated = expense.splitShares
    ? Object.fromEntries(Object.entries(getExpenseShares(expense)).map(([name, value]) => [name, cents(value)]))
    : allocateCents(totalCents, participants);
  if (Object.values(allocated).reduce((sum, n) => sum + n, 0) !== totalCents) return [];
  Object.entries(allocated).forEach(([name, share]) => balances.set(name, -share));
  const payers = Array.isArray(expense.payers) && expense.payers.length
    ? expense.payers : [{ member: expense.paidBy, amount: expense.amount }];
  let paidCents = 0;
  for (let i = 0; i < payers.length; i += 1) {
    const payer = payers[i];
    // Assign any final rounding remainder to the last payer.
    const cents = i === payers.length - 1
      ? totalCents - paidCents : Math.round(Number(payer.amount) * 100);
    if (!payer.member || !Number.isSafeInteger(cents) || cents < 0) return [];
    balances.set(payer.member, (balances.get(payer.member) || 0) + cents);
    paidCents += cents;
  }
  const debtors = [...balances].filter(([, cents]) => cents < 0).map(([name, cents]) => ({ name, cents: -cents }));
  const creditors = [...balances].filter(([, cents]) => cents > 0).map(([name, cents]) => ({ name, cents }));
  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const cents = Math.min(debtors[i].cents, creditors[j].cents);
    if (cents > 0) transfers.push({ from: debtors[i].name, to: creditors[j].name, amount: cents / 100 });
    debtors[i].cents -= cents;
    creditors[j].cents -= cents;
    if (!debtors[i].cents) i += 1;
    if (!creditors[j].cents) j += 1;
  }
  return transfers;
}

// Rebuild per-expense repayment checks from saved settlements, including older records without an index.
export function repaymentsForExpense(expense, entries = []) {
  const transfers = expenseRepaymentTransfers(expense);
  const recorded = entries.filter((entry) =>
    entry.isSettlement && !entry.balanceNeutral && String(entry.sourceExpenseId) === String(expense?.id)
  );
  const usedLegacy = new Set();
  return transfers.map((transfer, index) => {
    const exact = recorded.find((entry) => Number(entry.sourceTransferIndex) === index);
    let matched = exact;
    if (!matched) {
      const legacyIndex = recorded.findIndex((entry, entryIndex) =>
        entry.sourceTransferIndex == null && !usedLegacy.has(entryIndex) &&
        (entry.paidBy === transfer.from || entry.payers?.[0]?.member === transfer.from) &&
        entry.splitWith?.includes(transfer.to) &&
        Math.abs(Number(entry.amount) - transfer.amount) < 0.005
      );
      if (legacyIndex !== -1) {
        usedLegacy.add(legacyIndex);
        matched = recorded[legacyIndex];
      }
    }
    return { ...transfer, index, paid: Boolean(matched) };
  });
}

function addAllocationCents(allocations, from, to, amount) {
  const amountCents = Math.round(Number(amount) * 100);
  if (!from || !to || from === to || !Number.isSafeInteger(amountCents) || amountCents <= 0) return;
  const key = JSON.stringify([from, to]);
  allocations.set(key, (allocations.get(key) || 0) + amountCents);
}

function expenseAllocationCents(expense, entries) {
  const allocations = new Map();
  (expense.settlementCashEvents || []).forEach((event) => {
    addAllocationCents(allocations, event.from, event.to, event.amount);
  });

  entries.forEach((entry) => {
    if (!entry.isSettlement || !Array.isArray(entry.expenseAllocations)) return;
    entry.expenseAllocations
      .filter((allocation) => String(allocation.expenseId) === String(expense.id))
      .forEach((allocation) => {
        addAllocationCents(allocations, allocation.from, allocation.to, allocation.amount);
      });
  });

  const legacySettlements = entries.filter((entry) => (
    entry.isSettlement
    && !Array.isArray(entry.expenseAllocations)
    && !entry.balanceNeutral
    && String(entry.sourceExpenseId) === String(expense.id)
  ));
  repaymentsForExpense(expense, legacySettlements).forEach((repayment) => {
    if (repayment.paid) addAllocationCents(allocations, repayment.from, repayment.to, repayment.amount);
  });

  return allocations;
}

export function getExpenseSettlementProgress(expense, entries = []) {
  if (!expense || expense.isSettlement) {
    return {
      settledMemberIds: [],
      paymentSettledMemberIds: [],
      partialMemberIds: [],
      settledAmountsByMember: {},
      totalAmountsByMember: {},
      obligations: [],
    };
  }

  const participants = [...new Set(expense.splitWith || [])];
  const shares = getExpenseShares(expense);
  const previouslySettled = new Set(getSettledMemberIds(expense, entries));
  const remainingAllocations = expenseAllocationCents(expense, entries);
  const settledAmountsCents = Object.fromEntries(participants.map((member) => [member, 0]));
  const memberObligations = new Map(participants.map((member) => [member, []]));

  const obligations = expenseRepaymentTransfers(expense).map((transfer) => {
    const amountCents = Math.max(0, Math.round(Number(transfer.amount) * 100));
    const key = JSON.stringify([transfer.from, transfer.to]);
    const allocatedCents = previouslySettled.has(transfer.from)
      ? amountCents
      : Math.min(amountCents, remainingAllocations.get(key) || 0);
    if (!previouslySettled.has(transfer.from)) {
      remainingAllocations.set(key, Math.max(0, (remainingAllocations.get(key) || 0) - allocatedCents));
    }
    if (settledAmountsCents[transfer.from] !== undefined) {
      settledAmountsCents[transfer.from] += allocatedCents;
      memberObligations.get(transfer.from).push({
        from: transfer.from,
        to: transfer.to,
        amountCents,
        allocatedCents,
      });
    }
    return {
      ...transfer,
      amountCents,
      allocatedCents,
      remainingCents: amountCents - allocatedCents,
    };
  });

  const settledMemberIds = new Set(previouslySettled);
  const paymentSettledMemberIds = new Set();
  participants.forEach((member) => {
    const memberTransfers = memberObligations.get(member);
    if (previouslySettled.has(member)) {
      settledAmountsCents[member] = Math.max(0, Math.round(Number(shares[member]) * 100));
      return;
    }
    if (memberTransfers.length && memberTransfers.every((transfer) => (
      transfer.allocatedCents >= transfer.amountCents
    ))) {
      settledMemberIds.add(member);
      paymentSettledMemberIds.add(member);
    }
  });

  const settledAmountsByMember = {};
  const totalAmountsByMember = {};
  const partialMemberIds = [];
  participants.forEach((member) => {
    const totalCents = Math.max(0, Math.round(Number(shares[member]) * 100));
    const settledCents = settledMemberIds.has(member)
      ? totalCents
      : Math.min(totalCents, settledAmountsCents[member] || 0);
    settledAmountsByMember[member] = settledCents / 100;
    totalAmountsByMember[member] = totalCents / 100;
    if (settledCents > 0 && settledCents < totalCents) partialMemberIds.push(member);
  });

  return {
    settledMemberIds: [...settledMemberIds],
    paymentSettledMemberIds: [...paymentSettledMemberIds],
    partialMemberIds,
    settledAmountsByMember,
    totalAmountsByMember,
    obligations: obligations.map((obligation) => ({
      ...obligation,
      allocatedAmount: obligation.allocatedCents / 100,
      remainingAmount: obligation.remainingCents / 100,
    })),
  };
}

export function getSettlementProgressSummary(participants, progress = {}) {
  const memberNames = [...new Set(participants || [])];
  const settledMembers = new Set(progress.settledMemberIds || []);
  const partialMembers = new Set(progress.partialMemberIds || []);
  const settledCount = memberNames.filter((member) => settledMembers.has(member)).length;
  const partialCount = memberNames.filter((member) => (
    !settledMembers.has(member) && partialMembers.has(member)
  )).length;

  return {
    settledCount,
    totalCount: memberNames.length,
    partialCount,
    partialLabel: partialCount
      ? `${partialCount} partially settled share${partialCount === 1 ? '' : 's'}`
      : '',
  };
}

export function allocateSettlementToExpenses(expenses, from, to, amount) {
  let remainingCents = Math.round(Number(amount) * 100);
  if (!from || !to || from === to || !Number.isSafeInteger(remainingCents) || remainingCents <= 0) return [];

  const candidates = expenses
    .filter((expense) => !expense.isSettlement && (expense.splitWith || []).includes(from))
    .map((expense, index) => ({ expense, index, date: toIsoDate(expense.datetime) }))
    .sort((first, second) => (
      (first.date || '9999-12-31').localeCompare(second.date || '9999-12-31')
      || String(first.expense.id).localeCompare(String(second.expense.id))
      || first.index - second.index
    ));
  const allocations = [];

  candidates.forEach(({ expense }) => {
    if (remainingCents <= 0) return;
    const progress = getExpenseSettlementProgress(expense, expenses);
    progress.obligations.forEach((obligation) => {
      if (remainingCents <= 0 || obligation.from !== from || obligation.to !== to) return;
      const availableCents = Math.max(0, Math.round(obligation.remainingCents));
      const allocatedCents = Math.min(remainingCents, availableCents);
      if (allocatedCents <= 0) return;
      allocations.push({
        expenseId: expense.id,
        from,
        to,
        amount: allocatedCents / 100,
      });
      remainingCents -= allocatedCents;
    });
  });

  return allocations;
}
