export function fuzzyMatchName(guestName = '', accountName = '') {
  const g = guestName.trim().toLowerCase();
  const a = accountName.trim().toLowerCase();
  if (g.length < 3 || a.length < 3) return false;
  if (g === a) return true;
  const gFirst = g.split(/\s+/)[0];
  const aFirst = a.split(/\s+/)[0];
  if (gFirst.length < 3 || aFirst.length < 3) return false;
  return gFirst === aFirst || gFirst.startsWith(aFirst) || aFirst.startsWith(gFirst);
}
