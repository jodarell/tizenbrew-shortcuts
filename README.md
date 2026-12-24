# TizenBrew shortcuts

Samsung TV home screen icons for YouTube, Twitch and TV4 Play without ads. Each icon is a small app of its own that runs one
[TizenBrew](https://github.com/reisxd/TizenBrew) module: [TizenTube](https://github.com/reisxd/TizenTube),
[twitch-tizen](https://github.com/jodarell/twitch-tizen) or [tv4play-tizen](https://github.com/jodarell/tv4play-tizen).
TizenBrew does not have to be installed or running, and is not changed.

## Status

- Shown on a Samsung QE65Q60B (Tizen 6.5) with 0.3.0: the TV accepts the apps, and the YouTube and TV4 Play icons open their apps
  with the module's script added.
- For the first minutes after the TV is switched on, its information page does not answer. 0.3.0 gave an error; 0.3.1 waits.
  The waiting is shown in a simulated TV only.
- On that TV, the home screen treated `TbSc0Twitc` (Twitch until 0.3.1) and `TbSc0Tv4Pl` (TV4 Play) as one app: the Twitch tile
  opened TV4 Play, although Twitch opened correctly from Apps. 0.3.2 gives Twitch an unrelated package id. That this is enough has
  not been shown yet. Delete the old Twitch app first: both use the same port.

Versions 0.1 and 0.2 opened the module inside TizenBrew. That cannot work on this TV: an app cannot connect to another app's
service, so the icons only ever reached TizenBrew's menu.

## How it works

1. The start page starts the app's own service. The service gets the module's `package.json` and script from jsDelivr.
2. A module that is a whole app (Twitch) is served by the service, together with the module's own service, and opened.
3. A module that changes a website (YouTube, TV4 Play) needs its script added to the site. The page closes, and the service
   asks the TV's debugging service (`127.0.0.1:26101`) to start the same app with debugging. It connects to the new page,
   which then opens the website, and the service adds the script to every page. This is TizenBrew's method, so it needs
   Developer Mode with Host PC IP `127.0.0.1`.

`src/service.js` and `src/start.js` can only change with a new installation. The rest is `app/engine.js`, which the service
loads from this repository's newest 0.3.x tag. If that is missing or cannot be read, the installed copy is used.

## Known limits

- Each icon has its own storage, so sign in once in each, also if you are signed in through TizenBrew.
- The YouTube icon does not run TizenTube's casting service.

## Build

    npm run build      # app/engine.js, dist/<name>/, and dist/<name>.wgt when .signing/ holds the certificates
    npm test           # packaging and signature
    npm run e2e        # start-up scenarios in a simulated TV; needs Chrome and Node.js 20.10 or later

`tools/make-certificates.sh` creates `.signing/` from Tizen's public certificate package. The folder is never committed.
Keep it: the TV only accepts an update of an app that is signed with the same author key.

To add an icon: add an entry to `shortcuts.json` with its own 10-character package id, unlike the others from the first character, and its own port, and `icons/<name>.png` (512 x 423).
