// Every copy of Time Register (local and production) names its Plan calendar starting with this
const PLAN_CALENDAR_BASE_NAME = "Time Register Plan";

// What these calendars were called before the app was renamed from Time Ledger. Calendars
// made back then keep their old name in Google, so they still count as the app's own.
const OLD_PLAN_CALENDAR_BASE_NAME = "Time Ledger Plan";

// The name this copy of the app uses when it creates a Plan calendar.
// Set PLAN_CALENDAR_NAME in .env.development.local (e.g. "Time Register Plan (dev)") so the
// local app's calendar never looks like production's in Google Calendar.
export const PLAN_CALENDAR_NAME = process.env.PLAN_CALENDAR_NAME || PLAN_CALENDAR_BASE_NAME;

// True for any calendar some copy of the app made, under the new name or the old one,
// e.g. "Time Register Plan (dev)" or "Time Ledger Plan"
export function looksLikePlanCalendar(name: string) {
  return name.startsWith(PLAN_CALENDAR_BASE_NAME) || name.startsWith(OLD_PLAN_CALENDAR_BASE_NAME);
}
