// Runs the shortcut against TizenBrew's real service in a simulated TV. Needs .tizenbrew/ (see README).
'use strict';
const tv = require('./tv.js');

async function until(sim, seconds, what, test) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { if (await test()) return; await sim.sleep(100); }
  throw new Error('No ' + what);
}
const showing = (sim, site) => async () => { const p = await sim.page('tizenbrew'); if (sim.front !== 'tizenbrew' || !p) return false;
  return site === 'twitch' ? /^\/module\/.*twitch-tizen.*\/app\/index\.html$/.test(p.url) : p.url === '/site-' + site && p.injected; };
const message = (sim, text) => async () => { const p = await sim.page('shortcut'); return p && p.text.includes(text); };
const equal = (value, expected, what) => { if (value !== expected) throw new Error(`${what}: ${value}, expected ${expected}`); };

async function warm(sim) { sim.startService(); await sim.sleep(1200); }

async function menu(sim, key) {
  await warm(sim); sim.openTizenBrew();
  await until(sim, 15, 'menu', sim.menuReady);
  await sim.openFromMenu(key);
  await until(sim, 20, key, showing(sim, key));
  await sim.sleep(500);
}
async function fromMenu(sim, dead) {
  await menu(sim, 'tv4play');
  if (dead === true) sim.killService();
  sim.home(); await sim.sleep(500); sim.openShortcut();
  await until(sim, 30, 'YouTube', showing(sim, 'youtube'));
  await sim.sleep(2500);
  if (!await showing(sim, 'youtube')()) throw new Error('YouTube did not stay');
}

// TizenBrew sometimes loses its connection and starts once more by itself. The shortcut has to cope with that.
function starts(sim, expected) {
  const extra = sim.log.filter(l => l.includes('debugging disconnected')).length;
  if (sim.debugs() < expected || sim.debugs() > expected + extra) throw new Error(`start requests: ${sim.debugs()}, expected ${expected}`);
}

