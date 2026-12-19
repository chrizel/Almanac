# Almanac

<p align="center">
  <!-- workday · accent: GColorBlue · time: 14:28 (868) · WED 12 · today 20260812 · clear 84° hi91 lo67 · sun 381–1234 · event today 900 "Design Review" @ "Office HQ, Room B2" · topleft: steps 4800 -->
  <img src="screenshots/almanac-workday.png" width="140" alt="Workday — next meeting with countdown, step count">&nbsp;&nbsp;&nbsp;&nbsp;
  <!-- night · accent: GColorVividViolet · time: 23:12 (1392) · FRI 14 · today 20260814 · clear (moon) 71° hi91 lo67 · sun 381–1234 · event tomorrow 540 "Standup" @ "Zoom" · topleft: battery 40 -->
  <img src="screenshots/almanac-night.png" width="140" alt="Night — moon, tomorrow's first event, battery">&nbsp;&nbsp;&nbsp;&nbsp;
  <!-- snow · accent: GColorRed · time: 7:10 (430) · MON 19 · today 20260119 · snow -2° hi3 lo-5 · sun 490–1010 · event today 540 "Team Sync" @ "Zoom" · topleft: battery 90 -->
  <img src="screenshots/almanac-snow.png" width="140" alt="Winter morning — snow, negative temperatures">&nbsp;&nbsp;&nbsp;&nbsp;
  <!-- rain · accent: GColorIslamicGreen · time: 11:40 (700) · TUE 14 · today 20260414 · rain 55° hi63 lo51 · sun 400–1180 · event today 750 "Lunch with Sam" @ "Riverside Cafe" · topleft: heart 72 -->
  <img src="screenshots/almanac-rain.png" width="140" alt="Rainy day — lunch event, heart rate">&nbsp;&nbsp;&nbsp;&nbsp;
  <!-- free · accent: GColorOrange · time: 10:21 (621) · SAT 15 · today 20260815 · clear 78° hi86 lo64 · sun 381–1234 · no event · topleft: none -->
  <img src="screenshots/almanac-free.png" width="140" alt="Free day — no event, open center">
</p>

A calm Pebble watchface built around the two things you actually look down for: **what's
coming up** and **what the sky is doing**. Three blocks stacked on a plain field, nothing else.

- **Date** — weekday and day number, top right.
- **Time** — big and unmissable.
- **Next event** — your calendar's next appointment (today, or tomorrow's first) with a live
  countdown, title, and location, marked by a colored accent bar. Empty space when you're free.
- **Weather** — a condition icon, the current temperature, and today's high and low.
- **Optional instrument** — step count, heart rate, or battery in the top-left corner. Off by
  default. Step counts of 10,000 and up are shortened ("12k").
- **Status icons** — a red Bluetooth rune appears top center when the phone connection is
  lost, and a moon while Quiet Time is active. Invisible otherwise.

## Setup

Configure in the Pebble app settings:

- **Accent color** — used for the event block.
- **Background and text color** — the whole face is themable; defaults to black type on white.
- **Temperature unit** — °F or °C.
- **Top left display** — nothing, steps, heart rate, or battery.
- **Weather above event** — swap the two lower blocks so the weather sits under the time and
  the next event moves to the bottom.
- **Language** — English, German, French, Spanish, Italian, Portuguese, Dutch, or Hungarian.
  Sets the weekday abbreviation and the countdown wording.
- **Phone calendar** — enabled calendar accounts in a companion that supports Pebble's calendar/event plugin source (including recent Rockpool on Sailfish OS); grant Calendar permission when requested. Select **Phone calendars** as the calendar source; no ICS URL is needed. Open watchface settings after calendar events have loaded to tick/untick the discovered calendar names. The list is remembered even when a calendar has no upcoming events. The source exposes names only for calendars with events in its upcoming window (normally seven days); identically named calendars cannot be distinguished. Enable the required calendars in Rockpool first. By default new calendars are included; switch off 'Include newly discovered calendars' to make future calendars opt-in. Shows a timed event today or tomorrow. All-day events are hidden by default; enable 'Show all-day events' to include them when there is no timed event on that day. Calendar data stays on the phone/watch.
- **Fixed location** — leave empty for GPS or enter a town, full UK postcode, or latitude,longitude. Town name lookup selects the first result; a postcode or coordinates avoid ambiguity.

- **iCal / ICS feed** — the default source, preserving existing iCal settings. Select iCal in Calendar source and paste an HTTPS or webcal subscription URL. Only that feed is used; the native calendar checkboxes are ignored while in this mode. The phone may request Internet permission for the feed's host. The original parser supports daily and weekly recurrence; other recurrence frequencies use only the initial start date, and TZID values assume phone-local time. Keep private URLs secret. The all-day toggle applies to both modes.

Weather uses Open-Meteo and refreshes every 30 minutes; UK postcode lookup uses postcodes.io. Failed weather requests retain the previous forecast.

## Test build

Use a current Pebble SDK supporting emery and permissions (manifest version 2). Run `npm ci`, then `pebble build`. Install the resulting PBW using your Pebble companion app. Run `node tests/ics.test.js`, `node tests/native-calendar.test.js` and `node tests/phone-integration.test.js` for calendar and weather checks. Native calendar source support depends on the installed companion build. No watch firmware modification is needed.

## Credits

Almanac began as a fork of [Percival](https://github.com/barefootford/Percival) by Andrew Ford,
and was redesigned around the time, next-event, and weather blocks. MIT licensed, like the
original.
