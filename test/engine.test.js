const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

const at = (dateKey, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return { dateKey, minutes: h * 60 + m };
};

test('zona horaria: usa America/Bogota sin importar la zona del dispositivo', () => {
  assert.deepEqual(E.getBogotaClock(new Date('2026-12-28T04:59:00Z')), { dateKey: '2026-12-27', minutes: 23 * 60 + 59 });
  assert.deepEqual(E.getBogotaClock(new Date('2026-12-28T05:00:00Z')), { dateKey: '2026-12-28', minutes: 0 });
  assert.deepEqual(E.getBogotaClock(new Date('2027-03-21T04:59:00Z')), { dateKey: '2027-03-20', minutes: 23 * 60 + 59 });
});

test('ciclo 3 inicia el lunes 21 de diciembre de 2026 y avanza una semana por ciclo', () => {
  assert.equal(E.getCycleNumber('2026-12-21'), 3);
  assert.equal(E.getCycleNumber('2026-12-27'), 3);
  assert.equal(E.getCycleNumber('2026-12-28'), 4);
  assert.equal(E.getCycleNumber('2027-01-04'), 5);
  assert.equal(E.getCycleNumber('2027-01-11'), 1);
  assert.equal(E.getCycleNumber('2027-01-18'), 2);
  assert.equal(E.getCycleNumber('2027-03-20'), 5);
});

test('la rotación no se pausa por festivos ni sábados suspendidos', () => {
  assert.equal(E.getCycleNumber('2027-01-01'), 4);
  assert.equal(E.getCycleNumber('2027-01-04'), 5);
  assert.equal(E.getCycleNumber('2027-01-11'), 1);
  assert.equal(E.getCycleNumber('2027-01-16'), 1);
});

test('tabla completa de dígitos por ciclo (lunes a sábado)', () => {
  assert.deepEqual(E.CYCLES[1], [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [0, 1]]);
  assert.deepEqual(E.CYCLES[2], [[2, 3], [4, 5], [6, 7], [8, 9], [0, 1], [2, 3]]);
  assert.deepEqual(E.CYCLES[3], [[4, 5], [6, 7], [8, 9], [0, 1], [2, 3], [4, 5]]);
  assert.deepEqual(E.CYCLES[4], [[6, 7], [8, 9], [0, 1], [2, 3], [4, 5], [6, 7]]);
  assert.deepEqual(E.CYCLES[5], [[8, 9], [0, 1], [2, 3], [4, 5], [6, 7], [8, 9]]);
});

test('lunes 21 de diciembre: ciclo 3, placas 4 y 5', () => {
  assert.deepEqual(E.getDayInfo('2026-12-21').regularDigits, [4, 5]);
  assert.deepEqual(E.getDayInfo('2026-12-22').regularDigits, [6, 7]);
});

test('sábados 26-dic, 2-ene y 9-ene no tienen restricción regular', () => {
  for (const key of ['2026-12-26', '2027-01-02', '2027-01-09']) {
    const info = E.getDayInfo(key);
    assert.equal(info.available, true);
    assert.equal(info.regularApplies, false);
    assert.deepEqual(E.getRestrictionWindows(0, key), []);
    assert.deepEqual(E.getRestrictionWindows(1, key), []);
  }
});

test('primer sábado activo: 16 de enero de 2027, ciclo 1, placas 0 y 1', () => {
  const info = E.getDayInfo('2027-01-16');
  assert.equal(info.cycle, 1);
  assert.deepEqual(info.regularDigits, [0, 1]);
  assert.equal(E.evaluate(0, at('2027-01-16', '10:00')).restrictionActiveNow, true);
  assert.equal(E.evaluate(2, at('2027-01-16', '10:00')).plateRestrictedToday, false);
});

test('el último sábado (20 de marzo) usa el ciclo 5: placas 8 y 9', () => {
  assert.deepEqual(E.getDayInfo('2027-03-20').regularDigits, [8, 9]);
});

test('horario general 07:30 a 19:00 (fin exclusivo)', () => {
  const day = '2026-12-21';
  assert.equal(E.evaluate(4, at(day, '07:29')).restrictionActiveNow, false);
  assert.equal(E.evaluate(4, at(day, '07:30')).restrictionActiveNow, true);
  assert.equal(E.evaluate(4, at(day, '18:59')).restrictionActiveNow, true);
  assert.equal(E.evaluate(4, at(day, '19:00')).restrictionActiveNow, false);
  assert.equal(E.evaluate(4, at(day, '19:00')).plateRestrictedToday, true);
});

