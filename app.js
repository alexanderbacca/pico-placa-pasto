const storageKey = 'picoPlacaLastDigit';
const engine = window.PicoPlacaEngine;

const selectionScreen = document.getElementById('selection-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const digitGrid = document.getElementById('digit-grid');
const selectedDigitDisplay = document.getElementById('selected-digit-display');
const resultMessage = document.getElementById('result-message');
const activeMessage = document.getElementById('active-message');
const ruleNoteMessage = document.getElementById('rule-note');
const nextRestrictionMessage = document.getElementById('next-restriction-message');
const listenStatusButton = document.getElementById('listen-status-btn');
const addCalendarButton = document.getElementById('add-calendar-btn');
const changePlateButton = document.getElementById('change-plate-btn');
const calendarScreen = document.getElementById('calendar-screen');
const calendarDatesList = document.getElementById('calendar-dates-list');
const addCarFreeDaysButton = document.getElementById('add-carfree-btn');
const calendarBackButton = document.getElementById('calendar-back-btn');

let currentSpeechText = '';
let hasUserInteracted = false;
let currentDigit = null;

function getTodayKey() {
  return engine.getBogotaClock(new Date()).dateKey;
}

function keyToCalendarStamp(dateKey, minutes) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mins = String(minutes % 60).padStart(2, '0');
  return `${dateKey.replace(/-/g, '')}T${hours}${mins}00`;
}

function getUpcomingRestrictionsByWeekday(digit) {
  const firstDateByWeekday = new Map();

  engine.listRestrictionDates(digit, getTodayKey(), false).forEach(({ dateKey, windows }) => {
    if (!windows.some((window) => window.kind === 'regular')) {
      return;
    }
    const weekday = engine.getWeekday(dateKey);
    if (!firstDateByWeekday.has(weekday)) {
      firstDateByWeekday.set(weekday, dateKey);
    }
  });

  return Array.from(firstDateByWeekday.entries())
    .sort((a, b) => (a[1] < b[1] ? -1 : 1))
    .map(([weekday, firstDateKey]) => ({ weekday, firstDateKey }));
}

