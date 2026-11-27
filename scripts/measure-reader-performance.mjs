import { spawn } from 'child_process';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--remote-debugging-port=9222',
  '--user-data-dir=C:/Users/Om/AppData/Local/Temp/chrome_perf_reader'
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

// First visit landing page to seed book if not present
await send('Page.navigate', { url: 'http://localhost:5173/' });
await new Promise(r => setTimeout(r, 1000));

// Seed book via IndexedDB
await send('Runtime.evaluate', {
  expression: `(async () => {
    const req = indexedDB.open('livre-db', 2);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('books')) {
        const store = db.createObjectStore('books', { keyPath: 'id' });
        store.createIndex('by-title', 'title');
      }
      if (!db.objectStoreNames.contains('progress')) {
        db.createObjectStore('progress', { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const bmStore = db.createObjectStore('bookmarks', { keyPath: 'id' });
        bmStore.createIndex('by-bookId', 'bookId');
        bmStore.createIndex('by-bookId-page', ['bookId', 'pageNum']);
      }
    };
    const db = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    
    // Check if book exists
    const tx = db.transaction('books', 'readonly');
    const existing = await new Promise((res) => {
      const r = tx.objectStore('books').get('perf-test-001');
      r.onsuccess = () => res(r.result);
    });
    
    if (!existing) {
      const pdfRes = await fetch('/sample-docs/the-secret-garden.pdf');
      const blob = await pdfRes.blob();
      const writeTx = db.transaction('books', 'readwrite');
      writeTx.objectStore('books').put({
        id: 'perf-test-001',
        title: 'The Secret Garden (Perf Test)',
        author: 'Frances Hodgson Burnett',
        pageCount: 8,
        fileBlob: blob,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
      await new Promise(res => writeTx.oncomplete = res);
    }
  })()`,
  awaitPromise: true
});

// Measure reader load time
const t0 = Date.now();
await send('Page.navigate', { url: 'http://localhost:5173/reader/perf-test-001' });

// Wait until reader is mounted and iframe is ready
await new Promise(r => setTimeout(r, 2500));
const tReaderReady = Date.now() - t0;

const initialMetrics = await send('Performance.getMetrics');
const initialMap = {};
for (const m of initialMetrics.metrics) initialMap[m.name] = m.value;

console.log('=== Reader Performance Baseline ===');
console.log('Time to Reader Ready & First Spread:', tReaderReady, 'ms');
console.log('Initial JS Heap Used:', Math.round((initialMap.JSHeapUsedSize || 0) / 1024 / 1024 * 100) / 100, 'MB');

// Simulate 5 page turns and check memory growth
for (let step = 1; step <= 5; step++) {
  await send('Runtime.evaluate', {
    expression: `(() => {
      const nextBtn = document.querySelector('.bottom-nav-btn[aria-label=\"Next page\"], .page-nav-btn.next-page-btn');
      if (nextBtn) nextBtn.click();
    })()`
  });
  await new Promise(r => setTimeout(r, 400));
}

await new Promise(r => setTimeout(r, 1000));
const turnedMetrics = await send('Performance.getMetrics');
const turnedMap = {};
for (const m of turnedMetrics.metrics) turnedMap[m.name] = m.value;

console.log('After 5 Page Turns JS Heap Used:', Math.round((turnedMap.JSHeapUsedSize || 0) / 1024 / 1024 * 100) / 100, 'MB');
console.log('Net Heap Change:', Math.round(((turnedMap.JSHeapUsedSize || 0) - (initialMap.JSHeapUsedSize || 0)) / 1024 / 1024 * 100) / 100, 'MB');

chrome.kill();
process.exit(0);
