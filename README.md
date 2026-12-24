# TizenBrew shortcuts

Samsung TV home screen icons that open one [TizenBrew](https://github.com/reisxd/TizenBrew) module directly.
There are shortcuts for [TizenTube](https://github.com/reisxd/TizenTube) (YouTube),
[twitch-tizen](https://github.com/jodarell/twitch-tizen) and [tv4play-tizen](https://github.com/jodarell/tv4play-tizen).
Each shortcut is a tiny app. It contains nothing of the module itself, so modules keep updating through TizenBrew.

## Status

- Tested on a PC against TizenBrew's real service code (2.0.5) in a simulated TV.
- The signatures are validated with Java's XML signature checker.
- On a Samsung QE65Q60B (Tizen 6.5), version 0.2.0 could be installed and started TizenBrew. That the shortcuts open the
  right module has not been shown on a TV yet.

## How it works

TizenBrew can open a module for another app, but its normal route can crash its service after a cold start, and
sometimes loses the "open the module" event. The shortcut does not use that route. It asks TizenBrew's service to load
a small helper script (`helpers/<name>/open.js`, from this repository's release) into TizenBrew's start page, in the
same way as a module's own script. The helper opens the module that is installed in TizenBrew, whatever its version.

Modules that are whole apps, such as Twitch, need care: when they are launched the usual way, TizenBrew marks debugging
as off, and if its start page sees that too early, it restarts TizenBrew and the app is lost. The helper starts the app's
service with a separate command instead.

If TizenBrew is already open, a plain launch only brings back the module that was open. TizenBrew's start page is also the
only thing that can start its service, so if the service has died, nothing would answer. The shortcut therefore launches
TizenBrew with an explicit operation. Tizen's [web runtime](https://github.com/crosswalk-project/crosswalk-tizen)
(an older, public version) then reloads the start page. If that has no effect within 10 seconds, the shortcut asks the
service to restart TizenBrew instead.

## Known limits

- If the TV neither reloads nor restarts an open TizenBrew, the open module comes back. Leave it with Back, then use the
  shortcut.
- TizenBrew remembers a helper that could not be downloaded until the TV is restarted.
- If the helper reaches a page that has just been replaced, a TV with Node.js 15 or later would stop TizenBrew's
  service. The next shortcut starts it again. Which Node.js version Tizen 6.5 has is not known.
- Do not combine with TizenBrew's own autostart of a module.

## Build

    npm run build      # helpers/, dist/<name>/, and dist/<name>.wgt when .signing/ holds the certificates
    npm test           # packaging and signature
    npm run e2e        # start-up scenarios in a simulated TV

`tools/make-certificates.sh` creates `.signing/` from Tizen's public certificate package. The folder is never committed.
Keep it: the TV only accepts an update of a shortcut that is signed with the same author key.
For `npm run e2e`, put TizenBrew's `service-nextgen/service` folder (with `npm install` run in it) in `.tizenbrew/service`,
and `tizenbrew-ui/src/components/WebSocketClient.js` in `.tizenbrew/`. TizenBrew is GPL-3.0 and is not included here.

To add a shortcut: add an entry to `shortcuts.json` with its own 10-character package id, and `icons/<name>.png` (512 x 423).