const SCENARIOS = {
  'TizenBrew closed, its service running': { run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 15, 'YouTube', showing(sim, 'youtube'));
    await until(sim, 3, 'closed shortcut', () => !sim.running.includes('shortcut'));
    equal(sim.opened(), 1, 'TizenBrew starts');
    equal(sim.debugs(), 1, 'start requests');
  } },
  'after the TV has been off': { run: async sim => {
    sim.openShortcut();
    await until(sim, 25, 'YouTube', showing(sim, 'youtube'));
    await until(sim, 22, 'closed shortcut', () => !sim.running.includes('shortcut'));
    equal(sim.debugs(), 1, 'start requests');
  } },
  'after the TV has been off, shortcut paused in the background': { options: { suspend: true }, run: async sim => {
    sim.openShortcut();
    await until(sim, 25, 'YouTube', showing(sim, 'youtube'));
  } },
  'slow internet: the module list takes 3 s': { options: { listDelay: 3000 }, run: async sim => {
    sim.startService(); await sim.sleep(700); sim.openShortcut();
    await until(sim, 20, 'YouTube', showing(sim, 'youtube'));
  } },
  'the TV had no internet when TizenBrew started': { options: { offlineFirst: true }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 15, 'YouTube', showing(sim, 'youtube'));
  } },
  'from Twitch to YouTube, if the TV restarts TizenBrew': { run: async sim => {
    await warm(sim); sim.openShortcut('twitch');
    await until(sim, 15, 'Twitch', showing(sim, 'twitch'));
    await until(sim, 5, 'closed shortcut', () => !sim.running.includes('shortcut'));
    sim.home(); await sim.sleep(500); sim.openShortcut();
    await until(sim, 15, 'YouTube', showing(sim, 'youtube'));
    await sim.sleep(1500);
    equal(sim.debugs(), 2, 'start requests');
  } },
  'Twitch, a whole app with its own service': { run: async sim => {
    await warm(sim); sim.openShortcut('twitch');
    await until(sim, 15, 'Twitch', showing(sim, 'twitch'));
    await until(sim, 4, 'closed shortcut', () => !sim.running.includes('shortcut'));
    equal(sim.moduleServices(), 1, 'starts of Twitch\'s service');
    equal(sim.debugs(), 1, 'start requests');
  } },
  'Twitch twice: the second time its helper is remembered and quicker': { run: async sim => {
    await warm(sim);
    for (let i = 0; i < 2; i++) {
      sim.openShortcut('twitch');
      await until(sim, 15, 'Twitch', showing(sim, 'twitch'));
      await until(sim, 4, 'closed shortcut', () => !sim.running.includes('shortcut'));
      await sim.close('tizenbrew'); await sim.sleep(500);
    }
    equal(sim.debugs(), 2, 'start requests');
  } },
  'back from Twitch to TizenBrew\'s menu: the menu stays': { run: async sim => {
    await warm(sim); sim.openShortcut('twitch');
    await until(sim, 15, 'Twitch', showing(sim, 'twitch'));
    await sim.sleep(2500); await sim.backToMenu(); await sim.sleep(3000);
    equal((await sim.page('tizenbrew')).url, '/tizenbrew-ui', 'page');
    equal(sim.debugs(), 1, 'start requests');
  } },
  'Twitch after the TV has been off': { run: async sim => {
    sim.openShortcut('twitch');
    await until(sim, 25, 'Twitch', showing(sim, 'twitch'));
    await until(sim, 22, 'closed shortcut', () => !sim.running.includes('shortcut'));
    starts(sim, 1);
  } },
  'TV4 Play': { run: async sim => {
    await warm(sim); sim.openShortcut('tv4play');
    await until(sim, 15, 'TV4 Play', showing(sim, 'tv4play'));
    await until(sim, 4, 'closed shortcut', () => !sim.running.includes('shortcut'));
    equal(sim.debugs(), 1, 'start requests');
  } },
  'around all three, if the TV restarts TizenBrew': { run: async sim => {
    await warm(sim);
    for (const key of ['tv4play', 'twitch', 'youtube', 'twitch', 'tv4play']) {
      sim.openShortcut(key);
      await until(sim, 15, key, showing(sim, key));
      await until(sim, 5, 'closed shortcut', () => !sim.running.includes('shortcut'));
      sim.home(); await sim.sleep(500);
    }
    starts(sim, 5);
  } },
  'from Twitch to YouTube, if sdb does not restart an open TizenBrew': { options: { debugRestarts: false }, run: async sim => {
    await warm(sim); sim.openShortcut('twitch');
    await until(sim, 15, 'Twitch', showing(sim, 'twitch'));
    await until(sim, 5, 'closed shortcut', () => !sim.running.includes('shortcut'));
    sim.home(); await sim.sleep(500); sim.openShortcut();
    await until(sim, 20, 'YouTube', showing(sim, 'youtube'));
  } },
  'TV4 Play from the menu, then the YouTube icon': { run: fromMenu },
  'TV4 Play from the menu, the service has died, then the YouTube icon': { run: sim => fromMenu(sim, true) },
  'the same, if the TV does not say whether TizenBrew is open': { options: { tellsRunning: false }, run: fromMenu },
  'the same, if the TV does not reload TizenBrew': { options: { reloads: false }, run: fromMenu },
  'the debugging connection is lost at first': { options: { dropAt: 1 }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 25, 'YouTube', showing(sim, 'youtube'));
    await sim.sleep(3500);
    if (!await showing(sim, 'youtube')()) throw new Error('YouTube did not stay');
  } },
  'TizenBrew notices late that the old page closed: YouTube': { options: { lateAt: 2 }, run: async sim => {
    await warm(sim); sim.openShortcut('twitch');
    await until(sim, 15, 'twitch', showing(sim, 'twitch'));
    await until(sim, 5, 'closed shortcut', () => !sim.running.includes('shortcut'));
    sim.home(); await sim.sleep(500); sim.openShortcut('youtube');
    await until(sim, 20, 'youtube', showing(sim, 'youtube'));
    await until(sim, 12, 'closed shortcut', () => !sim.running.includes('shortcut'));
    if (!await showing(sim, 'youtube')()) throw new Error('youtube did not stay');
    equal(sim.registered(), '"@foxreis/tizentube"', 'registered module');
  } },
  'TizenBrew notices late that the old page closed: Twitch': { options: { lateAt: 2 }, run: async sim => {
    await warm(sim); sim.openShortcut('youtube');
    await until(sim, 15, 'youtube', showing(sim, 'youtube'));
    await until(sim, 5, 'closed shortcut', () => !sim.running.includes('shortcut'));
    sim.home(); await sim.sleep(500); sim.openShortcut('twitch');
    await until(sim, 20, 'twitch', showing(sim, 'twitch'));
    await until(sim, 12, 'closed shortcut', () => !sim.running.includes('shortcut'));
    if (!await showing(sim, 'twitch')()) throw new Error('twitch did not stay');
    equal(sim.registered(), '""', 'registered module');
  } },
  'known: if the TV neither reloads nor restarts TizenBrew, TV4 Play comes back': { options: { reloads: false, debugRestarts: false }, run: async sim => {
    await menu(sim, 'tv4play'); sim.home(); await sim.sleep(500); sim.openShortcut();
    await sim.sleep(13000);
    await until(sim, 6, 'TV4 Play', showing(sim, 'tv4play'));
  } },
  'the helper is missing on the internet: TizenBrew stops at its menu': { options: { noHelper: true }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 15, 'menu', sim.menuReady);
    await sim.sleep(2000);
    equal((await sim.page('tizenbrew')).url, '/tizenbrew-ui', 'page');
  } },
  'the service stops while it is opening the module': { options: { serviceDiesOnce: true }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 25, 'YouTube', showing(sim, 'youtube'));
  } },
  'the module is not installed': { options: { modules: ['gh/jodarell/twitch-tizen@1'] }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 10, 'message', message(sim, 'Modulen finns inte i TizenBrew'));
    equal(sim.opened(), 0, 'TizenBrew starts');
  } },
  'Host PC IP is not 127.0.0.1': { options: { developerMode: false }, run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 32, 'message', message(sim, 'Host PC IP'));
  } },
  'TizenBrew itself still opens its menu afterwards': { run: async sim => {
    await warm(sim); sim.openShortcut();
    await until(sim, 15, 'YouTube', showing(sim, 'youtube'));
    await until(sim, 8, 'closed shortcut', () => !sim.running.includes('shortcut'));   // until then it may still help TizenBrew start
    await sim.close('tizenbrew'); await sim.sleep(500); sim.openTizenBrew();
    await until(sim, 10, 'second start', () => sim.opened() === 3);
    await sim.sleep(4000);
    const p = await sim.page('tizenbrew');
    equal(p && p.url, '/tizenbrew-ui', 'page');
  } },
  'control: the simple method crashes TizenBrew\'s service after a cold start': { options: { listDelay: 3000 }, run: async sim => {
    sim.openTizenBrew([{ value: [JSON.stringify({ moduleName: '@foxreis/tizentube', moduleType: 'npm', args: '' })] }]);
    await until(sim, 15, 'crash', () => sim.crashes > 0);
  }, crashes: true }
};

