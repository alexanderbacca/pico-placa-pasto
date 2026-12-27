const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');
const C = require('../calendar.js');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

const clock = (dateKey, hhmm = '00:00') => {
  const [h, m] = hhmm.split(':').map(Number);
  return { dateKey, minutes: h * 60 + m };
};

test('eventos de restricción coinciden con las fechas del motor del panel', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    const fromEngine = E.listRestrictionDates(digit, '2026-12-21', true)
      .filter((entry) => entry.windows.some((window) => window.kind === 'regular'))
      .map((entry) => entry.dateKey);
    const fromCalendar = C.buildRestrictionEvents(digit, clock('2026-12-21')).map((event) => event.dateKey);
    assert.deepEqual(fromCalendar, fromEngine, `dígito ${digit}`);
  }
});

test('no se exportan domingos, festivos, sábados suspendidos ni fechas después del 20 de marzo de 2027', () => {
  const excluded = ['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-02', '2027-01-09', '2027-01-11', '2027-03-21', '2027-03-22'];
  for (let digit = 0; digit <= 9; digit += 1) {
    C.buildRestrictionEvents(digit, clock('2026-12-21')).forEach((event) => {
      assert.ok(!excluded.includes(event.dateKey), `${digit} ${event.dateKey}`);
      assert.notEqual(E.getWeekday(event.dateKey), 0);
      assert.ok(event.dateKey <= '2027-03-20');
    });
  }
});

test('el primer sábado exportado es el 16 de enero de 2027 para placas 0 y 1', () => {
  const saturdays = C.buildRestrictionEvents(0, clock('2026-12-21')).filter((event) => E.getWeekday(event.dateKey) === 6);
  assert.equal(saturdays[0].dateKey, '2027-01-16');
});

test('horario general 07:30 a 19:00 y título en español', () => {
  const [first] = C.buildRestrictionEvents(4, clock('2026-12-21'));
  assert.equal(first.dateKey, '2026-12-21');
  assert.equal(first.startMinutes, 7 * 60 + 30);
  assert.equal(first.endMinutes, 19 * 60);
  assert.equal(first.title, 'Pico y Placa Pasto: placa 4');
  assert.match(first.description, /7:30 a\. m\. a 7:00 p\. m\./);
  assert.match(first.description, /no indica si tu vehículo tiene una excepción/);
  assert.match(first.description, /Decreto 0243 de 2026/);
  assert.match(first.description, /Decreto 0247 de 2026/);
});

test('desde hoy: se omite una fecha ya terminada y se conserva si aún no termina', () => {
  assert.ok(!C.buildRestrictionEvents(4, clock('2026-12-21', '19:00')).some((event) => event.dateKey === '2026-12-21'));
  assert.ok(C.buildRestrictionEvents(4, clock('2026-12-21', '18:59')).some((event) => event.dateKey === '2026-12-21'));
});

test('estado vacío: sin fechas después del fin del periodo', () => {
  assert.deepEqual(C.buildRestrictionEvents(4, clock('2027-03-21')), []);
  assert.deepEqual(C.buildSpecialEvents(clock('2027-03-21')), []);
  assert.match(C.NO_DATES_RESTRICTION, /20 de marzo de 2027/);
});

