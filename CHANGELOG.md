# Changelog

## 2.11.4 - 2027-01-02

No change to how the plugin works.

- README: the **Certified by Homebridge** badge, which shows the plugin's current status by itself, replaces the old Verified badge.

## 2.11.3 - 2027-01-02

No change to how the plugin works: two fixes for Homebridge's certification checks.

- **Settings screen:** the actuator list's required fields (name and "Show as") are now given as a `required` list on the actuator, as JSON Schema asks, instead of `"required": true` on each field. The form works as before.
- **Wording:** the README, the settings page and a code comment no longer call the code you activate the Comelit app with an "activation code", which Homebridge's check reads as a licence key. The setup steps are the same.

## 2.11.2 - 2026-12-21

Proofs and property tests of when the door may open, and one fix they found.

- **Fixed: doctor mode could open the door twice for one ring.** The intercom reports a ring several times (push, the call, alerting). A report arriving after the open had finished (a short or no doctor mode delay) started a second open inside the same call. Now a ring the door was already opened for isn't opened again; a try that didn't open (the call not ringing yet, or a failed open) is still tried again on the next report. As before, rings within 5 s of a ring's start count as that ring; a ring after the clock was set back always counts as a new one.
- **The rules for opening** (the lock's unlock window, ignoring repeated unlocks, when doctor mode and Next Visitor open, Next Visitor being used up, time limits across a restart) are now one file of plain functions (`src/doorRules.ts`), which the plugin calls. No other change in behaviour.
- **Proofs** (`proofs/`, see `proofs/README.md`): Lean proofs that the rules only let the door open with permission: the lock only within the unlock window (or at any time with 0); doctor mode and Next Visitor only for a switch on at the ring and still on at the open, with a ringing call, and not for a ring already opened for; Next Visitor used up by one visitor; a repeated unlock never ignored after a new ring; a switch never on past its time limit after a restart. Whether a call is ringing and whether two reports are the same ring are worked out by the plugin and tested, not proved. `npm test` checks the TypeScript gives the same answers as the proved models; a new Proofs workflow (this repository only) checks the proofs with Lean.
- **Property tests** (`test/door-properties.test.ts`, fast-check): the real platform runs thousands of random sequences of rings, switches, unlocks, live views, calls answered elsewhere and failures, and every open must have had permission; an armed ring must open once, and a cancel must keep the door shut.
- New dev dependency: fast-check (tests only; nothing changes in what is installed on the Pi).

## 2.11.1 - 2026-12-18

A clearer settings page, after a user-experience review of 2.11.0.

- **Settings page:** the Door section is split into **Unlocking** (unlock window, ignore repeated unlocks, buzzes, actuators), **Let visitors in automatically** (doctor mode, Next Visitor) and **Sensors**. Shorter descriptions for **Answer the ring**, **Sound in live view without a ring** and the recording settings.
- **Renamed:** **Reconnect live views after the call ends (seconds, 0 = off)**, **Ignore repeated unlocks for (seconds, 0 = off)**, **Recording: keep going after the door opens** and **Recording: include the reconnected live view** (shown as a pair), and under Advanced **Network: retry after** and **Network: longest retry wait** (so they aren't mistaken for the live view's reconnect). The config keys are unchanged.
- **Shown only when they can work:** reconnecting live views (and recording them) only with **Answer the ring** at `answer-on-view`, the only mode where live views share the ring's call; recording the reconnected view only with reconnecting on; keeping the recording after an open only when a door can open inside a ring (answer-on-open, answer-on-view, doctor mode or Next Visitor). A `reconnectSeconds` set in another mode is warned about in the log.
- **Reconnect values of 1 to 24 s become 25 s** (the entrance panel takes no new call for about 20 s, so less could never work); the log says so.
- **Ignore repeated unlocks:** a new ring since the open started (including one during it) starts fresh, so a second visitor is never ignored; the same ring reported again (push, the call, alerting) is still one ring. An ignored unlock is listed in Recent events as ↩️ *ignored* (it used to look like an open, and counted as the ring's open).
- **Recent events:** a live view after a ring says whether it came back once the intercom ended the call (`Live view, 75 s (call ended; back after 22 s)`) or not.

## 2.11.0 - 2026-12-18

Several devices watching one visitor (2026-12-18: four opens in 25 s for one visitor, and live views lost when the intercom ended the call).

- **Live views stay open after the intercom ends a ring's call** (setting **Reconnect live views after a ring**, `reconnectSeconds`, 45 s by default, `0` for the old behaviour; needs **Live view without a ring**). The intercom ends the call by itself about 13 s after the door opens, and refuses a new call for about 20 s; every device's live view used to end there. Now the views stay on the last picture and the plugin calls the entrance panel again (first after about 20 s, then every 5 s, up to the setting's seconds after the call ended), and every device still watching gets the live picture back by itself. A live view opened during the wait joins it instead of calling the busy panel. Closing the last waiting view stops the calls.
- **Record the reconnected live view** (setting `recordReconnect`, off by default): the ring's clip goes on with the reconnected view, also across an unlock or the switch to sound in it; the wait shows the last picture.
- A new ring while live views wait is answered at once; the reconnected view's picture never replaces the visitor's in the ring notification.
- **Ignore repeated unlocks** (setting **Ignore repeated unlocks for**, `duplicateUnlockSeconds`, 10 s by default, `0` to turn off): an unlock from HomeKit within that time after the door opened (from HomeKit, doctor mode or Next Visitor) only shows Unlocked again, with no second open; the log says `unlock ignored`. An entrance open the intercom didn't confirm doesn't start the window.
- The lock shows Locked again (target and state) 3 s after an open by doctor mode or Next Visitor, as after its own.

## 2.10.2 - 2026-12-18

- **Keep recording after the door opens** (setting `recordAfterOpen`, off by default, experimental; needs **Record rings**). When the door is opened from HomeKit during a ring with no live view open (the lock with **Answer the ring** at `answer-on-open` or `answer-on-view`, doctor mode, Next Visitor), the plugin used to hang up 1.5 s after the open, and the clip ended at the open: answering the ring ends the ring preview whose video the clip was using. With the setting on, the call stays up and the plugin starts the call's own video for the clip (nobody watches it), so the clip goes on until the intercom ends the call (about 13 s after an open), the clip ends (its video stopped), or 60 s, and shows who comes in. The video keeps the **Video quality** the ring used. Extra buzzes (**Buzzes per unlock**) go inside that call, as the panel refuses a separate open during it. The video pauses for a few seconds while it starts; the recording waits up to 15 s for it (instead of 5 s). If the video can't be started, the call is hung up as before. Not yet tried at a door: whether the panel sends video in a call after an open; with debug mode on, `call: recording after the open ended (…)` says how it went.
- Published as 2.10.2: the v2.10.0 and v2.10.1 releases were created before their version change was merged, so 2.10.0 and 2.10.1 were never published.

## 2.10.1 - 2026-12-18

Not published (see 2.10.2).

## 2.10.0 - 2026-12-18

Not published (see 2.10.2).

## 2.9.2 - 2026-12-08

- **Test connection** checks that ffmpeg has what the camera needs, not just that it runs: `libx264` (the still picture when there is no call, and recordings), the video encoder set, `libfdk_aac` for the Home app's sound and recordings with sound, and, with talk-back on, `libfdk_aac` to decode and `pcm_alaw`. A missing one fails the step and says what it's for, so an ffmpeg without them (Debian's or Ubuntu's own, say) shows up while setting up rather than as a silent or failed live view.
- The lockfile uses @homebridge/plugin-ui-utils 2.3.1 (the requirements in package.json are unchanged).
- Development only: newer homebridge, oxlint, oxlint-tsgolint, minimatch and setup-node; until a package has a stable version, npm's `latest` follows its newest pre-release (publish.yml, shared with the author's other plugins).

## 2.9.1 - 2026-11-29

No change to how the plugin works.

- npm's description of the plugin is worded like the author's other plugins.
- Development only: the tests are TypeScript and run against the sources; the local test Homebridge no longer keeps the Homebridge UI's login file; three leftovers of Homebridge's plugin template are gone.

## 2.9.0 - 2026-11-28

No change to how the intercom works: the same accessories, doorbell, door, camera, Recent events and settings page as 2.8.3.

- Published as an ES module, on the author's Homebridge plugin template (which is built on Homebridge's own), like the author's other plugins. The settings page now comes from `dist/homebridge-ui`; the package no longer includes the TypeScript sources, type declarations or source maps.
- Development only: the template's TypeScript and lint setup; the tests are ES modules; `npm run watch` runs a local Homebridge that restarts on every change.

## 2.8.3 - 2026-11-27

No change to how the plugin works.

- Requires Homebridge 2 (2.0.0 or later), as before; the betas of Homebridge 2.0.0 itself are no longer accepted.
- README: Requirements, Development and License sections in the same style as the other plugins.
- Development only: the same checks, lint setup, issue forms and package layout as the author's other plugins (`npm run verify` also checks the settings schema, the README's JSON examples and Homebridge's plugin rules; oxlint 1.95.0); after a stable release, npm's `beta` tag is removed when it points at an older version; CI no longer fails when npm's registry gives a broken answer for a development-only package.

## 2.8.2 - 2026-11-27

- **Actuators shown as a switch or light** can be filled in on the settings page again. The section showed its title and note, but no rows and no button to add one, so an actuator could only be added in JSON Config. It now has **Add an actuator**, and each row has the actuator's name and **Show as** (#59, thanks @diegutus; checked in Homebridge UI 5.30.1).
- The setting's note and the README say that changing an actuator between lock and switch or light makes it a new accessory in Home, so its name, room and place need setting again. This is on purpose, so HomeKit forgets the lock and its automations.
- README: an actuator shown as a switch is now tested on a real 6741W (opens on the first press without a ring; the switch goes back to Off).

## 2.8.1 - 2026-11-27

No change to how the plugin works.

- LICENSE holds the official Apache License 2.0 text. The file inherited from homebridge-comelit-intercom was a reworded copy that GitHub and other tools couldn't identify; the license is the same, Apache 2.0, and the original copyright line is kept in NOTICE.
- npm and Homebridge's plugin search: the description covers HomeKit Secure Video recording and unlocking from Home, Siri or Apple Watch, with keywords for them. The README has Verified by Homebridge, downloads and license badges.

## 2.8.0 - 2026-11-27

Several intercoms on the settings page, tiles that follow the names in the settings, No Response on the ring sensor too, an optional Offline sensor, and the intercom's firmware in Home. Rings, the camera, unlocking, Doctor Mode and Next Visitor work as in 2.7.3.

### What changes when you update

Nothing is renamed by the update itself, and no setting changes. You'll notice:

- **Firmware** in the settings of every accessory in Home and Eve now shows the intercom's firmware (such as 2.1.0).
- The doorbell sensor and the RTSP camera placeholders show **No Response** in Home once the intercom has been unreachable for more than 30 s (when Home next asks, such as when you open the app), like the lock.

### New

- **Offline sensor** (**Add an Offline contact sensor**, `offlineSensor`, off by default): a separate accessory (**Name** + `Offline`), Open while the intercom has been unreachable for 2 minutes and Closed once it is back; it never shows No Response itself. Turn on its notifications in the Home app.
- **Tiles follow the names in the settings.** Changing **Name** renames the doorbell sensor, the camera, the switches and their sensors and the Offline sensor after the restart; renaming a door on the intercom renames its lock. Tiles renamed in the Home app from 2.8.0 on keep their name; one renamed there before takes the new name at the first change. The camera's tile follows as far as the Home app allows. Recent events move with the Name.
- **Several intercoms on the settings page:** **Add an intercom**, a menu to choose which one the settings, the Setup assistant and Recent events show, and **Remove**. The page warns when two intercoms share a Name or a child bridge.

### Fixed since the betas

- The log's "ready" line uses the **Name** ("Intercom ready" for an intercom named Intercom; with the default Name it still reads "Comelit Intercom ready"), and the note under **Name** says what it now does.
- Development only: GitHub releases take their notes from this changelog, and publishing an older version no longer moves npm's `latest` tag back.

The betas below list each change in detail.

## 2.8.0-beta.3 - 2026-11-27

Fixes to the settings page for several intercoms (new in 2.8.0-beta.1):

- **Remove could remove the wrong intercom.** After clicking **Remove** once, choosing another intercom in the menu within 5 s and clicking again removed the newly chosen one. Choosing, adding or renaming an intercom now resets the button.
- A search, test or backup still running when you choose another intercom no longer shows its results under the new one, and its **Use this** buttons can't change the new one's settings. Recent events likewise show only the chosen intercom's.
- The menu lists the intercoms in name order, instead of moving the chosen one to the top each time.
- The warning about two intercoms with the same **Name** also catches names that differ only in capitals or punctuation ("Front Door" and "front-door"), which share Recent events too.
- **Tiles follow the names in the settings.** When you change **Name**, the doorbell sensor, the camera, the Doctor Mode and Next Visitor switches (and their sensors) and the Offline sensor take the new name after the restart; a lock or actuator takes its door's new name when you rename the door on the intercom. A tile you rename in the Home app from now on keeps your name; one renamed there before this version takes the new name at the first change (the plugin can't see that name). The first start of this version only notes the current names, so nothing is renamed by the update itself. The camera's tile follows as far as the Home app allows (it may keep its name: rename it in Home then). Until now the names were set once, when a tile was first added.
- Recent events move with the **Name**: after a change, the events kept under the old Name are taken over (for a change made after this version has started once).
- Development only: tests that run the settings page's own code for adding, choosing and removing intercoms.

