# Prototype — Jade StudyBoard MVP 1

Same features on both platforms (decision D9, requirement F26); only the layout changes.
Source canvas, page "Jade StudyBoard — MVP 1" (private to the author):
https://claude.ai/artifact/D3bX8jacuMoN7GYD9b5FWX

## Android — "Focus" layout (`android/`)

Mobile-first: review is the home screen. Screen reference width 390 pt.

| File | Screen | What it shows | Requirements |
| --- | --- | --- | --- |
| `01-api-key-setup.png` | API key setup (first run) | Masked key, what happens to it, "Verify & continue" | F1 |
| `02-review-home.png` | Review (home) | Question, options with wrong/correct icons and labels, explanation with source, Again / Hard / Good / Easy, bottom nav with "+" and Collections | F13, F14, F15 |
| `03-new-import.png` | New import | Collection, active generation profile with Edit, source Web page / Paste text, first-capture notice for the site | F4, F5, F8, F23 |
| `04-in-app-browser.png` | In-app browser | Page with the user's own sign-in, flip cards, "Include a screenshot", Capture | F5, F6, F7 |
| `05-review-capture.png` | Review capture | Captured blocks to keep or cut, focus, card count, options per card | F9, F10 |
| `06-drafts.png` | Drafts | Multiple-choice drafts with the correct option marked, Keep / Edit / Discard, Regenerate, Save to collection | F11, F20 |
| `07-generation-profile.png` | Generation profile (scrolls) | Style, reference questions with warning, language, length, difficulty, explanation, default options | F3 |
| `08-collection.png` | Collection | Collection numbers, Review now, Add cards, link to the profile, search and card list, export/import JSON | F2, F15, F17 |
| `09-edit-card.png` | Edit card (scrolls) | Question, options with the correct one marked (max 5), explanation, source, tags, delete and save | F12, F16 |
| `10-settings-sync.png` | Settings & sync | Sync file, Sync now, devices, API key in Keystore, model, reminder, Android backup | F1, F21, F24, F25 |

## Desktop — "Workspace" layout (`desktop/`)

Built for creating: left sidebar (Review, Create, Drafts, Settings, collections, sync status),
work area in the centre, detail panel on the right. Design reference 1440 × 900; layouts are fluid.

| File | Screen | What it shows | Requirements |
| --- | --- | --- | --- |
| `d1-capture.png` | Create / Capture | Embedded browser with the user's sign-in in the centre; right panel with collection and profile, captured blocks, focus, counts, "Draft 10 cards", paste-text shortcut | F3–F10, F23 |
| `d2-drafts.png` | Drafts | Draft list with keep checkboxes; editor on the right with the correct option marked, explanation and source excerpt; J / K / Space / E shortcuts | F11, F12, F20 |
| `d3-review.png` | Review | Card in the centre with red/green feedback and labels, explanation with source, keyboard hints 1–4 and Space | F13, F14, F28 |
| `d4-settings-sync.png` | Settings & sync | Sync folder, Sync now, devices, API key in the system keychain, model, reminder, export/import | F1, F17, F21, F25 |
| `d5-collection-profile.png` | Collection & profile | Card table with search and filters, collection actions (Review, Add cards, export/import), editable generation profile on the right | F2, F3, F15, F17 |
| `d6-edit-card.png` | Edit card | Same table with the selected card open in the editor on the right | F12, F16 |

Text in square brackets (for example `[Lesson title]`) is a placeholder, not copy to ship.

## Visual language (both platforms)

- Font: Inter. Background `#F6F6F3`, surfaces `#FFFFFF`, borders `#E3E3DE`, text `#15171C`, muted text `#5B616E`.
- Since MVP 4 (ADR 025): primary actions jade `#00A86B` with deep ink text `#04261B`; jade as text `#007A4D`; selected item `#E3F5EE` with `#00704A` text. The frame (rail and side panel) is dark: `#141518` and `#1D1F23`. The logo is the heart in `docs/brand/`. The screens in this folder still show the blue of MVP 1.
- Inside a card, green is the correct answer only: a picked option is ink `#15171C` on `#ECEEF2`, and the "Easy" rating is blue `#1F5FD1`.
- Correct: a `#00A86B` border and check icon on `#EDF7F3`, with "Correct"; the text stays `#15171C`. Wrong `#B42318` on `#FDF1F0` with an X icon and "Your answer".
  Colour is never the only signal.
- Warning `#B45309` on `#FDF6E9`.
- Radius 8–16 px; touch targets at least 44 px on Android.

## Navigation

- Android: Review (home) → "+" New import → In-app browser → Review capture → Drafts → back to Review.
  Bottom nav "Collections" → Collection → Edit card / Generation profile. Gear icon on Review → Settings & sync.
- Desktop: sidebar Review / Create / Drafts / Settings; a collection in the sidebar opens Collection & profile;
  a row in the card table opens Edit card.

All MVP 1 screens are drawn: 10 Android, 6 desktop. Any extra screen (dialogs, empty states, errors)
follows the same visual language. If a screen here and `docs/brief.md` disagree, the brief wins.
