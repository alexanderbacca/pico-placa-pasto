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

test('etiquetas: sin \u00abTodos los\u00bb ni recurrencia fuera de la serie de 5 semanas', () => {
  for (const file of ['app.js', 'calendar.js', 'index.html', 'info.html']) {
    const text = read(file);
    if (file !== 'info.html') {
      assert.ok(!/Todos los/i.test(text), file);
    }
    assert.ok(!/recurrente/i.test(text), file);
    assert.ok(!/se repite autom/i.test(text), file);
  }
  const calendar = read('calendar.js');
  assert.equal((calendar.match(/RRULE/g) || []).length, 1);
  assert.match(calendar, /RRULE:FREQ=WEEKLY;INTERVAL=\$\{SERIES_INTERVAL_WEEKS\};COUNT=\$\{item\.count\}/);
  assert.equal(C.SERIES_INTERVAL_WEEKS, 5);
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

test('serie por d\u00eda de la semana: d\u00edgito 2 ordenado de lunes a s\u00e1bado, cada 5 semanas', () => {
  const series = C.buildWeekdaySeries(2, { dateKey: '2026-12-27', minutes: 13 * 60 + 37 });
  assert.deepEqual(series.map((item) => item.dayName), ['Lunes', 'Martes', 'Mi\u00e9rcoles', 'Jueves', 'Viernes', 'S\u00e1bado']);
  assert.deepEqual(series.map((item) => item.dateKey), ['2027-01-18', '2027-01-12', '2027-01-06', '2026-12-31', '2027-01-29', '2027-01-23']);
  assert.deepEqual(series[0].dateKeys, ['2027-01-18', '2027-02-22']);
  assert.deepEqual(series[3].dateKeys, ['2026-12-31', '2027-02-04', '2027-03-11']);
  assert.equal(C.describeEventLabel(series[0]), 'lunes 18 de enero de 2027 \u00b7 de 7:30 a. m. a 7:00 p. m.');
});

test('las series cubren exactamente las fechas del motor y cada fecha va cada 35 d\u00edas', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    for (const dateKey of ['2026-12-21', '2026-12-27', '2027-01-20', '2027-02-10']) {
      const clock = { dateKey, minutes: 0 };
      const series = C.buildWeekdaySeries(digit, clock);
      const fromSeries = series.flatMap((item) => item.dateKeys).sort();
      const fromEngine = C.buildRestrictionEvents(digit, clock).map((event) => event.dateKey).sort();
      assert.deepEqual(fromSeries, fromEngine, `${digit} ${dateKey}`);
      series.forEach((item) => {
        assert.equal(item.recurring, item.dateKeys.length > 1);
        item.dateKeys.slice(1).forEach((key, index) => assert.equal(E.addDays(item.dateKeys[index], 35), key));
        assert.ok(E.addDays(item.dateKeys[item.dateKeys.length - 1], 35) > E.PERIOD.end || item.dateKeys.length === 1);
        assert.ok(item.dateKeys.every((key) => E.getWeekday(key) === item.weekday && key <= E.PERIOD.end));
      });
    }
  }
});

test('URL de la serie: RRULE semanal cada 5 semanas con COUNT igual a las fechas confirmadas', () => {
  const series = C.buildWeekdaySeries(2, { dateKey: '2026-12-27', minutes: 0 });
  series.forEach((item) => {
    const url = new URL(C.buildGoogleSeriesUrl(item));
    assert.equal(url.searchParams.get('recur'), `RRULE:FREQ=WEEKLY;INTERVAL=5;COUNT=${item.dateKeys.length}`);
    assert.equal(url.searchParams.get('ctz'), 'America/Bogota');
    assert.equal(url.searchParams.get('dates'), `${item.dateKey.replace(/-/g, '')}T073000/${item.dateKey.replace(/-/g, '')}T190000`);
  });
});

test('expandir el RRULE de cada serie reproduce exactamente las fechas del motor', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    C.buildWeekdaySeries(digit, { dateKey: '2026-12-21', minutes: 0 }).forEach((item) => {
      const count = Number(new URL(C.buildGoogleSeriesUrl(item)).searchParams.get('recur')?.match(/COUNT=(\d+)/)?.[1] || 1);
      const expanded = Array.from({ length: count }, (_, k) => E.addDays(item.dateKey, 35 * k));
      assert.deepEqual(expanded, item.dateKeys, `${digit} ${item.dayName}`);
    });
  }
});

test('una serie de una sola fecha no lleva repetici\u00f3n; el .ics sigue siendo un evento por fecha sin RRULE', () => {
  const late = C.buildWeekdaySeries(2, { dateKey: '2027-03-01', minutes: 0 });
  late.forEach((item) => {
    if (item.dateKeys.length === 1) {
      assert.equal(new URL(C.buildGoogleSeriesUrl(item)).searchParams.get('recur'), null);
    }
  });
  const events = C.buildRestrictionEvents(2, { dateKey: '2026-12-21', minutes: 0 });
  const ics = C.buildIcs(events, new Date('2026-12-27T17:00:00Z'));
  assert.ok(!ics.includes('RRULE'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, events.length);
});

test('el d\u00eda sin carro ni moto no entra en las series y va aparte', () => {
  const series = C.buildWeekdaySeries(6, { dateKey: '2026-12-21', minutes: 0 });
  assert.ok(series.every((item) => item.type === 'series'));
  assert.ok(series.every((item) => !item.description.includes('D\u00eda sin carro ni moto')));
  assert.equal(C.buildSpecialEvents({ dateKey: '2026-12-21', minutes: 0 })[0].type, 'special');
});
