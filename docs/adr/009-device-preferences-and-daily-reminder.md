# 009. Device preferences and the daily reminder

- Status: proposed
- Date: 2026-12-19
- Brief reference: F1, F21 (also D4, ADR 003)

## Context

Settings (screen D4 on desktop, screen 10 on Android) holds the model that drafts cards and a
daily reminder when cards are waiting. The brief does not say whether these travel in the sync
file, nor how the reminder decides when to fire. Both apps need the same answer.

## Decision

- **Per device, never synced.** The model and the reminder are settings of the device
  (`device.draftModel`, `device.reminder`), like the API key. A phone and a computer can
  reasonably want different models (cost, speed) and different reminder times. The sync file
  carries only the scheduling parameters among settings, as before (ADR 003).
- **Model from a tested list.** Only the models in `DRAFT_MODELS` can be chosen; the first,
  Claude Sonnet 5.5, is the default. The main process reads the choice for every request; the
  renderer never names the model of a request.
- **The rule of the reminder is in core** (`takeDueReminder`): off by default; at most once a
  local day; at or after the chosen time; only when there are cards to study (due or new). Core
  records the day it was shown, so an app only has to ask on a timer and show what it gets.
- **Desktop:** the main process asks once a minute and shows a system notification; a click
  opens today's review. It works while the app is open, minimized included. There is no
  background service or start-at-login: a closed app shows no reminder.
- **Android:** to be decided with #31 (`expo-notifications` scheduled locally); it uses the same
  core rule for what the notification says.

## Consequences

- Choosing a model on one device does not change the other.
- On desktop, a user who closes the app gets no reminder. If that proves a problem, a tray icon
  or start-at-login is the next step, not a background service.
- Adding a model is a code change with tests, not a free-text setting.