test('Día sin carro ni moto es un evento separado y verificado', () => {
  const [event] = C.buildSpecialEvents(clock('2026-12-27', '12:41'));
  assert.equal(event.type, 'special');
  assert.equal(event.dateKey, '2026-12-28');
  assert.equal(event.startMinutes, 7 * 60);
  assert.equal(event.endMinutes, 14 * 60);
  assert.match(event.description, /Decreto 0084 de 2026/);
  assert.match(event.description, /https:\/\/pasto\.gov\.co\//);
  assert.deepEqual(C.buildSpecialEvents(clock('2026-12-28', '14:00')), []);
});

test('un evento especial sin fuente oficial o sin horario no se exporta', () => {
  const base = { dateKey: '2026-12-28', name: 'Día sin carro ni moto', act: 'Decreto 0084 de 2026', startMinutes: 420, endMinutes: 840, url: 'https://pasto.gov.co/x' };
  assert.equal(C.isVerifiedSpecialEvent(base), true);
  assert.equal(C.isVerifiedSpecialEvent({ ...base, url: '' }), false);
  assert.equal(C.isVerifiedSpecialEvent({ ...base, act: '' }), false);
  assert.equal(C.isVerifiedSpecialEvent({ ...base, startMinutes: undefined }), false);
  assert.equal(C.isVerifiedSpecialEvent({ ...base, dateKey: '2027-03-25' }), false);
});

test('el 28 de diciembre una placa con ciclo regular tiene dos eventos independientes', () => {
  const restriction = C.buildRestrictionEvents(6, clock('2026-12-21')).find((event) => event.dateKey === '2026-12-28');
  const special = C.buildSpecialEvents(clock('2026-12-21'))[0];
  assert.equal(restriction.type, 'restriction');
  assert.equal(special.type, 'special');
  assert.notEqual(restriction.id, special.id);
});

test('URL de Google Calendar: una fecha, hora de Bogotá y sin recurrencia', () => {
  const [event] = C.buildRestrictionEvents(4, clock('2026-12-21'));
  const url = new URL(C.buildGoogleCalendarUrl(event));
  assert.equal(url.searchParams.get('dates'), '20261221T073000/20261221T190000');
  assert.equal(url.searchParams.get('ctz'), 'America/Bogota');
  assert.equal(url.searchParams.get('recur'), null);
  assert.equal(url.searchParams.get('text'), 'Pico y Placa Pasto: placa 4');
});

test('archivo .ics: un VEVENT por fecha confirmada, hora local de Bogotá y recordatorio rotulado', () => {
  const events = C.buildRestrictionEvents(4, clock('2026-12-21')).concat(C.buildSpecialEvents(clock('2026-12-21')));
  const ics = C.buildIcs(events, new Date('2026-12-27T17:00:00Z'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, events.length);
  assert.equal((ics.match(/END:VEVENT/g) || []).length, events.length);
  assert.ok(ics.includes('DTSTART;TZID=America/Bogota:20261221T073000'));
  assert.ok(ics.includes('DTEND;TZID=America/Bogota:20261221T190000'));
  assert.ok(ics.includes('TZID:America/Bogota'));
  assert.ok(!ics.includes('RRULE'));
  assert.ok(ics.includes('DTSTAMP:20261227T170000Z'));
  assert.match(ics.replace(/\r\n /g, ''), /DESCRIPTION:Recordatorio: dentro de una hora empieza/);
  const uids = ics.match(/UID:.+/g);
  assert.equal(new Set(uids).size, uids.length);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('.ics: las líneas no superan 75 bytes y el texto se escapa', () => {
  const events = C.buildRestrictionEvents(4, clock('2026-12-21'));
  const ics = C.buildIcs(events, new Date('2026-12-27T17:00:00Z'));
  ics.split('\r\n').forEach((line) => assert.ok(Buffer.byteLength(line) <= 75, line));
  assert.equal(C.escapeIcsText('a,b;c\nd'), 'a\\,b\\;c\\nd');
});

test('etiquetas: no sugieren que la misma placa se restringe todas las semanas', () => {
  for (const file of ['app.js', 'calendar.js', 'index.html']) {
    const text = read(file);
    assert.ok(!/Todos los/i.test(text), file);
    assert.ok(!/RRULE/.test(text), file);
    assert.ok(!/INTERVAL=5/.test(text), file);
    assert.ok(!/recurrente/i.test(text), file);
  }
});

test('index.html: texto del calendario y botones en español', () => {
  const html = read('index.html');
  assert.match(html, /Añade al calendario las fechas de restricción de tu placa/);
  assert.match(html, /id="download-ics-btn"/);
  assert.match(html, /<script src="calendar\.js"><\/script>/);
  assert.match(html, /<html lang="es-CO">/);
});

test('el service worker guarda calendar.js en caché', () => {
  assert.match(read('sw.js'), /\.\/calendar\.js/);
});
