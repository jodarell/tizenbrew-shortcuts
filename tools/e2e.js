// Runs the apps in a simulated TV. node --experimental-websocket tools/e2e.js [part of a name] [times]
'use strict';
const tv = require('./tv.js');

async function until(sim, seconds, what, test) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { if (await test()) return; await sim.sleep(100); }
  throw new Error('No ' + what);
}
const equal = (value, expected, what) => { if (JSON.stringify(value) !== JSON.stringify(expected)) throw new Error(`${what}: ${JSON.stringify(value)}, expected ${JSON.stringify(expected)}`); };
// The website is open, and the module's script was added exactly once to it and to its frame.
const shown = (sim, key) => async () => {
  if (key === 'twitch') return (await sim.run(key, "location.pathname + ' ' + window.answer + ' ' + getComputedStyle(document.body).color")) === '/module/app/index.html proxy rgb(1, 2, 3)';
  return (await sim.run(key, "location.pathname + ' ' + window.injected + ' ' + (frames[0] && frames[0].injected)")) === `/site-${key} 1 1`;
};
const message = (sim, key, text) => async () => String(await sim.run(key, 'document.body.innerText')).includes(text);
const opens = async (sim, key, seconds = 15) => { sim.press(key); await until(sim, seconds, key, shown(sim, key)); };
const ok = "document.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { keyCode: 13 }))";

const SCENARIOS = {
  'YouTube, after the TV has been off': { run: async sim => { await opens(sim, 'youtube'); equal(sim.debugs(), 1, 'starts with debugging'); } },
  'Twitch, after the TV has been off': { run: async sim => { await opens(sim, 'twitch'); equal(sim.debugs(), 0, 'starts with debugging'); } },
  'TV4 Play, after the TV has been off': { run: async sim => { await opens(sim, 'tv4play'); equal(sim.debugs(), 1, 'starts with debugging'); } },
  'all three, one after the other, all left open': { run: async sim => {
    for (const key of ['youtube', 'twitch', 'tv4play']) await opens(sim, key);
    for (const key of ['youtube', 'twitch', 'tv4play']) { sim.press(key); if (!await shown(sim, key)()) throw new Error(key + ' did not stay'); }
    equal(sim.debugs(), 2, 'starts with debugging');
  } },
  'closed and opened again, five times': { run: async sim => {
    for (const key of ['tv4play', 'youtube', 'tv4play', 'twitch', 'tv4play']) { await opens(sim, key); sim.close(key); await sim.sleep(300); }
  } },
  'Back from the website closes the app': { run: async sim => {
    for (const key of ['tv4play', 'twitch']) {
      await opens(sim, key); await sim.run(key, 'history.back()');
      await until(sim, 5, 'closed app', () => !sim.running(key));
      await sim.sleep(1500); equal(sim.running(key), false, key + ' open');
      await opens(sim, key);
    }
  } },
  'the script is added again when the website reloads': { run: async sim => {
    await opens(sim, 'tv4play'); await sim.run('tv4play', 'window.old = 1; location.reload()');
    await until(sim, 5, 'reloaded page', async () => (await sim.run('tv4play', 'window.old')) === undefined && await shown(sim, 'tv4play')());
  } },
  'just after the TV was switched on: it waits, says so and opens': { options: { startsIn: 12000 }, run: async sim => {
    sim.press('tv4play'); await until(sim, 8, 'message', message(sim, 'tv4play', 'håller på att starta'));
    await until(sim, 20, 'TV4 Play', shown(sim, 'tv4play')); equal(sim.debugs(), 1, 'starts with debugging');
  } },
  'the icon is pressed again on an old message': { options: { developerIP: '192.0.2.1' }, run: async sim => {
    sim.press('tv4play'); await until(sim, 12, 'message', message(sim, 'tv4play', 'Host PC IP 127.0.0.1'));
    sim.options.developerIP = '127.0.0.1'; await sim.run('tv4play', "document.dispatchEvent(new Event('visibilitychange'))");
    await until(sim, 15, 'TV4 Play', shown(sim, 'tv4play'));
  } },
  'slow internet': { options: { delay: 2000 }, run: sim => opens(sim, 'tv4play', 25) },
  'no internet, then OK when it is back': { options: { internet: false }, run: async sim => {
    sim.press('youtube'); await until(sim, 15, 'message', message(sim, 'youtube', 'internetanslutningen'));
    sim.options.internet = true; await sim.run('youtube', ok); await until(sim, 15, 'YouTube', shown(sim, 'youtube'));
  } },
  'Host PC IP is wrong, then OK when it is right': { options: { developerIP: '192.0.2.1' }, run: async sim => {
    sim.press('tv4play'); await until(sim, 12, 'message', message(sim, 'tv4play', 'Host PC IP 127.0.0.1'));
    equal(sim.debugs(), 0, 'starts with debugging');
    sim.options.developerIP = '127.0.0.1'; await sim.run('tv4play', ok); await until(sim, 15, 'TV4 Play', shown(sim, 'tv4play'));
  } },
  'the TV refuses to start the app with debugging: the reason is shown': { options: { sdb: 'refuses' }, run: async sim => {
    sim.press('tv4play'); await until(sim, 15, 'message', message(sim, 'tv4play', 'kunde inte starta appen med felsökning'));
    await sim.sleep(1500); equal(sim.debugs(), 1, 'starts with debugging');
    sim.options.sdb = 'works'; sim.close('tv4play'); await opens(sim, 'tv4play');
  } },
  'the TV\'s debugging service does not answer: the reason is shown': { options: { sdb: 'silent' }, run: async sim => {
    sim.press('tv4play'); await until(sim, 25, 'message', message(sim, 'tv4play', 'no answer from the debugging service'));
  } },
  'the service still holds its connection to a closed page': { options: { linger: 6000 }, run: async sim => {
    await opens(sim, 'tv4play'); sim.close('tv4play'); await sim.sleep(300); await opens(sim, 'tv4play', 20);
  } },
  'the debugging connection opens but does not answer': { options: { muteFirst: true }, run: async sim => {
    await opens(sim, 'tv4play', 20); equal(sim.log.some(l => l.includes('is mute')), true, 'muted'); equal(sim.debugs(), 1, 'starts with debugging');
  } },
  'the service has died, then the icon': { run: async sim => {
    await opens(sim, 'tv4play'); sim.close('tv4play'); sim.killService('tv4play'); await sim.sleep(300); await opens(sim, 'tv4play');
  } },
  'a newer engine is published': { options: { engine: 'newer' }, run: async sim => {
    await opens(sim, 'tv4play'); equal((await sim.serviceLog('tv4play'))[0], 'newer engine', 'engine');
  } },
  'the published engine is broken': { options: { engine: 'broken' }, run: sim => opens(sim, 'tv4play') }
};

