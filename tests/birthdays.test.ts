import { test } from "node:test";
import assert from "node:assert/strict";
import type { Birthday, Contact } from "../shared/types.ts";
import { birthdayInYear, birthdaysInMonth, calendarTime, contactBirthdays, daysInMonth, shiftMonth, todayInBerlin, upcomingBirthdays } from "../src/birthdays.ts";

const contact = (id: string, accountId: string, birthdays: Birthday[], name = id): Contact => ({ accountId, person: { resourceName: `people/${id}`, names: [{ displayName: name }], birthdays } });
const date = (month: number, day: number, year?: number): Birthday => ({ date: { month, day, year } });

test("birthday inventory accepts dates without year and preserves separate account identities without mutating contacts", () => {
  const contacts = [contact("same", "a", [date(5, 6), date(5, 6)]), contact("same", "b", [date(5, 6, 1990)])];
  const before = structuredClone(contacts), birthdays = contactBirthdays(contacts);
  assert.equal(birthdays.length, 2); assert.notEqual(birthdays[0].key, birthdays[1].key);
  assert.equal(birthdays[0].year, undefined); assert.equal(birthdays[1].year, 1990); assert.deepEqual(contacts, before);
});
test("birthday inventory excludes impossible, text-only and partial dates; year zero is unknown and leap dates remain valid", () => {
  const values: Birthday[] = [{ text: "im Frühjahr" }, { date: { year: 1990, month: 5 } }, date(0, 3), date(13, 1), date(4, 31), date(2, 30), date(2, 29, 1900), date(3, 0), date(5, 1.5), date(4, 2, -2), date(2, 29), date(2, 29, 2000), date(12, 31, 0)];
  const entries = contactBirthdays([contact("test", "a", values)]);
  assert.deepEqual(entries.map((b) => [b.month, b.day, b.year]), [[2, 29, undefined], [12, 31, undefined]]);
  assert.equal(daysInMonth(2000, 2), 29); assert.equal(daysInMonth(2100, 2), 28);
});
test("upcoming birthdays include today, advance past dates through New Year and sort ties by name", () => {
  const birthdays = contactBirthdays([contact("jan", "a", [date(1, 1, 2000)]), contact("past", "a", [date(12, 2)]), contact("today-z", "b", [date(12, 3)], "Zoe"), contact("today-a", "a", [date(12, 3, 1980)], "Anna")]);
  const next = upcomingBirthdays(birthdays, { year: 2026, month: 12, day: 3 });
  assert.deepEqual(next.map((b) => b.contact.person.resourceName), ["people/today-a", "people/today-z", "people/jan", "people/past"]);
  assert.equal(next[0].daysAway, 0); assert.equal(next[0].age, 46); assert.equal(next[1].age, undefined);
  assert.equal(next[2].date.year, 2027); assert.equal(next[2].daysAway, 29); assert.equal(next[2].age, 27);
});
test("February 29 is shown on February 28 in ordinary years, marked and retains actual age", () => {
  const [birthday] = contactBirthdays([contact("leap", "a", [date(2, 29, 2000)])]);
  const today = { year: 2027, month: 2, day: 28 }, [current] = upcomingBirthdays([birthday], today);
  assert.deepEqual(current.date, today); assert.equal(current.leapAdjusted, true); assert.equal(current.age, 27); assert.equal(current.daysAway, 0);
  const [next] = upcomingBirthdays([birthday], { year: 2027, month: 3, day: 1 });
  assert.deepEqual(next.date, { year: 2028, month: 2, day: 29 }); assert.equal(next.leapAdjusted, false); assert.equal(next.age, 28);
});
test("month navigation and monthly ages use the selected calendar year, independent of next birthday", () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  const birthdays = contactBirthdays([contact("april", "a", [date(4, 17, 1990)]), contact("unknown", "b", [date(4, 1)])]);
  const month = birthdaysInMonth(birthdays, 2027, 4, { year: 2026, month: 12, day: 3 });
  assert.equal(month[0].age, undefined); assert.equal(month[1].age, 37);
  assert.equal(birthdayInYear(birthdays[0], 1989, { year: 2026, month: 12, day: 3 }).age, undefined);
  assert.equal(birthdaysInMonth(birthdays, 2026, 5, { year: 2026, month: 12, day: 3 }).length, 0);
});
test("Berlin today and calendar-day distances remain correct around midnight, leap day and daylight saving", () => {
  assert.deepEqual(todayInBerlin(new Date("2026-12-03T23:30:00Z")), { year: 2026, month: 12, day: 4 });
  assert.deepEqual(todayInBerlin(new Date("2026-07-01T22:30:00Z")), { year: 2026, month: 7, day: 2 });
  const a = { year: 2026, month: 3, day: 28 }, b = { year: 2026, month: 3, day: 30 };
  assert.equal((calendarTime(b) - calendarTime(a)) / 86400000, 2);
  assert.equal(new Date(calendarTime({ year: 7, month: 1, day: 1 })).getUTCFullYear(), 7);
});
