<p align="center">
  <img alt="Comelit Doorbell" src="https://raw.githubusercontent.com/zmanuel1234/homebridge-comelit-doorbell/main/branding/homebridge-comelit-doorbell.png" width="100">
</p>

# homebridge-comelit-doorbell

[![npm](https://img.shields.io/npm/v/homebridge-comelit-doorbell)](https://www.npmjs.com/package/homebridge-comelit-doorbell)
[![npm downloads](https://img.shields.io/npm/dt/homebridge-comelit-doorbell)](https://www.npmjs.com/package/homebridge-comelit-doorbell)
[![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-comelit-doorbell.json&style=flat&logo=homebridge&logoColor=white)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge)
[![CI](https://github.com/zmanuel1234/homebridge-comelit-doorbell/actions/workflows/ci.yml/badge.svg)](https://github.com/zmanuel1234/homebridge-comelit-doorbell/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/zmanuel1234/homebridge-comelit-doorbell)](LICENSE)
[![Sponsor](https://img.shields.io/badge/Sponsor-zmanuel1234-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/zmanuel1234)
[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-zmanuel-FFDD00?logo=buymeacoffee&logoColor=black)](https://www.buymeacoffee.com/zmanuel)

Homebridge plugin for **Comelit ViP** Wi-Fi intercoms (6701W / 6741W Mini). It talks the ViP protocol directly on your network (TCP 64100), with no Comelit cloud involved.

- **A HomeKit video doorbell**: rings on all your Apple devices, with the visitor's picture in the notification
- **Answer from HomeKit**: live video, the door's sound and talk-back, like the Comelit app
- **Open the door** from the live view, the lock, the Apple Watch or Siri, allowed only shortly after a ring
- **Doctor mode**: let every visitor in automatically, always or with a HomeKit switch
- Every setting is in the Homebridge config editor; tested on a 6741W (see [tested hardware](#tested-hardware))

It continues [`homebridge-comelit-intercom`](https://www.npmjs.com/package/homebridge-comelit-intercom) 1.1.1 by danimal4326, whose repository is no longer available. See [NOTICE](NOTICE) and [CHANGELOG](CHANGELOG.md).

## Contents

- [Tested hardware](#tested-hardware)
- [Requirements](#requirements)
- [Setup](#setup)
- [What appears in HomeKit](#what-appears-in-homekit)
- [Recommended Home app setup](#recommended-home-app-setup)
- [The settings page](#the-settings-page) (Setup assistant, Recent events)
- [Settings](#settings)
- [How ring and unlock work](#how-ring-and-unlock-work)
- [Migrating from homebridge-comelit-intercom](#migrating-from-homebridge-comelit-intercom) (and [updating from 2.0.x](#updating-from-20x))
- [Troubleshooting](#troubleshooting)
- [Known limits](#known-limits)
- [Development](#development)

## Tested hardware

Tested on a 6741W / 6701W Mini hands-free Wi-Fi (model id `MSVU`, firmware 2.1.0), with Homebridge on a Raspberry Pi (Homebridge image, ffmpeg 7.0.2), plugin 2.1.0 to 2.3.0, and for 2.4.0 also on a 2-apartment kit with an EX-7000HW monitor (firmware 2.1.0) and an EX-DSME entrance panel:

| Feature | Works | Notes |
|---|---|---|
| Rings → HomeKit (ring sensor, doorbell notification) | ✅ | With in-place registration renewal every 2 minutes |
| Door release from HomeKit after a ring | ✅ | Refused outside the ring window. During a ring the plugin answers first (`answer-on-view`, `answer-on-open`) |
| Unlocking during a ring without opening the live view | ✅ | From Control Centre: answers, opens and hangs up; the lock shows Unlocked at once (from 2.3.0; before, about 6 s after the tap), and Locked again if the intercom refuses |
| Visitor's picture in the ring notification | ✅ | Video before answering works; the first picture comes about 3 s after the ring, and HomeKit's picture requests wait for it (none timed out) |
| Doorbell camera: answering by opening the live view | ✅ | |
| Live video | ✅ | 640x240 from the intercom, shown as 4:3; picture after about 2.5 s, about 15–16 frames per second |
| Sound from the door | ✅ | Turned up 12 dB by default; no delay |
| Talk-back | ✅ | About 2 s of delay at the door up to 2.3.0-beta.5; noticeably less from 2.3.0 (by ear at the door, not measured) |
| Unlocking during the call | ✅ | The intercom ends the call about 13 s after the door opens |
| Last visitor's picture | ✅ | Taken at the ring or the start of the call; kept across restarts |
| Lock shows No Response when the intercom is unreachable | ❓ | Covered by the plugin's tests, not yet tried with a real outage |
| Offline sensor | ❓ | New in 2.8.0, off by default; covered by the plugin's tests, not yet tried with a real outage |
| Tiles follow a changed Name | ✅ | 2.8.0-beta.3 on a 6741W: every tile took the new Name after the restart, the lock kept its door's name, and Recent events were carried over |
| Settings page with several intercoms | ❓ | New in 2.8.0; the page's own code is covered by the plugin's tests, not yet tried with a second intercom |
| Doctor mode (always, or with its switch) | ✅ | |
| Next Visitor switch | ❓ | New in 2.2.0: the same open as doctor mode; covered by the plugin's tests |
| Recording rings (HomeKit Secure Video) | ✅ | 2.3.0 betas at the door with a home hub: unanswered rings, calls, quick unlocks and Next Visitor rings (open after 5 s) recorded. The door's sound is in the clips of answered calls (the intercom sends none before answering); the Home app shows the clips at the exact start time. A Wi-Fi stall can still cost a few seconds of the door's sound in a clip |
| Live view without a ring | ✅ | On the EX-7000HW kit, once the entrance panel's address was set to 0 (see [live view without a ring](#live-view-without-a-ring)). Also tried on another 6741W on 2026-11-16 (Homebridge on macOS, ffmpeg 8.0): first picture in the Home app 2.6 s after opening, 37 s of live video at about 16 frames per second, clean hang-up when the view closed; and on a 6741W with firmware 2.1.3. With **Sound in live view without a ring** (2.4.0-beta.2): the entrance heard in the Home app (1,756 sound packets in a 40 s view, none lost) and talk-back heard at the panel, 2026-11-19 |
| Buzzes per unlock | ❓ | New in 2.4.0, off by default (1 buzz); tried on another installation with an entrance behind two doors; covered by the plugin's tests |
| Gate / actuator output | ✅ | On a 6741W (#59, 2.4.0-beta.6): opens with no call, during an answered ring, while it rings before anyone answers, and during a live view without a ring. Actuators never confirm, so the log says `open sent (an actuator gives no confirmation)`. During a ring it didn't open before 2.4.0. Shown as a switch (2.7.3): opens on the first press without a ring, and the switch goes back to Off |
| Sound in live view without a ring | ✅ | **Always** and **When you talk** on the EX-7000HW kit and on a 6741W with firmware 2.1.3 (#58): the entrance heard in the Home app and talk-back heard at the panel. With **When you talk**, the picture pauses about 5 s when the microphone turns the sound on |
| Unlocking during a live view without a ring | ✅ | EX-7000HW kit: the view's call pauses, the door opens, the view comes back after about 7 s (the panel refuses an open while in a call with the plugin). On a 6741W (#59, 2.4.0-beta.6): the Entrance lock and the Actuator both opened and the view came back; before 2.4.0, no open worked during the view. In a view with sound (EX-7000HW kit): the picture and sound come back, then the panel ends the view a few seconds after the door opens, as it does for an answered ring |
| A ring during a live view without a ring | ✅ | EX-7000HW kit: the panel ends the plugin's call at once and rings the flat; HomeKit and the Comelit app notify, and opening the view answers the ring |
| Phones stop ringing when HomeKit answers | ❓ | Expected (the intercom gives the call to whoever answers), not yet observed |

Other ViP devices may work. You'll find the model id and firmware on the intercom's web page, under **Device info**. Please open an issue with them, whether it works or not.

## Requirements

- Homebridge 2 (2.0.0 or later) and Node.js 22 (22.19 or later), 24 or 26
- The intercom on your local network, ideally with a fixed IP address
- **A Comelit user of its own for Homebridge.** If Homebridge shares a user with a phone, the intercom delivers each call to only one of them.
- For a HomeKit doorbell notification, one of:
  - the plugin's own **doorbell camera**, which needs ffmpeg with the `libfdk_aac` encoder. The Homebridge Raspberry Pi image has it (`/usr/local/bin/ffmpeg`, ffmpeg 7.0), and so does the ffmpeg-for-homebridge package (ffmpeg 7.0 or 8.0, depending on its version). Video is checked with ffmpeg 7.0.2 and 8.0.
  - a still-image doorbell camera from [homebridge-camera-ffmpeg](https://github.com/homebridge-plugins/homebridge-camera-ffmpeg) (step 4 below)

## Setup

### 1. Create a Comelit user for Homebridge

1. Open the intercom's web page, `http://<intercom-ip>:8080`, and sign in with the installer password.
2. Open **Users** and add a user of type **Apps** for Homebridge. Note its row number (`#3`, for example). That number is the **sub-address**.
3. **Activate it once** with the Comelit app, on any phone or tablet, using the code that the intercom's web page shows for that user. The intercom only creates the user's token at activation: a user that was never activated has none, and the plugin can't log in with it. Afterwards, delete the app from that device or sign out, but **don't deactivate or delete the user** on the intercom, or its token stops working. Nothing else may use this user: if a phone keeps it, the intercom delivers each call to only one of them.
4. On the intercom's web page, open **Backup/Restore**, click **Make Backup**, then click the new file in the list (the highest number, e.g. `000002.tar.gz`) to download it. Your browser may save it as `.tar.gz` or `.tar`: both work. A backup made earlier may not have your Homebridge user yet, so make a new one. In the plugin's settings, click **Token from a backup** in the Setup assistant and choose that file: it lists the users that have a token (row and description; no codes for activating the app, no emails), and **Use this** fills in the token and user row. The file is read on Homebridge and not kept. Then click **Test connection**: a backup can be older than the intercom's current settings.

   By hand instead: open the archive; `etc/comelit/users.cfg` inside is compressed again (gzip), so unpack it too. Your user is the line `mspUsersMap.0.<row number>`, and its token is the 32-character value in the `9:4:"…"` field.

Treat the token like a password: don't post it in issues or screenshots. To revoke it, delete the user on the intercom and create a new one.

### 2. Install

In the Homebridge UI, search **Plugins** for `homebridge-comelit-doorbell` and install it. Or run:

```bash
npm install -g homebridge-comelit-doorbell
```

### 3. Configure

Open the plugin's settings. The **[Setup assistant](#the-settings-page)** at the top finds the intercom (**Find my intercom**), reads the token from a backup (**Token from a backup**) and checks everything step by step (**Test connection**).

Fill in **Intercom IP address**, **User token** and **User row number**, test, then save. The equivalent JSON:

```json
{
  "platform": "ComelitIntercom",
  "name": "Comelit Intercom",
  "host": "192.168.1.50",
  "token": "0123456789abcdef0123456789abcdef",
  "subaddress": 3
}
```

Everything else has working defaults. Running the plugin as a **child bridge** is recommended.

### 4. Doorbell notification (recommended)

HomeKit only sends a proper doorbell notification for a doorbell camera. There are two ways to get one:

- **The plugin's own doorbell camera** (recommended): turn on **Doorbell camera with live video**. It rings in HomeKit by itself and, with `answerMode: answer-on-view`, shows the intercom's video during a ring. See [the doorbell camera](#doorbell-camera). Leave the trigger URL below empty, or each ring gives two notifications.
- **A still-image camera from homebridge-camera-ffmpeg**, triggered by this plugin:

1. In camera-ffmpeg, turn on its local HTTP server (`porthttp`, for example 8089, with `localhttp: true`), and add a camera named `Doorbell` with **doorbell** enabled.
2. Set this plugin's **Doorbell camera trigger URL** to `http://localhost:8089/doorbell?Doorbell`. It is empty by default, so nothing is called until you set it.
3. In the Home app, put the **door lock** in the same room as the **Doorbell** camera. When you expand the doorbell notification, the lock then appears under the picture and you can unlock from there.

## What appears in HomeKit

| Accessory | HomeKit type | Notes |
|---|---|---|
| One lock per door | Lock | Read from the intercom's door list, with the names set on the intercom. **Unlock** opens the door. After a tap the lock shows Unlocked for 3 seconds, then Locked again. Outside a call the intercom confirms the open; inside a call it doesn't reply, so Unlocked there means the open was sent and not refused (the log says which). Extra taps while an open is on its way are ignored. If the intercom refuses, it goes straight back to Locked and the log says why. If the intercom has been unreachable for more than 30 s, the lock shows **No Response** in Home until the connection is back. |
| Doorbell (named after **Name**) | Motion sensor | Detected for 5 seconds on every ring. Use it in automations. Shows **No Response** while the intercom has been unreachable for more than 30 s, like the lock. |
| RTSP cameras listed on the intercom, if any | Motion sensor | Placeholder only: no video yet. Their RTSP URL is written to the log. No Response while the intercom is unreachable, as above. |
| Offline sensor (named **Name** + `Offline`), only with **Add an Offline contact sensor** on | Contact sensor | Open while the intercom has been unreachable for 2 minutes, Closed again once it is back. Turn on its notifications in the Home app to hear when the intercom goes away. |
| Doctor mode switch (named **Name** + `Doctor Mode`), only with **Doctor mode** set to *With a HomeKit switch* | Switch | While on, every ring opens the door. Keeps its state across restarts. See [doctor mode](#doctor-mode). |
| Next Visitor switch (named **Name** + `Next Visitor`), only with **Next Visitor switch** on | Switch | While on, the next ring opens the door, then it turns itself off. See [next visitor](#next-visitor). |
| Doorbell camera (named **Name** + `Camera`), only with **Doorbell camera** on | Video doorbell | Rings in HomeKit and shows the intercom's video and audio during a call. See [the doorbell camera](#doorbell-camera). With **Record rings** on, it also has a motion sensor, which is on while a ring is recorded. |

Every accessory's **Firmware** row in Home and Eve shows the intercom's firmware (read from the intercom after it connects, when it is a plain number such as 2.1.0). The Model row stays the part it is (ViP door relay, ViP doorbell, and so on), since the intercom's own model id (such as `MSVU`) says little.

**Names.** The tiles are named after **Name** (the doorbell sensor, the camera, the switches and the Offline sensor) and after the doors' names on the intercom (the locks). When you change **Name**, or rename a door on the intercom, the tiles take the new name after the restart: set **Name** to `Intercom`, say, and they become *Intercom*, *Intercom Camera*, *Intercom Doctor Mode* and so on. A tile you rename in the Home app from this version on keeps your name. A tile you renamed there *before* this version takes the new name at the first change (the plugin can't see that name): rename it again in Home afterwards if you want to keep yours. The first start of this version only notes the names: the update itself renames nothing. Recent events move with the **Name** (from the second start of this version on: change the Name only after it has run once).

Without the doorbell camera, the plugin's own doorbell accessory doesn't produce a HomeKit doorbell notification. Use the camera doorbell from step 4 for that.

## Recommended Home app setup

For the fewest taps when someone rings (with **Doorbell camera** on and **Answer the ring** set to `answer-on-view`):

- **Room:** put the doorbell camera and the Comelit lock in the same room, and keep other accessories out of it. The live view and the expanded notification show that room's accessories under the picture, so the lock is one tap away.
- **Notifications** (Home app → the camera → settings): keep the doorbell notification on. Turn off notifications for the plugin's ring sensor (the motion sensor named after **Name**), or each ring notifies twice.
- **Banners** (iPhone Settings → Notifications → Home): *Persistent* keeps the ring on screen until you act; *Time Sensitive* lets it through Focus modes.
- **Opening without the video:** add the Comelit lock to Control Centre or the Lock Screen, or use the Apple Watch or Siri ("unlock" followed by the lock's name). During a ring the plugin answers, opens and hangs up by itself.
- **Chime and TV:** a HomePod can play a chime when the doorbell rings, and an Apple TV can show the camera in a corner of the screen; both are turned on in the Home app's settings.
- **Expected visitors:** turn on the **Next Visitor switch** setting, then turn the switch on by hand, by Siri, or from a Home automation: the next ring opens the door and the switch turns itself off. For an afternoon of guests, set **Doctor mode** to *With a HomeKit switch* instead, and turn it off afterwards.

## The settings page

The plugin's settings have two tabs: **Settings** (the Setup assistant, then all the usual settings) and **Recent events**. Both follow Homebridge's light or dark theme.

![The Setup assistant after Find my intercom and Test connection](https://raw.githubusercontent.com/zmanuel1234/homebridge-comelit-doorbell/main/docs/settings-page.png)

### Setup assistant

It only reads from the intercom (it signs in and asks for its information and configuration, like the Comelit app); nothing there is changed. It works on the settings as the form has them, saved or not.

- **Find my intercom**: searches the network (Comelit devices answer an `INFO` search on UDP port 24199) and lists what answers, with model, firmware and ViP address. **Use this** fills in the IP address. Nothing found: Homebridge may be on another network or VLAN than the intercom; enter the IP address by hand.
- **Test connection**: checks, one line each, the settings, reaching the intercom, the token, the intercom's model and firmware, its doors and entrance panel, the user row the token belongs to (**Use user row N** fixes a wrong one; empty is fine) and, with the camera on, that ffmpeg runs and has what the camera needs (`libx264` and the video encoder set, `libfdk_aac` for sound, and `pcm_alaw` for talk-back). A failed line says what to do.
- **Token from a backup**: choose a backup of the intercom's settings (its web page: **Backup/Restore → Make Backup**, then download it; `.tar.gz`, or `.tar` if your browser unpacked it). It lists the users that have a token, by row and description; **Use this** fills in the token and user row. The users' codes for activating the Comelit app, and their email addresses, are never shown, and the file isn't kept. A backup can be older than the intercom's settings: run **Test connection** afterwards.
- **Copy diagnostics** (after a test): a report to paste into an issue. The token, passwords, codes, serial numbers, MAC addresses and URLs are removed; door and user names stay, so check it before posting.

Changes made by **Use this** and **Use user row** are in the form only until you click **Save**.

### Several intercoms

**Add an intercom** (next to the tabs) adds a block for another intercom and shows it; with more than one, a menu there chooses which intercom the settings, the Setup assistant and Recent events show, and **Remove** (click twice) removes the one shown. Nothing is kept until you click **Save**. Each intercom needs its own **Name** and its own child bridge: after saving, open **Child Bridge Config** in the plugin's menu on the Plugins page. The page says so while either is missing.

### Recent events

![The Recent events tab](https://raw.githubusercontent.com/zmanuel1234/homebridge-comelit-doorbell/main/docs/recent-events.png)

What Homebridge saw and did: rings; door opens and what opened them (HomeKit, Doctor Mode, Next Visitor); actuators shown as a switch or light being pressed (not counted as a door open); unlocks it refused or ignored (↩️, **Ignore repeated unlocks for**) and opens that failed; live views (how long, or no video and why; after a ring, whether the view came back once the intercom ended the call); Doctor Mode and Next Visitor turning on and off; the connection to the intercom; Homebridge starting the plugin. Each ring says what followed it within two minutes: viewed, opened and how long after, or *not opened by Homebridge*.

- Choose Today, Yesterday, Last 7 days, Last 30 days or All kept; **Copy** copies the list.
- Kept for 30 days (**Recent events: keep (days)** under Advanced, `eventHistoryDays`, 1–365; at most 2,000 events) in `comelit-doorbell-events.json` in Homebridge's storage folder (a second intercom with another name gets its own file), so they survive restarts and log trimming. The file holds times, door names and what happened, so it shows when the door was used; it holds no token, codes or IP addresses.
- Only what Homebridge sees: an open from an indoor monitor, a neighbour's monitor, the concierge or a key at the door isn't there, nor a ring for another flat.

## Settings

In the config editor, settings are grouped as below: the first three groups are open, the others are folded away. Talk-back and the notification picture only show with the doorbell camera on, and the doctor mode delay only with doctor mode or the Next Visitor switch on. JSON keys are shown in brackets.

In JSON, numbers may also be written as plain text (`"subaddress": "3"`). A value that isn't valid (not a number, outside the limits the config editor allows, or not one of its choices) is replaced by its default, and the log says so at startup (`… is not valid, using …`). `true`/`false` may also be written as text. For **Unlock allowed for** that means the 90 s window is kept: only an explicit `0` allows unlocking at any time. At startup the log also shows a one-line summary of the settings in use (`Settings: …`), without the token.

### Intercom

| Setting | Default | Description |
|---|---|---|
| Name (`name`) | `Comelit Intercom` | Platform name in the log, and the Doorbell accessory's name when first created |
| Intercom IP address (`host`) | required | Local IP of the Comelit monitor or Extender |
| User token (`token`) | required | 32-character token of Homebridge's Comelit user |
| User row number (`subaddress`) | the device's default | Row number (#) of that user. Strongly recommended. |

### Doorbell camera and answering

| Setting | Default | Description |
|---|---|---|
| Doorbell camera with live video (`camera`) | `false` | Adds the doorbell camera. See [below](#doorbell-camera). |
| Answer the ring (`answerMode`) | `off` | See [below](#answering-the-ring). `off`, `handshake`, `answer-on-open` or `answer-on-view`. |
| Talk back from the Home app (`talkBack`) | `true` | Sends the Home app's microphone to the intercom's speaker during a live view (on by default since 2.1.0). Set to `false` to hide the microphone button. |
| Visitor's picture in the ring notification (`ringPreview`) | `true` | On a ring, gets the visitor's picture from the intercom before anyone answers, so the notification shows who is at the door instead of an older picture. It doesn't answer the call: the phones and the monitor keep ringing. The intercom's first picture comes about 3 s after the ring, so a picture HomeKit asks for in the first 7 s waits for it. The 6741W starts every call with two pictures about 1 s apart, and after a quiet spell of hours the first is an old one, from the night before, say: the plugin skips the first (from 2.3.3; before, the first ring of the day could show the street from the previous evening), so the picture is the one from about 4 s after the ring. If that first picture is empty (black, the camera not ready yet), the plugin waits for the next one, usually about 6 s after the ring, up to 7 s, rather than send a black picture; if none comes in time (or the scene is so dark that every picture is nearly empty), the notification shows the earlier visitor's picture. With debug mode on, the `Ring preview: …` lines say whether it worked, and which picture HomeKit got. Needs the doorbell camera, **Answer the ring** (or doctor mode) not `off`, since the plugin must follow the call, and **Show the last visitor for** above 0. If the intercom sends no picture before an answer, the log says so (`Ring preview: no video before answering`); turn this off then. |
| Live view without a ring (`liveViewWithoutRing`) | `false` | Opening the doorbell camera's live view when nobody is ringing calls the entrance panel, as the Comelit app's camera button does, and shows its video (video only unless **Sound in live view without a ring** is on). Closing the view hangs up. Off: outside a call, the camera shows a picture. Needs the doorbell camera, **Listen for rings**, the monitor in Kit mode (S3 DIP 1 ON) and the entrance panel at address 0 (on an EX-DSME, DIP 1–3 OFF). If the Comelit app's Entrance button can't show the entrance without a ring, this can't either. See [live view without a ring](#live-view-without-a-ring). |
| Sound in live view without a ring (`liveViewSound`) | `off` | Needs **Live view without a ring**. `off`: video only. `talk`: the view starts silent; turning on the Home app's microphone hangs up and calls the panel again with sound (the panel only opens the sound when a call starts), so the picture pauses for about 5 s, your first 2 s or so are lost and the entrance is heard a few seconds later. `always`: sound from the start. With sound, the call is answered as a ring is: the Home app hears the entrance (tap its speaker icon) and, with **Talk-back**, the door hears you while the Home app's microphone is on; the panel's microphone then stays open until the view closes (turning the Home app's microphone off doesn't close it). `true` and `false` (from a 2.4.0 beta) mean `always` and `off`. |
| Reconnect live views after the call ends (`reconnectSeconds`) | `45` | New in 2.11.0. Needs **Live view without a ring** and **Answer the ring** at `answer-on-view` (in the other modes a live view never shares the ring's call, so there is nothing to reconnect). The intercom ends a ring's call by itself (about 13 s after the door opens), which used to end the live view on every device. Now the views stay open on the last picture, and the plugin calls the entrance panel again once it takes a new call (about 20 s after one ends; then every 5 s), up to this many seconds after the call ended: every device still watching gets the live picture back by itself, and a live view opened meanwhile joins them instead of failing. The reconnected view is a live view without a ring (its own limits apply: the panel ends it after about 30 s). 1 to 24 count as 25 (the panel takes no new call for about 20 s, so less could never work; the log says so). `0`: the live views end with the call, as before. See [live views after a ring](#live-views-after-a-ring). |
| Record rings (`recording`) | `false` | Records each ring as a HomeKit Secure Video clip, with sound, from the intercom's first picture until the call ends or the video stops (rings that doctor mode or Next Visitor open: only up to the open, unless **Recording: keep going after the door opens** is on). See [recording rings](#recording-rings-homekit-secure-video). Needs the doorbell camera, a home hub and iCloud+. Works with any **Answer the ring** setting: the plugin follows the call without answering it. |
| Recording: keep going after the door opens (`recordAfterOpen`) | `false` | Experimental, new in 2.10.0. Needs **Record rings**. When the door is opened from HomeKit during a ring with no live view open (the lock, with **Answer the ring** at `answer-on-open` or `answer-on-view`; doctor mode; Next Visitor), the call stays up and the plugin starts its video for the clip, so the clip goes on until the intercom ends the call (about 13 s after the open), the video stops, or 60 s, and shows who comes in. The lock only opens inside a ring with **Answer the ring** at `answer-on-open` or `answer-on-view`, so with `off` or `handshake` this applies to doctor mode and Next Visitor only. Off: the call is hung up after the open, as the Comelit app does, and the clip ends there. While the call is up, the entrance panel is busy and its sound is open (as in an answered call); extra buzzes (**Buzzes per unlock**) go inside the call. See [recording rings](#recording-rings-homekit-secure-video). |
| Recording: include the reconnected live view (`recordReconnect`) | `false` | New in 2.11.0. Needs **Record rings**, **Live view without a ring**, **Answer the ring** at `answer-on-view` and **Reconnect live views after the call ends**. The ring's clip goes on with the reconnected live view, until its last viewer closes it, the panel ends that call, or the clip's 3-minute limit; the wait in between shows the last picture. Only when someone is still watching when the ring's call ends. Off: the clip ends when the ring's call ends. |

### Unlocking

| Setting | Default | Description |
|---|---|---|
| Unlock allowed for (`ringWindowSeconds`) | `90` | Seconds after a ring during which HomeKit may unlock. A live view without a ring that shows the entrance counts like a ring: unlocking is allowed while it shows the live picture and for this many seconds after. While such a view is open on any device (an iPad left on the camera, say), Siri and automations can unlock too. `0` allows unlocking at any time. |
| Ignore repeated unlocks for (`duplicateUnlockSeconds`) | `10` | New in 2.11.0. An unlock from HomeKit this many seconds or less after the door opened (from HomeKit, doctor mode or Next Visitor) only shows Unlocked again: no second open is sent, the log says `unlock ignored` and Recent events lists it as ↩️ ignored. For several phones unlocking for the same visitor, or a second tap while the live view shows nothing yet. Counted from a confirmed open: the lock's own opens after any extra buzzes (**Buzzes per unlock**), doctor mode and Next Visitor from their first buzz; an entrance open the intercom didn't confirm doesn't count, so a retry still goes through. A new ring starts fresh: another visitor's unlock is never ignored. `0`: every unlock opens. |
| Buzzes per unlock (`openRepeat`) | `1` | How many times each unlock sends the door release (1–5), for an entrance behind two doors: the first buzz opens the street door, the next ones the inner door while you walk to it. Applies to every unlock from HomeKit (the lock tile, the doorbell notification, Siri, the Apple Watch) and to doctor mode and Next Visitor. The lock shows Unlocked until the last buzz. If the first buzz is refused, no more are sent; a later one that fails is logged and the rest still follow. |
| Time from one buzz to the next (`openRepeatSeconds`) | `6` | Seconds from the start of one buzz to the start of the next (1–15). Include the buzz itself, about 3 s on many installations: 6 s gives a 3 s buzz and a 3 s break. |

### Let visitors in automatically

| Setting | Default | Description |
|---|---|---|
| Doctor mode: open the door on every ring (`doctorMode`) | `off` | `off`, `always`, or `switch` (only while a HomeKit switch is on). See [doctor mode](#doctor-mode). |
| Doctor mode and Next Visitor: open after (`doctorModeDelaySeconds`) | `2` | Seconds between the ring and opening (0–30). With **Record rings** on, 8 or more gives a clip of who comes in. Turning the switch off cancels the open until the door is actually opened (about 1 s after this delay; if the call was already answered for the open, it is then hung up, unless a live view is showing it). |
| Doctor mode: turn off after (`doctorModeMinutes`) | `120` | With `switch`: the Doctor Mode switch turns itself off after this long (0–1440 minutes; `0`: never). |
| Next Visitor switch (`nextVisitorSwitch`) | `false` | Adds a switch that lets the next visitor in, then turns itself off. See [next visitor](#next-visitor). |
| Next Visitor: turn off after (`nextVisitorMinutes`) | `120` | If nobody rings, the switch turns itself off after this long (1–1440 minutes). |

### Sensors

| Setting | Default | Description |
|---|---|---|
| Add an Offline contact sensor (`offlineSensor`) | `false` | A contact sensor that is Open while the intercom has been unreachable for 2 minutes, and Closed once it is back. |
| Doctor mode: add a contact sensor (`doctorModeSensor`) | `false` | With `switch`: a contact sensor that is Open while doctor mode is on, for Home app notifications. |
| Next Visitor: add a contact sensor (`nextVisitorSensor`) | `false` | A contact sensor that is Open while the Next Visitor switch is on, for Home app notifications. |

### Picture and sound

| Setting | Default | Description |
|---|---|---|
| Video quality (`videoQuality`) | `sd` | `sd` asks for 320x240, `hd` for up to 800x480. A 6741W sends 640x240 either way (its camera's format), which the plugin shows as 4:3. |
| Turn up the sound from the door by (`doorVolume`) | `12` | dB of gain on the intercom's audio (its microphone is quiet). 12 dB is about 4 times as loud; loud sounds are limited so they don't distort. `0`: as the intercom sends it. |
| Show the last visitor for (`lastVisitorMinutes`) | `5` | After a call, the camera's picture, and its live view outside a call, show the last visitor this long, then the idle picture. The picture is taken at the ring (with **Visitor's picture in the ring notification** on), or when a live view of the call starts, while the visitor waits at the panel. It is saved in Homebridge's storage folder (`comelit-last-visitor.h264`), so it survives a restart. While a live view shows it, a copy is kept in the `comelit-doorbell` folder there and removed when the view ends. `0`: always the idle picture. |
| Picture when there is no call (`snapshotImage`) | built-in picture | A JPEG shown when no call is in progress. Empty, or a file that doesn't exist: the picture that comes with the plugin (`assets/doorbell-idle.jpg`). A missing file is named in the log once. |

### Advanced

The intercom only routes rings to a registration for a few minutes, so the plugin refreshes it regularly. A refresh that needs a full reconnect waits while a call is answered (live view or `answer-on-open`), so it can't cut the call (for at most 10 minutes); in-place renewals carry on as usual.

| Setting | Default | Description |
|---|---|---|
| ViP port (`port`) | `64100` | Leave as is |
| Listen for rings (`enableNotifications`) | `true` | Keeps a connection open to receive rings. Turned off, no ring is seen, so the lock refuses to open unless **Unlock allowed for** is `0` (the log warns at startup). |
| Doorbell camera trigger URL (`doorbellTriggerUrl`) | empty | Called on every ring, e.g. `http://localhost:8089/doorbell?Doorbell` for a homebridge-camera-ffmpeg doorbell. Leave empty if you don't use one, or if you use this plugin's doorbell camera. |
| Register as a push device (`registerPush`) | `false` | Original behavior. Leave off: it diverts calls away from Homebridge. |
| Video encoder (`videoCodec`) | `libx264` | ffmpeg encoder for HomeKit, e.g. a hardware encoder your ffmpeg has. `copy` isn't possible: the intercom's video needs new timestamps and its 4:3 shape restored, so it is re-encoded; `copy` falls back to `libx264` with a warning. |
| ffmpeg path (`ffmpegPath`) | auto | Empty: ffmpeg-for-homebridge (on its own or inside homebridge-camera-ffmpeg), then `/usr/local/bin/ffmpeg` (Homebridge Raspberry Pi image), then `ffmpeg` from the path |
| Registration refresh mode (`leaseRefreshMode`) | `inplace` | `inplace`: renew on the open connection, with no gap (default since 2.1.0). `reconnect`: drop and reopen the connection, within 2 s (rings in that gap are missed; a ring during the few seconds of re-registration is kept). |
| Registration refresh interval (`leaseRefreshMinutes`) | `2` | Minutes between refreshes. 2 is proven; longer intervals may miss rings. |
| Full reconnect every (`leaseRecycleMinutes`) | `50` | In `inplace` mode, still reconnect fully this often. With **Listen for rings** off, the only reconnect. |
| Network: retry after (`reconnectDelay`) | `10` | Seconds to wait after the connection drops. Planned reconnects for the registration wait at most 2 s. |
| Network: longest retry wait (`maxReconnectDelay`) | `300` | If the intercom can't be reached, the wait doubles after each failed attempt (10, 20, 40 … s) up to this many seconds. It goes back to **Network: retry after** once connected. |
| Recent events: keep (`eventHistoryDays`) | `30` | How many days the **Recent events** tab keeps (1–365; at most 2,000 events). |

### Troubleshooting (settings)

The defaults follow what was measured on a 6741W; change them only to troubleshoot.

| Setting | Default | Description |
|---|---|---|
| Wait for the first video or audio (`mediaStartTimeoutSeconds`) | `10` | After answering, hang up if nothing arrives within this time |
| End the call after media stops for (`mediaSilenceSeconds`) | `5` | Treat the call as over when video and audio stop for this long |
| Repeat the video request every (`videoRefreshSeconds`) | `15` | The intercom stops sending video about 35 s after a request |
| Live view: wait for the intercom's video at most (`liveViewWaitSeconds`) | `8` | When the live view opens, wait this long for the intercom's media, then show the picture (the Home app gives up on slow streams) |
| Save each call's video and audio to (`mediaCaptureDir`) | empty | For troubleshooting only. A folder where each call's raw media is saved, once however many devices watch it: the intercom's video (`.h264`) and audio (`.alaw`), and your talk-back (`-talkback.alaw`). The last 10 calls are kept. About 3–5 MB per minute. It also keeps the picture each ring's notification got, as HomeKit received it (`ring-<time of the ring>.jpg`, last 10 rings; the log says whether it was this ring's picture, an earlier visitor's or the idle one). |

## How ring and unlock work

1. Someone rings. The intercom calls every registered receiver at once: the wall monitor, the Comelit apps and Homebridge.
2. The plugin activates the Doorbell motion sensor, and the HomeKit doorbell notification arrives: from the plugin's doorbell camera if it is on, or from the camera-ffmpeg doorbell through the trigger URL if that is set.
3. During **Unlock allowed for** (90 s by default), anyone in your Home can unlock from the notification or from the lock tile. Outside that window, HomeKit shows the unlock as failed and the log says `Open refused`.

### Answering the ring

While a call is ringing and nobody has answered, the intercom refuses a door release from any device that didn't answer (it replies *busy*). The Comelit app works because it answers first. `answerMode` lets the plugin do the same:

| Value | Behavior |
|---|---|
| `off` | The plugin never takes part in the call. Unlocking during a ring is refused as busy. |
| `handshake` | The plugin replies to the call without answering it, for testing. Phones keep ringing. |
| `answer-on-open` | Unlocking from Home answers the ring, opens the door inside the call, then hangs up. Like answering on a phone, the other devices should stop ringing. An actuator (a second door or gate output) opens with its own command instead and doesn't answer the ring. |
| `answer-on-view` | Opening the doorbell camera's live view answers the ring and shows the intercom's video and audio; unlocking then opens inside that call. Closing the view hangs up. Unlocking during a ring **without** the live view (from the notification, the Watch, Control Centre or Siri) answers the call, opens the door and hangs up. Needs the doorbell camera. |

Every message of the call is logged with the prefix `call:` at debug level: turn on **debug mode** for the child bridge to see them.

### Actuators as a switch or light

Each actuator the intercom has (a relay such as a gate or the stair light) shows as a **lock** by default, which opens only after a ring, like the entrance. For a relay that isn't a door, list it under **Actuators shown as a switch or light** (`actuators`), with its name as the intercom gives it. **Test connection** in the Setup assistant lists them, marked `[actuator]`.

```json
{ "actuators": [{ "name": "Stair light", "type": "light" }] }
```

- **`switch`** shows a switch, and **`light`** a light (Siri's "turn on the lights" then presses it too). Turning it on sends the actuator's command at any time, with no ring needed, as the Comelit app's button does. It shows On for a moment, then Off; the relay's own timer decides how long the light stays on.
- HomeKit asks for no confirmation for a switch or light, and doctor mode and Next Visitor never use one. So **only use it for lights and other things that aren't doors**.
- Changing an actuator from lock to switch or light, or back, makes it a new accessory in Home: set its name, room and place again, and automations that used it need to be set up again. This is on purpose, so HomeKit forgets the lock and its automations.
- A name that matches no actuator is reported in the log, with the actuators the intercom has.

### Doctor mode

Like the door of a doctor's office: when someone rings, the plugin answers the call and opens the first door by itself, after **Doctor mode: open after** seconds (2 by default). **Anyone who rings gets in**, so use it only while you expect visitors.

- **Always on** (`"doctorMode": "always"`): every ring opens the door until you change the setting. The log warns about it at startup.
- **With a HomeKit switch** (`"doctorMode": "switch"`): adds a **Doctor Mode** switch. Every ring opens the door only while it is on, so you can turn it on by hand or with a HomeKit automation (for example during opening hours) and off again. It turns itself off after **Doctor mode: turn off after** minutes (2 hours by default; `0` keeps it on until you turn it off). It starts off and keeps its state and time limit across restarts.

**Notifications.** The Home app can't notify you about a switch, but it can about a sensor. Turn on **Doctor mode: add a contact sensor** (`doctorModeSensor`): the Doctor Mode accessory gets a contact sensor that is **Open** while doctor mode is on and **Closed** while it's off. In the Home app, open the sensor's settings and turn on **Status and Notifications**. You then get a notification when doctor mode turns on, and when it turns off, including by its time limit. No dummy accessories needed. (The Home app may show the switch and the sensor as one tile: **Show as Separate Tiles** splits them.)

How it works: during an unanswered ring the intercom refuses door opens (*busy*), so the plugin answers the call, opens the door inside it and hangs up, as the Comelit app does when you answer and open. The phones should stop ringing when it answers (not yet observed). If someone answers on a phone first, it doesn't open. It works with any **Answer the ring** setting, including `off`, and needs **Listen for rings**. The HomeKit doorbell notification and the ring sensor still fire, and the lock shows Unlocked for a moment. Turning the switch off during the seconds before the open cancels the open. Log lines start with `Doctor mode:`.

### Next visitor

For one expected visitor (a delivery, a cleaner, a guest), turn on the **Next Visitor switch** setting. It adds a **Next Visitor** switch to HomeKit, separate from doctor mode:

- **Turn it on** by hand, by Siri, or from a Home automation. Renaming it in the Home app to something short (for example *Next Visitor*) makes it easy to say: "Hey Siri, turn on Next Visitor". The log says until when it stays on.
- **The next ring after you turn it on opens the door**, the same way as doctor mode (answer, open, hang up, after **open after** seconds), and the switch **turns itself off**. Later rings ring normally. Turning it off during those seconds cancels the open.
- **If nobody rings**, it turns itself off after **Next Visitor: turn off after** minutes (2 hours by default).
- **If the open doesn't go through** (the intercom isn't reachable, or someone answered on a phone first), the switch **stays on** for the next ring.
- With **doctor mode** also on, a ring opens the door once, and the Next Visitor switch counts as used.
- **Notifications:** **Next Visitor: add a contact sensor** (`nextVisitorSensor`) adds a contact sensor that is Open while the switch is on and Closed once it turns off (the visitor was let in, or nobody rang in time). Turn on its notifications in the Home app, as for doctor mode.
- It keeps its state and its time limit across restarts. Log lines start with `Next visitor` (`Doctor mode and Next visitor` with both on).

### Doorbell camera

With **Doorbell camera** on, the plugin adds a video doorbell to HomeKit:

- **It rings by itself.** You no longer need the homebridge-camera-ffmpeg doorbell, and you can clear the trigger URL.
- **Live video needs a call.** The intercom only sends video and audio inside a call, so set **Answer the ring** to `answer-on-view`. Opening the live view during a ring then answers it, like pressing Answer in the Comelit app, and the other devices stop ringing. Outside a call, the camera shows a still picture, unless **Live view without a ring** is on (below).
- **Talk-back** (on by default) sends the Home app's microphone to the intercom's speaker: tap the microphone button in the live view.
- **ffmpeg is required**, with the `libfdk_aac` encoder for HomeKit audio. The one bundled with homebridge-camera-ffmpeg (ffmpeg-for-homebridge) has it. Checked with ffmpeg 7.0.2 (Homebridge Raspberry Pi image) and 8.0.

The media setup follows what the Comelit app does for an outgoing call (two RTPC channels, audio and video requests, a voice-status message). Live video, the intercom's audio, talk-back and unlocking during the call work on a 6741W with the Homebridge Raspberry Pi image's ffmpeg 7.0.2. With debug mode on, the `call:` lines count the video and audio packets received. Every live view ends with a `Doorbell camera: live view summary` line at normal level.

#### Live view without a ring

The Comelit app's camera button shows the entrance at any time: the app calls the entrance panel. With **Live view without a ring** (`liveViewWithoutRing`) on, opening the doorbell camera's live view when nobody is ringing does the same:

- The plugin calls the panel (the first entrance in the intercom's address book), asks for its video as for an answered ring, and shows it. Closing the view hangs up.
- **The monitor must be in Kit mode** (S3 DIP switch 1 ON, on the back of the 6741W). Per the [6741W manual](https://staticpro.comelitgroup.com/storage/2024/05/45130/mt-6741w-6741w-bm-en.pdf) ("Building mode, Kit mode"), self activation, which is what the app's camera button uses, only works in Kit mode; in Building mode the panel doesn't take the call and the view shows the picture. Kit mode is only possible in smaller systems (for example up to 20 internal units with a 1210/1210A power supply), so ask your installer before changing it.
- **Video only by default.** **Sound in live view without a ring** (`liveViewSound`) adds the sound, answered exactly as a ring is: the Home app hears the entrance (it starts muted: tap the speaker icon), and with **Talk-back** the door hears you when the Home app sends your voice, which it only does while its microphone is on. The panel only opens the sound while a call is being set up (a voice status sent later in the call is ignored), so there are two ways to have it:
  - **When you talk** (`talk`): the view starts silent. When you turn on the Home app's microphone, the plugin hangs up the silent call and calls the panel again, this time with sound, keeping the same live view. The picture pauses for about 5 s (about 2 s to set up the new call, then the panel's first keyframe), what you say in the first 2 s or so is lost, and the entrance is heard a few seconds after that. If the panel doesn't take the new call (three tries), the live view ends and the log says why. If someone is ringing at that moment, the view stays silent: close it and open it again to answer the ring.
  - **Always** (`always`): sound from the start of the view.
  - Either way, once the sound is on the panel's microphone stays open until the view closes, so people at the entrance can be heard without ringing. Turning the Home app's microphone off doesn't close it (the panel ignores that in the middle of a call): close the view.
  - Without sound, the panel ends the view after about 30–40 s (about 31 s on an EX-7000HW kit, 37 s on a 6741W): the picture freezes, close the view and open it again. With sound, it wasn't cut short on the EX-7000HW.
  - The lock works during the view: the plugin hangs up the view's call for a moment (the panel takes no open while in a call), opens the door, and calls the panel again, so the picture pauses for a few seconds. With **Unlock allowed for** at its default, a live view that shows the entrance counts like a ring: you can unlock while it's open and for that many seconds after.
- These calls are never recorded (recording is for rings), and doctor mode and Next Visitor don't act on them. For unlocking, a view that shows the entrance counts like a ring (see **Unlock allowed for**). If someone rings while you watch, the panel ends the view's call at once and rings the flat as usual (seen on an EX-7000HW kit): open the view again to answer.
- **After a view with sound, the panel needs about 20 s** before it takes the next call: a view opened sooner may get no picture (or no sound), and the panel ends it after about 7 s. Seen on an EX-7000HW kit and a 6741W. Views without sound don't have this.
- Snapshots (the camera's tile) never call the panel; only opening the live view does. What you saw becomes the camera's picture, as after a call, for **Show the last visitor for**.
- On a 6741W, the first picture comes about 2.5 s after opening the view (the first keyframe is often empty and is skipped, as for a ring). The video keeps coming as long as the view is open: the plugin repeats its video request every **Repeat the video request every** seconds, as during a ring.
- If the panel doesn't take the call, the live view shows the picture and the log says why (`Doorbell camera: could not start the intercom's media: …`).
- **If the panel takes the call but sends no video, check the entrance panel's address first.** Self activation always asks for the **main** entrance panel, address 0 (on an EX-DSME: DIP switches 1–3 all OFF, inside the panel). Seen on a 2-apartment kit (EX-7000HW monitor, Kit mode on): the panel was at address 2 (DIP 2 ON, probably left from programming the call buttons), so rings worked but self activation failed from every device, the official Comelit app included; with DIP 2 OFF it works. If the Comelit app's camera button doesn't show the entrance on your system either, this setting won't. When a call ends without any video, the plugin says so once per run (`Live view without a ring: the entrance panel took the call but sent no video …`).
- The door is never opened inside these calls. The lock opens the normal way while you watch, and doctor mode and the Next Visitor switch only ever open inside a ring.

The call follows the Comelit app's outgoing call as recorded by PCAP-verified Home Assistant integrations ([antoiba86/hass-comelit-intercom-local](https://github.com/antoiba86/hass-comelit-intercom-local), used by [Jordi-14/ha-component-comelit-intercom](https://github.com/Jordi-14/ha-component-comelit-intercom) on a 6741W): an INVITE of our own (our address, the panel's, a session block, `II`), the app's capabilities, the audio and video requests, then an empty DATA frame once the panel has sent its media request. With **Sound in live view without a ring**, the media setup is instead an answered ring's: the audio request, the panel's media request, VOICESTATUS 1, the audio request again and the video request (no empty DATA frame); closing the view sends VOICESTATUS 0. With debug mode on, its frames are in the log as `call:` lines, starting with `call: calling the entrance panel …`.

What a call looks like:

- The picture appears about 2–3 s after you open the live view (answering and setting up the media take about 2 s). It starts clean, from the intercom's first keyframe.
- The picture is the intercom's own: 640x240 on a 6741W, shown as 640x480 (4:3), so it is softer than a modern camera. The camera offers the Home app at most 640x480. A Home app that knew the camera from an early 2.1.0 pre-release may still ask for 1280x720; the plugin then enlarges the picture, which works but is less sharp. See [updating from 2.0.x](#updating-from-20x) for how to refresh it.
- The intercom's microphone is quiet; the plugin turns it up by **Turn up the sound from the door by** (12 dB).
- The Home app starts live views muted: tap the speaker icon to hear the door.
- After the door opens, the intercom ends the call by itself after about 10–15 s, and the live view closes. That is the intercom's behavior, as in the Comelit app.
- Inside a call the intercom doesn't send a separate answer to the door open; the plugin takes "no refusal" as opened.

### Live views after a ring

New in 2.11.0 (**Reconnect live views after the call ends**, `reconnectSeconds`, needs **Live view without a ring**). Several devices can watch a ring at once (they share the call, with **Answer the ring** at `answer-on-view`), and any of them can unlock: the open goes inside the call, and the live views and the clip go on. But the intercom ends the call by itself, about 13 s after the door opens (or when the ring times out), and then refuses any new call for about 20 s. So:

- **When the intercom ends the ring's call while live views are open**, they stay open on the last picture (`the live view stays open on the last picture and calls the entrance panel again in about 20 s`), and the plugin calls the entrance panel again, as a live view without a ring does: first about 20 s after the call ended, then every 5 s, up to **Reconnect live views after the call ends** seconds after it ended. Every device still watching then gets the live picture back by itself (`live view back N s after the call ended`). If none comes in time, the views end (`the entrance panel did not take a new call in time`).
- **A live view opened during the wait** joins the views waiting, instead of calling the busy panel (which would give no picture).
- **Closing the last waiting view** stops the plugin from calling the panel again.
- **The reconnected view** is a live view without a ring: video only unless **Sound in live view without a ring** gives it sound, and the panel ends it after about 30 s, as any live view without a ring. A new ring during the wait is answered at once (not at the next try), and the waiting views show it.
- **The clip:** with **Recording: include the reconnected live view** (`recordReconnect`) on, the ring's clip goes on with the reconnected view; the wait shows the last picture. An unlock or the switch to sound in the reconnected view (which calls the panel again) holds the clip for up to 20 s and goes on with the new call. If no view reconnects, the clip ends. Off, the clip ends with the ring's call.
- **The ring notification picture** stays the visitor's: the reconnected view's picture doesn't replace it.
- **Several unlocks:** with **Ignore repeated unlocks for** (`duplicateUnlockSeconds`, 10 s by default), an unlock soon after the door opened (counted from a confirmed open: for the lock after its extra buzzes, for doctor mode and Next Visitor from their first buzz) doesn't open it again, and is listed in Recent events as ↩️ ignored. A new ring starts fresh: another visitor's unlock is never ignored (2026-12-18: one visitor, four opens in 25 s, from several phones while their views showed nothing).

### Recording rings (HomeKit Secure Video)

New in 2.3.0. With **Record rings** (`recording`) on, every ring is saved as a clip in the Home app's camera timeline, answered or not:

- **What is recorded:** the ring's first picture held still for 4 s (see below), then the ring from the intercom's first fresh picture, about 4 s after the button press (its very first one, about 1 s earlier, is skipped: after a quiet spell of hours it is an old picture), until the call ends or the intercom stops sending video for 5 s (at most 3 minutes). One clip per ring, whoever answers and however many phones there are. If the live view answers the call, the clip goes on with the live view's video. A door opened from HomeKit with no live view open ends the clip there (the call is hung up after the open, and answering it ends the video the clip was using), unless **Recording: keep going after the door opens** (`recordAfterOpen`, experimental) is on: the plugin then keeps the call up and starts its video for the clip, in the **Video quality** the ring used, until the intercom ends the call (about 13 s after the open), the clip ends, or 60 s. The video pauses for a few seconds while it starts (the answer, the open and the media setup); with debug mode on, `call: recording after the open ended (…)` says how it ended.
- **Rings that doctor mode or the Next Visitor switch open** are recorded only up to the open: the intercom's first fresh picture comes about 4 s after the ring, so with **open after** at 2 s there is no clip, at 5 s little or none, and at 10 s about 6 s of video. **8 s or more is recommended**: the fresh picture can come as late as 5.6 s after the ring (after a long quiet spell), and a door opened before it leaves only the intercom's old picture. A call that only opens the door sends no video. The same goes for a ring answered within about 3 s by unlocking from HomeKit (`answer-on-open`). With **Recording: keep going after the door opens** (`recordAfterOpen`, experimental), the clip goes on after the open until the intercom ends the call.
- **Sound**, when **Record audio** is on in the camera's Recording Options: the door's sound during the call, turned up by **Door volume** as in the live view. During the ring itself, before anyone answers, the plugin asks the intercom for its sound too, but the 6741W doesn't send it then (tested 2026-11-11; the `Ring preview:` line says `sound before answering: none`), so the ring part of a clip is silent.
- **Timing:** each frame and piece of sound keeps the time it arrived from the intercom, so picture and sound stay together, and the clip plays at the right speed whatever the intercom's frame rate (it varies: 8 to 16 frames a second have been seen).
- **The 4 s still at the start:** HomeKit expects every clip to start with 4 s from before the event (a "prebuffer"; cameras that record all the time have it) and dates the clip from the end of those 4 s. The intercom has no video before a ring, so each clip starts with the ring's first picture held still for 4 s: the Home app then shows the time of the first live picture. Without it, clips were shown 3.4–4.5 s late.
- **How it works:** HomeKit records when a camera's motion sensor turns on, so the camera gets its own motion sensor, which turns on at the intercom's first real picture and off at the end of the call. The ring sensor is unchanged. The live view and the notification picture work as before.

What you need:

1. A **home hub** (an Apple TV or HomePod) and an **iCloud+** plan.
2. **Doorbell camera** on. **Answer the ring** can be anything, `off` included: to get the video, the plugin follows each call (as with doctor mode) without answering it, and asks the intercom for the video during the ring, as **Visitor's picture in the ring notification** does. That setting can be on or off.
3. **Listen for rings** (`enableNotifications`) on: the plugin follows calls through it.
4. In the Home app, open the camera's settings, **Recording Options**, and choose **Stream & Allow Recording** (when home, when away, or both). Leave the activity detection on; the plugin's motion sensor is the only activity.
5. ffmpeg with the `libfdk_aac` encoder when the Home app records sound (the bundled ffmpeg-for-homebridge has it); without sound, any ffmpeg with `libx264` will do.

With the setting on, the startup line `Doorbell camera: ffmpeg …` ends with `recording rings (HomeKit Secure Video)`, the log says `Doorbell camera: HomeKit Secure Video recording on` when the Home app turns recording on, and `Doorbell camera: recording the ring` at each ring. With debug mode on, `recording N: sent the ring to HomeKit, … fragment(s)` says how many pieces went to the hub, then `recording N closed` (the hub usually doesn't confirm the end, and the stream is closed 12 s later: that is normal), or `no ring to record` when the hub asked and there was none (it also asks at the doorbell press itself, before the first picture, and for rings doctor mode opened). Changing this setting changes the camera's services, so the Home app may take a minute to show the recording options; if they don't appear, close the Home app fully and reopen it.

## Migrating from homebridge-comelit-intercom

1. Uninstall `homebridge-comelit-intercom`, but **keep its configuration** when asked.
2. Install `homebridge-comelit-doorbell` and restart Homebridge.
3. If you used a homebridge-camera-ffmpeg doorbell, check that **Doorbell camera trigger URL** is filled in. The old plugin and 2.0.x called `http://localhost:8089/doorbell?Doorbell` when the setting was missing; 2.1.0 and later call nothing.

The platform name stays `ComelitIntercom`, so your config block works unchanged, including the child bridge. Accessory IDs are also unchanged, so rooms and automations should carry over. Any local patches you applied to the old plugin are not needed.

### Updating from 2.0.x

Your config keeps working. What changes:

- **Node.js 20, 22 or 24** is required (2.0.x allowed 18). The Homebridge UI shows the version on its status page, or run `node -v`.
- **Registration refresh mode** defaults to `inplace` (no gap in which rings are missed). Set `leaseRefreshMode: reconnect` to keep the old behavior.
- **Doorbell camera trigger URL** has no default any more (see step 3 above).
- New: the doorbell camera with live video and talk-back, the visitor's picture in the ring notification, unlocking during a ring without the video, doctor mode, No Response on the lock, door volume, and a reconnect back-off. All are in the config editor; see the [changelog](CHANGELOG.md) for the full list.
- The settings screen is regrouped, and the normal log is shorter (protocol details need debug mode). No setting was renamed or removed.
- **If you ran an early 2.1.0 pre-release with the doorbell camera**, the Home app may keep asking for 1280x720 (the live view summary says `asked 1280x720`): it cached the camera's old list of sizes. To refresh it, set **Talk back from the Home app** off, restart the child bridge, open the Home app once, then turn it back on and restart again. Changing talk-back adds or removes a service, which makes the Home app read the camera again; checked on a 6741W setup on 2026-11-09 (1280x720 → 640x360).

## Troubleshooting

The normal log is short: the settings at startup, rings, door opens, doctor mode, one summary line per live view, and anything that goes wrong. Everything else (the connection's steps, the call's messages, the ring preview's details) appears with the child bridge's **debug mode** on; turn it on before testing or reporting a problem. The routine registration renewals every 2 minutes and the planned reconnects are not logged one by one even then: one debug line an hour sums them up (`Connection, last 60 min: registration renewed 30 time(s), …`), and a renewal or reconnect that fails is logged when it happens. If the intercom answered none of the hour's renewals, that line becomes a warning at normal level.

| Symptom | What to check |
|---|---|
| Rings stop reaching HomeKit after a few minutes | Use the default **Registration refresh interval** of 2 minutes. With debug mode on, the hourly `Connection, last … min: registration renewed …` line counts the renewals, and becomes a warning (shown without debug mode) if the intercom answered none of them; failures and unplanned reconnects are logged when they happen. |
| No rings at all, but the phones ring | Make sure `subaddress` is a user of its own, not shared with a phone, and that `registerPush` is off. On the intercom's Extender page, the Homebridge user should appear under **Registered slaves**. |
| Live view without a ring: no picture, or only a frozen one, and the log says `no media from the intercom` or `media stopped` | First check the setup: the entrance panel at address 0 and the monitor in Kit mode. If it happens right after closing a view with sound, wait about 20 s: the panel needs that long before the next call. If it worked before and keeps failing, the panel's video may be stuck: open the entrance once in the Comelit app, or power-cycle the panel, then try again. |
| Unlock shows as failed, or snaps back to Locked | Outside the ring window, this is expected (`Open refused` in the log). A live view without a ring counts like a ring once it shows the entrance's video. During a ring with **Answer the ring** `off`, the log shows `intercom refused (cause 8, busy…)`: see [answering the ring](#answering-the-ring). During a live view without a ring, the lock hangs up the view's call for a moment, opens, and calls the panel again (before 2.4.0, the intercom refused it as busy). |
| The lock or the doorbell sensor shows No Response | The intercom has been unreachable for more than 30 s: see the `Reconnecting in … s` lines and check the IP address and the intercom's Wi-Fi. |
| Rings arrive, but camera-ffmpeg's doorbell no longer rings (after updating from 2.0.x) | The trigger URL has no default any more. Set **Doorbell camera trigger URL** to `http://localhost:8089/doorbell?Doorbell`. |
| Live view ends with `video ffmpeg stopped` | ffmpeg failed; the lines before it in the log say why (often a missing encoder: check **Video encoder** and **ffmpeg path**). The plugin ends the view instead of leaving a frozen picture. |
| `… is not valid, using …` at startup | A setting has a value the plugin can't use (for example a negative number or a typo), so its default is used instead. Fix it in the config editor. |
| `The intercom closed channel CTPP` (debug) followed by `Reconnecting in … s` | The intercom ended the channel rings arrive on. The plugin reconnects after the reconnect delay (10 s by default) so rings keep coming. If it happens often, please open an issue with the log. |
| `Reconnecting in … s` with growing waits | The intercom can't be reached (powered off, Wi-Fi, IP changed). The plugin keeps trying, at most every **Network: longest retry wait**. Check the IP address. |
| `Doorbell camera trigger failed` in the log | camera-ffmpeg isn't reachable at the URL. Fix the URL, or set it to an empty string. |
| `Authentication failed` / `Token Not Found` | The token doesn't belong to an active user. Download a fresh backup and copy the token again. |
| Two doorbell notifications per ring | The doorbell camera and a camera-ffmpeg doorbell (trigger URL) both ring. Clear **Doorbell camera trigger URL**, or hide the camera-ffmpeg camera. The log warns about this at startup. |
| The live view shows a frozen, almost still or grey picture | Shouldn't happen since 2.1.0 (tested with ffmpeg 7.0.2 and 8.0). The summary line's `frames sent to the Home app` should grow by about 15–16 per second. |
| The live view stays blank for several seconds | The video can only start at the intercom's first keyframe. The live view's summary line shows `first picture …` and `first keyframe …`; please share it in an issue if it takes long. |
| Talk-back: the visitor doesn't hear you | In the live view's summary line, `microphone data` above zero means the Home app sent your voice, and `talk-back sent` above zero means it went on to the intercom. If both are zero, check the Home app's microphone permission (iPhone **Settings → Home → Microphone**). |
| The live view closes by itself shortly after unlocking | Expected: the intercom ends the call about 10–15 s after the door opens. |
| Live view shows only the picture during a ring | Check `answerMode` is `answer-on-view`. The summary line then says `still picture` instead of `live`; with debug mode on, the `call:` lines show whether the intercom answered. `took over … s; showing the picture` means its media was slow; raise **Live view: wait**. |
| No sound in the live view, or `Unknown encoder 'libfdk_aac'` | The ffmpeg in use lacks `libfdk_aac`. Check the `Doorbell camera: ffmpeg …` line at startup, and set **ffmpeg path** to one that has it (e.g. `/usr/local/bin/ffmpeg` on the Homebridge Pi image). |
| A ring right after a restart doesn't reach the Home app | After Homebridge or the child bridge restarts, the Home app needs up to a minute or two to reconnect. Rings in that time can be missed by HomeKit, though the plugin logs them (`Doorbell ring`). |
| The camera keeps showing a visitor from earlier | That's the last visitor, shown for **Show the last visitor for** minutes after a call. Set it to `0` to always show the idle picture. |

Turn on **debug mode** for the child bridge to see every protocol message (`VIP msg:`), the call's messages (`call:`), diagnostics (`diag:`) and the registration renewals. Without it, the log keeps to rings, door opens, warnings and one summary line per live view. The `call:` lines mentioned in this README need debug mode.

### What to send when reporting a doorbell camera problem

Every live view ends with one summary line, which answers most questions on its own:

```
Doorbell camera: live view summary: 48.6 s, live, asked 640x480 30 fps 299 kbps, first picture 2.5 s,
frames sent to the Home app=718, video units to ffmpeg=756, Home app reports=94, microphone data=187,
ended: the intercom ended the call; intercom: 640x240, first video 0.9 s, first keyframe 1.0 s,
keyframe every 3.1 s, packets video=5228 audio=2277 other=0, talk-back sent=299
```

| Part | Meaning |
|---|---|
| `first picture` | When the video could start (the intercom's first keyframe). Before that, the view is blank. |
| `frames sent to the Home app` | Frames ffmpeg encoded and sent. 0 with video arriving: ffmpeg problem. |
| `Home app reports` | Reports the Home app sent back while receiving. 0: the stream doesn't reach the phone. |
| `microphone data` / `talk-back sent` | Your voice arriving from the Home app / sent on to the intercom. |
| `intercom: …` | The real video size, when video and keyframes arrived, and packet counts. |

To collect the plugin's lines for a test, replace the times with yours (here 18:13–18:29):

```bash
grep -E "\[Comelit Intercom\]" /var/lib/homebridge/homebridge.log | grep -E "(6|18):(1[3-9]|2[0-9]):" | grep -v "VIP msg:" > ~/comelit-test.txt
```

For picture or sound problems, set **Save each call's video and audio to**, test again, and attach the files from that folder.

## Known limits

- Unlocking from HomeKit **during** a ring needs the call to be answered, which the plugin does itself with `answerMode: answer-on-open` or `answer-on-view`, and in doctor mode. With `answerMode: off` or `handshake`, the intercom refuses an open during a ring as *busy*.
- The doorbell camera is tested on one 6741W with a Raspberry Pi: live video, the intercom's audio, talk-back and unlocking during the call.
- Only tested on one model and firmware (see above).
- Doctor mode lets in anyone who rings while it is on. Prefer the switch, turned off by an automation.
- In `reconnect` mode, a ring during the up to 2 s reconnect every refresh interval is missed. `inplace` mode has no such gap.
- Opening inside a call (`answer-on-open`, `answer-on-view`, doctor mode) uses the door's output, but an output of `0` is sent as `1`: tested only on a door with output 1.
- One intercom per Homebridge bridge: for two intercoms, run each in its own child bridge (the accessories' IDs and the saved visitor picture aren't separate per intercom). Give each intercom its own **Name**: Recent events keeps a file per name. The settings page handles several intercoms (see [Several intercoms](#several-intercoms)).
- With **Listen for rings** off, each open sets up a door channel that is left open on the intercom until the next full reconnect (every **Full reconnect every** minutes).
- **Find my intercom** needs Homebridge on the same network as the intercom (broadcasts don't cross VLANs or routers); the IP address can always be entered by hand.

## Development

The plugin and its tests (`test/*.test.ts`) are written in TypeScript. The tests run against the
sources, except the few that start the settings page's server, which load the build (`dist/`).
The plugin is published as compiled JavaScript (`dist/`), which npm builds on `npm ci`, `npm pack`
and `npm publish`.

```
npm ci          # installs and builds
npm test        # runs the tests, using frames captured from a real intercom (npm run build first after changing src/)
npm run check   # type checking
npm run lint    # oxlint
npm run build   # build only
npm run verify  # everything CI checks, including the settings schema and README examples
npm run watch   # rebuilds and restarts a local Homebridge (test/hbConfig) on every change
```

`npm publish` runs `npm run verify` first.

| Module | What it does |
|---|---|
| `client.ts` | TCP connection, channels, and the registration lease |
| `ctp.ts` | CTP frames on the CTPP channel: building, parsing, ACK/FIN words |
| `vipListener.ts` | Rings and other intercom messages; acknowledgements; answers to door opens |
| `call.ts` | Taking part in a ringing call (`answerMode`), the ring preview, and the call's media |
| `media.ts` | RTP, H.264 depacketizing, keyframes |
| `camera.ts` | Doorbell camera: HomeKit streaming through ffmpeg, talk-back, the visitor's picture |
| `door.ts` | Door release, waiting for the intercom's answer |
| `platform.ts` | Homebridge platform: connection lifecycle, accessories, ring window |
| `config.ts` | Settings and their defaults, the reconnect back-off |
| `protocol.ts` | ICONA frame headers, channel open/close commands, JSON messages, the CTPP registration |
| `channels.ts` | Channel state and the message queue each channel reads from |
| `ctpp.ts` | Registering on the CTPP channel after connecting |
| `auth.ts`, `configReader.ts`, `push.ts` | Login with the token, reading doors and cameras from the intercom, keepalive |
| `accessories/` | The HomeKit lock, ring sensor, doctor mode and Next Visitor switches, and (unused) RTSP camera placeholders |
| `settings.ts` | Names and fixed timings |
| `homebridge-ui/` | The settings page (`public/index.html`) and its server: finding the intercom, testing the settings, reading a backup, Recent events |


Releases are published to npm by GitHub Actions (`.github/workflows/publish.yml`, the same in the author's other plugins) when a GitHub release is published. The tag must be `v` followed by the version in `package.json`, and **Set as a pre-release** must be ticked exactly for a version with a `-`; a release without notes gets the CHANGELOG section for the version. The workflow runs `npm run release:check`, adds the package and its `SHA256SUMS` to the release, and publishes that package with npm's trusted publishing: a `-dev-` version to npm's `dev` tag, any other pre-release to `beta`, a stable version to `latest` (and then removes an older `beta`). **Run workflow** with a release's tag publishes a release that already exists. CI (`.github/workflows/ci.yml`, also shared) runs `npm run verify` on Node 24 and `npm run test:matrix` on Node 22, 24 and 26. Releases are automatic: a pull request that changes the package must bump the version and add its CHANGELOG section (the `version` job in CI, `.github/scripts/check-version-bump.sh`; changes only to tests, docs, markdown or `.github` need no bump); when it is merged to `main`, `.github/workflows/auto-release.yml` creates the GitHub release for a new stable or `-beta.N` version and starts `publish.yml`; and after publishing, `publish.yml` checks that npm, the git tag and the release agree (`verify-published.sh`). Any other version name (`-rc`, `-dev-`) is still released by hand.

Each version has a section in `CHANGELOG.md`: `## 1.2.3 - date`, an optional one-line summary, then bullets (no Added/Changed/Fixed headings). A release published without notes takes that section as its notes.

## Credits

- danimal4326, for the original `homebridge-comelit-intercom`
- [jfmlima/comelit-vip](https://github.com/jfmlima/comelit-vip) and [ttmx/comelit-vip](https://github.com/ttmx/comelit-vip), for the protocol references

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