## 2.8.0-beta.2 - 2026-11-27

- **No Response on the doorbell sensor and the camera placeholders too.** Like the lock, they show No Response in Home while the intercom has been unreachable for more than 30 s, so the Home app shows when rings can't arrive. It appears when Home next asks (opening the Home app, say): HomeKit can't be told about an outage unasked. Once the intercom is back, the state is sent again at once.
- **New: an Offline contact sensor** (**Add an Offline contact sensor**, `offlineSensor`, off by default). It is Open while the intercom has been unreachable for 2 minutes and Closed once it is back; turn on its notifications in the Home app to hear when the intercom goes away. It is a separate accessory (**Name** + `Offline`), and it never shows No Response itself.
- **The intercom's firmware on every accessory.** The Firmware row in Home and Eve now shows the intercom's firmware (such as 2.1.0), read from the intercom after it connects (tried on two connections at most). A version that isn't a plain number is left out (HomeKit only takes numbers there), and the Model row is unchanged.

## 2.8.0-beta.1 - 2026-11-26

- **Several intercoms on the settings page.** **Add an intercom**, next to the tabs, adds a block for another intercom; with more than one, a menu there chooses which one the settings, the Setup assistant and Recent events show, and **Remove** (click twice) removes the one shown. Until now the page showed only the first intercom, and a second one had to be edited in JSON Config.
- The page warns while two intercoms share a **Name** (Recent events are kept by name) or don't each have their own child bridge (their accessories would clash on one bridge), and says where to set one up: **Child Bridge Config** in the plugin's menu.
- Switching intercoms clears the previous one's search, test and backup results. Nothing changes until you click **Save**.

## 2.7.3 - 2026-11-26

No change to how the plugin works.

- Development only: the linter again runs ESLint's no-dupe-args and no-octal (through a small local oxlint plugin), so it checks everything the old ESLint setup did.

## 2.7.2 - 2026-11-26

No change to how the plugin works: the compiled code is the same as 2.7.1's (only the position of one comment, the source maps and the way index.d.ts writes the same type differ).

- Development only: built with TypeScript 7 (the native compiler) and linted with oxlint instead of TypeScript 6 and ESLint, with the same rules. CI retries npm's package signature check up to 3 times, because npm's registry sometimes answers it with an invalid response.

## 2.7.1 - 2026-11-26

No change to how the plugin works.

- Development only: CI runs the tests on Node 22, 24 and 26 in a single check.

## 2.7.0 - 2026-11-26

The plugin's settings get a page of their own: a **Setup assistant** that finds the intercom, reads the token from a backup and checks the setup step by step, and a **Recent events** tab that shows what rang, what opened the door and when. Also: actuators as a switch or light. Rings, the camera, unlocking, Doctor Mode and Next Visitor work as in 2.6.4.

### What changes when you update

Nothing in HomeKit, and nothing in your settings. You'll notice:

