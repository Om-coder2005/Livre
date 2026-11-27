import { spawn } from 'child_process';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--remote-debugging-port=9222',
  '--user-data-dir=C:/Users/Om/AppData/Local/Temp/chrome_perf_measure'
]);

await new Promise(r => setTimeout(r, 1500));
const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
let id = 1;
const send = (m, p = {}) => new Promise((resolve, reject) => {
  const curId = id++;
  const handler = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.id === curId) {
      ws.removeEventListener('message', handler);
      if (d.error) reject(d.error); else resolve(d.result);
    }
  };
  ws.addEventListener('message', handler);
  ws.send(JSON.stringify({ id: curId, method: m, params: p }));
});

await new Promise(r => ws.onopen = r);
await send('Performance.enable');
await send('Page.enable');

// Navigate to landing page and measure metrics
const navStart = Date.now();
await send('Page.navigate', { url: 'http://localhost:5173/' });
await new Promise(r => setTimeout(r, 2000));
const navEnd = Date.now();

const metricsRes = await send('Performance.getMetrics');
const metricsMap = {};
for (const m of metricsRes.metrics) {
  metricsMap[m.name] = m.value;
}

// Evaluate Navigation Timing API inside the page
const timingRes = await send('Runtime.evaluate', {
  expression: `(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint');
    const fcp = paint.find(p => p.name === 'first-contentful-paint')?.startTime || 0;
    const domContentLoaded = nav ? nav.domContentLoadedEventEnd - nav.startTime : 0;
    const loadComplete = nav ? nav.loadEventEnd - nav.startTime : 0;
    const resources = performance.getEntriesByType('resource').map(r => ({
      name: r.name.split('/').pop().split('?')[0],
      duration: Math.round(r.duration),
      transferSize: r.transferSize || 0
    }));
    return {
      fcp: Math.round(fcp),
      domContentLoaded: Math.round(domContentLoaded),
      loadComplete: Math.round(loadComplete),
      resourceCount: resources.length,
      totalTransferBytes: resources.reduce((acc, r) => acc + r.transferSize, 0),
      resources: resources.slice(0, 15)
    };
  })()`,
  returnByValue: true
});

console.log('=== Performance Metrics ===');
console.log('DOM Content Loaded:', timingRes.result.value.domContentLoaded, 'ms');
console.log('First Contentful Paint (FCP):', timingRes.result.value.fcp, 'ms');
console.log('Load Complete:', timingRes.result.value.loadComplete, 'ms');
console.log('JS Heap Used Size:', Math.round((metricsMap.JSHeapUsedSize || 0) / 1024 / 1024 * 100) / 100, 'MB');
console.log('JS Heap Total Size:', Math.round((metricsMap.JSHeapTotalSize || 0) / 1024 / 1024 * 100) / 100, 'MB');
console.log('DOM Nodes Count:', metricsMap.Nodes);
console.log('Layout Count:', metricsMap.LayoutCount);
console.log('Recalc Style Count:', metricsMap.RecalcStyleCount);
console.log('Resource Count:', timingRes.result.value.resourceCount);

chrome.kill();
process.exit(0);
