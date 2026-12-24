// Runs an expression in the page of the Chrome with this debugging port. For the tests only.
'use strict';
const WS = globalThis.WebSocket || (() => { throw new Error('Run with node --experimental-websocket'); });
module.exports = async (port, expression) => {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1500) })).json();
  const page = targets.find(t => t.type === 'page');
  return new Promise((resolve, reject) => {
    const socket = new WS(page.webSocketDebuggerUrl);
    const timer = setTimeout(() => { socket.close(); reject(new Error('timeout')); }, 2000);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    socket.onmessage = e => { const m = JSON.parse(e.data); if (m.id !== 1) return; clearTimeout(timer); socket.close(); resolve(m.result && m.result.result.value); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('no connection')); };
  });
};
