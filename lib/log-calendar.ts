// Every copy of Time Register (local and production) names its Log calendar starting with this
const LOG_CALENDAR_BASE_NAME = "Time Register Log";

// What these calendars were called before the app was renamed from Time Ledger. Calendars
// made back then keep their old name in Google, so they still count as the app's own.
const OLD_LOG_CALENDAR_BASE_NAME = "Time Ledger Log";

// The name this copy of the app uses when it creates a Log calendar.
// Set LOG_CALENDAR_NAME in .env.development.local (e.g. "Time Register Log (dev)") so the
// local app's calendar never looks like production's in Google Calendar.
export const LOG_CALENDAR_NAME = process.env.LOG_CALENDAR_NAME || LOG_CALENDAR_BASE_NAME;

// True for any Log calendar some copy of the app made, under the new name or the old one,
// e.g. "Time Register Log (dev)" or "Time Ledger Log"
export function looksLikeLogCalendar(name: string) {
  return name.startsWith(LOG_CALENDAR_BASE_NAME) || name.startsWith(OLD_LOG_CALENDAR_BASE_NAME);
}
