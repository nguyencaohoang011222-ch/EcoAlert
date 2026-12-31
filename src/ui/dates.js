// Days are local 'YYYY-MM-DD' strings. Never take them from toISOString(): that is the day in London.

export function toKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const today = () => toKey(new Date());

/** Noon, so a clock change never moves it to another day. */
export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(key, days) {
  const date = fromKey(key);
  date.setDate(date.getDate() + days);
  return toKey(date);
}

const format = (options) => {
  const formatter = new Intl.DateTimeFormat('en-GB', options);
  return (date) => formatter.format(date);
};
export const longDay = format({ weekday: 'long', day: 'numeric', month: 'long' });
export const monthName = format({ month: 'long', year: 'numeric' });
export const clock = format({ hour: '2-digit', minute: '2-digit' });

export function relativeDay(key) {
  if (key === today()) return 'Today';
  if (key === addDays(today(), -1)) return 'Yesterday';
  return longDay(fromKey(key));
}