test('domingos y festivos no tienen restricción regular', () => {
  for (const key of ['2026-12-27', '2027-01-03', '2026-12-25', '2027-01-01', '2027-01-11']) {
    const info = E.getDayInfo(key);
    assert.equal(info.regularApplies, false, key);
    for (let digit = 0; digit <= 9; digit += 1) {
      assert.deepEqual(E.getRestrictionWindows(digit, key), [], `${key} ${digit}`);
    }
  }
});

test('festivos verificados del periodo', () => {
  assert.deepEqual(Object.keys(E.HOLIDAYS).sort(), ['2026-12-25', '2027-01-01', '2027-01-11']);
});

test('fechas fuera del periodo devuelven Calendario no disponible', () => {
  for (const key of ['2026-12-20', '2026-09-24', '2027-03-21', '2027-03-22', '2027-06-01']) {
    const status = E.buildStatus(4, at(key, '10:00'));
    assert.equal(status.state, 'unavailable', key);
    assert.equal(status.title, 'Calendario no disponible');
    assert.notEqual(status.title, 'Puedes circular');
    assert.equal(status.plateRestrictedToday, false);
    assert.equal(status.nextRestrictionDate, null);
  }
});

test('el 20 de marzo de 2027 a las 23:59 (Bogotá) aún está disponible; 23:59 UTC del día siguiente no', () => {
  assert.equal(E.buildStatus(8, new Date('2027-03-21T04:59:00Z')).available, true);
  assert.equal(E.buildStatus(8, new Date('2027-03-21T05:00:00Z')).available, false);
});

test('28 de diciembre es Día sin carro ni moto por el Decreto 0084 de 2026', () => {
  const event = E.SPECIAL_EVENTS['2026-12-28'];
  assert.equal(event.allPlates, true);
  assert.equal(event.startMinutes, 7 * 60);
  assert.equal(event.endMinutes, 14 * 60);
  assert.match(event.act, /Decreto 0084 de 2026/);
  const w = E.getRestrictionWindows(0, '2026-12-28');
  assert.equal(w.length, 1);
  assert.equal(w[0].kind, 'special');
});

test('evento especial separado de la rotación regular', () => {
  const w = E.getRestrictionWindows(4, '2026-12-28');
  assert.deepEqual(w.map((x) => x.kind), ['special']);
  assert.deepEqual(E.getDayInfo('2026-12-28').regularDigits, [6, 7]);
  assert.deepEqual(E.getRestrictionWindows(6, '2026-12-28').map((x) => x.kind), ['regular', 'special']);
});

test('Día sin carro: activo 07:00-14:00 para todas las placas', () => {
  assert.equal(E.evaluate(0, at('2026-12-28', '06:59')).restrictionActiveNow, false);
  assert.equal(E.evaluate(0, at('2026-12-28', '07:00')).restrictionActiveNow, true);
  assert.equal(E.evaluate(0, at('2026-12-28', '13:59')).restrictionActiveNow, true);
  assert.equal(E.evaluate(0, at('2026-12-28', '14:00')).restrictionActiveNow, false);
  assert.equal(E.evaluate(0, at('2026-12-28', '14:00')).plateRestrictedToday, true);
});

test('hoy con restricción vs restricción activa ahora', () => {
  const before = E.buildStatus(4, at('2026-12-21', '06:00'));
  assert.equal(before.title, 'Tu placa tiene restricción hoy');
  assert.equal(before.activeLine, 'La restricción no está activa ahora');
  assert.match(before.details, /Empieza a las 7:30 a\. m\./);

  const during = E.buildStatus(4, at('2026-12-21', '12:00'));
  assert.equal(during.title, 'Tu placa tiene restricción hoy');
  assert.equal(during.activeLine, 'La restricción está activa ahora');
  assert.match(during.details, /Rige hasta las 7:00 p\. m\./);

  const after = E.buildStatus(4, at('2026-12-21', '20:00'));
  assert.equal(after.plateRestrictedToday, true);
  assert.equal(after.restrictionActiveNow, false);
  assert.match(after.details, /ya terminó/);
});

test('la misma evaluación alimenta estado, próxima fecha y mensaje hablado', () => {
  const status = E.buildStatus(0, at('2026-12-21', '12:00'));
  const next = E.findNextRestriction(0, '2026-12-21');
  assert.equal(status.nextRestrictionDate, next.dateKey);
  assert.ok(status.speechText.includes(E.formatDate(next.dateKey, true)));
  assert.ok(status.speechText.startsWith(status.title));
});