- **The plugin's settings** open with two tabs, **Settings** (the Setup assistant, then your usual settings) and **Recent events**.
- **A new file**, `comelit-doorbell-events.json`, in Homebridge's storage folder: the Recent events history (30 days; times, door names and what happened; no token, codes or IP addresses). A second intercom with another **Name** gets its own file.
- **One settings block on the settings page.** The plugin's settings are now marked as a single block, which Homebridge needs to show the usual settings below the assistant. Two intercoms still work, each in its own child bridge with its own **Name**, but the page shows and edits only the first block; edit a second one in **JSON Config**.
- **A new dependency**, `@homebridge/plugin-ui-utils` (Homebridge's library for plugin settings pages; no dependencies of its own).

### Added

- **Setup assistant** (it only reads from the intercom; it works on the settings as the form has them, saved or not):
  - **Find my intercom**: searches the network (Comelit devices answer an `INFO` search on UDP port 24199; sent 4 times, on every network and to the IP address already set) and lists model, firmware and ViP address; **Use this** fills in the IP address.
  - **Test connection**: settings, reaching the intercom, the token, model and firmware, doors and entrance panel, the token's user row (**Use user row N** fixes a wrong one; empty is fine), and ffmpeg when the camera is on. Each failed step says what to do.
  - **Token from a backup**: the backup the intercom's web page makes (Backup/Restore → Make Backup; `.tar.gz`, or `.tar`; its `users.cfg` is gzipped again inside). Lists the users with a token; **Use this** fills in the token and user row. Activation codes and email addresses are never shown; the file isn't kept.
  - **Copy diagnostics**: a report for issues without the token, passwords, codes, serial numbers, MAC addresses, URLs or ids.
- **Recent events**: rings, door opens and what opened them (HomeKit, Doctor Mode, Next Visitor), actuators shown as a switch or light being pressed (not counted as a door open), refused and failed unlocks, live views, Doctor Mode and Next Visitor on and off, the connection, and Homebridge starting the plugin. Each ring shows what followed it (viewed, opened N s later, or *not opened by Homebridge*). Today, Yesterday, Last 7 days, Last 30 days or All kept; **Copy**. Kept 30 days (**Recent events: keep (days)**, `eventHistoryDays`, 1–365), at most 2,000 events.
- **Actuators shown as a switch or light** (`actuators: [{ name, type }]`): an actuator such as a stair light can be a HomeKit switch or light that sends its command at any time, no ring needed, and shows Off again a moment later. Entrance doors and unlisted actuators stay locks; Doctor Mode and Next Visitor never use one; the relay is checked against the intercom's current configuration before sending. Only for things that aren't doors. Not yet tried on a real actuator.
- The settings page follows Homebridge's theme, light or dark, in any colour: Homebridge's own panels, buttons, menus and tabs.

### Fixed

- After a ring (or a call with sound), a live view that got no video warned about the entrance panel's address and DIP switches, which was wrong for a working setup: the panel is just still finishing the call. Within a minute of one, the log now says to try again in a few seconds; the setup warning stays for the other cases.

### Known limits

- **Find my intercom** needs Homebridge on the same network as the intercom (broadcasts don't cross VLANs); the IP address can always be entered by hand.
- **Recent events** only lists what Homebridge sees: opens from an indoor monitor, a neighbour's monitor or a key aren't there.
- The token's activation-code route (as the Comelit app does it) isn't supported: use **Token from a backup**.

## 2.7.0-beta.12 - 2026-11-25

### Changed

- **Settings / Recent events tabs** look like the tabs in Homebridge's own plugin window: no outline or underline, and the active tab is a filled, rounded block (light grey `#efefef` in light themes, `#2b2b2b` in dark themes, like the panel below it).

## 2.7.0-beta.11 - 2026-11-25

Same as 2.7.0-beta.10, which was never published: its release was created before its version change was merged, so its tag points at beta.9's code.

## 2.7.0-beta.10 - 2026-11-25 (not published)

### Changed

- **The settings page now matches Homebridge's theme.** Homebridge copies its stylesheets and theme into plugin pages; the page now uses them instead of its own overrides: cards and the test results as Homebridge's panels (dark grey in the dark theme, not see-through), **Use this** and **Use user row** in the theme's colour (they were Bootstrap blue), Refresh / Copy / Copy diagnostics like Homebridge's own **Close** button, and in the dark theme the tabs, the period menu (and its open list) and the diagnostics box in the colours of Homebridge's own plugin windows. It follows Homebridge's dark mode setting directly (no detection of its own).

## 2.7.0-beta.9 - 2026-11-25

### Changed

- **Recent events keeps 30 days** instead of the last 200 events: **Recent events: keep (days)** under Advanced (`eventHistoryDays`, 1–365), with a safety cap of 2,000 events. The tab says how long events are kept.
- The period menu (Today, Yesterday, Last 7 days, **Last 30 days**, All kept) follows Homebridge's light or dark theme. In the dark theme its open list was light text on white, so only "Today" could be seen.

### Fixed

- README: the setup step's JSON example was split from its sentence by the Recent events paragraph.

## 2.7.0-beta.8 - 2026-11-25

### Added

- **Token from a backup** in the Setup assistant: choose a backup from the intercom's web page (Backup/Restore → **Make Backup**, then download it; `.tar.gz`, or `.tar` if the browser unpacked it), and the assistant lists the users with a token (row, description, whether activated). **Use this** fills in the token and user row. It reads the archive's `etc/comelit/users.cfg`, which is gzipped a second time inside the archive (also accepts a plain `.tar`, or `users.cfg` on its own). Activation codes and email addresses in the backup are never shown or returned; the file is read on Homebridge and not kept. Files that aren't a backup get a plain explanation.

## 2.7.0-beta.7 - 2026-11-25

### Added

- **Recent events**, a new tab in the plugin's settings (next to **Settings**; the settings form hides while it's open, so the page stays short): the last rings, door opens and what opened them (HomeKit, Doctor Mode, Next Visitor, an actuator), refused and failed unlocks, live views (how long, or no video), Doctor Mode and Next Visitor turning on and off, the connection to the intercom, and Homebridge starting the plugin. Each ring says what followed it: viewed, opened and how long after, or *not opened by Homebridge*. Today, Yesterday, Last 7 days or All kept, in a box that scrolls; **Copy** copies the list.
- The plugin keeps the last 200 events in `comelit-doorbell-events.json` in Homebridge's storage folder (written at most every 2 s, and at shutdown), so they survive restarts and log trimming. No token or personal data: times, door names and what happened. Only what Homebridge sees: opens from an indoor monitor, a neighbour's monitor or a key aren't listed.

## 2.7.0-beta.6 - 2026-11-25

### Fixed

- **A misleading warning after a ring.** A live view opened within about a minute of a ring (or of a call with sound) can get no video, because the entrance panel is still finishing that call. The plugin warned about the panel's address and DIP switches, which is wrong for a working setup. It now notes that the intercom was still busy and to try again in a few seconds. The setup warning stays for a live view that gets no video with no recent call.

## 2.7.0-beta.5 - 2026-11-24

### Fixed

- **Test connection** reported "actuators: {"type":"switch"} is not valid", twice: the settings form adds an empty row to **Actuators shown as a switch or light**. Rows without a name are now ignored without a warning (in the test and in the log), the form no longer pre-fills a type, and each problem is listed once.

## 2.7.0-beta.4 - 2026-11-24

### Fixed

- **The normal settings were still missing** below the Setup assistant in 2.7.0-beta.3. Homebridge shows them under a plugin's own settings page only when the plugin has a single settings block, and this plugin's settings said it could have several (inherited from the plugin it was imported from). It now says single, which is also how it works: a second intercom block would clash with the first, since every accessory's id is fixed. Your settings don't change.

## 2.7.0-beta.3 - 2026-11-24

### Fixed

- **The normal settings were missing** below the Setup assistant: the page asked for them before Homebridge was ready. It asks again once the page is ready.
- **Find my intercom** often found nothing on the first tries: it sent one search message, which networks (Wi-Fi, mesh) easily drop. It now sends it 4 times over 1.5 s, on each of the machine's networks and directly to the IP address already in the settings, and waits 4 s.
- The assistant's text was hard to read in the dark theme.
- **Copy diagnostics** could include the intercom's MAC address inside a cloud setting (`viper-p2p` → `mqtt` → `base`). MAC addresses and token-like strings are now removed wherever they appear, not only in fields named after them.

## 2.7.0-beta.2 - 2026-11-23

### Added

- **Actuators shown as a switch or light** (`actuators`): an actuator such as the stair light can be a HomeKit light or switch instead of a lock. Turning it on sends the actuator's command at any time, with no ring needed, and it shows Off again a moment later. Doctor mode and Next Visitor never use one. Only for things that aren't doors: HomeKit asks for no confirmation. Actuators not listed stay locks, as before. A name that matches no actuator is reported in the log.

## 2.7.0-beta.1 - 2026-11-23

No new settings; the plugin itself works as in 2.6.4.

### Added

- **Setup assistant** at the top of the plugin's settings (the normal settings stay below it):
  - **Find my intercom**: searches the network (the `INFO` search Comelit devices answer on UDP port 24199) and lists what answers, with model, firmware and ViP address; **Use this** fills in the IP address.
  - **Test connection**: checks the settings as the form has them, saved or not: reaching the intercom, the token, the intercom's model and firmware, its doors, actuators, entrance panel and extra cameras, the user row the token belongs to (**Use user row N** fixes a wrong one) and, with the camera on, that ffmpeg runs. Each step says what to do when it fails.
  - **Copy diagnostics**: a report for issues, without the token, passwords, serial or MAC addresses.
  - Read-only: it only signs in and reads the intercom's information and configuration, like the Comelit app. The plugin keeps running meanwhile.
- New dependency: `@homebridge/plugin-ui-utils` (Homebridge's library for plugin settings pages).

## 2.6.4 - 2026-11-23

No new settings, and nothing changes in what the plugin does.

### Changed

- The donate link also offers GitHub Sponsors (first), next to Buy Me a Coffee: the Homebridge UI's heart button and npm list both.

## 2.6.3 - 2026-11-23

No new settings, and nothing changes in what the plugin does.

### Changed

- The plugin has a donate link (Buy Me a Coffee): the Homebridge UI shows it as a heart button on the plugin's card, and npm lists it on the package page.
- The README starts with the plugin's icon.

## 2.6.2 - 2026-11-23

No new settings, and nothing changes in what the plugin does.

### Changed

- The Homebridge UI shows the plugin as **Comelit Doorbell** (it had no display name, so the UI showed the package name). The package's author is now "Manuel Zamfir", as for the author's other plugins.
- Development only: the same security setup as the author's other plugins. SECURITY.md says how to report a vulnerability privately (through GitHub). A pull request that adds a dependency with a known vulnerability fails, CI checks that every installed package carries the npm registry's signature, and `.gitignore` keeps keys, tokens and `.env` files out of the repository.

## 2.6.1 - 2026-11-22

No new settings; nothing to change in your config.

### Fixed

- Opening the doorbell camera no longer makes Homebridge warn "This plugin slows down Homebridge … 'Selected RTP Stream Configuration' … was slow to respond". The plugin now answers the Home app at once and starts sending the picture when the intercom's video arrives (4–7 s on a 6741W), instead of answering only then. The live view itself is unchanged, including the still picture after **Live view: wait for the intercom's video at most**.
- With talk-back on, a live view where nobody uses the Home app's microphone no longer logs "Doorbell camera talk-back: … Error during demuxing: Operation timed out" as a warning; it is a debug line now. Any other output from the talk-back ffmpeg is still a warning.

### Changed

- Development only: the same release and CI workflows as the author's other plugins. Publishing a GitHub release publishes it to npm (with trusted publishing; the package and its checksum are added to the release); each repository's checks are its `verify`, `test:matrix` and `release:check` scripts.

## 2.6.0 - 2026-11-22

No new settings; with your current config, 2.6.0 behaves like 2.5.0. Check your Node.js version before updating (below).

### Changed

- **Requires Node.js 22.19 or later, 24 or 26** (dropped 20, which no longer gets security updates; on Node 22, 22.19 is the minimum across the author's plugins). Check with `node -v` or on the Homebridge UI's status page before updating.
- Development only: the same ESLint setup as the author's other plugins, checking for likely bugs (unhandled promises and similar) instead of formatting; it runs in CI and before publishing. TypeScript 6.0 (from 7.0) until typescript-eslint supports 7. CI now also runs the recording test with a real ffmpeg, and new tests cover the login, reading the intercom's configuration, the keepalive / push registration, and the whole connection against a fake intercom over TCP (start-up, a wrong token, a refused configuration, drops, reconnects with their growing wait, the intercom closing the ring channel, and shutting down while connecting). Lint now refuses `any` in the plugin's code; the config's fields are read as `unknown` and checked, as they already were.

### Fixed

- A failure in a few background tasks is now logged instead of left as an unhandled promise rejection (which Node can treat as a crash): ending the media when the intercom hangs up, the registration refresh, and HomeKit's stream setup and stream requests.
- The debug log now says when an acknowledgement or a video request to the intercom couldn't be sent. Both were dropped silently; a missed acknowledgement makes the intercom send the same data again and again, and a missed video request leaves the live view black until the no-video check gives up.

## 2.5.0 - 2026-11-22

### Added

- **Doctor mode: turn off after** (`doctorModeMinutes`, with `doctorMode: switch`): the Doctor Mode switch turns itself off after this long, like Next Visitor. **2 hours by default**; `0` keeps the old behavior (on until you turn it off). The time limit survives a restart. A switch that was already on when you update gets its 2 hours from the restart.
- **Contact sensors for notifications** (`doctorModeSensor`, `nextVisitorSensor`, off by default): the Doctor Mode or Next Visitor accessory gets a contact sensor that is Open while the switch is on and Closed while it's off. The Home app can notify about a sensor but not a switch, so turning on its notifications tells you when the mode turns on and off (by hand, by automation, by its time limit, or, for Next Visitor, once the visitor is let in). No dummy accessories needed. Turning the setting off removes the sensor.

### Changed

- **The Doctor Mode switch now turns itself off after 2 hours.** If you leave it on for longer (for example all day by an automation), set **Doctor mode: turn off after** to `0` or to more minutes. `doctorMode: always` is unchanged.

## 2.4.0 - 2026-11-21

Everything new is off by default: with the default settings, 2.4.0 behaves like 2.3.3. The 2.4.0-beta sections below have the details and the door-test notes.

### Added

- **Live view without a ring** (`liveViewWithoutRing`, off by default). Opening the doorbell camera's live view when nobody is ringing calls the entrance panel, as the Comelit app's camera button does, and shows its video. Closing the view hangs up. Thanks to Sam0711er (#63).
  - **Needs** the doorbell camera, **Listen for rings**, the monitor in Kit mode (S3 DIP switch 1 ON) and the entrance panel at address 0 (on an EX-DSME, DIP 1–3 OFF). If the Comelit app's Entrance button can't show the entrance without a ring, this can't either.
  - The panel ends a silent view by itself after about 30–40 s: the picture freezes, close the view and open it again.
  - These calls are never recorded, and doctor mode and Next Visitor never act on them.
- **Sound in live view without a ring** (`liveViewSound`: `off`, `talk` or `always`; default `off`). `always`: sound both ways from the start, the call answered as a ring is. `talk`: the view starts silent, and turning on the Home app's microphone calls the panel again with sound (the picture pauses about 5 s). Either way, once on, the panel's microphone stays open until the view closes: turning the Home app's microphone off doesn't close it.
- **Unlocking during a live view without a ring.** The panel takes no door release while it's in a call with the plugin, so the lock hangs up the view's call for a moment, opens the door, and calls the panel again: the picture comes back after a few seconds. Confirmed on an EX-7000HW kit and on a 6741W (entrance lock and actuator). With **Buzzes per unlock**, all buzzes happen in one pause. Only the lock does this, never doctor mode or Next Visitor.
- **A live view counts like a ring for Unlock allowed for** (`ringWindowSeconds`): unlocking is allowed while a live view without a ring shows the entrance's live picture, and for the window after it. Automations and Siri still need a ring, unless such a view is open. `0` still means at any time.
- **Buzzes per unlock** (`openRepeat`, default 1) and **Time from one buzz to the next** (`openRepeatSeconds`, default 6, at most 15): for an entrance behind two doors, each unlock sends the door release several times. Thanks to Sam0711er (#64).

### Fixed

- **An actuator (second door or gate output) didn't open during an answered ring**: the plugin sent it the entrance's command inside the call. Actuators now always get their own command (#59; confirmed on a 6741W: during an answered ring, while it rings, during a live view and with no call). An actuator's open is logged as info, since actuators never confirm.
- **A ring during a live view without a ring could, very rarely (about once in 65,536), be missed**; it now ends the view and comes through as usual.
- "Someone is ringing" during a live view is logged once per ring. The busy refusal's message no longer says a call is ringing.

### Known limits (seen on an EX-7000HW kit and 6741Ws)

- The panel ends a silent live view without a ring after about 30–40 s. A view with sound isn't cut short.
- After a view with sound, the panel needs about 20 s before it takes the next call: a view opened sooner may get no picture and ends after about 7 s.
- After unlocking during a view with sound, the picture and sound come back, then the panel ends the view a few seconds later, as it does for an answered ring.
- Turning the Home app's microphone off doesn't close the panel's sound: close the view.
- A ring during a live view without a ring ends the view (the panel rings the flat as usual): open the view again to answer.

### Changed

- Shorter labels in the settings screen's dropdowns (they were cut off on phones); the descriptions under them say the rest. No setting was renamed and no value changed.

## 2.4.0-beta.6 - 2026-11-20

Pre-release. Only installations with **Live view without a ring** on and **Unlock allowed for** above 0 see a difference.

### Changed

- **A live view without a ring now counts like a ring for unlocking.** With **Unlock allowed for** at its default (90 s), the HomeKit lock was refused during a live view without a ring, though you're looking at the entrance: unlocking needed a ring, or the setting at 0 (at any time). Now unlocking is also allowed while a live view without a ring shows the entrance's live video, and for the same number of seconds after it closes. Automations and Siri can't open a live view, so outside a ring they stay refused; the still picture shown outside a call (live view without a ring off) doesn't count. It counts only once a viewer gets the live picture (a keyframe arrived), stops counting 10 s after the picture freezes, and the window after it counts from the last picture. While such a view is open on any device, Siri and automations can unlock too. With the setting at 0 nothing changes. The refusal message now reads `no ring or live view in the last 90 s`.

### Fixed

- **A ring during a live view without a ring could be missed**, very rarely. The plugin's call to the panel gets a random connection id, and the intercom picks a ring's id itself: about once in 65,536 rings during a live view they matched, and the ring was taken as part of the plugin's own call (no doorbell notification, no recording). Now such a ring ends the live view and comes through as usual. Found by a test that failed once on CI.
- A ring while the live view was calling the panel again (for sound, or after the lock's pause) no longer gets the panel called during the ring: the view ends, open it again to answer the ring.

## 2.4.0-beta.5 - 2026-11-20

Pre-release. Only installations with an actuator (a second door or gate output) see a difference.

### Fixed

- **An actuator didn't open during an answered ring** (#59, seen on a 6741W). During a ring, the plugin opened every door inside the call with the entrance's command: the panel accepted it and the Home app showed it opened, but an actuator needs its own command, so nothing moved. An actuator now always gets its own command, during a ring too. The entrance lock still opens inside the ring, as before. An actuator's open doesn't answer the ring (with **Answer the ring** set to `answer-on-open`, the phones keep ringing); it doesn't need to. Not yet confirmed at a door: the actuator's own command during a ring.
- An actuator's open no longer logs the warning `open sent, but the intercom did not confirm it`: actuators never send a confirmation, so the door opening without one is normal. It's now an info line, `open sent (an actuator gives no confirmation)`.

### Notes

- A live view without a ring is ended by the panel itself after about 30–40 s (about 31 s on an EX-7000HW kit, 37 s on a 6741W): the picture freezes, close the view and open it again.

## 2.4.0-beta.4 - 2026-11-20

Pre-release. With the default settings the plugin behaves like 2.4.0-beta.3.

### Fixed

- **Unlocking from HomeKit during a live view without a ring** was refused by the intercom (`cause 8, busy`): the panel is in a call with the plugin and takes no separate open, and it ignores one sent inside the plugin's silent call (both seen on an EX-7000HW kit, 2026-11-20). The lock now hangs up the live view's call for a moment, opens the door the normal way (once more a second later if the intercom is still busy), and calls the panel again: the view goes on after a short pause in the picture. With **Buzzes per unlock**, all the buzzes happen in one pause. If someone rings during the pause, the view ends instead of calling the panel (open it again to answer the ring); turning the microphone on during the pause switches to sound after it. Only the lock does this, never doctor mode or Next Visitor (nor their extra buzzes), and **Unlock allowed for** still applies (with the default 90 s, a live view without a ring is not a ring: set it to 0 to open from a live view at any time).
- The busy refusal's log message no longer says a call is ringing: `busy: the intercom is in a call, e.g. a ring nobody answered`.
- While someone rings during a live view without a ring, "someone is ringing" is logged once per ring.
- Internal: a switch of the live view's call no longer adds an event listener each time.

### Notes from door tests (EX-7000HW kit, 2026-11-20)

- If the panel's video gets stuck (it accepts the call but sends little or no video), opening the entrance once in the Comelit app, or power-cycling the panel, brings it back. Seen after the experiment below; the call to the panel itself is unchanged since 2.4.0-beta.1.
- The panel ends a **silent** live view without a ring after about 31 s (a normal hang-up): the Home app's picture then freezes, close the view. A view **with sound** isn't cut short (95 s, closed by the viewer).
- **Turning the microphone off doesn't turn the sound off.** The panel ignores a request to close the sound in the middle of a call (and the video stalled for a while after it), and the Comelit app's own sound-off button ends its call. So with **When you talk**, once the microphone has turned the sound on, it stays on until you close the view: closing the view is how to turn it off.

## 2.4.0-beta.3 - 2026-11-19

Pre-release. The setting stays off by default: with the default settings the plugin behaves like 2.4.0-beta.2.

### Changed

- **Sound in live view without a ring** (`liveViewSound`) is now a choice of three: `off` (video only, the default), **`talk`** (new) and `always` (2.4.0-beta.2's behavior). 2.4.0-beta.2's `true` and `false` still mean `always` and `off`.
  - **When you talk** (`talk`): the view starts as a silent call. The first sound from the Home app's microphone hangs up that call and places a new one with sound, answered as a ring is, on the same media channels and the same live view: the picture pauses for about 5 s (about 2 s to set up the new call, then about 3 s to the panel's first keyframe). If the new call's video comes without a keyframe, the plugin asks for video again after 1.5 s, as at the start of a view. Talk-back waits for the new call; the silence watchdog and the periodic video request pause meanwhile. The new call is tried three times, 0.5 s apart; if the panel refuses them all, the live view ends and the log says why. Closing the view during the switch places no new call (or hangs up the one being set up), and a second viewer during the switch joins the same view if the switch is done within **Live view wait** (otherwise they get the picture). If someone is ringing when you turn on the microphone, the view stays silent and the panel isn't called again (close the view and open it again to answer the ring). The intercom counts as busy during the switch, so the connection isn't renewed in the middle of it.
  - Needs **Talk-back** (a warning says so otherwise): without it the Home app has no microphone.
  - Tried on an EX-7000HW (2026-11-19): the panel took the new call at the first try; the entrance heard in the Home app (936 sound packets, none lost) and talk-back heard at the panel; the picture paused about 5 s.

## 2.4.0-beta.2 - 2026-11-19

Pre-release. The new setting is off by default: with the default settings the plugin behaves like 2.4.0-beta.1.

### Added

- **Sound in live view without a ring** (`liveViewSound`, off by default; needs **Live view without a ring**). The call to the panel is answered exactly as a ring is (audio request, the panel's media request, VOICESTATUS 1, the audio request again, the video request), so the Home app hears the entrance and, with **Talk-back**, the door hears you while the Home app's microphone is on. Closing the view sends VOICESTATUS 0. Without it, these views stay video only, as in 2.4.0-beta.1.
  - The panel only opens the sound while the call is set up: VOICESTATUS sent later in the call (with the panel's address or ours) was ignored, the panel's sound didn't come over UDP either, and the renewal form of VOICESTATUS (DATA_FIN) closed the call (tried on an EX-7000HW, 2026-11-19). So the setting opens the panel's microphone for the whole view; the Home app starts muted.
  - Tried on that EX-7000HW: the entrance heard in the Home app (1,756 sound packets in a 40 s view, none lost), talk-back heard at the panel, video unchanged.
  - If the panel hangs up while the sound is being set up, the view ends with the cause (`the intercom ended our call (cause …)`) and nothing more is sent on that call, as without sound; our own call waits up to 5 s for the panel's media request, as without sound (release review).

### Changed

- **Live view without a ring: the entrance panel's address.** Self activation always asks for the main entrance panel, address 0. On the installation where the panel sent no video, the cause was its address (2, from the panel's DIP switches); with address 0 it works. The README, the setting's description and the one-time no-video warning now name it as the first thing to check, and the tested-hardware table marks it as working there.

## 2.4.0-beta.1 - 2026-11-18

Pre-release. Both new features are off by default: with the default settings the plugin behaves like 2.3.3.

### Added

- **Live view without a ring (experimental, off by default).** With **Live view without a ring** (`liveViewWithoutRing`) on, opening the doorbell camera's live view when nobody is ringing calls the entrance panel, as the Comelit app's camera button does, and shows its video. Closing the view hangs up. Needs the doorbell camera and **Listen for rings**.
  - The call follows the Comelit app's outgoing call as recorded by PCAP-verified Home Assistant integrations (antoiba86/hass-comelit-intercom-local, used by Jordi-14/ha-component-comelit-intercom, verified on a 6741W), in this plugin's CTP terms: an INVITE of our own (our address, the entrance panel's from the intercom's address book, a session block, "II"), the app's capabilities, then the same audio and video requests as an answered ring, and an empty DATA frame once the panel has sent its media request. No VOICESTATUS: like the app before you tap to talk, it's video only.
  - Needs the monitor in Kit mode (S3 DIP switch 1 ON): per the 6741W manual, self activation only works in Kit mode.
  - Our own calls are never recorded (HomeKit Secure Video records rings only), and their frames never count as a ring or a door event. A ring that comes in during the view is followed and answered as before.
  - The door is never opened inside our own call: doctor mode, the Next Visitor switch and the lock only open inside a ring (`ringingCall()`); with only our call up, the lock opens the normal way and doctor mode / Next Visitor don't open (review).
  - Some panels take the call but send no video (seen with an EX-7000HW monitor, where self activation fails from the official app too); the README says so (review).
  - When our own call ends without any video (not counting closing the view), the plugin warns once per run (`Live view without a ring: the entrance panel took the call but sent no video …`) and points to the Comelit app's Entrance button as the check. The settings screen says the same, with the Kit mode requirement (release review).
  - With debug on, the call's frames are in the log as for a ring (`call: calling the entrance panel …`, `call: tx outgoing call (invite): …`).
  - Tried on a 6741W (2026-11-16, Homebridge on macOS, ffmpeg 8.0): the panel answered the INVITE with an acknowledgement, its capabilities (`000350033b000000`) and a 2-byte SETUP_ACK (`000c`), opened its own RTPC channel and sent its media request; the first picture reached the Home app 2.6 s after the view opened, and 37 s of video (about 16 frames per second, 320x240) came until the view was closed and the plugin hung up (the panel closed its side with a FIN).
  - The keyframe debug log times our own call from its start (`call: own call keyframe 1 2.75 s after the call started …`).
- **Buzzes per unlock** (`openRepeat`, default 1) and **Time from one buzz to the next** (`openRepeatSeconds`, default 6). For an entrance behind two doors, each unlock sends the door release several times, so the second door opens too while you walk to it. Applies to every unlock from HomeKit and to doctor mode and Next Visitor. The startup `Settings:` line says `…, 3 buzzes per unlock 6 s apart`, and each extra buzz is logged (`Door 'Entrance lock': buzz 2 of 3`).
  - Doctor mode and Next Visitor space their buzzes start to start too, like HomeKit unlocks (release review).
  - The time from one buzz to the next is at most 15 s (was 30 s, which let 5 buzzes run for 2 minutes after one unlock); a larger value is logged as not valid and 6 s is used (release review).

## 2.3.3 - 2026-11-13

### Fixed

- **The first ring after a quiet spell no longer shows an old picture.** The 6741W starts every call with two keyframes 0.8–1.2 s apart; after hours without a call (overnight, or most of a day), the first is an old picture it kept, from the previous evening say. That old picture became the ring's notification picture, the camera tile and the 4 s still at the start of the HomeKit recording. The plugin now skips a keyframe that another follows within 2 s and uses the second. Checked at the door with 2.3.3-beta.2: after 15.7 h of quiet the skipped picture was the night before and the one used showed the visitor in daylight; after shorter breaks both pictures were fresh, and the skip only cost about 1 s.
  - The picture and the clip start about 1 s later (about 4 s after the ring). Picture requests wait up to 7 s after a ring (was 4.5 s). Without recording, the ring preview stays 2.3 s after its first picture (was 0.5 s).
  - With no second keyframe in time the first is used, as before; after an empty (black) keyframe the first real one is taken at once. A ring answered or opened before the fresh keyframe (up to 5.6 s after the ring) can still only get the old one: **open after** of 8 s or more is recommended for doctor mode and Next Visitor.
  - With debug on: `Doorbell camera: skipped the intercom's first keyframe (… bytes, its old picture): a fresh one followed 1.0 s later …`, and `recording N: … the intercom's second keyframe: its first … was its old picture`. With `mediaCaptureDir`, the skipped picture is saved as `ring-…-skipped.jpg` next to `ring-….jpg`.
- Debug log of the keyframes at the start of each call (`call: ring preview keyframe 1 3.31 s after the ring, … bytes, fingerprint …`, and for the live view), kept from the betas.

The pre-release entries below have the details.

## 2.3.3-beta.2 - 2026-11-12

### Fixed

- **The ring's picture and the recording no longer start with the intercom's old picture.** The 6741W starts every call with two keyframes 1.00 s apart (measured on every ring with 2.3.3-beta.1): the first is a picture kept from its previous call (encoded again, so not an exact copy), the second the first fresh one. The plugin now skips a keyframe that another follows within 1.5 s, and uses the second as the ring's picture (the ring notification, the camera tile, `comelit-last-visitor.h264`) and as the start of the HomeKit recording, including its 4 s still. With no second keyframe in time, the first is used, as before; after an empty (black) keyframe the first real one is taken at once (only the call's very first keyframe can be the old picture). A ring answered or opened before the fresh keyframe (about 4 s after the ring) still gets the old picture. Cost: the picture and the clip start about 1 s later (about 4 s after the ring instead of 3); picture requests now wait up to 6 s after a ring (was 4.5 s); without recording, the ring preview stays 1.8 s after its first picture (was 0.5 s).
- With debug on, `Doorbell camera: skipped the intercom's first keyframe (… bytes, its old picture): a fresh one followed 1.0 s later …`, and the recording line says `…, the intercom's second keyframe: its first (… bytes, 1.0 s before) was its old picture`. With `mediaCaptureDir`, the skipped picture is also saved, as `ring-…-skipped.jpg` next to the ring's `ring-….jpg`, to compare.
- From the 2.3.3-beta.1 review (they missed that release): the keyframe log traces the ring preview and the live view apart (`call: ring preview keyframe 1 …`, `call: live view keyframe 1 …`), and ignores video that arrives just after a call has ended.

## 2.3.3-beta.1 - 2026-11-12

Pre-release for a field test; the plugin behaves exactly like 2.3.2.

### Found at the door

- The intercom (6741W) starts a call with an **old picture**, left over from its previous call, before sending fresh ones. The plugin takes that as the visitor's picture: it shows in the ring notification, the camera tile and the 4 s still at the start of the recording (twice on 2026-11-12: a morning ring showed the night before, an afternoon ring showed the morning). The live video after it is fresh.

### Added

- Debug log of the keyframes at the start of each call, to decide how to skip the old picture: for the ring preview and, if the call is answered, the live view, the first 4 keyframes of each in the 15 s after the ring, when each arrived, how long after the one before, its size and a short fingerprint, and whether it is a copy of a keyframe of the previous call (`call: keyframe 1 3.00 s after the ring, … (a copy of the previous call's keyframe from 6.50 s after its ring)`). At the end of each call, one line about its last keyframe. The lines show only with Homebridge debug mode on (the small bookkeeping runs either way); nothing else changes. "new" means the picture's bytes differ from the previous call's: an old picture encoded again would also say "new", but its time and size still tell.

## 2.3.2 - 2026-11-12

Packaging only, for the Homebridge Verified checks; the plugin itself doesn't change.

### Changed

- `package.json` declares that the plugin works over HomeKit (HAP), with the `supports-hap` keyword.
- Homebridge is no longer listed as a peer dependency (npm installed it again alongside the plugin); the required Homebridge version stays in `engines`.
- ffmpeg is started without passing the environment explicitly (it was passed unchanged, which is also the default); the verification scan flagged `process.env` as "accesses environment files".
- The settings schema lists its required settings (name, IP address, token) the standard JSON Schema way, in one `required` list, instead of `"required": true` on each setting. The settings screen looks and works the same.

## 2.3.1 - 2026-11-12

### Changed

- **No more files in the system's temporary folder (`/tmp`).** The pictures the live view loops when there is no call (the last visitor's, and the dark placeholder when the built-in picture is missing) are now written to a `comelit-doorbell` folder inside Homebridge's storage folder (usually `/var/lib/homebridge/comelit-doorbell`), as Homebridge asks of verified plugins. Copies left behind if Homebridge stops during a live view are cleared at the next start (each file carries its Homebridge process's id, so a second child bridge's files in use are kept). If that folder can't be written, the live view shows the idle picture instead of failing. Nothing else changes.
- CI also runs the tests on Node.js 24.

## 2.3.0 - 2026-11-12

Stable release after six pre-releases (2.3.0-beta.1 to beta.6), tested at the door on 2026-11-11. Everything below is compared with 2.2.0; the pre-release entries further down give the details. No setting was renamed or removed, and nothing changes until you turn on **Record rings**.

### Added

- **Recording rings with HomeKit Secure Video** (setting **Record rings**, `recording`, off by default). Each ring, answered or not, is saved as a clip in the Home app's camera timeline: from the intercom's first real picture (about 3 s after the button) until the call ends or the intercom stops sending video for 5 s, at most 3 minutes. One clip per ring.
  - **Sound**, when **Record audio** is on in the camera's Recording Options: the door's sound during the call, turned up by **Door volume**. The 6741W sends no sound before a call is answered, so unanswered rings are recorded silent.
  - **Each clip starts with the ring's first picture held still for 4 s.** HomeKit treats the first 4 s of a clip as coming from before the event and dates the clip from the end of them; with the still, the Home app shows the exact time of the first live picture.
  - Picture and sound keep the time they arrived from the intercom, so clips play at the right speed whatever its frame rate (8 to 16 frames a second have been seen).
  - Rings that doctor mode or Next Visitor open are recorded only up to the open: with **open after** at 2 s there is no clip (the first picture comes about 3 s after the ring), at 5 s a short one.
  - The doorbell camera gets its own motion sensor (HomeKit records when it is on), on for the time of the ring; it is added to existing cameras too, and removed when **Record rings** is turned off. The ring sensor is unchanged.
  - Needs a home hub, iCloud+, **Stream & Allow Recording** in the camera's Recording Options, and ffmpeg with `libfdk_aac` for sound (the bundled ffmpeg-for-homebridge has it).

### Changed

- **The lock shows Unlocked at once** when you unlock during a ring, instead of about 6 s later; it turns back to Locked at once if the intercom refuses or the open fails.
- **Talk-back with less delay:** the ffmpeg that sends the Home app's microphone to the intercom no longer buffers or probes its input, or waits to reorder late packets; by ear at the door, noticeably less than the ~2 s before.
- **Doctor mode and Next Visitor: turning the switch off cancels the open up to the moment the door is actually opened.** If the plugin had already answered the call for the open, it hangs up; a live view showing the call keeps it.
- **A quieter debug log:** the registration renewals every 2 minutes and the planned reconnects are summed up in one debug line an hour (`Connection, last 60 min: …`) instead of about 150 lines. It becomes a warning if the intercom answered none of the renewals; a registration the intercom doesn't answer at all is also a warning.
- New debug lines for recordings (when HomeKit asked, when the recording starts and ends, how much of the door's sound went in) and for the sound of each call.

### Known limits

- A Wi-Fi stall between the intercom and Homebridge can cost a few seconds of the door's sound in a clip (in one tested call, about 5 s of a minute); the live view isn't affected.

Tests: 175 in all, including a real ffmpeg run fed at the intercom's pace.

## 2.3.0-beta.6 - 2026-11-11

### Fixed

- **Recordings were dated 3.4–4.5 s late in the Home app** (three rings on 2026-11-11, answered or not). HomeKit takes the first 4 s of a clip as the "prebuffer" from before the event and dates the clip from the end of it; the intercom has no video before a ring. Each clip now starts with the ring's first picture held still for 4 s, so the Home app shows the time of the first live picture. Clips are 4 s longer.

### Changed

- **The lock shows Unlocked at once** when you unlock during a ring, instead of about 6 s later: the intercom confirms an open only by not refusing it. If it does refuse, or the open fails, the lock turns back to Locked at once. Two opens close together no longer show Locked in the middle of the second one.
- **Talk-back with less delay:** the ffmpeg that turns the Home app's microphone into the intercom's sound no longer buffers its input, probes it, or waits to reorder late network packets. How much of the ~2 s heard at the door this saves is to be measured; the iPhone, HomeKit and the panel add their own delay.
- **A quieter debug log:** the registration renewals every 2 minutes and the planned reconnects are no longer logged line by line (about 150 lines an hour); one debug line an hour sums them up (`Connection, last 60 min: …`). If the intercom answered none of the renewals in that hour, the line is a warning instead, since rings may not be reaching HomeKit. A registration the intercom doesn't answer at all is also a warning now, even on a planned reconnect. Other failures are still logged when they happen. The intercom's plain acknowledgements outside a call aren't logged either.

## 2.3.0-beta.5 - 2026-11-11

Debug lines only, to find out two things from real rings; nothing else changes.

### Added (debug log)

- **When HomeKit gets a recording:** `recording N: HomeKit asked … s after the ring; the recording starts at … (the first picture)`, `recording N: first piece to HomeKit at …`, and the end of the recording with its length. To compare with the start and end times the Home app shows for the clip, which so far were a few seconds off, in both directions.
- **How much of the door's sound arrives:** after each call, `call: sound from the intercom: N packets, M never arrived (… s), longest pause … s at … s`; and in the recording line, how many pieces of the intercom's sound went in, how much of the gaps was filled with silence, and how many arrived too late and were dropped. To see how often a Wi-Fi stall costs sound, before deciding whether to keep late sound.

### Changed

- The test with ffmpeg is skipped where ffprobe isn't installed (the Homebridge Raspberry Pi image has ffmpeg but not ffprobe).

## 2.3.0-beta.4 - 2026-11-11

### Fixed

- **Recordings had no sound, even with Record audio on in the Home app.** The plugin read that setting from the wrong HomeKit service (the camera's operating mode instead of its recording management), so it always found it off. Since 2.3.0-beta.1; with beta.3 the clips should now get the door's sound during the call.

### Found at the door (2.3.0-beta.3, 2026-11-11)

- The 6741W sends **no sound before the call is answered**: four rings, `sound before answering: none`, and no reply to the request. Unanswered rings are recorded silent.
- A Next Visitor ring with **open after** at 5 s is now recorded: one short piece, from the first picture to the open.

## 2.3.0-beta.3 - 2026-11-11

### Added

- **Sound in ring recordings**, when **Record audio** is on in the camera's Recording Options: the door's sound during the call, turned up by **Door volume** as in the live view. Where there is no sound (the ring before anyone answers, or the moment between the ring and the call), the clip is silent, and picture and sound stay together.
- **An experiment: sound during the ring.** While recording, the ring preview also asks the intercom for its sound, without answering. With debug mode on, the `Ring preview:` line says `sound before answering: N packets` or `none`. If the 6741W sends it, rings get sound before anyone answers too.

### Changed

- **Recording timing:** each frame and piece of sound now keeps the time it arrived from the intercom (they go to ffmpeg together as one FLV stream). Before, frames were counted at 16 a second, but the intercom's rate varies (8 a second in some saved calls, 16 in others): at 8 a second, a clip played twice as fast.
- **Doctor mode and Next Visitor: turning the switch off now cancels the open up to the moment the door is actually opened**, about 1 s later than before (the plugin answers the call first). If the plugin had already answered the call for the open, it hangs up; a live view showing the call keeps it.

### Fixed

- Debug log: the line with the number of fragments sent now appears (it was written after the last fragment, and HomeKit stops reading at that point). `recording N closed by HomeKit (reason 3)`, logged after every recording, was misleading: it is hap-nodejs closing the stream itself 12 s after the end, because the hub doesn't confirm it; it now reads `recording N closed`.

Tests: 167 in all, including a real ffmpeg run fed at the intercom's pace that checks the sound is silent before the call and present after, and as long as the picture. Also checked with two saved calls (33 s and 67 s, picture and sound), with the hub's request coming at once, 3 s or 5 s late, with two 1 s Wi-Fi stalls in the sound, and with the picture stopping before the call ends: the sound stays within 0.15 s of the picture, and no piece is longer than 4 s.

An independent review before release found, and this beta fixes: with sound on, a recording could fail entirely when the hub asked after the first picture (ffmpeg found no sound in the first 32 KB, which one of the intercom's keyframes can fill); sound arriving late after a Wi-Fi stall pushed all later sound behind the picture; when the picture stopped before the call ended, the sound ran on for 5 s, making the last piece too long; the preview's sound request was never stopped, and the intercom's reply to it could be taken as the call's talk-back channel; turning the switch off while a live view was answering hung up the live view's call.

## 2.3.0-beta.2 - 2026-11-11

### Fixed

- **Recording Options didn't appear in the Home app** for a doorbell camera that existed before **Record rings** was turned on (that is, for everyone updating). hap-nodejs adds the recording services to such a camera but not the motion sensor that triggers them. The plugin now makes the camera's motion sensor itself and adds it to the camera, whether the camera is new or not, and removes it again when **Record rings** is turned off.

### Changed

- The startup line `Doorbell camera: ffmpeg …` now ends with `recording rings (HomeKit Secure Video)` when **Record rings** is on.

Tests: 158 in all, including one that restarts a camera accessory through Homebridge's cache with recording turned on and off.

## 2.3.0-beta.1 - 2026-11-11

### Added

- **Recording rings with HomeKit Secure Video** (setting **Record rings**, `recording`, off by default). Each ring, answered or not, is saved as a clip in the Home app's camera timeline: from the intercom's first real picture (about 3 s after the button; an empty, black first picture is skipped) until the call ends or the intercom stops sending video for 5 s, at most 3 minutes. One clip per ring; a hub that asks again during the ring gets the rest of it, not a second copy, and one that asks just after a short ring still gets it.
  - Not yet for rings that doctor mode or the Next Visitor switch open: they answer before the intercom's first picture, and a call that only opens the door has no video.
  - HomeKit records when a camera's motion sensor is on, so the doorbell camera gets its own motion sensor, on for the time of the ring. The doorbell's ring sensor is unchanged.
  - The plugin follows the call and asks for the video during the ring (as the notification picture does), so it works with any **Answer the ring** setting, and with the notification picture on or off.
  - Needs a home hub, iCloud+, and **Stream & Allow Recording** in the camera's Recording Options in the Home app.
  - **No sound yet**: the clip has a silent sound track when the Home app records sound. Sound from the door is planned for the next beta.

Tests: 157 in all, including a run of ffmpeg on intercom-like video that checks every fragment starts with a keyframe and is at most 4 s long. Also checked by hand by running two of the intercom's real ring recordings through the recorder.

## 2.2.0 - 2026-11-11

Stable release after three pre-releases (2.1.1-beta.1, 2.1.1-beta.2, 2.2.0-beta.1). Everything below is compared with 2.1.0; the pre-release entries further down give the details. No setting was renamed or removed, but settings are checked more strictly: see **Changed** below.

### Breaking

- **Settings are checked more strictly.** A number above the config editor's maximum is now replaced by the default (2.1.0 used it as it was): for example `ringWindowSeconds: 900` becomes 90 s, `leaseRecycleMinutes: 60` becomes 50. Text that isn't a plain number (`"90s"`, `"1e3"`, `false`, blank) and choices with typos are also replaced by the default. Each one is reported once at startup: after updating, look in the log for lines with `is not valid` and fix those values. Before, `false` as **Unlock allowed for** meant "any time".

### Added

- **Next Visitor switch** (`nextVisitorSwitch`, off by default, in the **Door** section): while it is on, the next ring opens the door the same way as doctor mode (after **open after**, `doctorModeDelaySeconds`), then the switch turns itself off. If the open doesn't go through, it stays on for the next ring; with doctor mode also on, a ring opens once. If nobody rings, it turns off after **Next Visitor: turn off after** (`nextVisitorMinutes`, 2 hours). Its state survives a restart, and turning it off during the seconds before the open cancels the open.

### Fixed

- **No more black picture in the ring notification.** An empty, black first keyframe from the intercom is skipped; the plugin waits for the next, real one.
- **Doctor mode:** turning the Doctor Mode switch off during the seconds before the open now cancels the open.
- **No ffmpeg left running after Homebridge restarts or stops.**
- Small leaks: a live view HomeKit prepared but never started, and doors the intercom no longer lists.

### Release mechanics

- Publishing stops if the GitHub release's **Set as a pre-release** box doesn't match the version; npm in the publish workflow is pinned to major version 11.

Tests: 133 in all.

## 2.2.0-beta.1 - 2026-11-11

Fixes from an independent review of the whole plugin, before the stable 2.2.0. Includes everything from 2.1.1-beta.1 and beta.2 (no black notification picture; the Next Visitor switch).

### Fixed

- **Unlock allowed for** (`ringWindowSeconds`) could be turned into "any time" by a value that isn't a number: `false`, a blank text, `[]` or `"0x0"` were read as 0, without a warning. Numbers are now accepted only as numbers or plain digits; anything else is reported and the 90 s window is kept. Only an explicit `0` allows unlocking at any time, as documented.
- **Doctor mode:** turning the Doctor Mode switch off during the seconds before the open now cancels the open, as it does for the Next Visitor switch.
- **Settings above the config editor's maximum** are now reported and replaced by the default, like those below the minimum. A very large value could overflow Node's timers: for example a huge refresh interval made the registration renew in a tight loop.
- **Invalid choices** (for example a typo in **Answer the ring**, `"answer-on-veiw"`) are now reported at startup instead of silently becoming the default. A path or text setting that isn't text no longer stops the plugin from loading; it is reported.
- **No ffmpeg left running after a restart:** when Homebridge shuts down, every camera view is stopped and its ffmpeg killed.
- A live view HomeKit prepared but never started is forgotten after a minute (a small, slow leak).
- A door the intercom no longer lists is dropped from the plugin's own list of locks too.

### Release mechanics

- Publishing now stops if the GitHub release's **Set as a pre-release** box doesn't match the version (ticked for a `-beta` version, unticked for a stable one), so a stable release can't go to npm's `beta` tag by mistake, or a beta to `latest`.
- npm in the publish workflow is pinned to major version 11.

### Documentation

- README: values outside the editor's limits or choices are reported; one intercom per bridge; turning a doctor mode or Next Visitor switch off during the delay cancels; the Next Visitor switch in the module table.

Tests: 133 in all, including tests for three rules that had none (one open per ring during the delay, only a ring opens the unlock window, a stopped view kills its ffmpeg).

## 2.1.1-beta.2 - 2026-11-10

### Added

- **Next Visitor switch** (`nextVisitorSwitch`, off by default, in the **Door** section): a HomeKit switch that lets one expected visitor in. While it is on, the next ring opens the door, the same way as doctor mode (answer, open, hang up, after **open after** seconds), and the switch turns itself off. If nobody rings, it turns itself off after **Next Visitor: turn off after** (`nextVisitorMinutes`, 2 hours by default). If the open doesn't go through, it stays on for the next ring. With doctor mode also on, a ring opens once. It keeps its state and time limit across restarts. Turning it off during the seconds before the open cancels the open. Your Doctor Mode switch is unchanged.

Tests: 125 in all.

## 2.1.1-beta.1 - 2026-11-10

### Fixed

- **A black picture in the ring notification.** At the start of a ring, the intercom sometimes sends an empty, black first keyframe while its camera is still getting ready; the plugin took it as the visitor's picture, so the notification (and the camera tile) showed a black square. Seen twice on 2026-11-10: the saved `ring-*.jpg` were completely black, 2 KB, while the other rings' pictures were normal, 50 KB. A keyframe smaller than 2 KB is now treated as empty: the plugin waits for the next one (the 6741W sends one every 2.7–3 s), and picture requests made just after the ring then wait up to 7 s after it instead of 4.5 s (HomeKit warns only after 8 s). If no real picture comes by then, HomeKit gets the earlier visitor's picture, never a black one.
- Debug log: the ring preview's line gives the size of the picture's keyframe and of any empty keyframes before it, and a skipped empty keyframe is logged.

Tests: 114 in all.

## 2.1.0 - 2026-11-10

The first stable release since 2.0.4, after 31 pre-releases (from beta.15 on, tested on a Comelit 6741W). Everything below is compared with 2.0.4; the pre-release entries further down give the details.

### Breaking

- **Node.js 20, 22 or 24 is required** (2.0.x allowed Node.js 18).
- **Registration refresh mode** defaults to `inplace`: no gap in which rings are missed. Set `leaseRefreshMode: reconnect` for the old behaviour.
- **Doorbell camera trigger URL** (`doorbellTriggerUrl`) has no default any more. If you used it with homebridge-camera-ffmpeg's default port, set it explicitly; with the plugin's own doorbell camera you don't need it.
- **A short normal log**: rings, door opens, doctor mode, one summary per live view, and problems. The rest (the connection's steps, renewals, `call:` and `diag:` lines) needs the child bridge's debug mode. The log prefixes `zman-call` and `zman-diag` are now `call:` and `diag:`.
- **The settings screen** is regrouped: Intercom, Doorbell camera and answering, and Door first; Picture and sound, Advanced and Troubleshooting folded away. No setting was renamed or removed, so your JSON keeps working.
- **Invalid settings**, and numbers below the config editor's minimum, are replaced by their default and reported once at startup. `true`/`false` written as text are accepted: `"false"` now really turns a setting off (2.0.x read it as on).
- In `reconnect` mode, a planned refresh reconnects after about 2 s instead of the reconnect delay.
- Rewritten in TypeScript; two intercoms in one Homebridge no longer share settings; the accessory model shown in the Home app is `ViP door relay` / `ViP doorbell`.

### Added

- **A HomeKit video doorbell.** Turn on **Doorbell camera with live video** and set **Answer the ring** to `answer-on-view`: rings show on all your Apple devices, and opening the camera's live view answers the call with the intercom's video and the door's sound. Closing the view hangs up.
- **Talk-back** from the Home app's microphone to the door (on by default with the camera).
- **The visitor's picture in the ring notification** (`ringPreview`, on by default): the plugin gets the picture from the intercom during the ring, without answering, and HomeKit waits for it (about 3 s after the ring on a 6741W). It needs the doorbell camera, and **Answer the ring** (or doctor mode) not `off`, since the plugin must follow the call, and **Show the last visitor for** above 0.
- **Open the door during a ring** from the live view, the lock, Control Centre, the Apple Watch or Siri. With `answer-on-view`, unlocking without the live view answers the call, opens and hangs up, as `answer-on-open` already did. Opening is still allowed only within **Unlock allowed for** (90 s) of a ring.
- **Doctor mode**: every ring opens the door after a short delay, always or while a HomeKit switch is on.
- **The last visitor's picture** on the camera tile, kept across restarts for **Show the last visitor for** (5 minutes by default).
- **No Response** on the lock when the intercom has been unreachable for more than 30 s.
- **Door volume** for the sound from the door (+12 dB by default), and a choice of video quality.
- **A reconnect back-off** up to **Longest reconnect wait** (5 minutes) when the intercom can't be reached.
- **Troubleshooting**: one summary line per live view, and **Save each call's video and audio to** (`mediaCaptureDir`) keeps the raw media of the last 10 calls and the picture each ring's notification got.

### Fixed

- **Rings could stop silently**: unacknowledged messages during a call (the intercom kept repeating them), a ring arriving while registering being taken as the registration's answer, a dropped connection during setup never reconnecting, and half-open channels taking the next channel's answer.
- **Unlock**: the unlock window could fail open on an invalid setting; several quick taps sent several opens; with **Listen for rings** off, opens waited 10 s for nothing.
- **Accessories** answer HomeKit from startup, before the first connection, and a shutdown during the connection setup no longer leaves a connection open.

### Known limits

See [Known limits](README.md#known-limits): tested on one 6741W; RTSP cameras listed by the intercom are placeholders; a door output of `0` is sent as `1` inside a call; the gate output is untested.

## 2.1.0-beta.31 - 2026-11-10

### Changed

- **Debug log: the size of each picture HomeKit asks for after a ring**, e.g. `Doorbell camera: HomeKit asked for a 640x360 picture 0.4 s after the ring; gave this ring's picture after waiting 3.0 s (saved)`. HomeKit asks several times per ring (the home hub for the notification, and your devices); the size shows which request is which, and `(saved)` marks the one kept in `mediaCaptureDir`. Logged whether the ring preview is on or off; it replaces the `Ring preview: HomeKit asked for the picture …` line.

## 2.1.0-beta.30 - 2026-11-10

### Added

- **The notification picture is kept for troubleshooting**: with **Save each call's video and audio to** (`mediaCaptureDir`) set, the first picture HomeKit gets after each ring is saved there exactly as sent, as `ring-<time of the ring>.jpg` (last 10 rings kept, like the call recordings). The log says where, and whether it was this ring's picture, an earlier visitor's or the idle one. No new setting.

Tests: 108 in all.

## 2.1.0-beta.29 - 2026-11-09

Clean-up for the stable 2.1.0: the log and the settings screen. No change to how the plugin works.

### Changed

- **A short normal log**: the settings at startup, `Comelit Intercom ready` (at startup and after a lost connection), rings, door opens, doctor mode, one summary line per live view, and problems. Moved to debug: the connection's steps (`Connecting`, `Authenticated`, `Device config`, CTPP), planned reconnects every **Full reconnect every** minutes and the `ready` after them, closed channels, the live view's details (`streaming`, `first picture`, `call ended`, `viewer inactive`, talk-back arriving) and the ring preview's lines. Nothing is dropped: with the child bridge's debug mode on, the log shows everything as before.
- **The settings screen**, regrouped by what you use: **Intercom**, **Doorbell camera and answering**, **Door** (open), then **Picture and sound**, **Advanced** and **Troubleshooting** (folded away). Talk-back and the notification picture only show with the doorbell camera on, and the doctor mode delay only with doctor mode on. Nothing is renamed or removed in the JSON.
- **"Experimental" removed** from the doorbell camera, answering and talk-back, which are tested on a 6741W.
- **README**: a new introduction, a **Recommended Home app setup** section (room, notifications, banners, opening without the video, chime, expected visitors), the settings tables in the same groups as the screen, a note on what the normal and debug logs show, and a troubleshooting row for No Response.
- A test checks that the settings screen shows every setting once and the README documents each.

### Fixed (from an independent review of beta.28)

- **The notification picture waited 4.5 s for nothing** when no ring preview could run: with **Answer the ring** `off` (the default) and doctor mode off, with **Show the last visitor for** `0`, or when calls go elsewhere. It now waits only when a preview can run, and stops waiting 1.5 s after the ring if none started.
- **A second ring** while the first one's picture was awaited could drop the wait.
- **Unlocking during a ring** just as the call ended (answered on the monitor or a phone, or the ringing timed out) sent the open into the ended call and showed Unlocked, though the door stayed shut. It now opens the normal way in that case.
- **A connection lost during its setup** could clear the "unreachable since" time, delaying No Response.
- `Ring preview: no video before answering …` is logged at normal level, once per ring, when the intercom gives no picture; the other ring preview lines stay at debug.
- The settings screen also shows talk-back and the notification picture when `camera` is written as text (`"true"`). The README and the setting's description say the ring preview needs **Answer the ring** (or doctor mode) not `off`.

Tests: 106 in all.

## 2.1.0-beta.28 - 2026-11-09

Towards the stable 2.1.0: the HomeKit experience during a ring.

### Changed

- **Visitor's picture in the ring notification** (`ringPreview`) is **on by default** and no longer a test; its setting moved to the doorbell camera section. On the 6741W video before an answer works (tested with beta.27), but the first picture comes about 3 s after the ring, while HomeKit asks for the notification's picture after 0.2–2 s, so it got the previous visitor's picture. A picture request in the first 4.5 s after a ring now waits for this ring's picture (or for the preview to stop without one). The ring itself still goes out at once. The log line `Ring preview: …` says which picture HomeKit got and how long it waited.
- **Unlocking during a ring without opening the live view** (`answerMode: answer-on-view`): the plugin answers the call, opens the door and hangs up, as doctor mode does. So a visitor can be let in from the notification, the Apple Watch, Control Centre or Siri. Before, the intercom refused the open as *busy* unless the live view was open.
- **A cleaner visitor's picture** (notification, camera tile and still view): saved at near-best JPEG quality instead of ffmpeg's low default. Measured on a 6741W frame: noticeably less blocky, about 60 KB instead of 33 KB. The intercom's small 640x240 picture remains the limit.

### Added

- **The lock shows No Response** in Home when the intercom has been unreachable for more than 30 s (a normal reconnect takes a second or two and doesn't show). A tap then gives Home's "No Response" instead of quietly going back to Locked. It clears as soon as the connection is back.

Tests: 100 in all.

## 2.1.0-beta.27 - 2026-11-09

A test build for the visitor's picture in the ring notification. Everything else is as in beta.26.

### Added

- **Visitor's picture in the ring notification (test)** (`ringPreview`, off by default, in the troubleshooting section): on a ring, asks the intercom for video before anyone answers, so the notification can show who is at the door instead of an older picture. It doesn't answer: the phones and the monitor keep ringing, and it stops at the first picture, after 8 s at most, or as soon as the call is answered (the live view and doctor mode work as before). The log says what happened (`Ring preview (test): video before answering works / no video before answering …`), and when HomeKit asked for the notification's picture, to see whether the picture comes in time.
- **The last visitor's picture survives a restart**: it is saved in Homebridge's storage folder (`comelit-last-visitor.h264`) and shown again after a restart or update, until **Show the last visitor for** has passed since it was taken. Before, any restart reset the camera to the idle picture.

## 2.1.0-beta.26 - 2026-11-09

Fixes from an independent review of beta.25, before the stable 2.1.0.

### Fixed

- **Live view closed while it was starting** (doorbell camera): ffmpeg and the return socket could be started after the viewer had already left, and run until restart. The plugin now checks after each step and starts nothing for a viewer who left; a recording started for it is closed.
- **Call ended by the intercom while its media was being set up**: the media is now ended at once instead of being kept for a call that no longer exists.
- **Doctor mode or unlock without a viewer**: the hang-up 1.5 s after opening now checks again that no live view started meanwhile, instead of cutting that view off.
- **Two devices watching one call** fed each video frame twice into the picture cache.
- **Call ended while a live view was starting** (for example while its recording was being set up): the view showed nothing until HomeKit gave up. It now shows the picture, or ends.
- **A live view that fails to start during the pause after a door open** left the call answered; it is now hung up.
- **Listen for rings off** (`enableNotifications: false`): no more registration refresh every 2 minutes for a registration that doesn't exist; the connection is renewed every **Full reconnect every** minutes instead. As no ring is ever seen, the lock refuses to open unless **Unlock allowed for** is `0`, and the log now says so at startup. `"false"` written as text is now read as false (it was read as true); the same for `camera`, `talkBack` and `registerPush`.
- **Settings below the config editor's minimum** (for example a refresh interval of 0.1 minutes, or a live view wait of 1 s) are now replaced by the default and reported at startup, like other invalid values. An invalid **Show the last visitor for** keeps the 5-minute default instead of turning the picture off.
- **Restart and shutdown**: a Homebridge shutdown during the connection setup no longer leaves a connection open; the locks and other accessories answer HomeKit from startup (a tap before the first connection says it isn't connected) instead of only after the first connection. The cache now keeps the intercom's current doors and cameras, so the first connection rebuilds the accessories only if they changed.

Tests for the fixes (89 in all).

### Documentation

- The video quality options say what they ask for (320x240, up to 800x480); a 6741W sends 640x240 either way.
- Lock: inside a call the intercom doesn't confirm an open, so Unlocked there means sent and not refused.
- The troubleshooting row for a closed ring channel gives the real reconnect delay; recordings are kept per call (last 10 calls), not per view; two new known limits (door output 0 inside a call; door channels left open with rings off).
- README only, from a second review of 2.1.0-beta.25: setting up the Comelit user (a user needs one activation in the Comelit app before it has a token, and must not be deactivated afterwards; where the token is in `users.cfg`); a section on updating from 2.0.x; a real summary line as the example; troubleshooting rows that rely on the summary line instead of debug-only lines, and one for rings missed right after a restart; hedged statements that aren't observed yet (the phones stopping when HomeKit answers); a duplicate line removed; the doctor mode switch in the module list and known limits.

## 2.1.0-beta.25 - 2026-11-08

Preparing the stable 2.1.0 release.

### Changed

- **Quieter log.** The call's messages (`call:`), diagnostics (`diag:`), registration renewals (`Registration renewed in place`, `VIP:` lines) and event lines are now logged at debug level. Without debug mode, the log keeps to rings, door opens, warnings and one summary line per live view. Turn on debug mode for the child bridge to see everything, as before.
- **`leaseRefreshMode` defaults to `inplace`** (was `reconnect`): renewing on the open connection has no gap in which rings are missed, and is the mode tested for days. Configs that set `reconnect` keep it.
- **`talkBack` defaults to on** (was off), since it works. With the doorbell camera, the Home app now shows a microphone button. Set `talkBack: false` to hide it. The warning about talk-back without the camera is gone.

### Fixed (review before the stable release)

- `videoCodec: copy` could never show the intercom's video: the plugin restores its timestamps and its 4:3 shape with ffmpeg filters, which need re-encoding. `copy` now falls back to `libx264` with a startup warning.
- A ring within 10 s of the previous call could start its live video from the previous call's keyframe, giving a garbled picture until the next keyframe. Each call now starts from its own.
- Two devices opening the live view outside a call at the same moment shared one temporary picture file, which one of them could overwrite while the other was reading it. Each view now has its own, removed when it closes.
- Two devices talking at once during a call had their voices interleaved into a garble. The first one to talk keeps the line until it has been quiet for a second.
- With `mediaCaptureDir` set, each device watching a call made its own recording of the same media. There is now one per call.

### Documentation

- README: the tested-hardware section is a table of tested features; the new defaults; which log lines need debug mode; the example config no longer sets `leaseRefreshMode`; `copy` isn't a usable encoder; wording for users updating from 2.0.x instead of beta numbers.
- Tests for the `copy` fallback and the keyframe reset (75 in all).

## 2.1.0-beta.24 - 2026-11-08

From the eighth real test (beta.23): clean video, sound without delay, doctor mode working.

### Fixed

- **Messages from the intercom during a call are acknowledged right away.** Before, the plugin only acknowledged them with its next message, so anything it had no reply to was sent again and again: after 20 s of unanswered ringing the intercom checks that the plugin is still there (an empty message), and repeated it five times over 7 s; earlier, its media request arrived three times. The plugin now sends a plain acknowledgement, as the intercom does for ours. This applies while calls are followed (any `answerMode` but `off`, or doctor mode on).

### Added

- Test for the acknowledgements: the empty check, a repeated message, the media request, and no acknowledgement of acknowledgements (73 in all).

## 2.1.0-beta.23 - 2026-11-08

From the seventh real test (beta.22): the picture was still smeared at the start, and the sound from the door arrived a few seconds late. Both reproduced here with a recorded call and the Pi's ffmpeg 7.0.2, and both had the same kind of cause: ffmpeg's start-up handling of its input.

### Fixed

- **Smeared, grey start of the live video.** The video input used `-fflags nobuffer`, which makes ffmpeg drop what it reads while probing the input. That was the intercom's first keyframe (about 33 KB), so ffmpeg had nothing to build the picture on until the next keyframe, 3–7 s later, and showed grey smears in between. Without it, the picture is clean from the first frame. (This was probably also why beta.17 needed `showall`; the 2 s keyframe interval from beta.20 stays.)
- **Sound from the door about 3 s late.** The audio input had no probe limits, so ffmpeg held about 3.3 s of audio before sending any, and the sound lagged by that much for the whole call. It now starts after about 0.1 s. Talk-back was measured too and has no such delay.

### Added

- Tests for both input options (72 in all).

## 2.1.0-beta.22 - 2026-11-08

From the sixth real test (beta.21, doctor mode off): video, talk-back and the last visitor's picture work; the picture was smeared at the start, and the sound from the door was hard to hear.

### Changed

- **Sharper picture.** The camera offered the Home app up to 1920x1080, so it asked for 1280x720 at about 300 kbps. The intercom's picture (640x480 once restored to 4:3) was enlarged to four times the pixels and squeezed through that bitrate, which smeared it, most at the start. The camera now offers at most 640x480, the intercom's own size: three times more data per pixel, and less work for the Pi. You may have to close and reopen the Home app once.
- **Louder sound from the door.** Measured on a recorded call: the intercom's microphone gives speech at about -33 dB, against about -20 dB for normal speech. The plugin now turns it up by 12 dB, with a limiter so loud sounds (like the door release, which peaks near full scale) don't distort. Checked with ffmpeg 7.0.2.

### Added

- `doorVolume` (12 dB, 0–24): how much to turn up the sound from the door. 0 leaves it as it is.
- README: the setting, the picture size, the quiet microphone. Tests (72).

## 2.1.0-beta.21 - 2026-11-08

### Added

- **Doctor mode** (`doctorMode`, off by default): every ring opens the first door by itself, after `doctorModeDelaySeconds` (2). The plugin answers the call, opens inside it and hangs up, as the Comelit app does, since the intercom refuses opens during an unanswered ring. `always`, or `switch` for a **Doctor Mode** HomeKit switch that turns it on and off (by hand or by automation; keeps its state across restarts). Works with any `answerMode`. Doesn't open if someone answered on a phone first. Startup warning when `always`.
- Tests for doctor mode (72 in all).
- README: the settings, the switch, how it works.

## 2.1.0-beta.20 - 2026-11-08

Live video works on the Raspberry Pi with 2.1.0-beta.19 (565 frames in a 39 s call), and the last visitor's picture shows the visitor.

### Fixed

- **Grey, smeared picture for the first seconds** (most likely cause). The plugin's video encoder sent a keyframe only every 250 frames (x264's default, about 15 s). The Home app joins the stream a moment after it starts; if it misses the first keyframe, it smears until the next one. It now gets a keyframe every 2 s. The intercom's own video decodes cleanly from its first keyframe (checked on three recorded calls), so the smears came from our side of the stream.

### Documentation

- README: live video confirmed on the Pi (ffmpeg 7.0.2); the camera's tested features; a smeared start clears within 2 s.

## 2.1.0-beta.19 - 2026-11-08

### Fixed

- **The live video was still frozen and grey on the Raspberry Pi.** beta.17's fix (`-use_wallclock_as_timestamps`) works with ffmpeg 8, which it was tested with, but not with the ffmpeg 7.0.2 on the Homebridge Raspberry Pi image, so the Pi still sent 2 frames per call. Each frame now gets its arrival time in the video filter (`setpts` with the wall clock), which works with both: replaying both recorded calls through ffmpeg 7.0.2 and 8.0 gives about 15 frames per second, from 0.7 s.
- **The last visitor's picture often showed an empty doorway.** It was the call's last keyframe, taken after the visitor had gone in. It is now the call's first keyframe, while the visitor waits at the panel. A second live view of the same call keeps that picture.

### Added

- Tests for the new video filter and the last-visitor picture (68 in all).
- README: troubleshooting row updated; when the last visitor's picture is taken.

## 2.1.0-beta.18 - 2026-11-08

### Fixed

- **The last visitor's picture was replaced by the idle picture when you opened the camera.** After a call, the camera's tile showed the last visitor, but opening the camera outside a call streamed the idle picture, and the tile then showed that. Within `lastVisitorMinutes`, the live view outside a call now shows the last visitor too.
- The last visitor's picture was squashed (640x240). It is now shown as 4:3, like the live video.

## 2.1.0-beta.17 - 2026-11-08

From the third real test, with the new diagnostics and a recording of the call: **talk-back works** (your voice is heard at the panel), and the picture was almost frozen. Replaying the recording through the plugin's ffmpeg command reproduced and explained it.

### Fixed

- **Frozen live video.** The 6741W's video says it runs at 1,200,000 frames per second, so ffmpeg gave the frames timestamps microseconds apart and passed only 2 frames per call to the Home app. ffmpeg now uses the arrival time of each frame: the recorded call gives about 16 frames per second.
- **The picture started late.** ffmpeg showed nothing until the intercom's second keyframe, 3–4 s in. It now starts at the first one: about 0.6 s after the video starts, instead of 4.6 s, on the recording.
- **Squashed picture.** The 6741W sends 640x240, a 4:3 picture at half height. Pictures wider than 2:1 are now stretched back to 4:3.
- The `diag: frame … on unknown channel` lines after a view closed were still there: closing a media channel dropped its handler at once. Late packets are now ignored for 5 s after the close.

### Added

- Test with the real SPS (640x240) and the new ffmpeg input options (67 in all).
- README: talk-back tested; the 6741W sends 640x240 whatever `videoQuality` is; when the picture appears; troubleshooting for a frozen picture.

## 2.1.0-beta.16 - 2026-11-08

From the second real test: in two of three calls the live view stayed blank for the few seconds it was open, although video was arriving, the picture with `hd` looked about the same as with `sd`, and it was unclear whether talk-back sent anything. This version logs enough to answer these from the log alone, and tries one fix.

### Changed

- If the video has no keyframe 1.5 s after it starts, the plugin asks the intercom for video again, which may bring a keyframe sooner. Until a keyframe arrives, nothing can be shown.

### Added

- Log lines for the video: its real size and profile (`call: video 800x480, …`), how long the first keyframe took, and the keyframe interval. Also when the first picture went to HomeKit.
- Log lines for talk-back: when sound from the Home app's microphone arrives, and how many talk-back packets went to the intercom (`talk-back sent=…`).
- **A summary line for every live view** (`Doorbell camera: live view summary: …`): how long it lasted, whether it was live or the picture, the size the Home app asked for, when the first picture went out, frames ffmpeg sent to the Home app (from ffmpeg's progress), how many reports the Home app sent back while receiving, microphone data, why it ended, and what the intercom sent (real size, first video, first keyframe, keyframe interval, packets, talk-back sent).
- `mediaCaptureDir` (experimental, empty by default): saves each live view's raw video and audio, and your talk-back, for troubleshooting. Keeps the last 10.
- Tests for the size reader (five real SPS), the video re-request, the report counter and the capture clean-up (66 in all).
- README: why the view can start blank, troubleshooting for blank views and talk-back, what to send when reporting a camera problem, the new setting.

### Fixed

- After a live view closed, the intercom's last packets were logged as `diag: frame … on unknown channel`. They are now dropped quietly.

## 2.1.0-beta.15 - 2026-11-08

First test on a real intercom (6741W, firmware 2.1.0): answering from the live view, live video, the intercom's audio and unlocking during the call all worked.

### Fixed

- **Talk-back channel.** The intercom sends its own audio request right after the answer, before the plugin's. The plugin only listened for it after sending its own, so it missed it, waited 3 s for nothing, and would have sent talk-back audio to the wrong channel. It now keeps the intercom's request whenever it arrives. The live view also starts about 3 s sooner.
- The start of the video no longer goes to ffmpeg before the stream's parameters (SPS) arrive. Before, ffmpeg logged `non-existing PPS 0 referenced` and could show a grey or smeared first picture.
- A door open inside a call was logged as "the intercom did not confirm it" although the door opened. Inside a call the intercom only acknowledges the open, so no refusal now counts as opened.

### Added

- Test replaying the intercom's audio request from the real call (62 in all).
- README: tested features, what a call looks like (start time, muted start, the intercom ending the call after an open), a troubleshooting row.

## 2.1.0-beta.14 - 2026-11-08

- No changes to the plugin. CI runs with read-only repository access, and the connection tests wait for events instead of fixed delays, so a slow CI machine can't make them fail.

## 2.1.0-beta.13 - 2026-11-08

### Fixed

- With no `name` in the config, the doorbell accessory was created as "Comelit Doorbell", while the config editor and README say the default is "Comelit Intercom". It now uses "Comelit Intercom". Existing accessories keep their names.

### Documentation

- README: the feature list mentions the doorbell camera; `videoQuality: hd` asks for up to 800x480 (it said 640x240); the ring flow says where the doorbell notification comes from; known limits mention the gap in `reconnect` mode.

## 2.1.0-beta.12 - 2026-11-08

### Fixed

- If `snapshotImage` pointed to a file that doesn't exist (for example an old picture that was deleted), every live view without a call failed, because ffmpeg couldn't open it. The plugin now uses the built-in picture instead and names the missing file in the log once.
- If making a picture from the last video frame failed, the Home app got no picture at all. It now gets the idle picture.

### Added

- Test for the missing-picture fallback (61 in all).
- README and config editor: what happens when the picture file is missing.

## 2.1.0-beta.11 - 2026-11-08

### Fixed

- **Rings could stop silently.** When the intercom closed a channel, the plugin acknowledged it but kept treating the channel as open. If it was the ring channel (CTPP), nothing rang until the next full reconnect: up to 50 minutes in `inplace` mode, because renewals were still "sent" on the closed channel. The plugin now forgets closed channels and reconnects right away when the ring channel closes (log: `The intercom closed channel CTPP`).
- A frame that made its handler fail (for example a malformed media packet) was thrown out of the connection's data event, which can stop Homebridge. It is now logged and skipped, and the following frames are handled as usual.

### Changed

- npm description and keywords mention the doorbell camera.

### Added

- Tests for the above (60 in all).
- README: troubleshooting row for a closed ring channel.

## 2.1.0-beta.10 - 2026-11-08

### Fixed

- **Unlock window failed open.** A `ringWindowSeconds` that wasn't a valid number (negative, or text such as `"ninety"`) turned the window off, so HomeKit could unlock at any time. Now only an explicit `0` does that; anything invalid keeps the 90 s window.
- `reconnectDelay` of `0` or less made the plugin retry the connection in a tight loop. Invalid values now use the default of 10 s.
- `subaddress` written as text in JSON (`"3"`) was silently ignored, so the plugin registered as the intercom's default user, which the phones also use. Numbers written as text are now accepted for all number settings.
- A space or line break pasted around the host or token made the connection or login fail. They are now trimmed.

### Added

- Invalid setting values are named in a startup warning (`… is not valid, using …`).
- A one-line summary of the settings in use at startup (`Settings: …`), without the token.
- Tests for the above (58 in all).
- README: how invalid values are handled, the settings summary, a troubleshooting row.

## 2.1.0-beta.9 - 2026-11-08

### Fixed

- A ring that arrived in the few seconds after connecting, while the plugin was registering for rings, was taken as the intercom's answer to the registration and lost. It is now passed on, so it rings in HomeKit. This happens on every reconnect, so every 2 minutes in `reconnect` mode.
- A channel whose open failed or timed out stayed half-open, and the intercom's answer to the next channel the plugin opened was given to it. After one failed open, that connection's later opens (media, keepalive) could fail or mix up channels.
- A JSON request whose send failed left a 30 s timer that then rejected with nothing listening for it, which Node reports as an unhandled rejection and can stop Homebridge.

### Added

- Tests for the above (54 in all).
- README: the full list of source modules, and a note on rings during re-registration.

## 2.1.0-beta.8 - 2026-11-08

### Fixed

- A connection that dropped during setup, before the plugin was watching for drops (for example while registering for push), was never reconnected: the plugin stayed offline until restarted.
- Opening the live view and closing it again before the intercom's media had started left the call answered with media running and nobody watching. The media is now ended.
- If the video ffmpeg stopped (for example a missing encoder), the live view stayed frozen until HomeKit gave up. It now ends right away, with the reason in the log.
- Several quick taps on Unlock sent several door opens. Taps while an open is on its way are ignored.
- Finished calls were kept in memory until the next door open or live view. They are now dropped when the next ring arrives.
- A reconnect could still be scheduled while Homebridge was shutting down.

### Changed

- Registration refresh in `reconnect` mode: the plugin reconnects within 2 s instead of after `reconnectDelay` (10 s), so the gap in which rings are missed is short. Dropped connections still wait `reconnectDelay`.
- Accessories are only rebuilt when the intercom's doors or cameras change, not on every reconnect. Before, each reconnect (every 2 minutes in `reconnect` mode) rewrote Homebridge's accessory cache.

### Added

- Tests for the above (51 in all).
- README: the 2 s reconnect gap, ignored extra taps, troubleshooting for `video ffmpeg stopped`, the release tag rule.

## 2.1.0-beta.7 - 2026-11-08

### Fixed

- A registration refresh that needs a full reconnect (`leaseRefreshMode: reconnect`, or the `leaseRecycleMinutes` reconnect in `inplace` mode) could drop the connection in the middle of an answered call, cutting the live view. It now waits until the call is over, checking every 30 s, for at most 10 minutes. In-place renewals are unaffected.

### Changed

- **`doorbellTriggerUrl` is empty by default.** Before, a missing setting meant `http://localhost:8089/doorbell?Doorbell`. If you use a homebridge-camera-ffmpeg doorbell and never set the URL, set it now, or the camera-ffmpeg doorbell stops ringing.
- When the intercom can't be reached, the wait between reconnect attempts doubles after each failure, up to `maxReconnectDelay`, instead of retrying every `reconnectDelay` seconds forever. A failed reconnect is now always retried (before, an error thrown while setting up could stop the retries).
- Planned reconnects for the registration are logged as `Reconnecting (registration lease refresh …)` instead of a `Device disconnected` warning.
- Requires Node.js 20, 22 or 24 (as Homebridge 2 does). CI also builds and tests on Node 20 and 22.

### Added

- `maxReconnectDelay` (300 s), in the Registration section.
- Tests for the connection lifecycle: reconnect and in-place leases, waiting during a call, the reconnect back-off (47 in all).
- README: the new setting, the trigger URL change, supported Node versions, troubleshooting for an unreachable intercom.

## 2.1.0-beta.6 - 2026-11-08

- No changes to the plugin. The publish workflow checks the release tag with a script, so the log reads "Release tag … matches package.json" instead of printing the failure text.

## 2.1.0-beta.5 - 2026-11-07

### Fixed

- Two viewers opening the live view at the same time each answered the call and set up media twice. They now share one answer and one media setup.
- A media setup that failed halfway was left attached to the call, and the next viewer reused it. It is now cleaned up (the call stays answered, so unlocking still works) and the next viewer tries again.
- A live view whose viewer vanished before sending anything kept streaming forever. The inactivity timer now starts with the stream.
- After a call, the camera kept showing the last video frame until restart. It now goes back to the idle picture after `lastVisitorMinutes`.

### Added

- `liveViewWaitSeconds` (8): if the intercom's media takes longer when a live view opens, the picture is shown instead of the Home app giving up, and media that arrives later with no viewer is ended.
- `lastVisitorMinutes` (5).
- Startup warnings for settings that don't work together: `answer-on-view` or `talkBack` without the camera, and the camera together with a trigger URL (two notifications per ring).
- README: both ways to get a doorbell notification, ffmpeg requirements, camera troubleshooting.
- Tests for two viewers, a failed media setup, keyframe age, the ffmpeg arguments and the warnings (40 in all).

## 2.1.0-beta.4 - 2026-11-07

- Doorbell camera: outside a call it shows a picture that comes with the plugin (a doorbell and "Live video starts when someone rings") instead of a dark frame. `snapshotImage` still overrides it.
- ffmpeg is found automatically in more places: inside homebridge-camera-ffmpeg (scoped package `@homebridge-plugins/...`) and `/usr/local/bin/ffmpeg` (Homebridge Raspberry Pi image).

## 2.1.0-beta.3 - 2026-11-07

- No changes to the plugin. Published with setup-node v6, which removes the `always-auth` warnings from the publish run.

## 2.1.0-beta.2 - 2026-11-07

Experimental features, all off by default.

### Added

- **Doorbell camera** (`camera`): a HomeKit video doorbell that rings by itself and shows the intercom's video and audio during a call, through ffmpeg. Outside a call it shows a still picture (`snapshotImage`).
- **Answer when viewing** (`answerMode: answer-on-view`): opening the camera's live view answers the ring, then requests video and audio as the Comelit app does: UDPM and two RTPC channels, audio and video media requests, VOICESTATUS. Closing the view hangs up. Unlocking during the view opens inside the call.
- **Talk-back** (`talkBack`): the Home app's microphone is sent to the intercom's speaker as G.711 A-law.
- `videoQuality`, `videoCodec`, `ffmpegPath` settings.
- Media timing settings: `mediaStartTimeoutSeconds` (10), `mediaSilenceSeconds` (5), `videoRefreshSeconds` (15).
- The connection now reports channels the intercom opens (name and handle, which were misparsed before) and can route media channels.
- Unknown-channel diagnostics are rate-limited, so media can't flood the log.

### Tested

- Unit tests for RTP, H.264 depacketizing, the keyframe cache, the call's media requests, and media routing.
- The camera streaming against ffmpeg-for-homebridge: synthetic H.264 and A-law in, SRTP video and AAC-ELD audio out, a snapshot from the live keyframe, the still picture without a call, and talk-back from a simulated Home app microphone.
- Not yet on a real intercom.

## 2.0.4 - 2026-11-07 (2.0.x line)

- The fix for lost intercom messages from 2.1.0-beta.1, backported to 2.0.3.

## 2.1.0-beta.1 - 2026-11-07

Rewritten in TypeScript, with the same behavior as 2.0.3: the CTP frames the plugin sends were checked byte for byte against 2.0.3 for a ring, the handshake, renewals, closes, door opens and registration.

### Fixed

- Messages from the intercom could be lost. After the listener had waited a minute without anything arriving, the next message went to that expired wait and was dropped, so after an idle period the first message, possibly a ring, was lost. Rings captured on 2026-11-07 only got through because the intercom sends the INVITE twice. This may also be why rings stopped arriving when the registration was refreshed less often.
- With **Listen for rings** off, a door open no longer waits 10 s for an answer that can't arrive.

### Changed

- Settings are passed through the plugin instead of global variables, so two intercoms in one Homebridge no longer share settings.
- Log prefixes: `zman-call` is now `call:`, and `zman-diag` is now `diag:`.
- The accessory model shown in the Home app is now `ViP door relay` / `ViP doorbell` instead of `6701W`.
- Removed unused video-call code and an unreachable door-open sequence. The untested actuator (gate) path is kept, but no longer reports a confirmed open.

### Added

- Unit tests for the frame encoding, ACK words, rings, door-open answers, the handshake, registration across reconnects, the lock states and the settings defaults, most of them using frames captured from a real intercom.

## 2.0.3 - 2026-11-07

### Fixed

- Accessories were registered again on every reconnect after a fresh install. Homebridge rejected the duplicate, and the ring sensor stopped updating until the next restart. Each accessory is now registered once.
- Unlock reported success even when the intercom refused. The plugin now waits up to 10 s for the intercom's answer: the lock shows Unlocked only once the door actually opens, snaps back to Locked if refused, and the log gives the cause (for example `cause 8, busy`).
- Only an INVITE from the intercom counts as a ring. Other new connections no longer fire a ring or open the unlock window.
- Releases are no longer logged as `door_opened` events.
- The ring window now applies to Unlock only, not Lock.
- The doorbell trigger URL also works with `https`, with a 5 s timeout.

### Added

- Tests built from frames captured from a real intercom, run by CI and before each publish.

## 2.0.2 - 2026-11-07

- Documentation: the README covers every setting, the accessories the plugin creates, migration, the ring-to-open flow and troubleshooting.
- Config editor: every setting has a description, settings are grouped into sections, and host and token are required.
- No changes to how the plugin behaves.

## 2.0.1 - 2026-11-07

- No functional changes. First release published through npm trusted publishing from GitHub Actions, to test the release pipeline and the update in the Homebridge UI.

## 2.0.0 - 2026-11-07

First release as `homebridge-comelit-doorbell`, based on `homebridge-comelit-intercom` 1.1.1.

### Changed

- New package name. The platform name stays `ComelitIntercom`, and accessory IDs keep their original seed, so existing configs and HomeKit accessories carry over.
- The doorbell is a ring sensor (motion sensor) instead of a switch.
- The lock answers HomeKit right away instead of waiting for the door command.
- The plugin no longer registers for push by default (`registerPush`), which had diverted calls away from it.

### Fixed

- CTP acknowledgements now flip the connection id and advance the peer sequence, so the intercom stops retransmitting events.
- The door release is built as a proper OPEN_DOOR packet, sent from the plugin's own address.
- Connections the intercom closes are closed back.
- Rings kept arriving only for a few minutes after connecting. The registration is now refreshed (`leaseRefreshMinutes`, `leaseRefreshMode`).

### Added

- `subaddress`: use a dedicated Comelit user.
- `ringWindowSeconds`: unlock only shortly after a ring.
- `doorbellTriggerUrl`: trigger a camera doorbell (homebridge-camera-ffmpeg) on each ring.
- `leaseRecycleMinutes`, `registerPush`, `reconnectDelay` down to 1 s.
- All settings in the Homebridge config editor.
- Experimental `answerMode`: reply to or answer the incoming call.
- Diagnostic logging (`zman-diag`, `zman-call`).