(async () => {
  const [part, parts] = (process.env.PART || '0/1').split('/').map(Number);   // PART=0/2 and PART=1/2 run half each
  const chosen = Object.entries(SCENARIOS).filter(([n]) => !process.argv[2] || n.includes(process.argv[2])).filter((_, i) => i % parts === part);
  const queue = Array.from({ length: Number(process.argv[3] || 1) }, () => chosen).flat();   // e2e.js <name part> <times>
  let failed = 0, slot = Number(process.env.SLOT || 0);
  await Promise.all(Array.from({ length: Number(process.env.WORKERS || 4) }, async () => {
    while (queue.length) {
      const [name, scenario] = queue.shift();
      const sim = await tv({ slot: slot++, ...scenario.options });
      let error = null;
      const start = Date.now();
      try { await scenario.run(sim); if (!scenario.crashes) equal(sim.crashes, 0, 'service crashes'); } catch (e) { error = e; failed++; }
      console.log(`${error ? 'FAIL' : 'ok  '}  ${name}  (${((Date.now() - start) / 1000).toFixed(1)} s)`);
      const late = sim.log.filter(l => l.includes('late script'));
      if (late.length && !error) console.log('      ' + late.join('\n      '));
      if (error || process.env.VERBOSE) console.log(`      ${error ? error.message : ''}\n      ` + sim.log.join('\n      ') + `\n      shortcut: ${JSON.stringify(await sim.page('shortcut'))} tizenbrew: ${JSON.stringify(await sim.page('tizenbrew'))}`);
      await sim.stop();
    }
  }));
  process.exit(failed ? 1 : 0);
})();
