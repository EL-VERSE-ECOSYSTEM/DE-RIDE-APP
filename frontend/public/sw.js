const CACHE = 'deride-shell-v1';
const SHELL = ['/', '/manifest.json'];
const OFFLINE_DB = 'deride-offline-v1';
const OFFLINE_STORE = 'ticket-keys';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && new URL(event.request.url).pathname === '/') {
    event.respondWith(fetch(event.request).then((response) => {
      if (response.ok) caches.open(CACHE).then((cache) => cache.put('/', response.clone()));
      return response;
    }).catch(async () => (await caches.match(event.request)) || (await caches.match('/'))));
  }
});

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(OFFLINE_STORE)) request.result.createObjectStore(OFFLINE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGet(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(OFFLINE_STORE, 'readonly').objectStore(OFFLINE_STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbAll(db) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_STORE, 'readonly');
    const store = transaction.objectStore(OFFLINE_STORE);
    const keys = store.getAllKeys();
    const values = store.getAll();
    transaction.oncomplete = () => resolve({ keys: keys.result, values: values.result });
    transaction.onerror = () => reject(transaction.error);
  });
}

function dbDelete(db, key) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_STORE, 'readwrite');
    transaction.objectStore(OFFLINE_STORE).delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

async function syncQueuedScans() {
  const db = await openOfflineDb();
  try {
    const fallbackBase = await dbGet(db, 'api:base');
    const fallbackToken = await dbGet(db, 'auth:access');
    const { keys, values } = await dbAll(db);
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (!String(key).startsWith('scan:')) continue;
      const scan = values[index];
      const base = String(scan?.api_base || fallbackBase || '').replace(/\/$/, '');
      const token = scan?.access_token || fallbackToken;
      if (!base || !token) continue;
      let payload;
      try { payload = JSON.parse(scan.code); } catch { await dbDelete(db, key); continue; }
      const tripId = payload?.payload?.trip_id;
      if (!tripId) { await dbDelete(db, key); continue; }
      try {
        const response = await fetch(`${base}/tickets/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ trip_id: tripId, qr_payload: payload, offline_sync: true, scanned_at: scan.scanned_at }),
        });
        if (response.ok || response.status === 409) await dbDelete(db, key);
      } catch {
        // Keep the scan queued; the browser will fire another sync when online.
      }
    }
  } finally {
    db.close();
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'deride-sync-scans') event.waitUntil(syncQueuedScans());
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SYNC_SCANS') event.waitUntil(syncQueuedScans());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  const title = typeof payload.title === 'string' ? payload.title : 'DE RIDE update';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : 'You have a new account notification.',
    icon: '/icons/deride.svg',
    badge: '/icons/deride.svg',
    tag: typeof payload.tag === 'string' ? payload.tag : 'deride-notification',
    data: { url: typeof payload.url === 'string' ? payload.url : '/notifications' },
    renotify: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destination = new URL(event.notification.data?.url || '/notifications', self.location.origin);
  if (destination.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(destination.href);
        return;
      }
    }
    await self.clients.openWindow(destination.href);
  })());
});
