const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const E = require('../engine.js');
const C = require('../calendar.js');

const at = (dateKey, hhmm = '12:00') => new Date(`${dateKey}T${hhmm}:00-05:00`);
const status = (digit, dateKey, hhmm) => E.buildStatus(digit, at(dateKey, hhmm));
const restrictedDigits = (dateKey) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((digit) => status(digit, dateKey).plateRestrictedToday);
const regularDigits = (dateKey) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((digit) =>
  status(digit, dateKey).result.windows.some((window) => window.kind === 'regular'));

test('21 de diciembre de 2026: restringidos 4 y 5', () => {
  assert.deepEqual(regularDigits('2026-12-21'), [4, 5]);
});

test('25 de diciembre de 2026 y 1 de enero de 2027: festivos, sin restricci\u00f3n regular', () => {
  ['2026-12-25', '2027-01-01'].forEach((dateKey) => {
    assert.deepEqual(regularDigits(dateKey), [], dateKey);
    assert.match(status(4, dateKey).details, /festivo/);
  });
});

test('s\u00e1bados 26 de diciembre, 2 y 9 de enero: sin restricci\u00f3n regular de s\u00e1bado', () => {
  ['2026-12-26', '2027-01-02', '2027-01-09'].forEach((dateKey) => {
    assert.deepEqual(regularDigits(dateKey), [], dateKey);
    assert.match(status(0, dateKey).details, /16 de enero de 2027/);
  });
});

test('16 de enero de 2027: restringidos 0 y 1; 23 de enero: 2 y 3', () => {
  assert.deepEqual(regularDigits('2027-01-16'), [0, 1]);
  assert.deepEqual(regularDigits('2027-01-23'), [2, 3]);
});

test('20 de marzo de 2027 es el \u00faltimo d\u00eda cubierto: restringidos 8 y 9', () => {
  assert.deepEqual(regularDigits('2027-03-20'), [8, 9]);
  assert.equal(status(8, '2027-03-20').available, true);
});

test('21 de marzo de 2027: \u00abCalendario no disponible\u00bb, sin estado verde', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    const result = status(digit, '2027-03-21');
    assert.equal(result.title, 'Calendario no disponible');
    assert.equal(result.state, 'unavailable');
    assert.equal(result.plateRestrictedToday, false);
    assert.notEqual(result.state, 'free');
    assert.doesNotMatch(result.title, /no tiene restricci\u00f3n/);
  }
});

test('l\u00edmites horarios 07:29, 07:30, 18:59, 19:00 y 19:01 (d\u00edgito 4, 21 de diciembre)', () => {
  const expected = {
    '07:29': [false, /Empieza a las 7:30 a\. m\./],
    '07:30': [true, /Rige hasta las 7:00 p\. m\./],
    '18:59': [true, /Rige hasta las 7:00 p\. m\./],
    '19:00': [false, /ya termin\u00f3/],
    '19:01': [false, /ya termin\u00f3/]
  };
  Object.entries(expected).forEach(([hhmm, [active, pattern]]) => {
    const result = status(4, '2026-12-21', hhmm);
    assert.equal(result.plateRestrictedToday, true, hhmm);
    assert.equal(result.restrictionActiveNow, active, hhmm);
    assert.match(result.details, pattern, hhmm);
    assert.equal(result.activeLine, active ? 'La restricci\u00f3n est\u00e1 activa ahora' : 'La restricci\u00f3n no est\u00e1 activa ahora', hhmm);
  });
});

test('mensajes sin punto doble ni espacios dobles', () => {
  for (const hhmm of ['07:29', '12:00', '19:00']) {
    const result = status(4, '2026-12-21', hhmm);
    [result.details, result.speechText].forEach((text) => {
      assert.doesNotMatch(text, /\.\./);
      assert.doesNotMatch(text, / {2}/);
    });
  }
  assert.doesNotMatch(status(4, '2027-03-21').speechText, /\.\./);
});

test('panel, mensaje hablado y calendario coinciden en cada fecha del periodo', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    const startClock = { dateKey: '2026-12-21', minutes: 0 };
    const calendarDates = new Set(
      C.buildRestrictionEvents(digit, startClock).concat(C.buildSpecialEvents(startClock)).map((event) => event.dateKey)
    );
    let dateKey = '2026-12-21';
    while (dateKey <= '2027-03-20') {
      const result = status(digit, dateKey);
      assert.equal(result.plateRestrictedToday, calendarDates.has(dateKey), `${digit} ${dateKey}`);
      [result.title, result.activeLine].filter(Boolean).forEach((part) => assert.ok(result.speechText.includes(part)));
      assert.ok(result.speechText.includes(result.details.split(' Tu pr\u00f3xima')[0].replace(/\.$/, '')) || result.details === '');
      if (result.nextRestrictionDate) {
        assert.ok(calendarDates.has(result.nextRestrictionDate), `${digit} ${dateKey} -> ${result.nextRestrictionDate}`);
        assert.ok(result.nextRestrictionDate > dateKey);
      }
      dateKey = E.addDays(dateKey, 1);
    }
  }
});

test('zona horaria del dispositivo: fecha, estado y eventos exportados siguen siendo de Pasto', () => {
  const script = `
    const E = require('./engine.js'); const C = require('./calendar.js');
    const now = new Date('2027-01-16T04:30:00Z');
    const s = E.buildStatus(0, now);
    const clock = E.getBogotaClock(now);
    const events = C.buildRestrictionEvents(0, clock);
    console.log(JSON.stringify({ clock, title: s.title, details: s.details, speech: s.speechText,
      first: events[0], url: C.buildGoogleCalendarUrl(events[0]), ics: C.buildIcs(events, new Date('2027-01-01T00:00:00Z')) }));
  `;
  const cwd = require('node:path').join(__dirname, '..');
  const outputs = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'America/Bogota'].map((tz) =>
    execFileSync(process.execPath, ['-e', script], { cwd, env: { ...process.env, TZ: tz } }).toString());
  outputs.forEach((out) => assert.equal(out, outputs[0]));
  const parsed = JSON.parse(outputs[0]);
  assert.equal(parsed.clock.dateKey, '2027-01-15');
  assert.equal(parsed.first.dateKey, '2027-01-16');
  assert.match(parsed.url, /20270116T073000%2F20270116T190000|20270116T073000\/20270116T190000/);
  assert.ok(parsed.ics.includes('DTSTART;TZID=America/Bogota:20270116T073000'));
});