function buildSingleEventGoogleCalendarUrl(event) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${event.name} - Pasto`,
    dates: `${keyToCalendarStamp(event.dateKey, event.startMinutes)}/${keyToCalendarStamp(event.dateKey, event.endMinutes)}`,
    ctz: engine.TIME_ZONE,
    details: `Jornada de ${event.name} en Pasto, Nariño (${event.act}). Verifica siempre las fuentes oficiales vigentes.`,
    location: 'Pasto, Nariño, Colombia'
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildWeekdayRecurringGoogleCalendarUrl(firstDateKey) {
  const window = engine.REGULAR_WINDOW;
  const untilUtc = `${engine.addDays(engine.PERIOD.end, 1).replace(/-/g, '')}T050000Z`;

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Pico y Placa Pasto',
    dates: `${keyToCalendarStamp(firstDateKey, window.startMinutes)}/${keyToCalendarStamp(firstDateKey, window.endMinutes)}`,
    ctz: engine.TIME_ZONE,
    details: 'Recordatorio de restricción de Pico y Placa en Pasto, Nariño. Si el día es festivo, la restricción regular no aplica. Verifica siempre las fuentes oficiales vigentes.',
    location: 'Pasto, Nariño, Colombia',
    recur: `RRULE:FREQ=WEEKLY;INTERVAL=5;UNTIL=${untilUtc}`
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function getUpcomingCarFreeDays() {
  return engine.listSpecialEvents(getTodayKey());
}

function getPreferredSpanishVoice() {
  const voices = window.speechSynthesis.getVoices();
  const preferredLanguages = ['es-CO', 'es-419', 'es-ES'];

  for (const language of preferredLanguages) {
    const voice = voices.find((item) => item.lang.toLowerCase() === language.toLowerCase());
    if (voice) {
      return voice;
    }
  }

  return voices.find((item) => item.lang.toLowerCase().startsWith('es')) || null;
}

function speakStatus() {
  if (!currentSpeechText || !('speechSynthesis' in window)) {
    return false;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(currentSpeechText);
  const voice = getPreferredSpanishVoice();
  utterance.lang = voice ? voice.lang : 'es-CO';
  utterance.rate = 1;
  utterance.volume = 1;

  if (voice) {
    utterance.voice = voice;
  }

  window.speechSynthesis.speak(utterance);
  return true;
}

function tryAutomaticSpeech() {
  speakStatus();
  listenStatusButton.classList.remove('hidden');
}

function renderCalendarDatesList(digit) {
  const weekdayGroups = getUpcomingRestrictionsByWeekday(digit);
  calendarDatesList.innerHTML = '';

  if (weekdayGroups.length === 0) {
    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'calendar-empty';
    emptyMessage.textContent = `No hay más fechas de restricción registradas hasta el ${engine.formatDate(engine.PERIOD.end, true)}.`;
    calendarDatesList.appendChild(emptyMessage);
    return;
  }

  weekdayGroups.forEach(({ weekday, firstDateKey }) => {
    const item = document.createElement('div');
    item.className = 'calendar-date-item';

    const label = document.createElement('span');
    label.className = 'calendar-date-label';
    label.textContent = `Todos los ${engine.formatDate(firstDateKey, true).split(' ')[0]} (próximo: ${engine.formatDate(firstDateKey, true)})`;

    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'calendar-date-add-btn';
    addButton.textContent = 'Añadir';
    addButton.addEventListener('click', () => {
      window.open(buildWeekdayRecurringGoogleCalendarUrl(firstDateKey), '_blank', 'noopener');
    });

    item.appendChild(label);
    item.appendChild(addButton);
    calendarDatesList.appendChild(item);
  });
}

function showCalendarScreen() {
  if (currentDigit === null) {
    return;
  }

  renderCalendarDatesList(currentDigit);
  dashboardScreen.classList.add('hidden');
  calendarScreen.classList.remove('hidden');
}

function hideCalendarScreen() {
  calendarScreen.classList.add('hidden');
  dashboardScreen.classList.remove('hidden');
}

function renderDigitGrid() {
  for (let digit = 0; digit <= 9; digit += 1) {
    const digitButton = document.createElement('button');
    digitButton.className = 'digit-button';
    digitButton.type = 'button';
    digitButton.textContent = String(digit);
    digitButton.setAttribute('aria-label', `Seleccionar dígito ${digit}`);
    digitButton.addEventListener('click', () => {
      hasUserInteracted = true;
      selectPlateDigit(digit);
    });
    digitGrid.appendChild(digitButton);
  }
}

function selectPlateDigit(digit) {
  localStorage.setItem(storageKey, String(digit));
  showDashboard(digit, true);
}

function renderStatus(digit) {
  const status = engine.buildStatus(digit, new Date());

  resultMessage.textContent = status.title;
  resultMessage.classList.toggle('restricted', status.plateRestrictedToday);
  resultMessage.classList.toggle('free', !status.plateRestrictedToday);
  activeMessage.textContent = status.activeLine;
  activeMessage.classList.toggle('hidden', !status.activeLine);
  nextRestrictionMessage.textContent = status.details;
  ruleNoteMessage.textContent = status.ruleNote;
  ruleNoteMessage.classList.toggle('hidden', !status.ruleNote);
  currentSpeechText = status.speechText;
  addCalendarButton.classList.toggle('hidden', !status.available);
  return status;
}

function showDashboard(digit, shouldTrySpeech = false) {
  selectionScreen.classList.add('hidden');
  calendarScreen.classList.add('hidden');
  dashboardScreen.classList.remove('hidden');
  selectedDigitDisplay.textContent = String(digit);
  currentDigit = digit;
  renderStatus(digit);

  if (shouldTrySpeech) {
    tryAutomaticSpeech();
  } else {
    listenStatusButton.classList.remove('hidden');
  }
}

function resetPlateSelection() {
  window.speechSynthesis?.cancel();
  localStorage.removeItem(storageKey);
  currentDigit = null;
  dashboardScreen.classList.add('hidden');
  calendarScreen.classList.add('hidden');
  selectionScreen.classList.remove('hidden');
  listenStatusButton.classList.add('hidden');
  addCalendarButton.classList.add('hidden');
}

function refreshDashboard() {
  if (currentDigit !== null && !dashboardScreen.classList.contains('hidden')) {
    renderStatus(currentDigit);
  }
}

function initializeApp() {
  const savedDigit = localStorage.getItem(storageKey);
  renderDigitGrid();

  if (savedDigit !== null && /^[0-9]$/.test(savedDigit)) {
    showDashboard(Number(savedDigit), true);
    return;
  }

  selectionScreen.classList.remove('hidden');
  dashboardScreen.classList.add('hidden');
}

listenStatusButton.addEventListener('click', () => {
  hasUserInteracted = true;
  speakStatus();
});

addCalendarButton.addEventListener('click', () => {
  showCalendarScreen();
});

addCarFreeDaysButton.addEventListener('click', () => {
  getUpcomingCarFreeDays().forEach((event) => {
    window.open(buildSingleEventGoogleCalendarUrl(event), '_blank', 'noopener');
  });
});

calendarBackButton.addEventListener('click', () => {
  hideCalendarScreen();
});

changePlateButton.addEventListener('click', resetPlateSelection);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshDashboard();
  }
});
setInterval(refreshDashboard, 60 * 1000);

if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    getPreferredSpanishVoice();
  };
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.error('No se pudo registrar el Service Worker:', error);
    });
  });
}

initializeApp();
