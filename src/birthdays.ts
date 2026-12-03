import { contactKey, displayName, type Contact } from "../shared/types";

export interface CalendarDate { year: number; month: number; day: number }
export interface ContactBirthday { key: string; contact: Contact; month: number; day: number; year?: number }
export interface BirthdayOccurrence extends ContactBirthday { date: CalendarDate; daysAway: number; age?: number; leapAdjusted: boolean }
const berlinDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
const germanNames = new Intl.Collator("de", { sensitivity: "base" });
export const isLeapYear = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
export function daysInMonth(year: number, month: number) {
  return month === 2 ? (isLeapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}
export function todayInBerlin(now = new Date()): CalendarDate {
  const parts = berlinDate.formatToParts(now);
  const value = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: value("year"), month: value("month"), day: value("day") };
}
export function calendarTime(date: CalendarDate) {
  const utc = new Date(0); utc.setUTCFullYear(date.year, date.month - 1, date.day); utc.setUTCHours(0, 0, 0, 0);
  return utc.getTime();
}
export function contactBirthdays(contacts: Contact[]): ContactBirthday[] {
  return contacts.flatMap((contact) => {
    const seen = new Set<string>();
    return (contact.person.birthdays || []).flatMap(({ date }) => {
      const month = date?.month, day = date?.day, year = date?.year || undefined;
      if (!Number.isInteger(month) || !Number.isInteger(day) || month! < 1 || month! > 12 || day! < 1 ||
          (year !== undefined && (!Number.isInteger(year) || year < 1 || year > 9999)) || day! > daysInMonth(year || 2000, month!)) return [];
      const key = `${contactKey(contact)}:${month}:${day}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ key, contact, month: month!, day: day!, year }];
    });
  });
}
export function birthdayInYear(birthday: ContactBirthday, year: number, today: CalendarDate): BirthdayOccurrence {
  const day = Math.min(birthday.day, daysInMonth(year, birthday.month));
  const date = { year, month: birthday.month, day };
  return { ...birthday, date, daysAway: Math.round((calendarTime(date) - calendarTime(today)) / 86_400_000),
    age: birthday.year !== undefined && year >= birthday.year ? year - birthday.year : undefined,
    leapAdjusted: day !== birthday.day };
}
function byDate(a: BirthdayOccurrence, b: BirthdayOccurrence) {
  return calendarTime(a.date) - calendarTime(b.date) || germanNames.compare(displayName(a.contact.person), displayName(b.contact.person)) || a.key.localeCompare(b.key);
}
export function upcomingBirthdays(birthdays: ContactBirthday[], today: CalendarDate): BirthdayOccurrence[] {
  return birthdays.map((b) => {
    const current = birthdayInYear(b, today.year, today);
    return current.daysAway >= 0 ? current : birthdayInYear(b, today.year + 1, today);
  }).sort(byDate);
}
export function birthdaysInMonth(birthdays: ContactBirthday[], year: number, month: number, today: CalendarDate) {
  return birthdays.filter((b) => b.month === month).map((b) => birthdayInYear(b, year, today)).sort(byDate);
}
export function shiftMonth(date: { year: number; month: number }, amount: number) {
  const index = date.year * 12 + date.month - 1 + amount;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 + 1 };
}
