import { toIsoDate } from './formatDate.js';

function compareIdsNewestFirst(firstId, secondId) {
  const firstParts = String(firstId ?? '').match(/\d+|\D+/g) || [];
  const secondParts = String(secondId ?? '').match(/\d+|\D+/g) || [];
  const partCount = Math.min(firstParts.length, secondParts.length);

  for (let index = 0; index < partCount; index += 1) {
    const firstPart = firstParts[index];
    const secondPart = secondParts[index];
    const bothNumeric = /^\d+$/.test(firstPart) && /^\d+$/.test(secondPart);
    if (bothNumeric) {
      const difference = Number(secondPart) - Number(firstPart);
      if (difference) return difference;
    } else if (firstPart !== secondPart) {
      return firstPart < secondPart ? 1 : -1;
    }
  }

  return secondParts.length - firstParts.length;
}

export function sortTransactionsByDate(transactions) {
  return transactions
    .map((transaction, originalIndex) => ({
      transaction,
      originalIndex,
      date: toIsoDate(transaction.datetime || transaction.date),
    }))
    .sort((first, second) => {
      if (first.date !== second.date) {
        if (!first.date) return 1;
        if (!second.date) return -1;
        return second.date.localeCompare(first.date);
      }

      const idOrder = compareIdsNewestFirst(first.transaction.id, second.transaction.id);
      return idOrder || first.originalIndex - second.originalIndex;
    })
    .map(({ transaction }) => transaction);
}
