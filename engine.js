(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PicoPlacaEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Motor de cálculo de Pico y Placa de Pasto. No usa el DOM ni localStorage.
  // Fuentes: Decreto municipal 0243 del 14 de diciembre de 2026, modificado por
  // el Decreto 0247 del 21 de diciembre de 2026.

  const TIME_ZONE = 'America/Bogota';
  const PERIOD = { start: '2026-12-21', end: '2027-03-20' };
  const ANCHOR = { mondayKey: '2026-12-21', cycle: 3 };
  const SATURDAY_START = '2027-01-16';
  const REGULAR_WINDOW = { startMinutes: 7 * 60 + 30, endMinutes: 19 * 60 };

  // Columnas en orden lunes a sábado.
  const CYCLES = {
    1: [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [0, 1]],
    2: [[2, 3], [4, 5], [6, 7], [8, 9], [0, 1], [2, 3]],
    3: [[4, 5], [6, 7], [8, 9], [0, 1], [2, 3], [4, 5]],
    4: [[6, 7], [8, 9], [0, 1], [2, 3], [4, 5], [6, 7]],
    5: [[8, 9], [0, 1], [2, 3], [4, 5], [6, 7], [8, 9]]
  };
  const CYCLE_COUNT = 5;

  // Festivos nacionales verificados dentro del periodo (21-dic-2026 a 20-mar-2027).
  // El festivo de San José (22-mar-2027) cae después del fin del periodo.
  const HOLIDAYS = {
    '2026-12-25': 'Navidad',
    '2027-01-01': 'Año Nuevo',
    '2027-01-11': 'Día de los Reyes Magos'
  };

  // Eventos especiales: solo con acto administrativo municipal identificado.
  const SPECIAL_EVENTS = {
    '2026-12-28': {
      name: 'Día sin carro ni moto',
      allPlates: true,
      startMinutes: 7 * 60,
      endMinutes: 14 * 60,
      act: 'Decreto 0084 de 2026, artículo tercero',
      url: 'https://pasto.gov.co/index.php/decretos-2026?download=32720:dec-0084-20-may-2026'
    }
  };

  const MONTH_NAMES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  const UNAVAILABLE_TITLE = 'Calendario no disponible';
  const RULE_NOTE = 'Resultado según la regla general: lunes a sábado, de 7:30 a. m. a 7:00 p. m. Consultar el dígito de la placa no indica si tu vehículo tiene una excepción, y no aplica el horario de taxis. Más detalles en la ayuda.';
  const RULE_SPEECH = 'Este resultado sigue la regla general y no indica si tu vehículo tiene una excepción.';

  function isValidDateKey(key) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      return false;
    }
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }

  function keyToUtcMs(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function addDays(key, days) {
    const date = new Date(keyToUtcMs(key) + days * 86400000);
    return [
      date.getUTCFullYear(),
      String(date.getUTCMonth() + 1).padStart(2, '0'),
      String(date.getUTCDate()).padStart(2, '0')
    ].join('-');
  }

  function getWeekday(key) {
    return new Date(keyToUtcMs(key)).getUTCDay();
  }

  function getBogotaClock(date) {
    const instant = date instanceof Date ? date : new Date(date);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(instant);
    const get = (type) => parts.find((part) => part.type === type).value;
    return {
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute'))
    };
  }

  function resolveClock(input) {
    if (input && typeof input === 'object' && !(input instanceof Date) && 'dateKey' in input) {
      return { dateKey: input.dateKey, minutes: Number(input.minutes) || 0 };
    }
    return getBogotaClock(input === undefined ? new Date() : input);
  }

  function isInPeriod(key) {
    return isValidDateKey(key) && key >= PERIOD.start && key <= PERIOD.end;
  }

  function getCycleNumber(key) {
    if (!isInPeriod(key)) {
      return null;
    }
    const weekday = getWeekday(key);
    const mondayKey = addDays(key, -((weekday + 6) % 7));
    const weeks = Math.round((keyToUtcMs(mondayKey) - keyToUtcMs(ANCHOR.mondayKey)) / (7 * 86400000));
    return ((((ANCHOR.cycle - 1 + weeks) % CYCLE_COUNT) + CYCLE_COUNT) % CYCLE_COUNT) + 1;
  }

  function getDayInfo(key) {
    if (!isInPeriod(key)) {
      return { dateKey: key, available: false };
    }

    const weekday = getWeekday(key);
    const cycle = getCycleNumber(key);
    const holidayName = HOLIDAYS[key] || null;
    const specialEvent = SPECIAL_EVENTS[key] || null;
    let regularDigits = [];
    let exemptionReason = null;

    if (weekday === 0) {
      exemptionReason = 'domingo';
    } else if (holidayName) {
      exemptionReason = 'festivo';
    } else if (weekday === 6 && key < SATURDAY_START) {
      exemptionReason = 'sabado_sin_restriccion';
    } else {
      regularDigits = CYCLES[cycle][weekday - 1].slice();
    }

    return {
      dateKey: key,
      available: true,
      weekday,
      cycle,
      holidayName,
      specialEvent,
      exemptionReason,
      regularApplies: exemptionReason === null,
      regularDigits
    };
  }

  function getRestrictionWindows(digit, key) {
    const info = getDayInfo(key);
    const windows = [];
    if (!info.available) {
      return windows;
    }
    if (info.regularApplies && info.regularDigits.includes(Number(digit))) {
      windows.push({ kind: 'regular', startMinutes: REGULAR_WINDOW.startMinutes, endMinutes: REGULAR_WINDOW.endMinutes });
    }
    if (info.specialEvent && info.specialEvent.allPlates) {
      windows.push({
        kind: 'special',
        name: info.specialEvent.name,
        startMinutes: info.specialEvent.startMinutes,
        endMinutes: info.specialEvent.endMinutes
      });
    }
    return windows;
  }

  function isWindowActive(window, minutes) {
    return minutes >= window.startMinutes && minutes < window.endMinutes;
  }

  function findNextRestriction(digit, fromKey) {
    if (!isValidDateKey(fromKey)) {
      return null;
    }
    let candidate = addDays(fromKey, 1);
    if (candidate < PERIOD.start) {
      candidate = PERIOD.start;
    }
    while (candidate <= PERIOD.end) {
      const windows = getRestrictionWindows(digit, candidate);
      if (windows.length > 0) {
        return { dateKey: candidate, windows };
      }
      candidate = addDays(candidate, 1);
    }
    return null;
  }

  function listRestrictionDates(digit, fromKey, includeFromDate) {
    const results = [];
    let candidate = includeFromDate ? fromKey : addDays(fromKey, 1);
    if (candidate < PERIOD.start) {
      candidate = PERIOD.start;
    }
    while (candidate <= PERIOD.end) {
      const windows = getRestrictionWindows(digit, candidate);
      if (windows.length > 0) {
        results.push({ dateKey: candidate, windows });
      }
      candidate = addDays(candidate, 1);
    }
    return results;
  }

  function listSpecialEvents(fromKey) {
    return Object.keys(SPECIAL_EVENTS)
      .filter((key) => isInPeriod(key) && key >= fromKey)
      .sort()
      .map((key) => Object.assign({ dateKey: key }, SPECIAL_EVENTS[key]));
  }

  function evaluate(digit, now) {
    const clock = resolveClock(now);
    const info = getDayInfo(clock.dateKey);

    if (!info.available) {
      return {
        available: false,
        dateKey: clock.dateKey,
        minutes: clock.minutes,
        plateRestrictedToday: false,
        restrictionActiveNow: false,
        windows: [],
        dayInfo: info,
        nextRestriction: null
      };
    }

    const windows = getRestrictionWindows(digit, clock.dateKey);
    return {
      available: true,
      dateKey: clock.dateKey,
      minutes: clock.minutes,
      plateRestrictedToday: windows.length > 0,
      restrictionActiveNow: windows.some((window) => isWindowActive(window, clock.minutes)),
      windows,
      dayInfo: info,
      nextRestriction: findNextRestriction(digit, clock.dateKey)
    };
  }

  function formatDate(key, includeYear) {
    const [y, m, d] = key.split('-').map(Number);
    const base = `${d} de ${MONTH_NAMES[m - 1]}`;
    if (!includeYear) {
      return base;
    }
    return `${DAY_NAMES[getWeekday(key)]} ${base} de ${y}`;
  }

  function formatTime(minutes) {
    const hours24 = Math.floor(minutes / 60);
    const mins = String(minutes % 60).padStart(2, '0');
    const suffix = hours24 >= 12 ? 'p. m.' : 'a. m.';
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return `${hours12}:${mins} ${suffix}`;
  }

  function describeNext(next) {
    if (!next) {
      return `No hay más restricciones verificadas hasta el ${formatDate(PERIOD.end, true)}`;
    }
    const special = next.windows.find((window) => window.kind === 'special');
    const base = `Tu próxima restricción es el ${formatDate(next.dateKey, true)}`;
    return special ? `${base} (${special.name})` : base;
  }

  function describeExemption(info) {
    if (info.exemptionReason === 'domingo') {
      return 'Hoy es domingo: no aplica la restricción regular';
    }
    if (info.exemptionReason === 'festivo') {
      return `Hoy es festivo (${info.holidayName}): no aplica la restricción regular`;
    }
    if (info.exemptionReason === 'sabado_sin_restriccion') {
      return `Hoy no aplica la restricción de sábado: inicia el ${formatDate(SATURDAY_START, true)}`;
    }
    return '';
  }

  function withPeriod(text) {
    return text.endsWith('.') ? text : `${text}.`;
  }

  function buildStatus(digit, now) {
    const result = evaluate(digit, now);

    if (!result.available) {
      const details = `No hay datos verificados para esta fecha. El calendario cubre del ${formatDate(PERIOD.start, true)} al ${formatDate(PERIOD.end, true)}`;
      return {
        state: 'unavailable',
        available: false,
        plateRestrictedToday: false,
        restrictionActiveNow: false,
        title: UNAVAILABLE_TITLE,
        activeLine: '',
        ruleNote: '',
        details: `${details}.`,
        speechText: `${withPeriod(UNAVAILABLE_TITLE)} ${withPeriod(details)}`,
        nextRestrictionDate: null,
        result
      };
    }

    const lines = [];
    let title;
    let activeLine = '';

    if (result.plateRestrictedToday) {
      title = 'Tu placa tiene restricción hoy';
      activeLine = result.restrictionActiveNow
        ? 'La restricción está activa ahora'
        : 'La restricción no está activa ahora';

      const starts = Math.min(...result.windows.map((window) => window.startMinutes));
      const activeWindows = result.windows.filter((window) => isWindowActive(window, result.minutes));
      if (activeWindows.length > 0) {
        lines.push(`Rige hasta las ${formatTime(Math.max(...activeWindows.map((window) => window.endMinutes)))}`);
      } else if (result.minutes < starts) {
        lines.push(`Empieza a las ${formatTime(starts)}`);
      } else {
        lines.push('La restricción de hoy ya terminó');
      }

      const special = result.windows.find((window) => window.kind === 'special');
      if (special) {
        lines.push(`Hoy es ${special.name}, de ${formatTime(special.startMinutes)} a ${formatTime(special.endMinutes)}`);
      }
    } else {
      title = 'Tu placa no tiene restricción hoy';
      const exemption = describeExemption(result.dayInfo);
      if (exemption) {
        lines.push(exemption);
      }
    }

    lines.push(describeNext(result.nextRestriction));

    const speechParts = [title, activeLine].concat(lines).concat([RULE_SPEECH]).filter(Boolean);
    return {
      state: result.plateRestrictedToday ? 'restricted' : 'free',
      available: true,
      plateRestrictedToday: result.plateRestrictedToday,
      restrictionActiveNow: result.restrictionActiveNow,
      title,
      activeLine,
      ruleNote: RULE_NOTE,
      details: lines.map(withPeriod).join(' '),
      speechText: speechParts.map(withPeriod).join(' '),
      nextRestrictionDate: result.nextRestriction ? result.nextRestriction.dateKey : null,
      result
    };
  }

  return {
    TIME_ZONE, PERIOD, ANCHOR, SATURDAY_START, REGULAR_WINDOW, CYCLES, HOLIDAYS, SPECIAL_EVENTS,
    UNAVAILABLE_TITLE, RULE_NOTE,
    isValidDateKey, addDays, getWeekday, getBogotaClock, isInPeriod, getCycleNumber, getDayInfo,
    getRestrictionWindows, findNextRestriction, listRestrictionDates, listSpecialEvents,
    evaluate, buildStatus, formatDate, formatTime
  };
}));
