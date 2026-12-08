/**
 * Wortel – Deutsches Wordle (Progressive Web App)
 * Reines Vanilla JavaScript ohne externe Abhängigkeiten.
 */

(() => {
  'use strict';

  /* ========================================================================
     Konstanten & Konfiguration
     ======================================================================== */

  const WORD_LENGTH = 5;
  const MAX_GUESSES = 6;

  // Festes Startdatum für das tägliche „Wort des Tages“ (01.01.2025, Ortszeit)
  const EPOCH_YEAR = 2025;
  const EPOCH_MONTH = 0; // Januar (0-basiert)
  const EPOCH_DAY = 1;

  const STORAGE_KEYS = {
    DAILY_STATE: 'wortel_daily_state',
    STATS: 'wortel_stats',
    SETTINGS: 'wortel_settings',
    SEEN_HELP: 'wortel_seen_help'
  };

  const KEYBOARD_ROWS = [
    ['Q', 'W', 'E', 'R', 'T', 'Z', 'U', 'I', 'O', 'P', 'Ü'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ö', 'Ä'],
    ['ENTER', 'Y', 'X', 'C', 'V', 'B', 'N', 'M', 'BACKSPACE']
  ];

  const WIN_MESSAGES = [
    'Genial!',
    'Großartig!',
    'Beeindruckend!',
    'Stark!',
    'Gut gemacht!',
    'Knapp geschafft!'
  ];

  const STATUS_PRIORITY = {
    absent: 1,
    present: 2,
    correct: 3
  };

  /* ========================================================================
     Zustand
     ======================================================================== */

  const state = {
    mode: 'daily', // 'daily' | 'practice'
    dayIndex: 0,
    solution: '',
    guesses: [], // Abgeschlossene Versuche (Strings)
    evaluations: [], // Zugehörige Auswertungen (Arrays von 'correct'|'present'|'absent')
    currentGuess: '',
    status: 'playing', // 'playing' | 'won' | 'lost'
    isRevealing: false,
    practiceHistory: [],

    // Persistente Daten
    stats: {
      played: 0,
      won: 0,
      currentStreak: 0,
      maxStreak: 0,
      distribution: [0, 0, 0, 0, 0, 0],
      lastCompletedDay: null,
      lastWinRow: null
    },
    settings: {
      darkMode: true,
      highContrast: false,
      hardMode: false,
      haptics: true
    },

    // PWA / Service Worker
    waitingWorker: null,
    deferredInstallPrompt: null,
    swRegistration: null
  };

  /* ========================================================================
     DOM-Referenzen
     ======================================================================== */

  const dom = {};

  function cacheDom() {
    Object.assign(dom, {
      board: document.getElementById('board'),
      keyboard: document.getElementById('keyboard'),
      toastContainer: document.getElementById('toast-container'),
      puzzleBadge: document.getElementById('puzzle-badge'),

      tabDaily: document.getElementById('tab-daily'),
      tabPractice: document.getElementById('tab-practice'),
      btnNewPractice: document.getElementById('btn-new-practice'),

      btnHelp: document.getElementById('btn-help'),
      btnStats: document.getElementById('btn-stats'),
      btnSettings: document.getElementById('btn-settings'),

      modalHelp: document.getElementById('modal-help'),
      modalStats: document.getElementById('modal-stats'),
      modalSettings: document.getElementById('modal-settings'),

      statsResultBanner: document.getElementById('stats-result-banner'),
      statPlayed: document.getElementById('stat-played'),
      statWinrate: document.getElementById('stat-winrate'),
      statStreak: document.getElementById('stat-streak'),
      statMaxStreak: document.getElementById('stat-max-streak'),
      statsDistribution: document.getElementById('stats-distribution'),
      countdownTimer: document.getElementById('countdown-timer'),
      btnShare: document.getElementById('btn-share'),
      btnStatsPractice: document.getElementById('btn-stats-practice'),

      toggleDarkMode: document.getElementById('toggle-dark-mode'),
      toggleHighContrast: document.getElementById('toggle-high-contrast'),
      toggleHardMode: document.getElementById('toggle-hard-mode'),
      toggleHaptics: document.getElementById('toggle-haptics'),
      installSection: document.getElementById('install-section'),
      btnInstallPwa: document.getElementById('btn-install-pwa'),
      networkStatus: document.getElementById('network-status'),

      updateBanner: document.getElementById('update-banner'),
      btnUpdateNow: document.getElementById('btn-update-now'),
      btnUpdateDismiss: document.getElementById('btn-update-dismiss')
    });
  }

  const tileElements = [];
  const rowElements = [];
  const keyElements = new Map();

  /* ========================================================================
     Deterministisches „Wort des Tages“ (DST-sicher, 00:00 Uhr Ortszeit)
     ======================================================================== */

  function getLocalDayIndex(date = new Date()) {
    const utcToday = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const utcEpoch = Date.UTC(EPOCH_YEAR, EPOCH_MONTH, EPOCH_DAY);
    return Math.floor((utcToday - utcEpoch) / 86400000);
  }

  function getDailyWord(dayIndex) {
    const len = SOLUTIONS.length;
    const normalized = ((dayIndex % len) + len) % len;
    return SOLUTIONS[normalized];
  }

  function getRandomPracticeWord() {
    const recent = new Set(state.practiceHistory.slice(-30));
    const dailyWord = getDailyWord(getLocalDayIndex());
    let candidate = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const idx = Math.floor(Math.random() * SOLUTIONS.length);
      candidate = SOLUTIONS[idx];
      if (candidate !== dailyWord && !recent.has(candidate)) {
        break;
      }
    }
    state.practiceHistory.push(candidate);
    return candidate;
  }

  function getTimeUntilMidnight() {
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      0,
      0
    );
    const diffMs = Math.max(0, nextMidnight.getTime() - now.getTime());
    const totalSeconds = Math.floor(diffMs / 1000);
    const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  }

  /* ========================================================================
     Persistenz (LocalStorage mit Fehlerabsicherung)
     ======================================================================== */

  function storageGet(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignorieren, falls LocalStorage voll oder blockiert ist
    }
  }

  function loadSettings() {
    const saved = storageGet(STORAGE_KEYS.SETTINGS);
    if (saved && typeof saved === 'object') {
      state.settings = { ...state.settings, ...saved };
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      // Standard ist Dunkelmodus; nur wenn Nutzer explizit hell bevorzugt und noch keine Einstellung hat
      state.settings.darkMode = true;
    }
    applySettingsToDOM();
  }

  function saveSettings() {
    storageSet(STORAGE_KEYS.SETTINGS, state.settings);
  }

  function applySettingsToDOM() {
    const root = document.documentElement;
    root.dataset.theme = state.settings.darkMode ? 'dark' : 'light';
    root.dataset.contrast = state.settings.highContrast ? 'high' : 'normal';

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', state.settings.darkMode ? '#0F172A' : '#F8FAFC');
    }

    dom.toggleDarkMode.checked = state.settings.darkMode;
    dom.toggleHighContrast.checked = state.settings.highContrast;
    dom.toggleHardMode.checked = state.settings.hardMode;
    dom.toggleHaptics.checked = state.settings.haptics;
  }

  function loadStats() {
    const saved = storageGet(STORAGE_KEYS.STATS);
    if (saved && typeof saved === 'object') {
      state.stats = {
        ...state.stats,
        ...saved,
        distribution:
          Array.isArray(saved.distribution) && saved.distribution.length === MAX_GUESSES
            ? saved.distribution
            : [0, 0, 0, 0, 0, 0]
      };
    }
  }

  function saveStats() {
    storageSet(STORAGE_KEYS.STATS, state.stats);
  }

  function saveDailyGameState() {
    if (state.mode !== 'daily') return;
    storageSet(STORAGE_KEYS.DAILY_STATE, {
      dayIndex: state.dayIndex,
      guesses: state.guesses,
      status: state.status
    });
  }

  /* ========================================================================
     Wordle-Logik (Evaluierung & Schwerer Modus)
     ======================================================================== */

  function evaluateGuess(guess, solution) {
    const result = new Array(WORD_LENGTH).fill('absent');
    const remaining = Object.create(null);

    // 1. Durchgang: Exakte Treffer (grün)
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (guess[i] === solution[i]) {
        result[i] = 'correct';
      } else {
        const ch = solution[i];
        remaining[ch] = (remaining[ch] || 0) + 1;
      }
    }

    // 2. Durchgang: Richtiger Buchstabe an falscher Position (gelb)
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (result[i] === 'correct') continue;
      const ch = guess[i];
      if (remaining[ch] > 0) {
        result[i] = 'present';
        remaining[ch] -= 1;
      }
    }

    return result;
  }

  function validateHardMode(guess) {
    if (!state.settings.hardMode || state.guesses.length === 0) {
      return null;
    }

    const lastIdx = state.guesses.length - 1;
    const prevGuess = state.guesses[lastIdx];
    const prevEval = state.evaluations[lastIdx];

    // 1. Alle grünen Positionen müssen beibehalten werden
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (prevEval[i] === 'correct' && guess[i] !== prevGuess[i]) {
        return `Position ${i + 1} muss „${prevGuess[i]}“ sein`;
      }
    }

    // 2. Alle bekannten Buchstaben (grün + gelb) müssen mindestens so oft vorkommen
    const requiredCounts = Object.create(null);
    for (let i = 0; i < WORD_LENGTH; i++) {
      if (prevEval[i] === 'correct' || prevEval[i] === 'present') {
        const ch = prevGuess[i];
        requiredCounts[ch] = (requiredCounts[ch] || 0) + 1;
      }
    }

    const guessCounts = Object.create(null);
    for (const ch of guess) {
      guessCounts[ch] = (guessCounts[ch] || 0) + 1;
    }

    for (const [ch, needed] of Object.entries(requiredCounts)) {
      if ((guessCounts[ch] || 0) < needed) {
        return needed > 1
          ? `Versuch muss ${needed}× „${ch}“ enthalten`
          : `Versuch muss „${ch}“ enthalten`;
      }
    }

    return null;
  }

  /* ========================================================================
     UI-Aufbau: Spielfeld & Deutsche QWERTZ-Tastatur
     ======================================================================== */

  function buildBoard() {
    dom.board.innerHTML = '';
    tileElements.length = 0;
    rowElements.length = 0;

    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = document.createElement('div');
      row.className = 'board__row';
      row.setAttribute('role', 'row');
      rowElements.push(row);

      const rowTiles = [];
      for (let c = 0; c < WORD_LENGTH; c++) {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.setAttribute('role', 'gridcell');
        tile.setAttribute('aria-label', `Zeile ${r + 1}, Buchstabe ${c + 1}`);
        row.appendChild(tile);
        rowTiles.push(tile);
      }

      tileElements.push(rowTiles);
      dom.board.appendChild(row);
    }
  }

  function buildKeyboard() {
    dom.keyboard.innerHTML = '';
    keyElements.clear();

    for (const rowKeys of KEYBOARD_ROWS) {
      const rowEl = document.createElement('div');
      rowEl.className = 'keyboard__row';

      for (const key of rowKeys) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'key';
        btn.dataset.key = key;

        if (key === 'ENTER') {
          btn.classList.add('key--wide', 'key--enter');
          btn.setAttribute('aria-label', 'Eingabe bestätigen');
          btn.innerHTML =
            '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
        } else if (key === 'BACKSPACE') {
          btn.classList.add('key--wide');
          btn.setAttribute('aria-label', 'Buchstabe löschen');
          btn.innerHTML =
            '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M22 3H7a2 2 0 0 0-1.59.79L1 12l4.41 8.21A2 2 0 0 0 7 21h15a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-3 12.59L17.59 17 14 13.41 10.41 17 9 15.59 12.59 12 9 8.41 10.41 7 14 10.59 17.59 7 19 8.41 15.41 12z"/></svg>';
        } else {
          btn.textContent = key;
          btn.setAttribute('aria-label', key);
        }

        btn.addEventListener('click', () => {
          btn.blur();
          handleInput(key);
        });
        rowEl.appendChild(btn);
        keyElements.set(key, btn);
      }

      dom.keyboard.appendChild(rowEl);
    }
  }

  /* ========================================================================
     Rendering & Animationen
     ======================================================================== */

  function renderFullBoard() {
    for (let r = 0; r < MAX_GUESSES; r++) {
      rowElements[r].classList.remove('board__row--shake');
      const guess = state.guesses[r] || (r === state.guesses.length ? state.currentGuess : '');
      const evaluation = state.evaluations[r] || null;

      for (let c = 0; c < WORD_LENGTH; c++) {
        const tile = tileElements[r][c];
        const letter = guess[c] || '';
        tile.textContent = letter;
        tile.className = 'tile';

        if (evaluation) {
          tile.classList.add(`tile--${evaluation[c]}`);
        } else if (letter) {
          tile.classList.add('tile--filled');
        }
      }
    }
    syncKeyboardColors();
  }

  function renderCurrentRow(popCol = -1) {
    const r = state.guesses.length;
    if (r >= MAX_GUESSES) return;

    for (let c = 0; c < WORD_LENGTH; c++) {
      const tile = tileElements[r][c];
      const letter = state.currentGuess[c] || '';
      tile.textContent = letter;
      tile.classList.toggle('tile--filled', Boolean(letter));
      if (c === popCol) {
        tile.classList.remove('tile--pop');
        void tile.offsetWidth;
        tile.classList.add('tile--pop');
      }
    }
  }

  function syncKeyboardColors() {
    const bestState = new Map();

    for (let r = 0; r < state.guesses.length; r++) {
      const guess = state.guesses[r];
      const evaluation = state.evaluations[r];
      if (!evaluation) continue;

      for (let c = 0; c < WORD_LENGTH; c++) {
        const ch = guess[c];
        const status = evaluation[c];
        const prev = bestState.get(ch);
        if (!prev || STATUS_PRIORITY[status] > STATUS_PRIORITY[prev]) {
          bestState.set(ch, status);
        }
      }
    }

    for (const [key, btn] of keyElements.entries()) {
      if (key === 'ENTER' || key === 'BACKSPACE') continue;
      btn.classList.remove('key--correct', 'key--present', 'key--absent');
      const status = bestState.get(key);
      if (status) {
        btn.classList.add(`key--${status}`);
      }
    }
  }

  function shakeRow(rowIndex) {
    const row = rowElements[rowIndex];
    if (!row) return;
    row.classList.remove('board__row--shake');
    void row.offsetWidth;
    row.classList.add('board__row--shake');
    vibrate([25, 35, 25]);
  }

  function bounceRow(rowIndex) {
    const tiles = tileElements[rowIndex];
    if (!tiles) return;
    tiles.forEach((tile, idx) => {
      setTimeout(() => {
        tile.classList.remove('tile--bounce');
        void tile.offsetWidth;
        tile.classList.add('tile--bounce');
      }, idx * 80);
    });
  }

  function showToast(message, durationMs = 2000) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    dom.toastContainer.prepend(toast);

    // Maximal 2 Toasts gleichzeitig sichtbar halten
    while (dom.toastContainer.children.length > 2) {
      dom.toastContainer.lastElementChild.remove();
    }

    if (durationMs > 0) {
      setTimeout(() => {
        toast.classList.add('toast--hide');
        setTimeout(() => toast.remove(), 240);
      }, durationMs);
    }
  }

  function vibrate(pattern) {
    if (!state.settings.haptics) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Auf manchen Geräten nicht erlaubt
      }
    }
  }

  /* ========================================================================
     Spielablauf & Modus-Wechsel
     ======================================================================== */

  function startDailyMode(announceRollover = false) {
    state.mode = 'daily';
    state.dayIndex = getLocalDayIndex();
    state.solution = getDailyWord(state.dayIndex);
    state.currentGuess = '';
    state.isRevealing = false;

    const saved = storageGet(STORAGE_KEYS.DAILY_STATE);
    if (saved && saved.dayIndex === state.dayIndex && Array.isArray(saved.guesses)) {
      state.guesses = saved.guesses.slice(0, MAX_GUESSES);
      state.evaluations = state.guesses.map((g) => evaluateGuess(g, state.solution));
      state.status = saved.status || 'playing';
    } else {
      state.guesses = [];
      state.evaluations = [];
      state.status = 'playing';
      saveDailyGameState();
    }

    updateModeUI();
    renderFullBoard();

    if (announceRollover) {
      showToast('Neues Wort des Tages verfügbar!', 2600);
    }
  }

  function startPracticeMode() {
    state.mode = 'practice';
    state.solution = getRandomPracticeWord();
    state.guesses = [];
    state.evaluations = [];
    state.currentGuess = '';
    state.status = 'playing';
    state.isRevealing = false;

    updateModeUI();
    renderFullBoard();
  }

  function updateModeUI() {
    const isDaily = state.mode === 'daily';
    dom.tabDaily.classList.toggle('segmented__btn--active', isDaily);
    dom.tabDaily.setAttribute('aria-selected', String(isDaily));
    dom.tabPractice.classList.toggle('segmented__btn--active', !isDaily);
    dom.tabPractice.setAttribute('aria-selected', String(!isDaily));

    dom.puzzleBadge.textContent = isDaily ? `#${state.dayIndex + 1}` : 'Übung';
    dom.btnNewPractice.hidden = isDaily;
  }

  function handleInput(key) {
    if (state.isRevealing || state.status !== 'playing') return;

    if (key === 'BACKSPACE') {
      if (state.currentGuess.length > 0) {
        state.currentGuess = state.currentGuess.slice(0, -1);
        vibrate(8);
        renderCurrentRow();
      }
      return;
    }

    if (key === 'ENTER') {
      submitGuess();
      return;
    }

    if (/^[A-ZÄÖÜ]$/.test(key) && state.currentGuess.length < WORD_LENGTH) {
      const col = state.currentGuess.length;
      state.currentGuess += key;
      vibrate(10);
      renderCurrentRow(col);
    }
  }

  function submitGuess() {
    const rowIdx = state.guesses.length;
    const guess = state.currentGuess;

    if (guess.length < WORD_LENGTH) {
      showToast('Zu kurz – 5 Buchstaben nötig');
      shakeRow(rowIdx);
      return;
    }

    if (!ALLOWED_WORDS.has(guess)) {
      showToast('Nicht in der Wortliste');
      shakeRow(rowIdx);
      return;
    }

    const hardModeError = validateHardMode(guess);
    if (hardModeError) {
      showToast(hardModeError, 2400);
      shakeRow(rowIdx);
      return;
    }

    const evaluation = evaluateGuess(guess, state.solution);
    state.guesses.push(guess);
    state.evaluations.push(evaluation);
    state.currentGuess = '';
    state.isRevealing = true;

    const isWin = guess === state.solution;
    const isLoss = !isWin && state.guesses.length >= MAX_GUESSES;

    if (isWin) {
      state.status = 'won';
    } else if (isLoss) {
      state.status = 'lost';
    }

    // Zustand vorab speichern, falls die App während der Animation geschlossen wird
    saveDailyGameState();

    // Kacheln nacheinander umdrehen
    const flipDelay = 240;
    const tiles = tileElements[rowIdx];
    tiles.forEach((tile, col) => {
      setTimeout(() => {
        tile.classList.add('tile--flip');
        setTimeout(() => {
          tile.classList.remove('tile--filled');
          tile.classList.add(`tile--${evaluation[col]}`);
        }, 250);
      }, col * flipDelay);
    });

    const totalRevealMs = (WORD_LENGTH - 1) * flipDelay + 540;
    setTimeout(() => {
      state.isRevealing = false;
      syncKeyboardColors();

      if (isWin) {
        vibrate([20, 40, 30]);
        bounceRow(rowIdx);
        showToast(WIN_MESSAGES[rowIdx] || 'Geschafft!', 2600);

        if (state.mode === 'daily') {
          recordDailyResult(true, rowIdx + 1);
          setTimeout(() => openModal(dom.modalStats), 1300);
        } else {
          setTimeout(() => showToast('Tippe auf „Neues Wort“ für die nächste Runde', 2600), 1400);
        }
      } else if (isLoss) {
        vibrate([40, 50, 60]);
        showToast(`Lösung: ${state.solution}`, 3600);

        if (state.mode === 'daily') {
          recordDailyResult(false, null);
          setTimeout(() => openModal(dom.modalStats), 1500);
        }
      }
    }, totalRevealMs);
  }

  function recordDailyResult(won, attemptsUsed) {
    if (state.stats.lastCompletedDay === state.dayIndex) {
      return; // Bereits verbucht
    }

    const prevDay = state.stats.lastCompletedDay;
    state.stats.played += 1;

    if (won) {
      state.stats.won += 1;
      if (prevDay === state.dayIndex - 1) {
        state.stats.currentStreak += 1;
      } else {
        state.stats.currentStreak = 1;
      }
      if (state.stats.currentStreak > state.stats.maxStreak) {
        state.stats.maxStreak = state.stats.currentStreak;
      }
      if (attemptsUsed >= 1 && attemptsUsed <= MAX_GUESSES) {
        state.stats.distribution[attemptsUsed - 1] += 1;
        state.stats.lastWinRow = attemptsUsed;
      }
    } else {
      state.stats.currentStreak = 0;
      state.stats.lastWinRow = null;
    }

    state.stats.lastCompletedDay = state.dayIndex;
    saveStats();
  }

  /* ========================================================================
     Statistik & Teilen (Web Share API + Clipboard-Fallback)
     ======================================================================== */

  function renderStatsModal() {
    const { played, won, currentStreak, maxStreak, distribution, lastCompletedDay, lastWinRow } =
      state.stats;
    const winrate = played > 0 ? Math.round((won / played) * 100) : 0;

    dom.statPlayed.textContent = String(played);
    dom.statWinrate.textContent = `${winrate}%`;
    dom.statStreak.textContent = String(currentStreak);
    dom.statMaxStreak.textContent = String(maxStreak);

    // Heutiges Ergebnis-Banner
    const savedDaily = storageGet(STORAGE_KEYS.DAILY_STATE);
    const todayDone =
      savedDaily && savedDaily.dayIndex === getLocalDayIndex() && savedDaily.status !== 'playing';

    if (todayDone) {
      const todayWord = getDailyWord(savedDaily.dayIndex);
      dom.statsResultBanner.hidden = false;
      if (savedDaily.status === 'won') {
        dom.statsResultBanner.innerHTML = `Wort des Tages #${savedDaily.dayIndex + 1} gelöst: <strong>${todayWord}</strong>`;
      } else {
        dom.statsResultBanner.innerHTML = `Wort des Tages #${savedDaily.dayIndex + 1} war: <strong>${todayWord}</strong>`;
      }
      dom.btnShare.hidden = false;
    } else {
      dom.statsResultBanner.hidden = true;
      dom.btnShare.hidden = true;
    }

    // Balkendiagramm der Versuchsverteilung
    const maxVal = Math.max(1, ...distribution);
    dom.statsDistribution.innerHTML = '';

    distribution.forEach((count, idx) => {
      const attemptNum = idx + 1;
      const pct = Math.max(8, Math.round((count / maxVal) * 100));
      const isTodayWin = lastCompletedDay === getLocalDayIndex() && lastWinRow === attemptNum;

      const row = document.createElement('div');
      row.className = 'dist-row';
      row.innerHTML = `
        <span class="dist-row__num">${attemptNum}</span>
        <div class="dist-row__track">
          <div class="dist-row__bar ${isTodayWin ? 'dist-row__bar--highlight' : ''}" style="width: ${pct}%">${count}</div>
        </div>
      `;
      dom.statsDistribution.appendChild(row);
    });

    dom.countdownTimer.textContent = getTimeUntilMidnight();
  }

  function buildShareText() {
    const savedDaily = storageGet(STORAGE_KEYS.DAILY_STATE);
    if (!savedDaily || savedDaily.status === 'playing') return '';

    const solution = getDailyWord(savedDaily.dayIndex);
    const score = savedDaily.status === 'won' ? `${savedDaily.guesses.length}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
    const hardSuffix = state.settings.hardMode ? '*' : '';

    const correctEmoji = state.settings.highContrast ? '🟧' : '🟩';
    const presentEmoji = state.settings.highContrast ? '🟦' : '🟨';
    const absentEmoji = state.settings.darkMode ? '⬛' : '⬜';

    const gridLines = savedDaily.guesses.map((guess) =>
      evaluateGuess(guess, solution)
        .map((res) =>
          res === 'correct' ? correctEmoji : res === 'present' ? presentEmoji : absentEmoji
        )
        .join('')
    );

    return `Wortel #${savedDaily.dayIndex + 1} ${score}${hardSuffix}\n\n${gridLines.join('\n')}`;
  }

  async function shareResult() {
    const text = buildShareText();
    if (!text) return;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Wortel Ergebnis', text });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      showToast('Ergebnis kopiert!', 2000);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      showToast('Ergebnis kopiert!', 2000);
    }
  }

  /* ========================================================================
     Modals & Fokus-Verwaltung
     ======================================================================== */

  function getOpenModal() {
    return [dom.modalHelp, dom.modalStats, dom.modalSettings].find((m) => !m.hidden) || null;
  }

  function openModal(modal) {
    closeAllModals();
    if (modal === dom.modalStats) {
      renderStatsModal();
    }
    if (modal === dom.modalSettings) {
      updateNetworkStatusUI();
    }
    modal.hidden = false;
  }

  function closeAllModals() {
    dom.modalHelp.hidden = true;
    dom.modalStats.hidden = true;
    dom.modalSettings.hidden = true;
  }

  /* ========================================================================
     Service Worker, Auto-Update & PWA-Installationsprompt
     ======================================================================== */

  function showUpdateBanner(worker) {
    state.waitingWorker = worker;
    dom.updateBanner.hidden = false;
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((registration) => {
        state.swRegistration = registration;

        // Falls bereits ein neuer Service Worker wartet
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(registration.waiting);
        }

        // Auf künftige Updates lauschen
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateBanner(newWorker);
            }
          });
        });
      })
      .catch((err) => {
        console.warn('Service Worker Registrierung fehlgeschlagen:', err);
      });
  }

  function setupInstallPrompt() {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.deferredInstallPrompt = event;
      dom.installSection.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      dom.installSection.hidden = true;
      showToast('Wortel wurde installiert!', 2400);
    });

    dom.btnInstallPwa.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      const { outcome } = await state.deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        state.deferredInstallPrompt = null;
        dom.installSection.hidden = true;
      }
    });
  }

  function updateNetworkStatusUI() {
    const online = navigator.onLine;
    dom.networkStatus.textContent = online ? 'Online · Offline bereit' : 'Offline-Modus aktiv';
    dom.networkStatus.classList.toggle('status-pill--offline', !online);
  }

  /* ========================================================================
     Mitternachts-Überwachung & Countdown
     ======================================================================== */

  function checkDayRollover() {
    const latestDay = getLocalDayIndex();
    if (state.mode === 'daily' && latestDay !== state.dayIndex) {
      startDailyMode(true);
      if (!dom.modalStats.hidden) {
        renderStatsModal();
      }
    }
  }

  function startMidnightClock() {
    setInterval(() => {
      if (!dom.modalStats.hidden) {
        dom.countdownTimer.textContent = getTimeUntilMidnight();
      }
      checkDayRollover();
    }, 1000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkDayRollover();
        if (state.swRegistration) {
          state.swRegistration.update().catch(() => {});
        }
      }
    });
  }

  /* ========================================================================
     Event Listener & Initialisierung
     ======================================================================== */

  function bindEvents() {
    // Physische Tastatur
    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const openModalEl = getOpenModal();
      if (event.key === 'Escape' && openModalEl) {
        closeAllModals();
        return;
      }
      if (openModalEl) return;

      if (event.key === 'Enter') {
        event.preventDefault();
        handleInput('ENTER');
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        handleInput('BACKSPACE');
      } else if (event.key.length === 1) {
        const upper = event.key.toLocaleUpperCase('de-DE');
        if (/^[A-ZÄÖÜ]$/.test(upper)) {
          handleInput(upper);
        }
      }
    });

    // Header-Buttons
    dom.btnHelp.addEventListener('click', () => openModal(dom.modalHelp));
    dom.btnStats.addEventListener('click', () => openModal(dom.modalStats));
    dom.btnSettings.addEventListener('click', () => openModal(dom.modalSettings));

    // Modals schließen
    document.querySelectorAll('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', closeAllModals);
    });

    // Modus-Umschalter
    dom.tabDaily.addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (state.mode !== 'daily') {
        startDailyMode(false);
      }
    });
    dom.tabPractice.addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (state.mode !== 'practice') {
        startPracticeMode();
      }
    });
    dom.btnNewPractice.addEventListener('click', (e) => {
      e.currentTarget.blur();
      startPracticeMode();
      showToast('Neues Übungswort gestartet', 1400);
    });

    // Statistik-Aktionen
    dom.btnShare.addEventListener('click', shareResult);
    dom.btnStatsPractice.addEventListener('click', () => {
      closeAllModals();
      startPracticeMode();
    });

    // Einstellungen
    dom.toggleDarkMode.addEventListener('change', (e) => {
      state.settings.darkMode = e.target.checked;
      applySettingsToDOM();
      saveSettings();
    });

    dom.toggleHighContrast.addEventListener('change', (e) => {
      state.settings.highContrast = e.target.checked;
      applySettingsToDOM();
      saveSettings();
    });

    dom.toggleHardMode.addEventListener('change', (e) => {
      if (e.target.checked && state.status === 'playing' && state.guesses.length > 0) {
        e.target.checked = false;
        showToast('Schwerer Modus nur zu Spielbeginn aktivierbar', 2400);
        return;
      }
      state.settings.hardMode = e.target.checked;
      saveSettings();
    });

    dom.toggleHaptics.addEventListener('change', (e) => {
      state.settings.haptics = e.target.checked;
      saveSettings();
      if (state.settings.haptics) vibrate(12);
    });

    // Update-Banner
    dom.btnUpdateNow.addEventListener('click', () => {
      if (state.waitingWorker) {
        state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });
    dom.btnUpdateDismiss.addEventListener('click', () => {
      dom.updateBanner.hidden = true;
    });

    // Online/Offline Events
    window.addEventListener('online', () => {
      updateNetworkStatusUI();
      if (state.swRegistration) {
        state.swRegistration.update().catch(() => {});
      }
    });
    window.addEventListener('offline', () => {
      updateNetworkStatusUI();
      showToast('Offline – Spiel läuft normal weiter', 2200);
    });
  }

  function init() {
    cacheDom();
    loadSettings();
    loadStats();
    buildBoard();
    buildKeyboard();
    bindEvents();
    setupInstallPrompt();
    updateNetworkStatusUI();
    startDailyMode(false);
    startMidnightClock();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