(async () => {
  const [part, parts] = (process.env.PART || '0/1').split('/').map(Number);   // PART=0/2 and PART=1/2 run half each
  const chosen = Object.entries(SCENARIOS).filter(([n]) => !process.argv[2] || n.includes(process.argv[2])).filter((_, i) => i % parts === part);
  const queue = Array.from({ length: Number(process.argv[3] || 1) }, () => chosen).flat();
  let failed = 0, slot = Number(process.env.SLOT || 0);
  await Promise.all(Array.from({ length: Number(process.env.WORKERS || 3) }, async () => {
    while (queue.length) {
      const [name, scenario] = queue.shift();
      const sim = await tv({ slot: slot++, ...scenario.options });
      let error = null;
      const start = Date.now();
      try { await scenario.run(sim); const bad = sim.log.find(l => /BLOCKED|CRASHED|bad packet/.test(l)); if (bad) throw new Error(bad); } catch (e) { error = e; failed++; }
      console.log(`${error ? 'FAIL' : 'ok  '}  ${name}  (${((Date.now() - start) / 1000).toFixed(1)} s)`);
      if (error || process.env.VERBOSE) {
        console.log(`      ${error ? error.message : ''}\n      ` + sim.log.join('\n      '));
        for (const key of ['youtube', 'twitch', 'tv4play']) {
          if (sim.serviceRunning(key)) console.log(`      ${key} service: ${(await sim.serviceLog(key)).join(' | ')}`);
          if (sim.running(key)) console.log(`      ${key} page: ${await sim.run(key, "location.href.slice(0, 60) + ' attached ' + window.__attached + ' injected ' + window.injected + ' text ' + document.body.innerText")}`);
        }
      }
      await sim.stop();
    }
  }));
  process.exit(failed ? 1 : 0);
})();
