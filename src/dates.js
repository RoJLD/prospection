const DAY = 864e5;
const real = s => { const t = Date.parse(`${s}T00:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().startsWith(s); };

/** A real day written YYYY-MM-DD, or null. */
export const day = v => { const s = typeof v === 'string' ? v.slice(0, 10) : ''; return /^\d{4}-\d{2}-\d{2}$/.test(s) && real(s) ? s : null; };
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

const PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** The day, the hour and the weekday (0 is Sunday) in Paris. */
export function paris(t) {
  const p = Object.fromEntries(PARIS.formatToParts(t).map(x => [x.type, x.value])), date = `${p.year}-${p.month}-${p.day}`;
  return { date, hour: Number(p.hour), weekday: new Date(`${date}T12:00:00Z`).getUTCDay() };
}

/** The public holidays of mainland France. Alsace-Moselle and overseas have more. */
export function isHoliday(date) {
  const y = Number(date.slice(0, 4)), a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), n = Math.floor((h + l - 7 * m + 90) / 25);
  const easter = Date.UTC(y, n - 1, (h + l - 7 * m + 33 * n + 19) % 32);
  const moving = [1, 39, 50].map(x => new Date(easter + x * DAY).toISOString().slice(0, 10));
  return moving.includes(date) || ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].includes(date.slice(5));
}