test('domingo 27 de diciembre: sin restricción y la próxima es el Día sin carro', () => {
  const status = E.buildStatus(0, at('2026-12-27', '12:41'));
  assert.equal(status.title, 'Tu placa no tiene restricción hoy');
  assert.equal(status.nextRestrictionDate, '2026-12-28');
  assert.match(status.details, /domingo/);
  assert.match(status.details, /Día sin carro ni moto/);
});

test('próxima restricción salta festivos y sábados suspendidos', () => {
  assert.equal(E.findNextRestriction(0, '2026-12-25').dateKey, '2026-12-28');
  // Dígito 0: ciclo 3 jueves 24-dic no está en el periodo; jueves 31-dic (ciclo 4) sí.
  assert.equal(E.findNextRestriction(0, '2026-12-28').dateKey, '2026-12-30');
  for (const entry of E.listRestrictionDates(0, '2026-12-20', true)) {
    assert.ok(!['2026-12-25', '2027-01-01', '2027-01-11'].includes(entry.dateKey));
    assert.ok(!['2026-12-26', '2027-01-02', '2027-01-09'].includes(entry.dateKey));
    assert.notEqual(E.getWeekday(entry.dateKey), 0);
  }
});

test('sin extrapolar más allá del 20 de marzo de 2027', () => {
  for (let digit = 0; digit <= 9; digit += 1) {
    for (const entry of E.listRestrictionDates(digit, '2026-12-20', true)) {
      assert.ok(entry.dateKey <= '2027-03-20');
    }
  }
  const status = E.buildStatus(0, at('2027-03-20', '20:00'));
  assert.equal(status.nextRestrictionDate, null);
  assert.match(status.details, /No hay más restricciones verificadas/);
});

test('cada día regular restringe exactamente dos dígitos', () => {
  for (const key of ['2026-12-21', '2027-01-12', '2027-02-17', '2027-03-19']) {
    const restricted = [];
    for (let digit = 0; digit <= 9; digit += 1) {
      if (E.getRestrictionWindows(digit, key).length > 0) restricted.push(digit);
    }
    assert.equal(restricted.length, 2, key);
  }
});

test('fecha inválida se trata como no disponible', () => {
  assert.equal(E.getDayInfo('2027-02-30').available, false);
  assert.equal(E.buildStatus(1, at('no-fecha', '10:00')).state, 'unavailable');
});

test('el resultado indica que sigue la regla general y no las excepciones', () => {
  const status = E.buildStatus(4, at('2026-12-21', '12:00'));
  assert.match(status.ruleNote, /regla general/);
  assert.match(status.ruleNote, /excepción/);
  assert.match(status.ruleNote, /taxis/);
  assert.match(status.speechText, /regla general/);
  assert.equal(E.buildStatus(4, at('2027-06-01', '12:00')).ruleNote, '');
});

test('no quedan referencias a la fecha final anterior en la app', () => {
  for (const file of ['app.js', 'engine.js', 'index.html', 'info.html']) {
    assert.ok(!/31 de diciembre de 2026/.test(read(file)), file);
    assert.ok(!/2026-12-31/.test(read(file)), file);
  }
});

test('subtítulo de versión justo debajo del h1 y configuración regional es-CO', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="es-CO">/);
  assert.match(html, /<\/h1>\s*<p class="app-version">Vs 2\.0 · Actualizado a diciembre de 2026<\/p>/);
  assert.match(html, /aria-label="Ver información y ayuda"/);
  assert.match(html, /Creado por Ing\. Alexander Bacca/);
});

test('la ayuda incluye fechas, aviso de sábados, horarios y taxis', () => {
  const html = read('info.html');
  assert.match(html, /Los sábados aplica desde el 16 de enero de 2027/);
  assert.match(html, /21 de diciembre de 2026 al 20 de marzo de 2027/);
  assert.match(html, /7:30 a\. m\. a 7:00 p\. m\./);
  assert.match(html, /7:30 a\. m\. a 6:00 p\. m\./);
  assert.match(html, /Decreto 0243/);
  assert.match(html, /Decreto 0247/);
  assert.match(html, /no establece si un vehículo cumple/);
  assert.match(html, /entrará en operación posteriormente/);
  assert.ok(!/Solidario[^.]*disponible\./.test(html.replace('no lo trata como disponible', '')));
});
