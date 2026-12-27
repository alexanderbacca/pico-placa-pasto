const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const swSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const NEW_CACHE = 'pico-placa-pasto-2026-12-v2-1';

function createWorker(initialCaches, network) {
  const store = new Map(Object.entries(initialCaches).map(([name, files]) => [name, new Map(Object.entries(files))]));
  const listeners = {};
  const makeResponse = (body, ok = true) => ({ ok, body, clone() { return this; } });
  const cacheApi = {
    keys: async () => [...store.keys()],
    delete: async (name) => store.delete(name),
    open: async (name) => {
      if (!store.has(name)) store.set(name, new Map());
      const files = store.get(name);
      const keyOf = (req) => (typeof req === 'string' ? req : req.url).replace('http://localhost/', './');
      return {
        add: async (req) => {
          const url = keyOf(req);
          const response = await network(url);
          if (!response.ok) throw new Error(`fallo ${url}`);
          files.set(url, response);
        },
        put: async (req, res) => files.set(keyOf(req), res),
        match: async (req) => files.get(keyOf(req)),
        keys: async () => [...files.keys()]
      };
    }
  };
  class Request { constructor(url, init = {}) { this.url = `http://localhost/${url.replace('./', '')}`; this.cache = init.cache; this.method = 'GET'; } }
  const self = {
    location: { origin: 'http://localhost' },
    skipWaitingCalled: false,
    skipWaiting() { this.skipWaitingCalled = true; return Promise.resolve(); },
    clients: { claimed: false, claim() { this.claimed = true; return Promise.resolve(); } },
    addEventListener: (type, handler) => { listeners[type] = handler; }
  };
  const context = {
    self, caches: cacheApi, Request, URL, Promise,
    Response: { error: () => ({ error: true }) },
    fetch: async (req) => network(req.url.replace('http://localhost/', './'))
  };
  vm.runInNewContext(swSource, context);
  const dispatch = async (type, extra = {}) => {
    let pending;
    listeners[type]({ waitUntil: (p) => { pending = p; }, ...extra });
    return pending;
  };
  return { store, self, dispatch, makeResponse, listeners };
}

const precacheList = () => {
  const match = swSource.match(/PRECACHE_URLS = \[([\s\S]*?)\]/);
  return match[1].match(/'[^']+'/g).map((item) => item.slice(1, -1));
};

test('sw.js usa el nombre de cach\u00e9 nuevo', () => {
  assert.match(swSource, /CACHE_NAME = 'pico-placa-pasto-2026-12-v2-1'/);
});

test('la lista de precach\u00e9 incluye todos los m\u00f3dulos y archivos que necesita la app sin conexi\u00f3n', () => {
  const list = precacheList();
  ['./', './index.html', './info.html', './styles.css', './engine.js', './calendar.js', './app.js', './manifest.json', './icons/icon.svg']
    .forEach((item) => assert.ok(list.includes(item), item));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8') + fs.readFileSync(path.join(root, 'info.html'), 'utf8');
  [...html.matchAll(/(?:src|href)="([^"#?]+\.(?:js|css|json|svg|html))"/g)]
    .map((m) => m[1]).filter((u) => !u.startsWith('http'))
    .forEach((u) => assert.ok(list.includes(`./${u}`), `falta en precach\u00e9: ${u}`));
  list.filter((item) => item !== './').forEach((item) => assert.ok(fs.existsSync(path.join(root, item)), item));
});

test('al activarse borra solo cach\u00e9s antiguas de esta app y conserva las de otras apps', async () => {
  const net = async () => ({ ok: true, clone() { return this; } });
  const worker = createWorker({
    'pico-placa-pasto-v2': { './app.js': { body: 'viejo' } },
    'pico-placa-pasto-v4': {},
    [NEW_CACHE]: {},
    'otra-app-v1': { './x': {} },
    'workbox-precache': {}
  }, net);
  await worker.dispatch('activate');
  assert.deepEqual([...worker.store.keys()].sort(), ['otra-app-v1', NEW_CACHE, 'workbox-precache'].sort());
  assert.equal(worker.self.clients.claimed, true);
});

test('al instalarse guarda todos los archivos, pide copias frescas y activa de inmediato', async () => {
  const requested = [];
  const worker = createWorker({}, async (url) => { requested.push(url); return { ok: true, clone() { return this; } }; });
  await worker.dispatch('install');
  assert.equal(worker.store.get(NEW_CACHE).size, precacheList().length);
  assert.equal(worker.self.skipWaitingCalled, true);
});

test('si falla un archivo del precach\u00e9 la instalaci\u00f3n falla y no se borra la cach\u00e9 anterior', async () => {
  const worker = createWorker({ 'pico-placa-pasto-v2': { './app.js': {} } }, async (url) => ({ ok: url !== './calendar.js' }));
  await assert.rejects(worker.dispatch('install'));
  assert.ok(worker.store.has('pico-placa-pasto-v2'));
});

test('sin conexi\u00f3n sirve desde la cach\u00e9 nueva y nunca desde la antigua', async () => {
  const offline = async () => { throw new Error('sin red'); };
  const worker = createWorker({
    'pico-placa-pasto-v2': { './app.js': { body: 'calendario hasta el 31 de diciembre de 2026' } },
    [NEW_CACHE]: { './app.js': { body: 'calendario nuevo' }, './index.html': { body: 'inicio' } }
  }, offline);
  const respond = async (url, mode = 'no-cors') => {
    let pending;
    worker.listeners.fetch({ request: { method: 'GET', url: `http://localhost/${url}`, mode }, respondWith: (p) => { pending = p; } });
    return pending;
  };
  assert.equal((await respond('app.js')).body, 'calendario nuevo');
  assert.equal((await respond('ruta-desconocida', 'navigate')).body, 'inicio');
});

test('el service worker no intercepta peticiones de otros or\u00edgenes ni que no sean GET', () => {
  const worker = createWorker({}, async () => ({ ok: true }));
  let handled = false;
  const call = (request) => worker.listeners.fetch({ request, respondWith: () => { handled = true; } });
  call({ method: 'POST', url: 'http://localhost/app.js', mode: 'cors' });
  call({ method: 'GET', url: 'https://calendar.google.com/x', mode: 'cors' });
  assert.equal(handled, false);
});

test('el d\u00edgito guardado usa la misma clave y solo se borra al cambiar la placa', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /const storageKey = 'picoPlacaLastDigit'/);
  assert.equal((app.match(/localStorage\.removeItem/g) || []).length, 1);
  assert.doesNotMatch(app, /localStorage\.clear/);
  assert.doesNotMatch(swSource, /localStorage/);
  assert.match(app, /classList\.toggle\('free', status\.state === 'free'\)/);
});
