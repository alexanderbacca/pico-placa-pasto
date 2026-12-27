(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine.js'));
  } else {
    root.PicoPlacaCalendar = factory(root.PicoPlacaEngine);
  }
}(typeof self !== 'undefined' ? self : this, function (engine) {
  'use strict';

  // Eventos de calendario generados con el mismo motor que usa el panel.
  // Solo se exportan fechas verificadas dentro del periodo de los Decretos 0243 y 0247 de 2026.

  const SOURCES = {
    decreto0243: {
      label: 'Decreto 0243 de 2026',
      url: 'https://www.pasto.gov.co/index.php/decretos-2026?download=3116978:dec-0243-14-dic-2026'
    },
    decreto0247: {
      label: 'Decreto 0247 de 2026',
      url: 'https://www.pasto.gov.co/index.php/decretos-2026?download=3116997:dec-0247-21-dic-2026'
    }
  };

  const LOCATION = 'Pasto, Nariño, Colombia';
  const REMINDER_MINUTES = 60;
  const NO_DATES_RESTRICTION = 'No hay fechas de restricción verificadas para tu placa desde hoy hasta el 20 de marzo de 2027.';
  const NO_DATES_SPECIAL = 'No hay días sin carro ni moto verificados desde hoy.';

  function isStillRelevant(windowEnd, dateKey, clock) {
    return dateKey > clock.dateKey || (dateKey === clock.dateKey && windowEnd > clock.minutes);
  }

  function describeWindow(startMinutes, endMinutes) {
    return `de ${engine.formatTime(startMinutes)} a ${engine.formatTime(endMinutes)}`;
  }

  function buildRestrictionEvents(digit, clock) {
    const events = [];
    engine.listRestrictionDates(digit, clock.dateKey, true).forEach(({ dateKey, windows }) => {
      windows.filter((window) => window.kind === 'regular').forEach((window) => {
        if (!isStillRelevant(window.endMinutes, dateKey, clock)) {
          return;
        }
        const hours = describeWindow(window.startMinutes, window.endMinutes);
        events.push({
          id: `restriccion-${dateKey}-${digit}`,
          type: 'restriction',
          dateKey,
          startMinutes: window.startMinutes,
          endMinutes: window.endMinutes,
          title: `Pico y Placa Pasto: placa ${digit}`,
          description: `Restricción general de Pico y Placa en Pasto para placas terminadas en ${digit}, ${hours}. Este evento no indica si tu vehículo tiene una excepción. Fuentes: ${SOURCES.decreto0243.label} (${SOURCES.decreto0243.url}) y ${SOURCES.decreto0247.label} (${SOURCES.decreto0247.url}).`,
          reminderText: `Recordatorio: dentro de una hora empieza la restricción de Pico y Placa para placas terminadas en ${digit}.`
        });
      });
    });
    return events;
  }

  function isVerifiedSpecialEvent(event) {
    return Boolean(
      event && event.name && event.act && /^https:\/\//.test(event.url || '') &&
      Number.isInteger(event.startMinutes) && Number.isInteger(event.endMinutes) &&
      event.startMinutes < event.endMinutes && engine.isInPeriod(event.dateKey)
    );
  }

  function buildSpecialEvents(clock) {
    return engine.listSpecialEvents(clock.dateKey)
      .filter(isVerifiedSpecialEvent)
      .filter((event) => isStillRelevant(event.endMinutes, event.dateKey, clock))
      .map((event) => ({
        id: `especial-${event.dateKey}`,
        type: 'special',
        dateKey: event.dateKey,
        startMinutes: event.startMinutes,
        endMinutes: event.endMinutes,
        title: `${event.name} - Pasto`,
        description: `Jornada de ${event.name} en Pasto, ${describeWindow(event.startMinutes, event.endMinutes)}, según el ${event.act}. Fuente oficial: ${event.url}`,
        reminderText: `Recordatorio: dentro de una hora empieza el ${event.name} en Pasto.`
      }));
  }

  function toLocalStamp(dateKey, minutes) {
    const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mins = String(minutes % 60).padStart(2, '0');
    return `${dateKey.replace(/-/g, '')}T${hours}${mins}00`;
  }

  function buildGoogleCalendarUrl(event) {
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: event.title,
      dates: `${toLocalStamp(event.dateKey, event.startMinutes)}/${toLocalStamp(event.dateKey, event.endMinutes)}`,
      ctz: engine.TIME_ZONE,
      details: event.description,
      location: LOCATION
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function escapeIcsText(text) {
    return String(text)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function foldIcsLine(line) {
    const encoder = new TextEncoder();
    const parts = [];
    let current = '';
    let currentBytes = 0;
    let limit = 75;
    for (const char of line) {
      const size = encoder.encode(char).length;
      if (currentBytes + size > limit) {
        parts.push(current);
        current = '';
        currentBytes = 0;
        limit = 74;
      }
      current += char;
      currentBytes += size;
    }
    parts.push(current);
    return parts.join('\r\n ');
  }

  function formatUtcStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function buildIcs(events, now) {
    const stamp = formatUtcStamp(now instanceof Date ? now : new Date());
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Pico y Placa Pasto//ES',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Pico y Placa Pasto',
      'X-WR-TIMEZONE:America/Bogota',
      'BEGIN:VTIMEZONE',
      'TZID:America/Bogota',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0500',
      'TZNAME:-05',
      'END:STANDARD',
      'END:VTIMEZONE'
    ];
    events.forEach((event) => {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${event.id}@pico-placa-pasto`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=America/Bogota:${toLocalStamp(event.dateKey, event.startMinutes)}`,
        `DTEND;TZID=America/Bogota:${toLocalStamp(event.dateKey, event.endMinutes)}`,
        `SUMMARY:${escapeIcsText(event.title)}`,
        `DESCRIPTION:${escapeIcsText(event.description)}`,
        `LOCATION:${escapeIcsText(LOCATION)}`,
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `TRIGGER:-PT${REMINDER_MINUTES}M`,
        `DESCRIPTION:${escapeIcsText(event.reminderText)}`,
        'END:VALARM',
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');
    return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
  }

  function describeEventLabel(event) {
    return `${engine.formatDate(event.dateKey, true)} · ${describeWindow(event.startMinutes, event.endMinutes)}`;
  }

  // Series semanales: los ciclos rotan cada semana, por lo que un mismo día de la semana
  // se repite cada 5 semanas para una placa. Solo se agrupa si las fechas del motor
  // coinciden exactamente con esa repetición; si no, cada fecha queda individual.
  const SERIES_INTERVAL_WEEKS = 5;
  const SERIES_ORDER = [1, 2, 3, 4, 5, 6];

  function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function formatDateList(dateKeys) {
    const names = dateKeys.map((key) => engine.formatDate(key, false));
    if (names.length === 1) {
      return names[0];
    }
    return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  }

  function isCompleteSeries(events) {
    if (events.length < 2) {
      return false;
    }
    const step = SERIES_INTERVAL_WEEKS * 7;
    for (let index = 0; index < events.length - 1; index += 1) {
      if (engine.addDays(events[index].dateKey, step) !== events[index + 1].dateKey) {
        return false;
      }
    }
    return engine.addDays(events[events.length - 1].dateKey, step) > engine.PERIOD.end;
  }

  function buildSeriesItem(events, weekday, digit) {
    const first = events[0];
    const dateKeys = events.map((event) => event.dateKey);
    const recurring = events.length > 1;
    const dayName = capitalize(engine.formatDate(first.dateKey, true).split(' ')[0]);
    const repeatNote = recurring
      ? `Se repite cada ${SERIES_INTERVAL_WEEKS} semanas: ${formatDateList(dateKeys)} (${events.length} fechas, hasta el ${engine.formatDate(engine.PERIOD.end, true)}).`
      : '';
    return Object.assign({}, first, {
      id: `serie-${weekday}-${first.dateKey}-${digit}`,
      type: 'series',
      weekday,
      dayName,
      dateKeys,
      recurring,
      count: events.length,
      repeatNote,
      description: recurring ? `${first.description} ${repeatNote}` : first.description
    });
  }

  function buildWeekdaySeries(digit, clock) {
    const groups = new Map();
    buildRestrictionEvents(digit, clock).forEach((event) => {
      const weekday = engine.getWeekday(event.dateKey);
      if (!groups.has(weekday)) {
        groups.set(weekday, []);
      }
      groups.get(weekday).push(event);
    });

    const items = [];
    SERIES_ORDER.forEach((weekday) => {
      const events = groups.get(weekday);
      if (!events) {
        return;
      }
      if (events.length === 1 || isCompleteSeries(events)) {
        items.push(buildSeriesItem(events, weekday, digit));
        return;
      }
      events.forEach((event) => items.push(buildSeriesItem([event], weekday, digit)));
    });
    return items;
  }

  function buildGoogleSeriesUrl(item) {
    const url = new URL(buildGoogleCalendarUrl(item));
    if (item.recurring) {
      url.searchParams.set('recur', `RRULE:FREQ=WEEKLY;INTERVAL=${SERIES_INTERVAL_WEEKS};COUNT=${item.count}`);
    }
    return url.toString();
  }

  return {
    SOURCES, LOCATION, REMINDER_MINUTES, NO_DATES_RESTRICTION, NO_DATES_SPECIAL,
    buildRestrictionEvents, buildSpecialEvents, isVerifiedSpecialEvent,
    buildGoogleCalendarUrl, buildWeekdaySeries, buildGoogleSeriesUrl, SERIES_INTERVAL_WEEKS,
    buildIcs, escapeIcsText, foldIcsLine, describeEventLabel
  };
}));
