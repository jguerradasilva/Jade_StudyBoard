# 030. Video and audio on cards

- Status: accepted
- Date: 2026-12-19
- Brief reference: card schema, F12, F16, F17; D11 (sync); fixed rules of CLAUDE.md

## Context

The owner asked for cards that carry video and audio on "the front and the back": a small
player in the style of YouTube for a link, a video player for an mp4 file, an audio player for
an mp3 file, and export and import that take these files along, changing the file format away
from JSON if that is what it takes. The owner accepted every recommendation in advance.

Three things written before are touched, named here so the change is deliberate:

1. Cards stay multiple choice. A card has no front and back; it has a **question** and, after
   the answer, an **explanation**. Media attaches to those two sides. It is an attachment, not
   a new kind of card.
2. The card schema of the brief gains one optional field. Files and sync files written before
   it stay valid.
3. The app window makes no network request (ADR 007). A link plays outside it, in an isolated
   view, and only after the user asks.

## Decision

**Model.** A card has `media: { question, explanation }`, each side empty or one item:

- a **file**: `{ kind: "file", format, sha256, bytes, name }`, with `format` one of `mp4`,
  `webm` (video), `mp3`, `m4a`, `ogg`, `wav` (audio). At most 50 MB. The format is read from the
  first bytes of the file and must agree with its extension. The app does not convert: an mp4
  in a codec the system cannot play is kept and reported as not playable.
- a **link**: `{ kind: "link", url }`, HTTPS only: a YouTube address in any of its usual forms,
  or an address that ends in one of the six extensions above. Anything else is refused with a
  sentence that says what is accepted.

One item a side keeps the card readable and the editor simple. Drafts have no media: the model
writes text, and the user adds media to a saved card.

**Files.** The bytes of a file live outside the database, in a `media` directory of the app's
data, named by their SHA-256 (`<sha256>.<format>`). The same file attached twice is stored
once, a file can be checked after any copy, and two devices that attach the same file agree on
its name without talking. The card row holds the descriptor as JSON (`question_media`,
`explanation_media`). There is no table of files: the cards that are not deleted say which
files are in use, and a file no card names is removed when the app starts.

Core reaches the directory through a `MediaStore` port (has, read, write, remove, list); each
app implements it. SHA-256 comes from `@noble/hashes` (MIT), because core may not use Node's
`crypto` and Hermes has no Web Crypto.

**Where it shows.** The question's item is shown with the question, in review and in an exam
simulation. The explanation's item is shown with the explanation, so only after the answer. A
file that is not on this device (imported without it, or not synced yet) shows a line saying so
in place of the player.

**Players.**

- Files: the system's own player with its controls. On the desktop the app serves the file to
  its window at `jade://app/media/<name>`, with byte ranges so the video can be sought; the
  content security policy allows media from the app itself and from nowhere else.
- Links: a small player the user opens with a button. Nothing is requested from the site until
  then. On the desktop the player is a small window of its own with an in-memory session, no
  preload and no permission but full screen, the same isolation as the capture browser; it
  shows the one address it was given, and it closes when the card leaves the screen. The app
  window still makes no network request. A YouTube link plays through the embed page of
  `youtube-nocookie.com`; the request names the app in its `Referer`, as that player asks of
  apps that embed it. Next to Play there is always "Open in the browser", so a video the
  embedded player refuses (its owner can forbid embedding) is one click away.
- On Android both kinds play in a small web view that shows one page the app wrote: a video
  or audio element with the system's controls, or the frame of the YouTube player. No native
  player module is added. The view of a file may read the media directory and runs no script;
  the view of a link reads nothing of the phone, and runs scripts only for YouTube. The page
  goes nowhere else (a tap on a link inside the YouTube player is refused), third-party cookies
  are off, so the player does not get the sign-ins of the capture browser, and "Open in
  another app" hands the address to the system.

**Export and import (F17).** A collection whose cards have no media file is exported as the
JSON file of format 1, as before. One that has files is exported as a **zip package**:
`collection.json` (the same JSON, `schemaVersion` 2, cards with their `media`) and
`media/<sha256>.<format>`. Zip is the format every system opens without the app, and the JSON
inside stays readable. Media is stored in the zip without compression (it is compressed
already); the JSON is deflated. Links need no package: they are text in the card.

Import reads either file. A package is read entry by entry, never whole into memory; each media
entry is checked against its name (the hash) and its first bytes before it is stored. A media
file that is missing or does not match is left out and counted in the result; the cards are
imported and show the "not on this device" line. The rest of ADR 008 holds: an import makes a
new collection, and one problem in the JSON stores nothing.

The zip container is written and read by core itself (stored and deflated entries, no zip64),
with `fflate` (MIT) for deflate and inflate only. Writing a header needs the size and the
checksum of an entry, which core has, since it handles one file of at most 50 MB at a time;
that keeps the packages free of data descriptors, which some tools read badly. A package may
not pass 4 GB.

**Sync.** The descriptors travel in the sync file with the cards. `syncSchemaVersion` goes to 2:
an app from before this ADR would read a card, drop the field it does not know and could write
the card back without it, so it must stop instead (it already refuses a higher version). A
version-1 file is still read.

The media files themselves travel through the sync folder in a `media` subfolder, under the
names they have in the app. After the data is merged and the device's own sync file is written,
the device puts in the subfolder each file its cards name that the folder lacks, and takes from
it each file its cards name that it lacks. A file is taken only when its length, its first bytes
and its SHA-256 are what the card says: a file the cloud provider has only half uploaded does
not match, is left, and is taken on a later sync. The outcome of the sync says how many files
came, went and are still missing. A failure to copy media never fails the sync of the data.

Nothing is removed from the subfolder. A device cannot know that no other device still needs a
file, and removing too early would cost a download that then never comes. The user may empty
the subfolder at any time: each device puts back what its cards use.

**Build order.** Core and desktop; Android; media files in the sync folder.

## Consequences

- The app's data is no longer one database file. On the desktop a backup of the data directory
  still has everything. On Android the `media` directory goes with a transfer from one phone
  to another but stays out of the cloud backup (ADR 011): that backup holds 25 MB for the whole
  app and is not made at all when the app passes it, so media in it would cost the database
  its copy. After a restore from the cloud the cards show the "not on this device" line until
  the sync folder or an export package brings the files back.
- Old builds stop syncing with a device that has the new one, with the message that asks to
  update. With one user and two devices that is an update of both, once.
- Playing a link contacts the site of the link (for YouTube, Google). It happens on the user's
  click only, and the session of the player is not kept. The data safety notes of the release
  document say so.
- Not verified at the time of writing: YouTube playback inside the player view (the build
  machines cannot reach YouTube; its embed rules ask for a `Referer`, which the player sends),
  and everything on an Android device.
- Review on a phone with large videos uses storage the user may not expect. The 50 MB limit per
  file is the first guard; a setting to keep media off a device is left for later.
