const storageKey = 'picoPlacaLastDigit';
const engine = window.PicoPlacaEngine;
const calendarTools = window.PicoPlacaCalendar;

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
const specialDatesList = document.getElementById('special-dates-list');
const downloadIcsButton = document.getElementById('download-ics-btn');
const calendarBackButton = document.getElementById('calendar-back-btn');

let currentSpeechText = '';
let hasUserInteracted = false;
let currentDigit = null;
let currentCalendarEvents = [];

function getClock() {
  return engine.getBogotaClock(new Date());
}

function openGoogleCalendar(event) {
  window.open(calendarTools.buildGoogleSeriesUrl(event), '_blank', 'noopener');
}

function downloadIcsFile(events) {
  const content = calendarTools.buildIcs(events, new Date());
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pico-y-placa-pasto-placa-${currentDigit}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function createCalendarItem(event) {
  const item = document.createElement('div');
  item.className = 'calendar-date-item';

  const label = document.createElement('span');
  label.className = 'calendar-date-label';
  const dateText = calendarTools.describeEventLabel(event);
  label.appendChild(document.createTextNode(event.dayName ? `${event.dayName}: ${dateText}` : dateText));
  if (event.repeatNote) {
    label.appendChild(document.createElement('br'));
    const note = document.createElement('small');
    note.textContent = event.repeatNote;
    label.appendChild(note);
  }

  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'calendar-date-add-btn';
  addButton.textContent = 'Google Calendar';
  const repeatLabel = event.recurring ? `, se repite cada ${calendarTools.SERIES_INTERVAL_WEEKS} semanas` : '';
  addButton.setAttribute('aria-label', `Añadir a Google Calendar: ${event.title}, ${dateText}${repeatLabel}`);
  addButton.addEventListener('click', () => {
    openGoogleCalendar(event);
  });

  item.appendChild(label);
  item.appendChild(addButton);
  return item;
}

function appendEmptyMessage(container, text) {
  const emptyMessage = document.createElement('p');
  emptyMessage.className = 'calendar-empty';
  emptyMessage.textContent = text;
  container.appendChild(emptyMessage);
}

function renderCalendarDatesList(digit) {
  const clock = getClock();
  const restrictionEvents = calendarTools.buildRestrictionEvents(digit, clock);
  const restrictionItems = calendarTools.buildWeekdaySeries(digit, clock);
  const specialEvents = calendarTools.buildSpecialEvents(clock);

  calendarDatesList.innerHTML = '';
  specialDatesList.innerHTML = '';

  if (restrictionEvents.length === 0) {
    appendEmptyMessage(calendarDatesList, calendarTools.NO_DATES_RESTRICTION);
  } else {
    restrictionItems.forEach((item) => {
      calendarDatesList.appendChild(createCalendarItem(item));
    });
  }

  if (specialEvents.length === 0) {
    appendEmptyMessage(specialDatesList, calendarTools.NO_DATES_SPECIAL);
  } else {
    specialEvents.forEach((event) => {
      specialDatesList.appendChild(createCalendarItem(event));
    });
  }

  currentCalendarEvents = restrictionEvents.concat(specialEvents);
  downloadIcsButton.classList.toggle('hidden', currentCalendarEvents.length === 0);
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
  resultMessage.classList.toggle('restricted', status.state === 'restricted');
  resultMessage.classList.toggle('free', status.state === 'free');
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

downloadIcsButton.addEventListener('click', () => {
  if (currentCalendarEvents.length > 0) {
    downloadIcsFile(currentCalendarEvents);
  }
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
