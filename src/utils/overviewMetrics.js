export function buildOverviewMetrics({
  members,
  expenses,
  balances,
  totalPaid,
  totalShare,
  settlements,
  currentUser,
}) {
  const totalExpenses = expenses
    .filter((expense) => !expense.isSettlement)
    .reduce((total, expense) => total + (Number(expense.amount) || 0), 0);

  const chartRows = members.map((name) => {
    const spent = Number(totalPaid[name]) || 0;
    const share = Number(totalShare[name]) || 0;
    const balance = Math.round((Number(balances[name]) || 0) * 100) / 100;
    const isCreditor = spent > share;
    const difference = Math.abs(spent - share);
    const outstandingInOriginalDirection = isCreditor
      ? Math.max(0, balance)
      : Math.max(0, -balance);
    const settled = Math.min(
      difference,
      Math.max(0, difference - outstandingInOriginalDirection),
    );

    return { name, spent, share, balance, settled, isCreditor };
  }).sort((first, second) => {
    if (first.name === currentUser) return -1;
    if (second.name === currentUser) return 1;
    return second.spent - first.spent || first.name.localeCompare(second.name);
  });

  const pendingTotal = settlements
    .filter((entry) => entry.from === currentUser)
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  const receivableTotal = settlements
    .filter((entry) => entry.to === currentUser)
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);

  return {
    totalExpenses,
    chartRows,
    currentUserShare: Number(totalShare[currentUser]) || 0,
    currentUserSpent: Number(totalPaid[currentUser]) || 0,
    pendingTotal,
    receivableTotal,
    relevantSettlements: settlements.filter(
      (entry) => entry.from === currentUser || entry.to === currentUser,
    ),
  };
}
