export function allowedInstallmentValues(raw = '1'): number[] {
  const values = raw
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isInteger(item) && item >= 1 && item <= 999);
  return [...new Set(values.length ? values : [1])].sort((a, b) => a - b);
}

export function cardDataError(cardNumber: string, expiration: string, now = new Date()): string | undefined {
  if (!/^\d{16}$/.test(cardNumber)) return 'Check the card number';
  let sum = 0;
  let shouldDouble = false;
  for (let index = cardNumber.length - 1; index >= 0; index -= 1) {
    let digit = Number(cardNumber[index]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  if (sum % 10 !== 0) return 'Check the card number';
  const match = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(expiration);
  if (!match) return 'Check the expiration date';
  const month = Number(match[1]);
  const year = Number(match[2]);
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
    return 'The card has expired';
  }
  return undefined;
}
