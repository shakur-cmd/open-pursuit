export function pastDue(date: string, now = new Date()) {
  return date < new Intl.DateTimeFormat("sv-SE").format(now);
}
