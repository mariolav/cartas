/**
 * RoU-Cartas — Desconfío (js/desconfio.js)
 * 48-card Spanish deck (1..12 in 4 suits, 12 cards per suit) | 3P or 4P
 * Classic Uruguayan bluffing game by suit:
 *  - Play 1..4 cards face-down declaring a suit (Oro, Copa, Espada, or Basto).
 *  - Next player either adds 1..4 cards claiming the same suit, or calls "¡Desconfío!".
 *  - Caught lying -> bluffer takes the entire pile; telling the truth -> challenger takes the pile!
 *  - First player to empty their hand (and survive any challenge) wins.
 *  - Includes natural Rioplatense neural voice clips (Web Audio API + fallbacks).
 */
(function () {
  const SUITS = ['oros', 'copas', 'espadas', 'bastos'];
  const SUIT_INFO = {
    oros: {
      singular: 'Oro',
      plural: 'Oros',
      clip: 'oro',
      activeCls: 'bg-amber-500/30 border-amber-300 text-amber-100 ring-1 ring-amber-300/70',
      badgeCls: 'text-amber-200 bg-amber-950/80 border-amber-400/50',
      iconCls: 'text-amber-400'
    },
    copas: {
      singular: 'Copa',
      plural: 'Copas',
      clip: 'copa',
      activeCls: 'bg-rose-500/30 border-rose-300 text-rose-100 ring-1 ring-rose-300/70',
      badgeCls: 'text-rose-200 bg-rose-950/80 border-rose-400/50',
      iconCls: 'text-rose-400'
    },
    espadas: {
      singular: 'Espada',
      plural: 'Espadas',
      clip: 'espada',
      activeCls: 'bg-sky-500/30 border-sky-300 text-sky-100 ring-1 ring-sky-300/70',
      badgeCls: 'text-sky-200 bg-sky-950/80 border-sky-400/50',
      iconCls: 'text-sky-400'
    },
    bastos: {
      singular: 'Basto',
      plural: 'Bastos',
      clip: 'basto',
      activeCls: 'bg-emerald-500/30 border-emerald-300 text-emerald-100 ring-1 ring-emerald-300/70',
      badgeCls: 'text-emerald-200 bg-emerald-950/80 border-emerald-400/50',
      iconCls: 'text-emerald-400'
    }
  };

  const NAMES_4P = ['Vos', 'IA Oeste', 'IA Norte', 'IA Este'];
  const NAMES_3P = ['Vos', 'IA Oeste', 'IA Este'];

  const s = {
    stageEl: null,
    playerCount: 4, // 3 or 4
    wins: [0, 0, 0, 0],
    hands: [],
    pile: [], // all face-down cards in center
    declaredSuit: null,
    lastPlay: null, // { playerIdx, cards: [], declaredSuit }
    turnIndex: 0,
    selectedIds: new Set(),
    chosenSuit: 'oros',
    phase: 'PLAY', // 'PLAY' | 'REVEAL' | 'MATCH_OVER'
    revealInfo: null, // { challengerIdx, accusedIdx, cards, declaredSuit, wasLie }
    speeches: {},
    speechTimers: {},
    voiceEnabled: (() => {
      try {
        return typeof localStorage === 'undefined' || localStorage.getItem('rou_desconfio_voice') !== 'false';
      } catch (_) {
        return true;
      }
    })(),
    aiBusy: false,
    aiTimer: null
  };

  function pName(idx) {
    return s.playerCount === 3 ? NAMES_3P[idx] : NAMES_4P[idx];
  }

  function suitLabel(suit) {
    return (SUIT_INFO[suit] && SUIT_INFO[suit].singular) || 'Oro';
  }

  function suitIconSVG(suit, cls = 'w-3.5 h-3.5') {
    const colorCls = (SUIT_INFO[suit] && SUIT_INFO[suit].iconCls) || 'text-amber-300';
    if (suit === 'oros') {
      return `<svg viewBox="0 0 24 24" class="${cls} ${colorCls} shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.2"/><circle cx="12" cy="12" r="4"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"/></svg>`;
    }
    if (suit === 'copas') {
      return `<svg viewBox="0 0 24 24" class="${cls} ${colorCls} shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="currentColor" fill-opacity="0.2"/><path d="M12 14v5M8 20h8"/></svg>`;
    }
    if (suit === 'espadas') {
      return `<svg viewBox="0 0 24 24" class="${cls} ${colorCls} shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 3.5L19 3l-.5 4.5-8.5 8.5-4-4L14.5 3.5z" fill="currentColor" fill-opacity="0.2"/><path d="M5 13l6 6M4 20l4-4"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" class="${cls} ${colorCls} shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.5 3.5c2.2 1 3 3.4 1.6 5.6L9.5 19.5c-1.1 1.4-3.1 1.7-4.5.6-1.3-1-1.6-2.9-.7-4.3L11.7 5.3c.9-1.4 2.4-2.4 3.8-1.8z" fill="currentColor" fill-opacity="0.22"/><path d="M13 8l2 1.5M9.5 12.5l2 1.5"/></svg>`;
  }

  function clearTimers() {
    clearTimeout(s.aiTimer);
    s.aiTimer = null;
    s.aiBusy = false;
    Object.values(s.speechTimers).forEach(clearTimeout);
    s.speechTimers = {};
    s.speeches = {};
  }

  function showSpeech(idx, text) {
    s.speeches[idx] = text;
    const el = document.getElementById(`desc-speech-${idx}`);
    if (el) {
      el.textContent = text;
      el.classList.remove('hidden');
    }
    clearTimeout(s.speechTimers[idx]);
    s.speechTimers[idx] = setTimeout(() => {
      delete s.speeches[idx];
      const bubble = document.getElementById(`desc-speech-${idx}`);
      if (bubble) bubble.classList.add('hidden');
    }, 2400);
  }

  /* ---- Uruguayan Male Neural Audio Engine ---- */
  const VOICE_PACKS = {
    0: 'm1', // es-UY-MateoNeural (Vos)
    1: 'm2', // es-AR-TomasNeural (IA Oeste)
    2: 'm3', // es-UY-MateoNeural pitched (IA Norte / IA Este en 3P)
    3: 'm4'  // es-AR-TomasNeural pitched (IA Este en 4P)
  };

  const PRELOAD_CLIPS = ['desconfio', 'oro', 'copa', 'espada', 'basto'];

  const CLIP_TEXT = {
    desconfio: '¡Desconfío!',
    oro: 'Oro.',
    copa: 'Copa.',
    espada: 'Espada.',
    basto: 'Basto.'
  };

  const MALE_VOICE_RE = /\b(mateo|tom[aá]s|diego|jorge|juan|carlos|[aá]lvaro|pablo|ra[uú]l|emilio|dar[ií]o|rodrigo|alonso|andr[eé]s|enrique|antonio|miguel|male|hombre|es-us-x-sfb|es-es-x-eef|es-us-x-esf)\b/i;
  const FEMALE_VOICE_RE = /\b(valentina|elena|sabina|helena|m[oó]nica|paulina|luc[ií]a|sof[ií]a|dalia|elvira|camila|paloma|salom[eé]|laura|mar[ií]a|female|mujer)\b/i;

  let audioCtx = null;
  let activeSource = null;
  const bufferCache = new Map();
  const bufferInflight = new Map();
  let descAudio = null;
  let audioQueue = [];
  let isPlayingAudio = false;
  let activePlayToken = 0;
  let audioWatchdog = null;
  let audioUnlockBound = false;
  let audioUnlocked = false;
  let speechVoices = [];
  let speechQueueCount = 0;
  let voicesListenerBound = false;

  function canUseWebAudio() {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
    if (window.location && window.location.protocol === 'file:') return false;
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  function ensureAudioContext() {
    if (!canUseWebAudio()) return null;
    if (!audioCtx) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
      } catch (_) {
        audioCtx = null;
      }
    }
    return audioCtx;
  }

  function loadAudioBuffer(url) {
    if (bufferCache.has(url)) return Promise.resolve(bufferCache.get(url));
    if (bufferInflight.has(url)) return bufferInflight.get(url);
    const ctx = ensureAudioContext();
    if (!ctx) return Promise.resolve(null);

    const p = fetch(url)
      .then(resp => (resp && resp.ok ? resp.arrayBuffer() : null))
      .then(arrBuf => {
        if (!arrBuf) return null;
        return ctx.decodeAudioData(arrBuf.slice(0));
      })
      .then(decoded => {
        if (decoded) bufferCache.set(url, decoded);
        return decoded || null;
      })
      .catch(() => null)
      .finally(() => {
        bufferInflight.delete(url);
      });
    bufferInflight.set(url, p);
    return p;
  }

  function preloadAllClips() {
    if (!s.voiceEnabled || !canUseWebAudio()) return;
    if (!ensureAudioContext()) return;
    for (const pack of ['m1', 'm2', 'm3', 'm4']) {
      for (const key of PRELOAD_CLIPS) {
        loadAudioBuffer(`audio/desconfio/${pack}/${key}.mp3`);
      }
    }
  }

  function unlockAudioHandler() {
    try {
      const ctx = ensureAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          const r = ctx.resume();
          if (r && typeof r.then === 'function') {
            r.then(() => {
              if (ctx.state === 'running') {
                audioUnlocked = true;
                unbindAudioUnlock();
                preloadAllClips();
              }
            }).catch(() => {});
          }
        } else if (ctx.state === 'running') {
          audioUnlocked = true;
          unbindAudioUnlock();
          preloadAllClips();
        }
      } else if (typeof Audio !== 'undefined') {
        if (!descAudio) {
          descAudio = new Audio();
          descAudio.preload = 'auto';
        }
        audioUnlocked = true;
        unbindAudioUnlock();
      }
    } catch (_) { /* ignore */ }
  }

  function bindAudioUnlock() {
    if (audioUnlockBound || audioUnlocked || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    audioUnlockBound = true;
    document.addEventListener('pointerdown', unlockAudioHandler, { capture: true, passive: true });
    document.addEventListener('touchstart', unlockAudioHandler, { capture: true, passive: true });
    document.addEventListener('click', unlockAudioHandler, { capture: true, passive: true });
    document.addEventListener('keydown', unlockAudioHandler, { capture: true, passive: true });
  }

  function unbindAudioUnlock() {
    if (!audioUnlockBound || typeof document === 'undefined' || typeof document.removeEventListener !== 'function') return;
    audioUnlockBound = false;
    document.removeEventListener('pointerdown', unlockAudioHandler, { capture: true });
    document.removeEventListener('touchstart', unlockAudioHandler, { capture: true });
    document.removeEventListener('click', unlockAudioHandler, { capture: true });
    document.removeEventListener('keydown', unlockAudioHandler, { capture: true });
  }

  function canUseSpeech() {
    return typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';
  }

  function loadVoices() {
    if (!canUseSpeech()) return [];
    try {
      const list = window.speechSynthesis.getVoices();
      if (Array.isArray(list) && list.length > 0) {
        speechVoices = list;
      }
      if (!voicesListenerBound && typeof window.speechSynthesis.addEventListener === 'function') {
        voicesListenerBound = true;
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          try {
            const updated = window.speechSynthesis.getVoices();
            if (Array.isArray(updated) && updated.length > 0) speechVoices = updated;
          } catch (_) { /* ignore */ }
        });
      }
    } catch (_) { /* ignore */ }
    return speechVoices;
  }

  function pickUruguayanVoice(playerIdx = 0) {
    const voices = loadVoices();
    if (!voices || voices.length === 0) return null;

    const isEs = (v) => /^es\b/i.test(v.lang || '');
    const isUY = (v) => /^es[-_]uy\b/i.test(v.lang || '');
    const isAR = (v) => /^es[-_]ar\b/i.test(v.lang || '');
    const isLatAm = (v) =>
      /^es[-_](419|py|cl|mx|us|co|pe)\b/i.test(v.lang || '') ||
      (isEs(v) && /uruguay|argentin|latino|rioplat/i.test(v.name || ''));
    const isMale = (v) => MALE_VOICE_RE.test(v.name || '') && !FEMALE_VOICE_RE.test(v.name || '');
    const isNotFemale = (v) => !FEMALE_VOICE_RE.test(v.name || '');

    const tiers = [
      voices.filter(v => isUY(v) && isMale(v)),
      voices.filter(v => isAR(v) && isMale(v)),
      voices.filter(v => isLatAm(v) && isMale(v)),
      voices.filter(v => isEs(v) && isMale(v)),
      voices.filter(v => isUY(v) && isNotFemale(v)),
      voices.filter(v => isAR(v) && isNotFemale(v)),
      voices.filter(v => isEs(v) && isNotFemale(v)),
      voices.filter(v => isEs(v))
    ];
    const chosen = tiers.find(t => t.length > 0) || [];
    if (!chosen.length) return null;
    return chosen[Math.abs(playerIdx) % chosen.length] || chosen[0];
  }

  function speakFallbackTTS(playerIdx, text) {
    if (!s.voiceEnabled || !s.stageEl || !text || !canUseSpeech()) return;
    const cleanText = String(text).replace(/[«»]/g, '').trim();
    if (!cleanText) return;
    if (speechQueueCount >= 3) {
      try { window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
      speechQueueCount = 0;
    }
    try {
      const utter = new SpeechSynthesisUtterance(cleanText);
      const voice = pickUruguayanVoice(playerIdx);
      if (voice) utter.voice = voice;
      utter.lang = (voice && voice.lang) ? voice.lang : 'es-UY';
      utter.pitch = 1.0;
      utter.rate = 1.0;
      utter.volume = 1;

      speechQueueCount += 1;
      const done = () => { speechQueueCount = Math.max(0, speechQueueCount - 1); };
      utter.onend = done;
      utter.onerror = done;

      window.speechSynthesis.speak(utter);
    } catch (_) { /* ignore */ }
  }

  function stopSpeech() {
    activePlayToken += 1;
    clearTimeout(audioWatchdog);
    audioWatchdog = null;
    audioQueue = [];
    isPlayingAudio = false;
    if (activeSource) {
      try {
        activeSource.onended = null;
        activeSource.stop();
        activeSource.disconnect();
      } catch (_) { /* ignore */ }
      activeSource = null;
    }
    if (descAudio) {
      try {
        descAudio.onended = null;
        descAudio.onerror = null;
        descAudio.pause();
        descAudio.currentTime = 0;
      } catch (_) { /* ignore */ }
    }
    if (!canUseSpeech()) {
      speechQueueCount = 0;
      return;
    }
    try {
      window.speechSynthesis.cancel();
    } catch (_) { /* ignore */ }
    speechQueueCount = 0;
  }

  function finishAudioPlayback(token) {
    if (token !== activePlayToken) return;
    clearTimeout(audioWatchdog);
    audioWatchdog = null;
    isPlayingAudio = false;
    drainAudioQueue();
  }

  function playViaHTMLAudio(item, token) {
    if (token !== activePlayToken || !s.voiceEnabled || !s.stageEl) return;
    if (typeof Audio === 'undefined') {
      speakFallbackTTS(item.playerIdx, item.fallbackText);
      finishAudioPlayback(token);
      return;
    }

    try {
      if (!descAudio) descAudio = new Audio();
      let settled = false;
      const fallbackOnce = (err) => {
        if (settled || token !== activePlayToken) return;
        settled = true;
        if (err && err.name === 'AbortError') return;
        speakFallbackTTS(item.playerIdx, item.fallbackText);
        finishAudioPlayback(token);
      };
      descAudio.onended = () => {
        if (settled || token !== activePlayToken) return;
        settled = true;
        finishAudioPlayback(token);
      };
      descAudio.onerror = () => fallbackOnce(null);
      descAudio.pause();
      descAudio.src = item.url;
      try { descAudio.currentTime = 0; } catch (_) { /* ignore */ }
      descAudio.volume = 1;
      descAudio.playbackRate = 1;
      const playRes = descAudio.play();
      if (playRes && typeof playRes.catch === 'function') {
        playRes.catch(fallbackOnce);
      }
    } catch (_) {
      if (token !== activePlayToken) return;
      speakFallbackTTS(item.playerIdx, item.fallbackText);
      finishAudioPlayback(token);
    }
  }

  function startDecodedBuffer(ctx, buf, item, token) {
    if (token !== activePlayToken || !s.voiceEnabled || !s.stageEl) return;
    if (!buf || !ctx) {
      playViaHTMLAudio(item, token);
      return;
    }
    const startNode = () => {
      if (token !== activePlayToken || !s.voiceEnabled || !s.stageEl) return;
      if (ctx.state !== 'running') {
        playViaHTMLAudio(item, token);
        return;
      }
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        activeSource = src;
        src.onended = () => {
          if (activeSource === src) activeSource = null;
          finishAudioPlayback(token);
        };
        src.start(0);
      } catch (_) {
        playViaHTMLAudio(item, token);
      }
    };

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().then(startNode).catch(() => playViaHTMLAudio(item, token));
    } else {
      startNode();
    }
  }

  function drainAudioQueue() {
    if (isPlayingAudio || audioQueue.length === 0 || !s.voiceEnabled || !s.stageEl) return;
    const item = audioQueue.shift();
    if (!item) return;

    const token = ++activePlayToken;
    isPlayingAudio = true;
    clearTimeout(audioWatchdog);
    audioWatchdog = setTimeout(() => {
      if (token !== activePlayToken) return;
      if (activeSource) {
        try { activeSource.onended = null; activeSource.stop(); } catch (_) { /* ignore */ }
        activeSource = null;
      }
      finishAudioPlayback(token);
    }, 5500);

    const ctx = ensureAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      const cached = bufferCache.get(item.url);
      if (cached) {
        startDecodedBuffer(ctx, cached, item, token);
      } else {
        loadAudioBuffer(item.url).then(buf => startDecodedBuffer(ctx, buf, item, token));
      }
      return;
    }

    playViaHTMLAudio(item, token);
  }

  function playDesconfioClips(playerIdx, clipKeys, { interrupt = false } = {}) {
    if (!s.voiceEnabled || !s.stageEl || !clipKeys) return;
    const keys = (Array.isArray(clipKeys) ? clipKeys : [clipKeys]).filter(Boolean);
    if (keys.length === 0) return;

    if (playerIdx === 0) {
      unlockAudioHandler();
    }

    if (interrupt) {
      stopSpeech();
    } else if (audioQueue.length + keys.length > 8) {
      audioQueue.splice(0, audioQueue.length + keys.length - 8);
    }

    const pack = VOICE_PACKS[playerIdx] || 'm1';
    for (const key of keys) {
      audioQueue.push({
        url: `audio/desconfio/${pack}/${key}.mp3`,
        fallbackText: CLIP_TEXT[key] || key,
        playerIdx
      });
    }
    drainAudioQueue();
  }

  function toggleVoice() {
    s.voiceEnabled = !s.voiceEnabled;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('rou_desconfio_voice', s.voiceEnabled ? 'true' : 'false');
      }
    } catch (_) { /* ignore */ }
    if (!s.voiceEnabled) {
      stopSpeech();
    } else {
      unlockAudioHandler();
      preloadAllClips();
      playDesconfioClips(0, 'desconfio', { interrupt: true });
    }
    render();
  }

  /* ---- Game Logic ---- */
  function sortHand(hand) {
    hand.sort((a, b) => RoU.SUITS.indexOf(a.suit) - RoU.SUITS.indexOf(b.suit) || a.value - b.value);
  }

  function startNewMatch() {
    clearTimers();
    stopSpeech();
    if (s.wins.length !== s.playerCount) s.wins = Array(s.playerCount).fill(0);
    RoU.clearLog();
    RoU.hideMatchOver();

    const deck = RoU.createDeck48();
    s.hands = Array.from({ length: s.playerCount }, () => []);
    let p = 0;
    while (deck.length > 0) {
      s.hands[p].push(deck.pop());
      p = (p + 1) % s.playerCount;
    }
    s.hands.forEach(sortHand);

    s.pile = [];
    s.declaredSuit = null;
    s.lastPlay = null;
    s.turnIndex = 0;
    s.selectedIds.clear();
    s.chosenSuit = s.hands[0][0] ? s.hands[0][0].suit : 'oros';
    s.phase = 'PLAY';
    s.revealInfo = null;

    RoU.addLog(`Nueva partida de <strong>Desconfío (${s.playerCount}P)</strong> — 48 cartas (12 por palo): Oro, Copa, Espada y Basto.`, 'system');
    render();
    checkTurn();
  }

  function toggleCard(cardId) {
    if (s.phase !== 'PLAY' || s.turnIndex !== 0) return;
    if (s.selectedIds.has(cardId)) {
      s.selectedIds.delete(cardId);
    } else if (s.selectedIds.size < 4) {
      s.selectedIds.add(cardId);
      // When opening a free table, auto-suggest the clicked card's suit for convenience
      if (s.declaredSuit === null && s.selectedIds.size === 1) {
        const c = s.hands[0].find(x => x.id === cardId);
        if (c && SUIT_INFO[c.suit]) s.chosenSuit = c.suit;
      }
    }
    render();
  }

  function setChosenSuit(suit) {
    if (!SUIT_INFO[suit]) return;
    s.chosenSuit = suit;
    render();
  }

  function playCards(playerIdx, cardsToPlay, suit) {
    if (s.phase !== 'PLAY' || s.turnIndex !== playerIdx) return;
    if (!cardsToPlay || cardsToPlay.length === 0 || cardsToPlay.length > 4) return;
    if (!SUIT_INFO[suit]) return;

    // If previous player had 0 cards and current player didn't challenge, previous player wins!
    if (s.lastPlay && s.hands[s.lastPlay.playerIdx].length === 0) {
      declareWinner(s.lastPlay.playerIdx);
      return;
    }

    const playIds = new Set(cardsToPlay.map(c => c.id));
    s.hands[playerIdx] = s.hands[playerIdx].filter(c => !playIds.has(c.id));
    s.pile.push(...cardsToPlay);
    s.declaredSuit = suit;
    s.lastPlay = { playerIdx, cards: cardsToPlay, declaredSuit: suit };
    s.selectedIds.clear();

    const info = SUIT_INFO[suit];
    const msg = `${cardsToPlay.length}× ${info.singular}`;
    showSpeech(playerIdx, msg);
    playDesconfioClips(playerIdx, info.clip);
    RoU.addLog(`${pName(playerIdx)} baja <strong>${msg}</strong> (${s.hands[playerIdx].length} en mano).`, playerIdx === 0 ? 'info' : 'ai');

    s.turnIndex = (playerIdx + 1) % s.playerCount;
    render();
    checkTurn();
  }

  function callDesconfio(challengerIdx) {
    if (s.phase !== 'PLAY' || !s.lastPlay || s.lastPlay.playerIdx === challengerIdx) return;

    const { playerIdx: accusedIdx, cards, declaredSuit } = s.lastPlay;
    const wasLie = cards.some(c => c.suit !== declaredSuit);

    showSpeech(challengerIdx, '¡DESCONFÍO!');
    playDesconfioClips(challengerIdx, 'desconfio', { interrupt: true });
    s.phase = 'REVEAL';
    s.revealInfo = { challengerIdx, accusedIdx, cards, declaredSuit, wasLie };

    const takerIdx = wasLie ? accusedIdx : challengerIdx;
    const nextStarter = wasLie ? challengerIdx : accusedIdx;

    RoU.addLog(
      `<strong>¡DESCONFÍO!</strong> ${pName(challengerIdx)} acusa a ${pName(accusedIdx)} (${suitLabel(declaredSuit)}): ` +
      (wasLie
        ? `<span class="text-rose-300 font-bold">¡ERA MENTIRA!</span> ${pName(accusedIdx)} se lleva las ${s.pile.length} cartas.`
        : `<span class="text-emerald-300 font-bold">¡DECÍA LA VERDAD!</span> ${pName(challengerIdx)} se lleva las ${s.pile.length} cartas.`),
      wasLie ? 'win' : 'call'
    );

    render();

    s.aiTimer = setTimeout(() => {
      s.hands[takerIdx].push(...s.pile);
      sortHand(s.hands[takerIdx]);
      s.pile = [];
      s.declaredSuit = null;
      s.lastPlay = null;
      s.revealInfo = null;

      // Check if the accused player had 0 cards and told the truth -> instant win!
      if (!wasLie && s.hands[accusedIdx].length === 0) {
        declareWinner(accusedIdx);
        return;
      }

      s.phase = 'PLAY';
      s.turnIndex = nextStarter;
      if (nextStarter === 0 && s.hands[0][0]) s.chosenSuit = s.hands[0][0].suit;
      render();
      checkTurn();
    }, 2300);
  }

  function declareWinner(winnerIdx) {
    s.phase = 'MATCH_OVER';
    s.wins[winnerIdx] = (s.wins[winnerIdx] || 0) + 1;
    clearTimers();
    RoU.addLog(`🏆 <strong>¡${pName(winnerIdx)} se quedó sin cartas y ganó el Desconfío!</strong>`, winnerIdx === 0 ? 'win' : 'ai');
    RoU.showMatchOver({
      icon: winnerIdx === 0 ? '🏆' : '🤖',
      title: winnerIdx === 0 ? '¡Ganaste el Desconfío!' : `Ganó ${pName(winnerIdx)}`,
      subtitle: `${pName(winnerIdx)} se quedó sin cartas primero.`
    });
    render();
  }

  function checkTurn() {
    if (s.phase !== 'PLAY') return;
    if (s.turnIndex !== 0 && !s.aiBusy) {
      s.aiBusy = true;
      s.aiTimer = setTimeout(() => {
        s.aiBusy = false;
        runAI();
      }, 900);
    }
  }

  function runAI() {
    if (s.phase !== 'PLAY' || s.turnIndex === 0) return;
    const p = s.turnIndex;
    const hand = s.hands[p];

    // If previous player just emptied their hand, ALWAYS challenge!
    if (s.lastPlay && s.hands[s.lastPlay.playerIdx].length === 0) {
      return callDesconfio(p);
    }

    // Decide whether to challenge previous play (12 cards per suit in 48-card deck)
    if (s.lastPlay) {
      const ownMatching = hand.filter(c => c.suit === s.declaredSuit).length;
      const playImpossible = (ownMatching + s.lastPlay.cards.length) > 12;
      const pileTotal = ownMatching + s.pile.length;
      const pileImpossible = pileTotal > 12 && Math.random() < (pileTotal >= 14 ? 0.92 : 0.72);
      const suspicious4 = s.lastPlay.cards.length === 4 && ownMatching >= 4 && Math.random() < 0.45;
      const suspicious3 = s.lastPlay.cards.length >= 3 && ownMatching >= 5 && Math.random() < 0.38;
      const randomCheck = s.pile.length >= 7 && Math.random() < 0.20;
      if (playImpossible || pileImpossible || suspicious4 || suspicious3 || randomCheck) {
        return callDesconfio(p);
      }
    }

    // Opening on a free table
    if (s.declaredSuit === null) {
      if (hand.length <= 4 && hand.every(c => c.suit === hand[0].suit)) {
        return playCards(p, [...hand], hand[0].suit);
      }
      const counts = new Map();
      hand.forEach(c => counts.set(c.suit, (counts.get(c.suit) || 0) + 1));
      const bestSuit = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const matching = hand.filter(c => c.suit === bestSuit).slice(0, 4);
      return playCards(p, matching, bestSuit);
    }

    // Follow current declared suit
    const matching = hand.filter(c => c.suit === s.declaredSuit);
    if (matching.length > 0) {
      return playCards(p, matching.slice(0, 4), s.declaredSuit);
    }

    // No matching cards: challenge (~36%) or bluff 1 card from rarest suit
    if (Math.random() < 0.36) {
      return callDesconfio(p);
    }
    const counts = new Map();
    hand.forEach(c => counts.set(c.suit, (counts.get(c.suit) || 0) + 1));
    const rarestSuit = [...counts.entries()].sort((a, b) => a[1] - b[1])[0][0];
    const bluffCard = hand.find(c => c.suit === rarestSuit) || hand[0];
    return playCards(p, [bluffCard], s.declaredSuit);
  }

  function renderScoreboard() {
    RoU.setHeaderMeta({
      manoText: s.declaredSuit ? `Palo actual: ${suitLabel(s.declaredSuit)}` : 'Mesa libre',
      roundText: `Pozo: ${s.pile.length} cartas`
    });

    RoU.renderScoreboardMulti(
      Array.from({ length: s.playerCount }, (_, i) => ({
        name: pName(i),
        score: s.hands[i].length,
        target: 'c',
        active: s.turnIndex === i && s.phase === 'PLAY',
        sub: `${s.wins[i] || 0}🏆`
      }))
    );
  }

  function renderAISeat(idx, mini = false) {
    const isTurn = s.turnIndex === idx && s.phase === 'PLAY';
    const speech = s.speeches[idx] || '';
    const visibleCount = Math.min(s.hands[idx].length, 8);
    const cardsHTML = (RoU.debugMode || s.phase === 'MATCH_OVER')
      ? s.hands[idx].slice(0, 8).map(c => RoU.renderCardFaceHTML(c, { small: !mini, mini })).join('')
      : Array.from({ length: visibleCount }, () => RoU.renderCardBackHTML(!mini, mini)).join('');

    return `
      <div class="flex flex-col items-center">
        <div class="flex items-center gap-1.5 mb-1 flex-wrap justify-center">
          <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-100 bg-black/40 px-2 py-0.5 rounded-full border ${isTurn ? 'border-amber-400 ring-1 ring-amber-400' : 'border-white/10'}">
            ${pName(idx)} • ${s.hands[idx].length} cartas
          </span>
          <div id="desc-speech-${idx}" class="${speech ? '' : 'hidden'} speech-bubble bg-yellow-200 text-stone-950 font-bold text-[10px] px-2 py-0.5 rounded-full shadow border border-yellow-400">${speech}</div>
        </div>
        <div class="flex items-center justify-center ${mini ? '-space-x-5' : '-space-x-4'} min-h-[56px]">${cardsHTML}</div>
      </div>
    `;
  }

  function render() {
    if (!s.stageEl) return;
    renderScoreboard();

    const isMyTurn = s.phase === 'PLAY' && s.turnIndex === 0;
    const mustChallengeWin = isMyTurn && s.lastPlay && s.hands[s.lastPlay.playerIdx].length === 0;
    const mySpeech = s.speeches[0] || '';
    const voiceBtnClass = s.voiceEnabled
      ? 'bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50'
      : 'bg-stone-800/80 hover:bg-stone-700 text-stone-400 border border-stone-600/60';

    let statusHTML = `Turno de <strong>${pName(s.turnIndex)}</strong>...`;
    if (s.phase === 'REVEAL' && s.revealInfo) {
      statusHTML = s.revealInfo.wasLie
        ? `<span class="text-rose-300 font-bold">¡MENTIRA DESCUBIERTA! ${pName(s.revealInfo.accusedIdx)} levanta el pozo.</span>`
        : `<span class="text-emerald-300 font-bold">¡ERA VERDAD! ${pName(s.revealInfo.challengerIdx)} levanta el pozo.</span>`;
    } else if (mustChallengeWin) {
      statusHTML = `<strong>${pName(s.lastPlay.playerIdx)}</strong> se quedó sin cartas — ¡debes llamar <strong>¡Desconfío!</strong> o ganará!`;
    } else if (isMyTurn) {
      statusHTML = s.declaredSuit === null
        ? 'Mesa libre — elige 1 a 4 cartas y declara el palo (Oro, Copa, Espada o Basto).'
        : `Debes bajar <strong>${suitLabel(s.declaredSuit)}</strong> (verdad o mentira) o cantar <strong>¡Desconfío!</strong>`;
    }

    const activeSuitBadgeHTML = s.declaredSuit && s.phase !== 'MATCH_OVER'
      ? `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${SUIT_INFO[s.declaredSuit].badgeCls}">
          ${suitIconSVG(s.declaredSuit, 'w-3.5 h-3.5')}
          <span>${suitLabel(s.declaredSuit)}</span>
        </span>`
      : '';

    const centerCardsHTML = s.phase === 'REVEAL' && s.revealInfo
      ? s.revealInfo.cards.map(c => RoU.renderCardFaceHTML(c, {
          small: false,
          extraClass: c.suit === s.revealInfo.declaredSuit ? 'ring-2 ring-emerald-400' : 'ring-2 ring-rose-500'
        })).join('')
      : (s.pile.length > 0
          ? `<div class="flex items-center -space-x-6">${Array.from({ length: Math.min(5, s.pile.length) }, () => RoU.renderCardBackHTML(false)).join('')}</div>`
          : `<div class="text-xs text-emerald-200/70 italic py-6">Pozo vacío</div>`);

    const useSmallCards = s.hands[0].length > 8;
    const handSpacingCls = s.hands[0].length > 10 ? '-space-x-3 sm:-space-x-2' : '-space-x-2 sm:space-x-0 sm:gap-1';
    const humanHandHTML = s.hands[0].map(c =>
      RoU.renderCardFaceHTML(c, {
        small: useSmallCards,
        playable: isMyTurn && !mustChallengeWin,
        extraClass: s.selectedIds.has(c.id) ? 'card-selected' : '',
        onClickAttr: (isMyTurn && !mustChallengeWin) ? `onclick="window._descToggle(${c.id})"` : ''
      })
    ).join('');

    const mkBtn = (label, onClick, cls, disabled = false) =>
      `<button onclick="${onClick}" ${disabled ? 'disabled' : ''} class="btn-game px-3.5 py-1.5 rounded-xl text-xs font-bold ${cls}">${label}</button>`;

    const suitCounts = { oros: 0, copas: 0, espadas: 0, bastos: 0 };
    for (const c of s.hands[0]) {
      if (suitCounts[c.suit] !== undefined) suitCounts[c.suit] += 1;
    }

    const suitSelectorHTML = (isMyTurn && s.declaredSuit === null && !mustChallengeWin)
      ? `<div class="grid grid-cols-4 sm:flex items-center justify-center gap-1 sm:gap-1.5 w-full sm:w-auto" role="group" aria-label="Elegir palo a declarar">
          ${SUITS.map(suit => {
            const info = SUIT_INFO[suit];
            const selected = s.chosenSuit === suit;
            const cls = selected
              ? info.activeCls
              : 'bg-stone-900/85 hover:bg-stone-800 border-stone-600/80 text-stone-200';
            return `<button type="button" data-suit="${suit}" onclick="window._descSuit('${suit}')" aria-pressed="${selected ? 'true' : 'false'}" class="btn-game inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold whitespace-nowrap ${cls}">
              ${suitIconSVG(suit, 'w-3 h-3 sm:w-3.5 sm:h-3.5')}
              <span>${info.singular}</span>
              <span class="text-[9px] sm:text-[10px] font-mono opacity-80 bg-black/30 px-1 rounded">${suitCounts[suit]}</span>
            </button>`;
          }).join('')}
        </div>`
      : '';

    const activeSuit = s.declaredSuit !== null ? s.declaredSuit : s.chosenSuit;
    const canPlaySel = isMyTurn && !mustChallengeWin && s.selectedIds.size > 0;
    const canChallenge = isMyTurn && s.lastPlay !== null && s.lastPlay.playerIdx !== 0;

    const btns = [];
    if (suitSelectorHTML) btns.push(suitSelectorHTML);
    btns.push(mkBtn(
      `Bajar ${s.selectedIds.size || ''} como ${suitLabel(activeSuit)}`,
      'window._descPlay()',
      'bg-emerald-500 hover:bg-emerald-400 text-stone-950',
      !canPlaySel
    ));
    btns.push(mkBtn(
      '¡Desconfío!',
      'window._descChallenge()',
      'bg-rose-600 hover:bg-rose-500 text-white',
      !canChallenge
    ));
    if (mustChallengeWin) {
      btns.push(mkBtn('Aceptar derrota', 'window._descAcceptWin()', 'bg-stone-700 hover:bg-stone-600 text-white'));
    }

    s.stageEl.innerHTML = `
      <div class="flex-1 min-h-0 flex flex-col justify-between gap-1 sm:gap-1.5 lg:overflow-hidden">
        ${s.playerCount === 4 ? `<div class="flex justify-center shrink-0">${renderAISeat(2, false)}</div>` : '<div class="shrink-0"></div>'}

        <div class="flex flex-col md:flex-row items-center justify-between gap-1 sm:gap-2 w-full">
          <div class="bg-black/20 border border-white/10 rounded-2xl p-1 sm:p-2 shrink-0">${renderAISeat(1, true)}</div>

          <div class="flex-1 flex flex-col items-center gap-1 sm:gap-1.5 w-full">
            <div class="bg-black/50 border border-white/20 text-emerald-100 text-[11px] sm:text-sm font-medium px-3 py-0.5 sm:px-3.5 sm:py-1 rounded-full text-center shadow">
              ${statusHTML}
            </div>
            <div class="w-full max-w-md bg-black/25 border border-white/15 rounded-2xl p-2 sm:p-3 flex flex-col items-center justify-center gap-1.5 min-h-[76px] sm:min-h-[132px]">
              ${activeSuitBadgeHTML}
              <div class="flex items-center justify-center gap-2">${centerCardsHTML}</div>
              ${s.lastPlay && s.phase === 'PLAY'
                ? `<span class="text-[11px] font-bold text-amber-300 text-center">Última jugada: ${pName(s.lastPlay.playerIdx)} dijo ${s.lastPlay.cards.length}× ${suitLabel(s.lastPlay.declaredSuit)} (Pozo: ${s.pile.length})</span>`
                : ''}
            </div>
          </div>

          <div class="bg-black/20 border border-white/10 rounded-2xl p-1 sm:p-2 shrink-0">${renderAISeat(s.playerCount === 4 ? 3 : 2, true)}</div>
        </div>

        <div class="flex flex-col items-center shrink-0">
          <div class="flex items-center gap-2 mb-1 flex-wrap justify-center">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-emerald-100/90 bg-black/35 px-2.5 py-0.5 rounded-full border border-white/10">
              Tu Mano (${s.hands[0].length})
            </span>
            <button id="desc-voice-toggle" onclick="window._descToggleVoice()" title="${s.voiceEnabled ? 'Silenciar voz uruguaya' : 'Activar voz uruguaya'}" class="text-[10px] font-bold px-2 py-0.5 rounded-full transition ${voiceBtnClass}">
              ${s.voiceEnabled ? '🔊 Voz UY' : '🔇 Voz'}
            </button>
            <div id="desc-speech-0" class="${mySpeech ? '' : 'hidden'} speech-bubble bg-yellow-200 text-stone-950 font-bold text-[10px] px-2.5 py-0.5 rounded-full shadow border border-yellow-400">${mySpeech}</div>
          </div>
          <div class="flex items-center justify-center ${handSpacingCls} flex-wrap min-h-[76px] md:min-h-[108px] mb-2">
            ${humanHandHTML}
          </div>
          <div class="w-full max-w-3xl bg-black/40 border border-white/15 rounded-2xl p-1.5 sm:p-2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            ${btns.join('')}
          </div>
        </div>
      </div>
    `;
  }

  window._descToggle = (id) => toggleCard(id);
  window._descSuit = (suit) => setChosenSuit(suit);
  window._descPlay = () => {
    const cards = s.hands[0].filter(c => s.selectedIds.has(c.id));
    const suit = s.declaredSuit !== null ? s.declaredSuit : s.chosenSuit;
    playCards(0, cards, suit);
  };
  window._descChallenge = () => callDesconfio(0);
  window._descAcceptWin = () => {
    if (s.lastPlay) declareWinner(s.lastPlay.playerIdx);
  };
  window._descToggleVoice = () => toggleVoice();

  RoU.registerGame({
    id: 'desconfio',
    name: 'Desconfío',
    playerModes: [3, 4],
    getPlayerCount: () => s.playerCount,
    setPlayerCount: (n) => {
      if (n !== 3 && n !== 4) return;
      s.playerCount = n;
      s.wins = Array(n).fill(0);
      startNewMatch();
    },
    rulesHTML: `
      <div>
        <h3 class="text-amber-300 font-bold mb-1">1. Baraja de 48 cartas y Objetivo</h3>
        <p>Se juega con la baraja española completa de <strong>48 cartas</strong> (del 1 al 12 en cada palo, <strong>12 cartas por palo</strong>). Sé el primero en quedarte sin cartas bajando grupos de <strong>1 a 4 cartas</strong> boca abajo y declarando su palo: <strong>Oro, Copa, Espada o Basto</strong> (verdad o mentira).</p>
      </div>
      <div>
        <h3 class="text-amber-300 font-bold mb-1">2. ¡Desconfío!</h3>
        <p>En tu turno debes seguir bajando cartas declarando el mismo palo activo o cantar <strong>¡Desconfío!</strong> sobre la última jugada. Si el jugador mentía (alguna carta no era de ese palo), se lleva todo el pozo; si decía la verdad, el pozo te lo llevas tú.</p>
      </div>
      <div>
        <h3 class="text-amber-300 font-bold mb-1">3. Voz Uruguaya</h3>
        <p>Usá el botón <strong>🔊 Voz UY</strong> junto a tu mano para activar o silenciar las voces en español del Uruguay (<em>Desconfío, Oro, Copa, Espada, Basto</em>).</p>
      </div>
    `,
    mount: (stageEl) => {
      s.stageEl = stageEl;
      loadVoices();
      bindAudioUnlock();
      preloadAllClips();
      startNewMatch();
    },
    unmount: () => {
      clearTimers();
      stopSpeech();
      unbindAudioUnlock();
      s.stageEl = null;
    },
    startNewMatch,
    render
  });
})();