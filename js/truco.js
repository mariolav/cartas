/**
 * RoU-Cartas — Truco Uruguayo (js/truco.js)
 * 40-card Spanish deck | 2P (Vos vs IA) to 30 points (15 Malas + 15 Buenas)
 * Features:
 *  - Official Muestra & Piezas (2, 4, 5, 11, 10) with Rey (12) replacement
 *  - Flor (3 pts, Con Flor Envido 6 pts, Con Flor la Falta, Me achico)
 *  - Envido, Envido-Envido, Real Envido, Falta Envido & "Envido está primero"
 *  - Truco, Retruco, Vale 4, Pardas, Irse al Mazo, and Debug Mode
 */
(function () {
  const TARGET_SCORE = 30;
  const TRUCO_NAMES = ['', 'Truco', 'Retruco', 'Vale 4'];
  const NAMES_2P = ['Vos', 'IA'];
  const NAMES_4P = ['Vos', 'IA Oeste', 'IA Norte', 'IA Este'];

  // Base Piezas hierarchy (when none of them is the Muestra)
  const BASE_PIEZAS = [
    { value: 2,  trucoRank: 1, envidoVal: 30, florVal: 10 },
    { value: 4,  trucoRank: 2, envidoVal: 29, florVal: 9 },
    { value: 5,  trucoRank: 3, envidoVal: 28, florVal: 8 },
    { value: 11, trucoRank: 4, envidoVal: 27, florVal: 7 },
    { value: 10, trucoRank: 5, envidoVal: 27, florVal: 7 }
  ];

  const s = {
    stageEl: null,
    playerCount: 2, // 2 or 4 (parejas: 0 & 2 vs 1 & 3)
    players: [
      { id: 0, name: 'Vos',      isAI: false, team: 0, hand: [], initialHand: [], playedCards: [] },
      { id: 1, name: 'IA Oeste', isAI: true,  team: 1, hand: [], initialHand: [], playedCards: [] },
      { id: 2, name: 'IA Norte', isAI: true,  team: 0, hand: [], initialHand: [], playedCards: [] },
      { id: 3, name: 'IA Este',  isAI: true,  team: 1, hand: [], initialHand: [], playedCards: [] }
    ],
    scores: [0, 0],
    manoIndex: 0,
    handNumber: 0,
    muestra: null,
    piezasMap: new Map(),
    reyReplacedValue: null,
    tricks: [
      { cards: [], winner: null }, // cards: [{ playerIdx, card }]
      { cards: [], winner: null },
      { cards: [], winner: null }
    ],
    currentTrick: 0,
    turnIndex: 0,
    phase: 'PLAY', // 'PLAY' | 'ENVIDO_RESPONSE' | 'FLOR_RESPONSE' | 'TRUCO_RESPONSE' | 'HAND_OVER' | 'MATCH_OVER'
    flor: {
      resolved: false,
      active: false,
      caller: null,
      responder: null,
      stake: 3,
      prevStake: 3,
      isFalta: false,
      level: 0
    },
    envido: {
      resolved: false,
      active: false,
      caller: null,
      responder: null,
      stake: 0,
      prevStake: 1,
      level: 0,
      pendingTrucoCaller: null
    },
    truco: {
      level: 0,
      stake: 1,
      prevStake: 1,
      holderOfQuiero: null,
      caller: null,
      responder: null,
      pending: false
    },
    statusHTML: 'Tu turno — jugá una carta o cantá.',
    speeches: {},
    speechTimers: {},
    voiceEnabled: (() => {
      try {
        return typeof localStorage === 'undefined' || localStorage.getItem('rou_truco_voice') !== 'false';
      } catch (_) {
        return true;
      }
    })(),
    aiBusy: false,
    aiTimer: null
  };

  function activePlayers() {
    return s.players.slice(0, s.playerCount);
  }

  function teamOf(playerIdx) {
    return s.playerCount === 4 ? (playerIdx % 2) : playerIdx;
  }

  function teamLabel(teamIdx) {
    if (s.playerCount === 4) return teamIdx === 0 ? 'Nosotros (Vos+N)' : 'Ellos (O+E)';
    return teamIdx === 0 ? 'Vos' : 'IA';
  }

  function partnerOf(playerIdx) {
    if (s.playerCount !== 4) return null;
    return (playerIdx + 2) % 4;
  }

  function syncPlayerNames() {
    for (let i = 0; i < 4; i++) {
      s.players[i].name = s.playerCount === 4 ? NAMES_4P[i] : (NAMES_2P[i] || `IA ${i}`);
      s.players[i].isAI = i !== 0;
      s.players[i].team = teamOf(i);
    }
  }

  /* ---- Rules Helpers ---- */
  function buildPiezasMap(muestra) {
    const map = new Map();
    let reyReplacedValue = null;
    for (const p of BASE_PIEZAS) {
      if (muestra.value === p.value) {
        reyReplacedValue = p.value;
        map.set(12, { trucoRank: p.trucoRank, envidoVal: p.envidoVal, florVal: p.florVal });
      } else {
        map.set(p.value, { trucoRank: p.trucoRank, envidoVal: p.envidoVal, florVal: p.florVal });
      }
    }
    return { map, reyReplacedValue };
  }

  function getPiezaInfo(card) {
    if (!card || !s.muestra || !s.piezasMap) return null;
    if (card.suit === s.muestra.suit && s.piezasMap.has(card.value)) {
      return s.piezasMap.get(card.value);
    }
    return null;
  }

  function getTrucoRank(card) {
    const pieza = getPiezaInfo(card);
    if (pieza) return pieza.trucoRank; // 1..5
    const { suit, value } = card;
    if (value === 1 && suit === 'espadas') return 6;
    if (value === 1 && suit === 'bastos')  return 7;
    if (value === 7 && suit === 'espadas') return 8;
    if (value === 7 && suit === 'oros')    return 9;
    if (value === 3)  return 10;
    if (value === 2)  return 11;
    if (value === 1)  return 12;
    if (value === 12) return 13;
    if (value === 11) return 14;
    if (value === 10) return 15;
    if (value === 7)  return 16;
    if (value === 6)  return 17;
    if (value === 5)  return 18;
    return 19;
  }

  function getEnvidoFaceValue(card) {
    return card.value >= 10 ? 0 : card.value;
  }

  function evaluateFlor(cards) {
    if (!cards || cards.length !== 3) return { hasFlor: false, points: 0 };
    const piezas = [];
    const nonPiezas = [];
    for (const c of cards) {
      const pInfo = getPiezaInfo(c);
      if (pInfo) piezas.push({ card: c, info: pInfo });
      else nonPiezas.push(c);
    }
    const hasFlor =
      piezas.length >= 2 ||
      (piezas.length === 1 && nonPiezas[0].suit === nonPiezas[1].suit) ||
      (piezas.length === 0 && cards[0].suit === cards[1].suit && cards[1].suit === cards[2].suit);

    if (!hasFlor) return { hasFlor: false, points: 0 };
    let points = 20;
    for (const p of piezas) points += p.info.florVal;
    for (const c of nonPiezas) points += getEnvidoFaceValue(c);
    return { hasFlor: true, points };
  }

  function evaluateEnvido(cards) {
    if (!cards || cards.length !== 3) return 0;
    const piezas = [];
    const nonPiezas = [];
    for (const c of cards) {
      const pInfo = getPiezaInfo(c);
      if (pInfo) piezas.push({ card: c, info: pInfo });
      else nonPiezas.push(c);
    }
    if (piezas.length >= 1) {
      piezas.sort((a, b) => b.info.envidoVal - a.info.envidoVal);
      const topPieza = piezas[0];
      const others = [
        ...piezas.slice(1).map(p => getEnvidoFaceValue(p.card)),
        ...nonPiezas.map(c => getEnvidoFaceValue(c))
      ];
      return topPieza.info.envidoVal + (others.length ? Math.max(...others) : 0);
    }
    let best = Math.max(...cards.map(getEnvidoFaceValue));
    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        if (cards[i].suit === cards[j].suit) {
          const pairScore = 20 + getEnvidoFaceValue(cards[i]) + getEnvidoFaceValue(cards[j]);
          if (pairScore > best) best = pairScore;
        }
      }
    }
    return best;
  }

  function clearTimers() {
    clearTimeout(s.aiTimer);
    Object.values(s.speechTimers).forEach(clearTimeout);
    s.speechTimers = {};
    s.speeches = {};
    s.aiBusy = false;
  }

  function showSpeech(playerIdx, text) {
    s.speeches[playerIdx] = text;
    const el = document.getElementById(`truco-speech-${playerIdx}`);
    if (el) {
      el.textContent = text;
      el.classList.remove('hidden');
    }
    clearTimeout(s.speechTimers[playerIdx]);
    s.speechTimers[playerIdx] = setTimeout(() => {
      delete s.speeches[playerIdx];
      const bubble = document.getElementById(`truco-speech-${playerIdx}`);
      if (bubble) bubble.classList.add('hidden');
    }, 2600);
  }

  /* ---- Uruguayan Male Neural Audio Engine (Truco Uruguayo ONLY) ---- */
  const VOICE_PACKS = {
    0: 'm1', // es-UY-MateoNeural (Vos)
    1: 'm2', // es-AR-TomasNeural (IA / IA Oeste)
    2: 'm1', // es-UY-MateoNeural (IA Norte compañero)
    3: 'm2'  // es-AR-TomasNeural (IA Este)
  };

  const NUM_WORDS = {
    0: 'Cero', 1: 'Uno', 2: 'Dos', 3: 'Tres', 4: 'Cuatro', 5: 'Cinco', 6: 'Seis', 7: 'Siete',
    20: 'Veinte', 21: 'Veintiuno', 22: 'Veintidós', 23: 'Veintitrés', 24: 'Veinticuatro',
    25: 'Veinticinco', 26: 'Veintiséis', 27: 'Veintisiete', 28: 'Veintiocho', 29: 'Veintinueve',
    30: 'Treinta', 31: 'Treinta y uno', 32: 'Treinta y dos', 33: 'Treinta y tres', 34: 'Treinta y cuatro',
    35: 'Treinta y cinco', 36: 'Treinta y seis', 37: 'Treinta y siete', 38: 'Treinta y ocho', 39: 'Treinta y nueve',
    40: 'Cuarenta', 41: 'Cuarenta y uno', 42: 'Cuarenta y dos', 43: 'Cuarenta y tres', 44: 'Cuarenta y cuatro',
    45: 'Cuarenta y cinco', 46: 'Cuarenta y seis', 47: 'Cuarenta y siete'
  };

  const CLIP_TEXT = {
    voz_on: '¡Voz uruguaya activada!',
    flor_1: '¡Flor!',
    flor_2: '¡Flor en mano!',
    flor_anula_1: '¡Pará! ¡Flor! Anula el envido.',
    flor_anula_2: '¡Flor! ¡Chau envido!',
    flor_resp_1: '¡Flor también!',
    flor_resp_2: '¡Flor! A ver quién tiene más.',
    con_flor_envido: '¡Con Flor Envido!',
    con_flor_falta: '¡Con Flor la Falta!',
    con_flor_me_achico: 'Con Flor me achico.',
    envido_1: '¡Envido!',
    envido_2: '¡Te canto envido!',
    envido_otro: '¡Otro envido!',
    real_envido: '¡Real envido!',
    falta_envido_1: '¡Falta envido!',
    falta_envido_2: '¡A todo o nada, falta envido!',
    envido_primero: '¡El envido está primero!',
    truco_1: '¡Truco!',
    truco_2: '¡Truco, che!',
    retruco: '¡Retruco!',
    quiero_retruco_1: '¡Quiero retruco!',
    quiero_retruco_2: '¡Te retruco, che!',
    vale_cuatro: '¡Vale cuatro!',
    quiero_vale_cuatro: '¡Quiero vale cuatro!',
    quiero_1: '¡Quiero!',
    quiero_2: '¡Dale, quiero!',
    no_quiero_1: 'No quiero.',
    no_quiero_2: 'Me achico, no quiero.',
    no_quiero_3: 'Dejá nomás, no quiero.',
    son_buenas: 'Son buenas.',
    son_mejores: '¡Son mejores!',
    iguales_gana_mano: 'Iguales, gana la mano.',
    mazo_1: 'Me voy al mazo.',
    mazo_2: 'Al mazo nomás.',
    veni_1: 'Vení a mí.',
    veni_2: 'Vení conmigo.',
    voy_1: 'Voy a vos.',
    voy_2: 'Voy a vos, compañero.',
    juga_1: 'Jugá.',
    juga_2: 'Jugá nomás.',
    grita_1: 'Gritá.',
    grita_2: 'Gritá nomás.',
    rey_pieza_1: '¡El Rey es pieza!',
    rey_pieza_2: '¡Ahí va el Rey, pieza!',
    pieza_mayor_1: '¡Pieza mayor!',
    pieza_mayor_2: '¡Tomá, el dos de la muestra!',
    pieza_mayor_3: '¡Ahí va la brava!',
    pieza_1: '¡Pieza!',
    pieza_2: '¡Ahí va pieza!',
    ancho_espadas_1: '¡Ancho de espadas!',
    ancho_espadas_2: '¡Tomá, la mata!',
    ancho_bastos: '¡Ancho de bastos!',
    parda_1: '¡Parda!',
    parda_2: '¡Parda la mejor!',
    parda_3: '¡Empardamos, che!',
    gano_vos_1: '¡Ganaste la partida! ¡Qué grande!',
    gano_vos_2: '¡Afuera! ¡Ganamos el truco!',
    gano_ia_1: '¡Ganó la IA! La revancha cuando quieras.',
    gano_ia_2: '¡Te gané el truco, che! ¿Vamos otra?'
  };

  const MALE_VOICE_RE = /\b(mateo|tom[aá]s|diego|jorge|juan|carlos|[aá]lvaro|pablo|ra[uú]l|emilio|dar[ií]o|rodrigo|alonso|andr[eé]s|enrique|antonio|miguel|male|hombre|es-us-x-sfb|es-es-x-eef|es-us-x-esf)\b/i;
  const FEMALE_VOICE_RE = /\b(valentina|elena|sabina|helena|m[oó]nica|paulina|luc[ií]a|sof[ií]a|dalia|elvira|camila|paloma|salom[eé]|laura|mar[ií]a|female|mujer)\b/i;

  let audioCtx = null;
  let activeSource = null;
  const bufferCache = new Map();
  const bufferInflight = new Map();
  let trucoAudio = null;
  let audioQueue = [];
  let isPlayingAudio = false;
  let activePlayToken = 0;
  let audioWatchdog = null;
  let audioUnlockBound = false;
  let audioUnlocked = false;
  let speechVoices = [];
  let speechQueueCount = 0;
  let voicesListenerBound = false;

  const PRELOAD_CLIPS = [
    'truco_1', 'truco_2', 'retruco', 'quiero_retruco_1', 'vale_cuatro', 'quiero_vale_cuatro',
    'envido_1', 'envido_2', 'real_envido', 'falta_envido_1', 'flor_1',
    'quiero_1', 'quiero_2', 'no_quiero_1', 'mazo_1', 'son_buenas', 'son_mejores', 'voz_on'
  ];

  function clipFallbackText(key) {
    if (key in CLIP_TEXT) return CLIP_TEXT[key];
    if (key && key.startsWith('num_')) {
      const n = Number(key.slice(4));
      return n in NUM_WORDS ? NUM_WORDS[n] : String(n);
    }
    return '';
  }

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

  function preloadCoreClips() {
    if (!s.voiceEnabled || !canUseWebAudio()) return;
    if (!ensureAudioContext()) return;
    for (const pack of ['m1', 'm2']) {
      for (const key of PRELOAD_CLIPS) {
        loadAudioBuffer(`audio/truco/${pack}/${key}.mp3`);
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
                preloadCoreClips();
              }
            }).catch(() => {});
          }
        } else if (ctx.state === 'running') {
          audioUnlocked = true;
          unbindAudioUnlock();
          preloadCoreClips();
        }
      } else if (typeof Audio !== 'undefined') {
        if (!trucoAudio) {
          trucoAudio = new Audio();
          trucoAudio.preload = 'auto';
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
    } catch (_) {
      // Ignore unavailable speechSynthesis implementations
    }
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
    } catch (_) {
      // Ignore speech synthesis errors on restricted browsers
    }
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
    if (trucoAudio) {
      try {
        trucoAudio.onended = null;
        trucoAudio.onerror = null;
        trucoAudio.pause();
        trucoAudio.currentTime = 0;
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

  function pickPhrase(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return '';
    return arr[Math.floor(Math.random() * arr.length)];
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
      if (!trucoAudio) trucoAudio = new Audio();
      let settled = false;
      const fallbackOnce = (err) => {
        if (settled || token !== activePlayToken) return;
        settled = true;
        if (err && err.name === 'AbortError') return;
        speakFallbackTTS(item.playerIdx, item.fallbackText);
        finishAudioPlayback(token);
      };
      trucoAudio.onended = () => {
        if (settled || token !== activePlayToken) return;
        settled = true;
        finishAudioPlayback(token);
      };
      trucoAudio.onerror = () => fallbackOnce(null);
      trucoAudio.pause();
      trucoAudio.src = item.url;
      try { trucoAudio.currentTime = 0; } catch (_) { /* ignore */ }
      trucoAudio.volume = 1;
      trucoAudio.playbackRate = 1;
      const playRes = trucoAudio.play();
      if (playRes && typeof playRes.catch === 'function') {
        playRes.catch(fallbackOnce);
      }
    } catch (err) {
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
    }, 6500);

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

  function playTrucoClips(playerIdx, clipKeys, { interrupt = false } = {}) {
    if (!s.voiceEnabled || !s.stageEl || !clipKeys) return;
    const keys = (Array.isArray(clipKeys) ? clipKeys : [clipKeys]).filter(Boolean);
    if (keys.length === 0) return;

    // Human interactions run inside a user gesture: ensure audio context is unlocked right away
    if (playerIdx === 0) {
      unlockAudioHandler();
    }

    if (interrupt) {
      stopSpeech();
    } else if (audioQueue.length + keys.length > 10) {
      audioQueue.splice(0, audioQueue.length + keys.length - 10);
    }

    const pack = VOICE_PACKS[playerIdx] || 'm1';
    for (const key of keys) {
      audioQueue.push({
        url: `audio/truco/${pack}/${key}.mp3`,
        fallbackText: clipFallbackText(key),
        playerIdx
      });
    }
    drainAudioQueue();
  }

  function toggleVoice() {
    s.voiceEnabled = !s.voiceEnabled;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('rou_truco_voice', s.voiceEnabled ? 'true' : 'false');
      }
    } catch (_) { /* ignore */ }
    if (!s.voiceEnabled) {
      stopSpeech();
    } else {
      preloadCoreClips();
      playTrucoClips(0, 'voz_on', { interrupt: true });
    }
    render();
  }

  /* ---- Match & Hand Lifecycle ---- */
  function startNewMatch() {
    clearTimers();
    stopSpeech();
    syncPlayerNames();
    s.scores = [0, 0];
    s.manoIndex = 0;
    s.handNumber = 0;
    RoU.clearLog();
    RoU.hideMatchOver();
    RoU.addLog(`Nueva partida de <strong>Truco Uruguayo (${s.playerCount === 4 ? '4P Parejas' : '2P'})</strong> a 30 puntos.`, 'system');
    dealNewHand(false);
  }

  function dealNewHand(alternateMano = true) {
    clearTimers();
    stopSpeech();
    syncPlayerNames();
    if (alternateMano) s.manoIndex = (s.manoIndex + 1) % s.playerCount;
    s.handNumber += 1;

    const deck = RoU.createDeck40();
    for (const p of activePlayers()) {
      p.hand = [deck.pop(), deck.pop(), deck.pop()];
      p.initialHand = [...p.hand];
      p.playedCards = [];
    }

    s.muestra = deck.pop();
    const { map, reyReplacedValue } = buildPiezasMap(s.muestra);
    s.piezasMap = map;
    s.reyReplacedValue = reyReplacedValue;

    s.tricks = [
      { cards: [], winner: null },
      { cards: [], winner: null },
      { cards: [], winner: null }
    ];
    s.currentTrick = 0;
    s.turnIndex = s.manoIndex;
    s.phase = 'PLAY';

    s.flor = { resolved: false, active: false, caller: null, responder: null, stake: 3, prevStake: 3, isFalta: false, level: 0 };
    s.envido = { resolved: false, active: false, caller: null, responder: null, stake: 0, prevStake: 1, level: 0, pendingTrucoCaller: null };
    s.truco = { level: 0, stake: 1, prevStake: 1, holderOfQuiero: null, caller: null, responder: null, pending: false };

    RoU.addLog(`<strong>Mano #${s.handNumber}</strong> — Mano: <strong>${s.players[s.manoIndex].name}</strong>. Muestra: <strong>${RoU.cardLabel(s.muestra)}</strong>.`, 'system');
    if (reyReplacedValue !== null) {
      RoU.addLog(`Regla del Rey: El <strong>12 de ${RoU.SUIT_LABELS[s.muestra.suit]}</strong> reemplaza al ${reyReplacedValue} como Pieza.`, 'call');
    }

    render();
    checkTurn();
  }

  function awardPoints(teamIndex, pts, reason) {
    s.scores[teamIndex] = Math.min(TARGET_SCORE, s.scores[teamIndex] + pts);
    const winnerName = teamLabel(teamIndex);
    RoU.addLog(`<strong>+${pts} pt${pts > 1 ? 's' : ''} para ${winnerName}</strong> (${reason}). Marcador: ${s.scores[0]} - ${s.scores[1]}.`, teamIndex === 0 ? 'win' : 'ai');
    renderScoreboard();

    if (s.scores[teamIndex] >= TARGET_SCORE) {
      s.phase = 'MATCH_OVER';
      s.statusHTML = `🏆 Partida finalizada: <strong>${winnerName}</strong> ganó (${reason}).`;
      clearTimers();
      RoU.showMatchOver({
        icon: teamIndex === 0 ? '🏆' : '🤖',
        title: teamIndex === 0 ? (s.playerCount === 4 ? '¡Ganamos en Pareja!' : '¡Ganaste la Partida!') : (s.playerCount === 4 ? 'Ganaron Ellos' : 'Ganó la IA'),
        subtitle: `Marcador final: ${teamLabel(0)} ${s.scores[0]} — ${teamLabel(1)} ${s.scores[1]}`
      });
      render();
      if (teamIndex === 0) {
        playTrucoClips(0, pickPhrase(['gano_vos_1', 'gano_vos_2']));
      } else {
        playTrucoClips(1, pickPhrase(['gano_ia_1', 'gano_ia_2']));
      }
      return true;
    }
    return false;
  }

  function endHand(winnerTeam, pts, reason) {
    if (s.phase === 'MATCH_OVER') return;
    s.phase = 'HAND_OVER';
    const matchEnded = awardPoints(winnerTeam, pts, reason);
    if (!matchEnded) {
      s.statusHTML = `Mano terminada: <strong>${teamLabel(winnerTeam)}</strong> gana ${pts} pt${pts > 1 ? 's' : ''} (${reason}).`;
    }
    render();
  }

  /* ---- Legal Calls & Partner Indications ---- */
  function isFirstTurnOfPlayer(playerIdx) {
    return s.currentTrick === 0 && s.players[playerIdx].playedCards.length === 0;
  }

  function playerHasFlor(playerIdx) {
    return evaluateFlor(s.players[playerIdx].initialHand).hasFlor;
  }

  function teamHasFlor(teamIdx) {
    return activePlayers().some(p => teamOf(p.id) === teamIdx && playerHasFlor(p.id));
  }

  function bestTeamFlor(teamIdx) {
    let best = { hasFlor: false, points: 0, playerIdx: null };
    for (const p of activePlayers()) {
      if (teamOf(p.id) !== teamIdx) continue;
      const ev = evaluateFlor(p.initialHand);
      if (ev.hasFlor && ev.points > best.points) {
        best = { hasFlor: true, points: ev.points, playerIdx: p.id };
      }
    }
    return best;
  }

  function bestTeamEnvido(teamIdx) {
    let bestPts = 0;
    let bestPlayer = null;
    for (const p of activePlayers()) {
      if (teamOf(p.id) !== teamIdx) continue;
      const ev = evaluateEnvido(p.initialHand);
      if (ev > bestPts) {
        bestPts = ev;
        bestPlayer = p.id;
      }
    }
    return { points: bestPts, playerIdx: bestPlayer };
  }

  function canCallFlor(playerIdx) {
    if (s.flor.resolved || s.flor.active) return false;
    if (!playerHasFlor(playerIdx)) return false;
    const pTeam = teamOf(playerIdx);
    if (s.phase === 'PLAY' && s.turnIndex === playerIdx && isFirstTurnOfPlayer(playerIdx)) return true;
    if (s.phase === 'ENVIDO_RESPONSE' && teamOf(s.envido.responder) === pTeam && isFirstTurnOfPlayer(playerIdx)) return true;
    if (s.phase === 'TRUCO_RESPONSE' && teamOf(s.truco.responder) === pTeam && isFirstTurnOfPlayer(playerIdx)) return true;
    return false;
  }

  function canCallEnvido(playerIdx) {
    if (s.flor.resolved || s.flor.active) return false;
    if (s.envido.resolved || s.envido.active) return false;
    if (!isFirstTurnOfPlayer(playerIdx)) return false;
    const pTeam = teamOf(playerIdx);
    if (s.phase === 'PLAY' && s.turnIndex === playerIdx) return true;
    if (s.phase === 'TRUCO_RESPONSE' && teamOf(s.truco.responder) === pTeam && s.truco.level === 1) return true;
    return false;
  }

  function canCallTrucoRaise(playerIdx) {
    if (s.truco.level >= 3) return false;
    const pTeam = teamOf(playerIdx);
    if (s.phase === 'PLAY' && s.turnIndex === playerIdx) {
      return s.truco.holderOfQuiero === null || s.truco.holderOfQuiero === pTeam;
    }
    if (s.phase === 'TRUCO_RESPONSE' && teamOf(s.truco.responder) === pTeam) return true;
    return false;
  }

  /**
   * Uruguayan partner signal («Vení a mí» / «Vení», «Voy a vos», «Jugá», «Gritá»)
   * sent from IA Norte (player 2) to Vos (player 0) in 4P mode.
   */
  function sendPartnerSignal(signalType) {
    if (s.playerCount !== 4 || s.phase !== 'PLAY') return;
    const partnerIdx = 2; // IA Norte
    const labels = {
      veni:  { short: '«Vení a mí»', desc: 'Tengo carta fuerte; vení conmigo', clips: ['veni_1', 'veni_2'] },
      voy:   { short: '«Voy a vos»', desc: 'Acompaño tu jugada',               clips: ['voy_1', 'voy_2'] },
      juga:  { short: '«Jugá»',      desc: 'Jugá tu carta normalmente',        clips: ['juga_1', 'juga_2'] },
      grita: { short: '«Gritá»',     desc: 'Considerá cantar Truco / subir',   clips: ['grita_1', 'grita_2'] }
    };
    const item = labels[signalType];
    if (!item) return;

    showSpeech(partnerIdx, item.short);
    playTrucoClips(partnerIdx, pickPhrase(item.clips));
    RoU.addLog(`<strong>${s.players[partnerIdx].name}</strong> indica: <strong>${item.short}</strong> <em>(${item.desc})</em>.`, 'call');
    render();
  }

  function getFaltaPoints() {
    const leaderScore = Math.max(s.scores[0], s.scores[1]);
    return Math.max(1, TARGET_SCORE - leaderScore);
  }

  /* ---- Gameplay Actions ---- */
  function playCard(playerIdx, cardIdx) {
    if (s.phase !== 'PLAY' || s.turnIndex !== playerIdx) return;
    const player = s.players[playerIdx];
    if (cardIdx < 0 || cardIdx >= player.hand.length) return;

    const [card] = player.hand.splice(cardIdx, 1);
    player.playedCards.push(card);
    const trick = s.tricks[s.currentTrick];
    trick.cards.push({ playerIdx, card });

    RoU.addLog(`${player.name} jugó <strong>${RoU.cardLabel(card)}</strong>.`, teamOf(playerIdx) === 0 ? 'info' : 'ai');

    let spokeSignal = false;
    // In 4P, when IA Norte (2) plays right before Vos (0) on a trick, give a natural Uruguayan signal
    if (s.playerCount === 4 && playerIdx === 2 && (s.turnIndex + 1) % 4 === 0 && trick.cards.length < 4) {
      const rank = getTrucoRank(card);
      const currentWinner = getCurrentTrickWinner(trick);
      spokeSignal = true;
      if (rank <= 6) {
        showSpeech(2, '«Vení a mí»');
        playTrucoClips(2, pickPhrase(['veni_1', 'veni_2']));
      } else if (currentWinner !== null && teamOf(currentWinner) === 0) {
        showSpeech(2, '«Voy a vos»');
        playTrucoClips(2, pickPhrase(['voy_1', 'voy_2']));
      } else if (rank <= 10 && canCallTrucoRaise(0)) {
        showSpeech(2, '«Gritá»');
        playTrucoClips(2, pickPhrase(['grita_1', 'grita_2']));
      } else {
        showSpeech(2, '«Jugá»');
        playTrucoClips(2, pickPhrase(['juga_1', 'juga_2']));
      }
    }

    if (!spokeSignal) {
      const pieza = getPiezaInfo(card);
      const rank = getTrucoRank(card);
      if (pieza) {
        if (s.reyReplacedValue !== null && card.value === 12) {
          playTrucoClips(playerIdx, pickPhrase(['rey_pieza_1', 'rey_pieza_2']));
        } else if (rank === 1) {
          playTrucoClips(playerIdx, pickPhrase(['pieza_mayor_1', 'pieza_mayor_2', 'pieza_mayor_3']));
        } else {
          playTrucoClips(playerIdx, pickPhrase(['pieza_1', 'pieza_2']));
        }
      } else if (card.value === 1 && card.suit === 'espadas') {
        playTrucoClips(playerIdx, pickPhrase(['ancho_espadas_1', 'ancho_espadas_2']));
      } else if (card.value === 1 && card.suit === 'bastos') {
        playTrucoClips(playerIdx, 'ancho_bastos');
      }
    }

    // Close Envido & Flor once all players have played their first card
    if (s.currentTrick === 0 && activePlayers().every(p => p.playedCards.length >= 1)) {
      s.envido.resolved = true;
      s.flor.resolved = true;
    }

    if (trick.cards.length === s.playerCount) {
      resolveTrick();
    } else {
      s.turnIndex = (playerIdx + 1) % s.playerCount;
      render();
      checkTurn();
    }
  }

  function getCurrentTrickWinner(trick) {
    if (!trick || trick.cards.length === 0) return null;
    let best = trick.cards[0];
    let tie = false;
    for (let i = 1; i < trick.cards.length; i++) {
      const entry = trick.cards[i];
      const rEntry = getTrucoRank(entry.card);
      const rBest = getTrucoRank(best.card);
      if (rEntry < rBest) {
        best = entry;
        tie = false;
      } else if (rEntry === rBest) {
        // In 4P, same-team tie doesn't create a cross-team parda; cross-team tie marks parda
        if (teamOf(entry.playerIdx) !== teamOf(best.playerIdx)) {
          tie = true;
        }
      }
    }
    if (tie) return 'parda';
    return teamOf(best.playerIdx);
  }

  function resolveTrick() {
    const tIdx = s.currentTrick;
    const trick = s.tricks[tIdx];
    const winTeam = getCurrentTrickWinner(trick);
    const ordinal = ['1ª', '2ª', '3ª'][tIdx];

    trick.winner = winTeam;
    if (winTeam === 0 || winTeam === 1) {
      RoU.addLog(`${ordinal} Baza: gana <strong>${teamLabel(winTeam)}</strong>.`, winTeam === 0 ? 'win' : 'ai');
    } else {
      RoU.addLog(`${ordinal} Baza: <strong>Parda</strong> (empate).`, 'call');
      const lastEntry = trick.cards[trick.cards.length - 1];
      const speakerIdx = lastEntry ? lastEntry.playerIdx : s.manoIndex;
      playTrucoClips(speakerIdx, pickPhrase(['parda_1', 'parda_2', 'parda_3']));
    }

    const w0 = s.tricks[0].winner;
    const w1 = s.tricks[1].winner;
    const w2 = s.tricks[2].winner;
    let handWinnerTeam = null;

    if (tIdx === 1) {
      if (w0 === 0 && w1 === 0) handWinnerTeam = 0;
      else if (w0 === 1 && w1 === 1) handWinnerTeam = 1;
      else if (w0 === 'parda' && (w1 === 0 || w1 === 1)) handWinnerTeam = w1;
      else if ((w0 === 0 || w0 === 1) && w1 === 'parda') handWinnerTeam = w0;
    } else if (tIdx === 2) {
      if (w2 === 0 || w2 === 1) handWinnerTeam = w2;
      else if (w0 === 0 || w0 === 1) handWinnerTeam = w0;
      else handWinnerTeam = teamOf(s.manoIndex);
    }

    if (handWinnerTeam !== null) {
      const label = s.truco.level > 0 ? TRUCO_NAMES[s.truco.level] : 'Truco';
      endHand(handWinnerTeam, s.truco.stake, label);
      return;
    }

    s.currentTrick += 1;
    if (winTeam === 'parda') {
      s.turnIndex = s.manoIndex;
    } else {
      const winnerEntry = trick.cards.find(e => teamOf(e.playerIdx) === winTeam);
      s.turnIndex = winnerEntry ? winnerEntry.playerIdx : s.manoIndex;
    }
    render();
    checkTurn();
  }

  function callFlor(playerIdx) {
    if (!canCallFlor(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;

    const wasEnvidoActive = s.envido.active;
    if (s.envido.active) {
      RoU.addLog('¡La Flor anula el Envido!', 'call');
      s.envido.active = false;
    }
    s.envido.resolved = true;

    if (s.phase === 'TRUCO_RESPONSE') {
      s.envido.pendingTrucoCaller = s.truco.caller;
    }

    showSpeech(playerIdx, '¡FLOR!');
    playTrucoClips(
      playerIdx,
      wasEnvidoActive
        ? pickPhrase(['flor_anula_1', 'flor_anula_2'])
        : pickPhrase(['flor_1', 'flor_2'])
    );
    RoU.addLog(`${s.players[playerIdx].name} canta <strong>¡FLOR!</strong>`, 'call');

    if (teamHasFlor(oppTeam)) {
      const responder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? (1 - pTeam);
      s.flor = {
        resolved: false,
        active: true,
        caller: playerIdx,
        responder,
        stake: 3,
        prevStake: 3,
        isFalta: false,
        level: 1
      };
      s.phase = 'FLOR_RESPONSE';
      render();
      checkTurn();
    } else {
      s.flor.resolved = true;
      s.flor.active = false;
      const ended = awardPoints(pTeam, 3, 'Flor');
      if (!ended) resumeAfterEnvidoOrFlor();
    }
  }

  function respondFlor(playerIdx, action) {
    if (s.phase !== 'FLOR_RESPONSE' || teamOf(s.flor.responder) !== teamOf(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;
    const oppResponder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? oppTeam;

    if (action === 'flor_compare') {
      showSpeech(playerIdx, '¡Flor!');
      playTrucoClips(playerIdx, pickPhrase(['flor_resp_1', 'flor_resp_2']));
      RoU.addLog(`${s.players[playerIdx].name} responde <strong>¡Flor!</strong> (por 3 pts).`, 'call');
      resolveFlorShowdown(3);
    } else if (action === 'con_flor_envido') {
      showSpeech(playerIdx, '¡Con Flor Envido!');
      playTrucoClips(playerIdx, 'con_flor_envido');
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>Con Flor Envido</strong> (6 pts).`, 'call');
      s.flor.prevStake = 4;
      s.flor.stake = 6;
      s.flor.level = 2;
      s.flor.caller = playerIdx;
      s.flor.responder = oppResponder;
      render();
      checkTurn();
    } else if (action === 'con_flor_falta') {
      const falta = getFaltaPoints();
      showSpeech(playerIdx, '¡Con Flor la Falta!');
      playTrucoClips(playerIdx, 'con_flor_falta');
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>Con Flor la Falta</strong> (${falta} pts).`, 'call');
      s.flor.prevStake = s.flor.level === 2 ? 6 : 4;
      s.flor.stake = falta;
      s.flor.isFalta = true;
      s.flor.level = 3;
      s.flor.caller = playerIdx;
      s.flor.responder = oppResponder;
      render();
      checkTurn();
    } else if (action === 'con_flor_me_achico') {
      showSpeech(playerIdx, 'Con Flor me achico');
      playTrucoClips(playerIdx, 'con_flor_me_achico');
      RoU.addLog(`${s.players[playerIdx].name} dice <strong>Con Flor me achico</strong>.`, 'call');
      s.flor.active = false;
      s.flor.resolved = true;
      const ended = awardPoints(oppTeam, 3, 'Flor (rival se achicó)');
      if (!ended) resumeAfterEnvidoOrFlor();
    } else if (action === 'quiero') {
      showSpeech(playerIdx, '¡Quiero!');
      playTrucoClips(playerIdx, 'quiero_1');
      RoU.addLog(`${s.players[playerIdx].name} dice <strong>¡Quiero!</strong>`, 'call');
      resolveFlorShowdown(s.flor.stake);
    } else if (action === 'no_quiero') {
      showSpeech(playerIdx, 'No quiero');
      playTrucoClips(playerIdx, 'no_quiero_1');
      RoU.addLog(`${s.players[playerIdx].name} dice <strong>No quiero</strong>.`, 'call');
      s.flor.active = false;
      s.flor.resolved = true;
      const ended = awardPoints(oppTeam, s.flor.prevStake, 'Flor no querida');
      if (!ended) resumeAfterEnvidoOrFlor();
    }
  }

  function resolveFlorShowdown(pts) {
    const b0 = bestTeamFlor(0);
    const b1 = bestTeamFlor(1);
    const manoTeam = teamOf(s.manoIndex);
    const pieTeam = 1 - manoTeam;
    const manoB = manoTeam === 0 ? b0 : b1;
    const pieB = pieTeam === 0 ? b0 : b1;
    let winTeam = 0;
    if (b0.points > b1.points) winTeam = 0;
    else if (b1.points > b0.points) winTeam = 1;
    else winTeam = manoTeam;

    if (manoB.playerIdx !== null) {
      showSpeech(manoB.playerIdx, `${manoB.points}`);
      playTrucoClips(manoB.playerIdx, `num_${manoB.points}`);
    }
    if (pieB.playerIdx !== null) {
      if (pieB.points > manoB.points) {
        showSpeech(pieB.playerIdx, `${pieB.points} mejores`);
        playTrucoClips(pieB.playerIdx, [`num_${pieB.points}`, 'son_mejores']);
      } else if (pieB.points < manoB.points) {
        showSpeech(pieB.playerIdx, 'Son buenas');
        playTrucoClips(pieB.playerIdx, 'son_buenas');
      } else {
        showSpeech(pieB.playerIdx, `${pieB.points} (gana mano)`);
        playTrucoClips(pieB.playerIdx, [`num_${pieB.points}`, 'iguales_gana_mano']);
      }
    }

    s.flor.active = false;
    s.flor.resolved = true;
    RoU.addLog(`Desempate de Flor: ${teamLabel(0)} <strong>${b0.points}</strong> vs ${teamLabel(1)} <strong>${b1.points}</strong>.`, 'system');
    const ended = awardPoints(winTeam, pts, `Flor (${winTeam === 0 ? b0.points : b1.points} pts)`);
    if (!ended) resumeAfterEnvidoOrFlor();
  }

  function callEnvido(playerIdx, mode = 'envido') {
    if (!canCallEnvido(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;
    const responder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? oppTeam;

    const pendingTrucoCaller = s.phase === 'TRUCO_RESPONSE' ? s.truco.caller : null;
    if (pendingTrucoCaller !== null) {
      RoU.addLog(`${s.players[playerIdx].name}: <strong>¡El Envido está primero!</strong>`, 'call');
    }

    let stake = 2;
    let level = 1;
    let label = 'Envido';
    let envClip = pickPhrase(['envido_1', 'envido_2']);
    if (mode === 'real') {
      stake = 3;
      level = 3;
      label = 'Real Envido';
      envClip = 'real_envido';
    } else if (mode === 'falta') {
      stake = getFaltaPoints();
      level = 4;
      label = 'Falta Envido';
      envClip = pickPhrase(['falta_envido_1', 'falta_envido_2']);
    }

    const envClips = pendingTrucoCaller !== null ? ['envido_primero', envClip] : [envClip];

    showSpeech(playerIdx, `¡${label}!`);
    playTrucoClips(playerIdx, envClips);
    RoU.addLog(`${s.players[playerIdx].name} canta <strong>${label}</strong> (${stake} pts).`, 'call');

    s.envido = {
      resolved: false,
      active: true,
      caller: playerIdx,
      responder,
      stake,
      prevStake: 1,
      level,
      pendingTrucoCaller
    };
    s.phase = 'ENVIDO_RESPONSE';
    render();
    checkTurn();
  }

  function respondEnvido(playerIdx, action) {
    if (s.phase !== 'ENVIDO_RESPONSE' || teamOf(s.envido.responder) !== teamOf(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;
    const oppResponder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? oppTeam;

    if (action === 'quiero') {
      showSpeech(playerIdx, '¡Quiero!');
      playTrucoClips(playerIdx, pickPhrase(['quiero_1', 'quiero_2']));
      RoU.addLog(`${s.players[playerIdx].name} dice <strong>¡Quiero!</strong>`, 'call');
      resolveEnvidoShowdown();
    } else if (action === 'no_quiero') {
      showSpeech(playerIdx, 'No quiero');
      playTrucoClips(playerIdx, pickPhrase(['no_quiero_1', 'no_quiero_3']));
      RoU.addLog(`${s.players[playerIdx].name} dice <strong>No quiero</strong>.`, 'call');
      s.envido.active = false;
      s.envido.resolved = true;
      const ended = awardPoints(oppTeam, s.envido.prevStake, 'Envido no querido');
      if (!ended) resumeAfterEnvidoOrFlor();
    } else if (action === 'envido_raise') {
      showSpeech(playerIdx, '¡Envido!');
      playTrucoClips(playerIdx, pickPhrase(['envido_1', 'envido_otro']));
      s.envido.prevStake = s.envido.stake;
      s.envido.stake += 2;
      s.envido.level = 2;
      s.envido.caller = playerIdx;
      s.envido.responder = oppResponder;
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>Envido-Envido</strong> (${s.envido.stake} pts).`, 'call');
      render();
      checkTurn();
    } else if (action === 'real_envido') {
      showSpeech(playerIdx, '¡Real Envido!');
      playTrucoClips(playerIdx, 'real_envido');
      s.envido.prevStake = s.envido.stake;
      s.envido.stake += 3;
      s.envido.level = 3;
      s.envido.caller = playerIdx;
      s.envido.responder = oppResponder;
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>Real Envido</strong> (${s.envido.stake} pts).`, 'call');
      render();
      checkTurn();
    } else if (action === 'falta_envido') {
      const falta = getFaltaPoints();
      showSpeech(playerIdx, '¡Falta Envido!');
      playTrucoClips(playerIdx, 'falta_envido_1');
      s.envido.prevStake = s.envido.stake;
      s.envido.stake = falta;
      s.envido.level = 4;
      s.envido.caller = playerIdx;
      s.envido.responder = oppResponder;
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>Falta Envido</strong> (${falta} pts).`, 'call');
      render();
      checkTurn();
    }
  }

  function resolveEnvidoShowdown() {
    const b0 = bestTeamEnvido(0);
    const b1 = bestTeamEnvido(1);
    const manoTeam = teamOf(s.manoIndex);
    const pieTeam = 1 - manoTeam;
    const manoB = manoTeam === 0 ? b0 : b1;
    const pieB = pieTeam === 0 ? b0 : b1;
    let winTeam = 0;
    if (b0.points > b1.points) winTeam = 0;
    else if (b1.points > b0.points) winTeam = 1;
    else winTeam = manoTeam;

    if (manoB.playerIdx !== null) {
      showSpeech(manoB.playerIdx, `${manoB.points}`);
      playTrucoClips(manoB.playerIdx, `num_${manoB.points}`);
    }
    if (pieB.playerIdx !== null) {
      if (pieB.points > manoB.points) {
        showSpeech(pieB.playerIdx, `${pieB.points} mejores`);
        playTrucoClips(pieB.playerIdx, [`num_${pieB.points}`, 'son_mejores']);
      } else if (pieB.points < manoB.points) {
        showSpeech(pieB.playerIdx, 'Son buenas');
        playTrucoClips(pieB.playerIdx, 'son_buenas');
      } else {
        showSpeech(pieB.playerIdx, `${pieB.points} (gana mano)`);
        playTrucoClips(pieB.playerIdx, [`num_${pieB.points}`, 'iguales_gana_mano']);
      }
    }

    const pts = s.envido.stake;
    s.envido.active = false;
    s.envido.resolved = true;
    RoU.addLog(`Envido: ${teamLabel(0)} <strong>${b0.points}</strong> vs ${teamLabel(1)} <strong>${b1.points}</strong>.`, 'system');
    const ended = awardPoints(winTeam, pts, `Envido (${winTeam === 0 ? b0.points : b1.points} pts)`);
    if (!ended) resumeAfterEnvidoOrFlor();
  }

  function resumeAfterEnvidoOrFlor() {
    if (s.phase === 'MATCH_OVER' || s.phase === 'HAND_OVER') return;
    if (s.envido.pendingTrucoCaller !== null) {
      s.envido.pendingTrucoCaller = null;
      s.phase = 'TRUCO_RESPONSE';
    } else {
      s.phase = 'PLAY';
    }
    render();
    checkTurn();
  }

  function callTrucoRaise(playerIdx) {
    if (!canCallTrucoRaise(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;
    const responder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? oppTeam;
    const nextLevel = s.truco.level + 1;
    const callName = TRUCO_NAMES[nextLevel];

    showSpeech(playerIdx, `¡${callName}!`);
    const trucoClip = nextLevel === 1
      ? pickPhrase(['truco_1', 'truco_2'])
      : (nextLevel === 2 ? 'retruco' : 'vale_cuatro');
    playTrucoClips(playerIdx, trucoClip);
    RoU.addLog(`${s.players[playerIdx].name} canta <strong>¡${callName}!</strong> (${nextLevel + 1} pts).`, 'call');

    s.truco.prevStake = s.truco.stake;
    s.truco.level = nextLevel;
    s.truco.caller = playerIdx;
    s.truco.responder = responder;
    s.truco.pending = true;
    s.phase = 'TRUCO_RESPONSE';
    render();
    checkTurn();
  }

  function respondTruco(playerIdx, action) {
    if (s.phase !== 'TRUCO_RESPONSE' || teamOf(s.truco.responder) !== teamOf(playerIdx)) return;
    const pTeam = teamOf(playerIdx);
    const oppTeam = 1 - pTeam;
    const oppResponder = activePlayers().find(p => teamOf(p.id) === oppTeam)?.id ?? oppTeam;

    if (action === 'quiero') {
      showSpeech(playerIdx, '¡Quiero!');
      playTrucoClips(playerIdx, pickPhrase(['quiero_1', 'quiero_2']));
      RoU.addLog(`${s.players[playerIdx].name} acepta: <strong>¡Quiero!</strong>`, 'call');
      s.truco.stake = s.truco.level + 1;
      s.truco.holderOfQuiero = pTeam;
      s.truco.pending = false;
      s.phase = 'PLAY';
      render();
      checkTurn();
    } else if (action === 'no_quiero') {
      showSpeech(playerIdx, 'No quiero');
      playTrucoClips(playerIdx, pickPhrase(['no_quiero_1', 'no_quiero_2']));
      RoU.addLog(`${s.players[playerIdx].name} rechaza: <strong>No quiero</strong>.`, 'call');
      s.truco.pending = false;
      endHand(oppTeam, s.truco.prevStake, `${TRUCO_NAMES[s.truco.level]} no querido`);
    } else if (action === 'raise' && s.truco.level < 3) {
      s.truco.stake = s.truco.level + 1;
      s.truco.prevStake = s.truco.stake;
      s.truco.level += 1;
      const nextName = TRUCO_NAMES[s.truco.level];
      showSpeech(playerIdx, `¡Quiero ${nextName}!`);
      playTrucoClips(
        playerIdx,
        s.truco.level === 2
          ? pickPhrase(['quiero_retruco_1', 'quiero_retruco_2'])
          : 'quiero_vale_cuatro'
      );
      RoU.addLog(`${s.players[playerIdx].name} sube a <strong>¡${nextName}!</strong> (${s.truco.level + 1} pts).`, 'call');
      s.truco.caller = playerIdx;
      s.truco.responder = oppResponder;
      render();
      checkTurn();
    }
  }

  function foldHand(playerIdx) {
    if (s.phase === 'HAND_OVER' || s.phase === 'MATCH_OVER') return;
    const oppTeam = 1 - teamOf(playerIdx);
    showSpeech(playerIdx, 'Me voy al mazo');
    playTrucoClips(playerIdx, pickPhrase(['mazo_1', 'mazo_2']));
    RoU.addLog(`${s.players[playerIdx].name} se va al mazo.`, 'call');
    const pts = s.truco.pending ? s.truco.prevStake : s.truco.stake;
    endHand(oppTeam, pts, 'Se fue al mazo');
  }

  /* ---- AI Engine (2P & 4P Parejas) ---- */
  function checkTurn() {
    if (s.phase === 'HAND_OVER' || s.phase === 'MATCH_OVER') return;
    let aiActor = null;
    if (s.phase === 'PLAY' && s.turnIndex !== 0) aiActor = s.turnIndex;
    if (s.phase === 'ENVIDO_RESPONSE' && s.envido.responder !== 0) aiActor = s.envido.responder;
    if (s.phase === 'FLOR_RESPONSE' && s.flor.responder !== 0) aiActor = s.flor.responder;
    if (s.phase === 'TRUCO_RESPONSE' && s.truco.responder !== 0) aiActor = s.truco.responder;

    if (aiActor !== null && !s.aiBusy) {
      s.aiBusy = true;
      s.aiTimer = setTimeout(() => {
        s.aiBusy = false;
        runAITurn(aiActor);
      }, 650);
    }
  }

  function getPlayerStrength(pIdx) {
    const cards = s.players[pIdx].hand;
    if (cards.length === 0) return { best: 15, avg: 15 };
    const ranks = cards.map(c => getTrucoRank(c));
    return {
      best: Math.min(...ranks),
      avg: ranks.reduce((a, b) => a + b, 0) / ranks.length
    };
  }

  function runAITurn(pIdx) {
    if (s.phase === 'HAND_OVER' || s.phase === 'MATCH_OVER') return;
    const ai = s.players[pIdx];
    const pTeam = teamOf(pIdx);
    const florInfo = evaluateFlor(ai.initialHand);
    const envidoPts = bestTeamEnvido(pTeam).points;

    if (s.phase === 'FLOR_RESPONSE' && teamOf(s.flor.responder) === pTeam) {
      const bestF = bestTeamFlor(pTeam).points;
      if (s.flor.level === 1) {
        return respondFlor(pIdx, bestF >= 34 ? 'con_flor_envido' : 'flor_compare');
      }
      return respondFlor(pIdx, bestF >= 31 ? 'quiero' : 'no_quiero');
    }

    if (s.phase === 'ENVIDO_RESPONSE' && teamOf(s.envido.responder) === pTeam) {
      if (canCallFlor(pIdx)) return callFlor(pIdx);
      if (s.envido.level === 1) {
        if (envidoPts >= 32 && Math.random() < 0.7) return respondEnvido(pIdx, 'envido_raise');
        return respondEnvido(pIdx, envidoPts >= 26 ? 'quiero' : 'no_quiero');
      }
      if (s.envido.level === 2) {
        return respondEnvido(pIdx, envidoPts >= 29 ? 'quiero' : 'no_quiero');
      }
      return respondEnvido(pIdx, envidoPts >= 31 ? 'quiero' : 'no_quiero');
    }

    if (s.phase === 'TRUCO_RESPONSE' && teamOf(s.truco.responder) === pTeam) {
      if (canCallFlor(pIdx)) return callFlor(pIdx);
      if (canCallEnvido(pIdx) && envidoPts >= 28) return callEnvido(pIdx, 'envido');
      const { best, avg } = getPlayerStrength(pIdx);
      const mateIdx = partnerOf(pIdx);
      const mateBest = mateIdx !== null ? getPlayerStrength(mateIdx).best : 15;
      const combinedBest = Math.min(best, mateBest);
      const wonFirst = s.tricks[0].winner === pTeam;
      const threshold = s.truco.level === 1 ? 10.5 : (s.truco.level === 2 ? 8 : 6);

      if ((combinedBest <= 5 && s.truco.level < 3) || (wonFirst && combinedBest <= 7 && s.truco.level < 3 && Math.random() < 0.5)) {
        return respondTruco(pIdx, 'raise');
      }
      if (avg <= threshold || combinedBest <= 7 || (wonFirst && combinedBest <= 10)) {
        return respondTruco(pIdx, 'quiero');
      }
      return respondTruco(pIdx, 'no_quiero');
    }

    if (s.phase === 'PLAY' && s.turnIndex === pIdx) {
      if (canCallFlor(pIdx)) return callFlor(pIdx);
      if (canCallEnvido(pIdx) && envidoPts >= 28 && Math.random() < 0.85) {
        return callEnvido(pIdx, 'envido');
      }
      if (canCallTrucoRaise(pIdx)) {
        const { best, avg } = getPlayerStrength(pIdx);
        const wonFirst = s.tricks[0].winner === pTeam;
        if ((best <= 5 && avg <= 9) || (wonFirst && best <= 8) || (s.currentTrick === 2 && best <= 7)) {
          if (Math.random() < 0.65) return callTrucoRaise(pIdx);
        }
      }

      const trick = s.tricks[s.currentTrick];
      const rankedHand = ai.hand.map((c, idx) => ({ idx, rank: getTrucoRank(c) }));
      let chosenIdx = 0;

      if (trick.cards.length > 0) {
        // Determine current winning rank and team on this trick
        let bestEntry = trick.cards[0];
        for (const e of trick.cards) {
          if (getTrucoRank(e.card) < getTrucoRank(bestEntry.card)) bestEntry = e;
        }
        const bestRank = getTrucoRank(bestEntry.card);
        const partnerWinning = s.playerCount === 4 && teamOf(bestEntry.playerIdx) === pTeam;

        if (partnerWinning && bestRank <= 7) {
          // Partner already has a strong card winning the trick -> dump weakest card
          rankedHand.sort((a, b) => b.rank - a.rank);
          chosenIdx = rankedHand[0].idx;
        } else {
          const winners = rankedHand.filter(item => item.rank < bestRank).sort((a, b) => b.rank - a.rank);
          if (winners.length > 0) {
            chosenIdx = winners[0].idx;
          } else {
            rankedHand.sort((a, b) => b.rank - a.rank);
            chosenIdx = rankedHand[0].idx;
          }
        }
      } else {
        rankedHand.sort((a, b) => a.rank - b.rank);
        chosenIdx = rankedHand[0].idx;
      }

      playCard(pIdx, chosenIdx);
    }
  }

  /* ---- Rendering ---- */
  function renderScoreboard() {
    RoU.setHeaderMeta({
      manoText: `Mano: ${s.players[s.manoIndex].name}`,
      roundText: `Mano #${s.handNumber}`
    });

    const s0 = s.scores[0];
    const s1 = s.scores[1];
    let envText = 'Envido: Disponible';
    if (s.flor.active) envText = `Flor: ${s.flor.stake} pts`;
    else if (s.flor.resolved) envText = 'Flor: Resuelta';
    else if (s.envido.active) envText = `Envido: ${s.envido.stake} pts`;
    else if (s.envido.resolved) envText = 'Envido: Cerrado';

    RoU.renderScoreboard2P({
      p0Name: s.playerCount === 4 ? 'NOSOTROS (V+N)' : 'VOS',
      p0Score: s0,
      p0Target: `/${TARGET_SCORE}`,
      p0Sub: s0 <= 15 ? `${s0} Malas` : `${s0 - 15} Buenas`,
      p1Name: s.playerCount === 4 ? 'ELLOS (O+E)' : 'IA (Rival)',
      p1Score: s1,
      p1Target: `/${TARGET_SCORE}`,
      p1Sub: s1 <= 15 ? `${s1} Malas` : `${s1 - 15} Buenas`,
      extra1: `Truco: <strong>${s.truco.stake} pt${s.truco.stake > 1 ? 's' : ''}</strong>`,
      extra2: envText
    });
  }

  function renderAISeatHTML(idx, mini = false) {
    const p = s.players[idx];
    const isTurn = s.phase === 'PLAY' && s.turnIndex === idx;
    const isPartner = s.playerCount === 4 && idx === 2;
    const speech = s.speeches[idx] || '';
    const debug = RoU.debugMode;
    const reveal = debug || s.phase === 'MATCH_OVER';
    const f = evaluateFlor(p.initialHand);
    const e = evaluateEnvido(p.initialHand);
    const showScoreBadge = debug || (s.phase === 'MATCH_OVER' && (s.envido.resolved || s.flor.resolved));
    const scoreBadgeText = debug
      ? `E:${e}${f.hasFlor ? ` F:${f.points}` : ''}`
      : `E:${e}${f.hasFlor ? ` • Flor:${f.points}` : ''}`;

    const cardsHTML = p.hand.map(card => {
      if (reveal) {
        return RoU.renderCardFaceHTML(card, {
          small: !mini,
          mini,
          isPieza: !!getPiezaInfo(card),
          debugBadge: debug ? `#${getTrucoRank(card)}` : null
        });
      }
      return RoU.renderCardBackHTML(!mini, mini);
    }).join('');

    return `
      <div class="flex flex-col items-center">
        <div class="flex items-center gap-1.5 mb-1 flex-wrap justify-center">
          <span class="text-[10px] font-bold uppercase tracking-wider ${isPartner ? 'text-emerald-300' : 'text-rose-200'} bg-black/40 px-2 py-0.5 rounded-full border ${isTurn ? 'border-amber-400 ring-1 ring-amber-400' : 'border-white/10'}">
            ${p.name}${isPartner ? ' (Comp.)' : ''}
          </span>
          ${showScoreBadge ? `<span class="text-[10px] font-mono bg-amber-950/90 text-amber-300 border border-amber-500/50 px-1.5 py-0.5 rounded">${scoreBadgeText}</span>` : ''}
          <div id="truco-speech-${idx}" class="${speech ? '' : 'hidden'} speech-bubble bg-yellow-200 text-stone-950 font-bold text-[10px] px-2.5 py-0.5 rounded-full shadow border border-yellow-400">${speech}</div>
        </div>
        <div class="flex items-center justify-center ${mini ? '-space-x-2' : 'gap-1.5'} min-h-[58px]">${cardsHTML}</div>
      </div>
    `;
  }

  function buildActionBarHTML() {
    const btns = [];
    const mkBtn = (label, onClick, styleClass, disabled = false) =>
      `<button onclick="${onClick}" ${disabled ? 'disabled' : ''} class="btn-game px-3 py-1.5 rounded-xl text-xs font-bold ${styleClass}">${label}</button>`;

    if (s.phase === 'HAND_OVER' || s.phase === 'MATCH_OVER') {
      return s.phase === 'HAND_OVER'
        ? mkBtn('Siguiente Mano →', 'window._trucoNextHand()', 'bg-amber-400 hover:bg-amber-300 text-stone-950')
        : mkBtn('Jugar Otra Partida', 'window._trucoNewMatch()', 'bg-amber-400 hover:bg-amber-300 text-stone-950');
    }

    if (s.phase === 'FLOR_RESPONSE' && teamOf(s.flor.responder) === 0) {
      s.statusHTML = 'Cantaron Flor. ¡Tienen Flor! Elegí tu respuesta.';
      if (s.flor.level === 1) {
        btns.push(mkBtn('¡Flor! (3 pts)', `window._trucoRespFlor('flor_compare')`, 'bg-amber-400 hover:bg-amber-300 text-stone-950'));
        btns.push(mkBtn('Con Flor Envido (6)', `window._trucoRespFlor('con_flor_envido')`, 'bg-orange-500 hover:bg-orange-400 text-white'));
        btns.push(mkBtn(`Con Flor la Falta (${getFaltaPoints()})`, `window._trucoRespFlor('con_flor_falta')`, 'bg-rose-600 hover:bg-rose-500 text-white'));
        btns.push(mkBtn('Con Flor me achico', `window._trucoRespFlor('con_flor_me_achico')`, 'bg-stone-600 hover:bg-stone-500 text-white'));
      } else {
        btns.push(mkBtn('¡Quiero!', `window._trucoRespFlor('quiero')`, 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'));
        btns.push(mkBtn('No Quiero', `window._trucoRespFlor('no_quiero')`, 'bg-stone-600 hover:bg-stone-500 text-white'));
        if (s.flor.level === 2) {
          btns.push(mkBtn(`Con Flor la Falta (${getFaltaPoints()})`, `window._trucoRespFlor('con_flor_falta')`, 'bg-rose-600 hover:bg-rose-500 text-white'));
        }
      }
      return btns.join('');
    }

    if (s.phase === 'ENVIDO_RESPONSE' && teamOf(s.envido.responder) === 0) {
      s.statusHTML = `Cantaron Envido (${s.envido.stake} pts). ¿Qué respondés?`;
      if (canCallFlor(0)) {
        btns.push(mkBtn('¡FLOR! (Anula Envido)', `window._trucoCallFlor()`, 'bg-fuchsia-500 hover:bg-fuchsia-400 text-white'));
      }
      btns.push(mkBtn('¡Quiero!', `window._trucoRespEnvido('quiero')`, 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'));
      btns.push(mkBtn('No Quiero', `window._trucoRespEnvido('no_quiero')`, 'bg-stone-600 hover:bg-stone-500 text-white'));
      if (s.envido.level === 1) {
        btns.push(mkBtn(`Envido (${s.envido.stake + 2})`, `window._trucoRespEnvido('envido_raise')`, 'bg-sky-500 hover:bg-sky-400 text-stone-950'));
      }
      if (s.envido.level < 3) {
        btns.push(mkBtn(`Real Envido (${s.envido.stake + 3})`, `window._trucoRespEnvido('real_envido')`, 'bg-cyan-500 hover:bg-cyan-400 text-stone-950'));
      }
      if (s.envido.level < 4) {
        btns.push(mkBtn(`Falta Envido (${getFaltaPoints()})`, `window._trucoRespEnvido('falta_envido')`, 'bg-indigo-500 hover:bg-indigo-400 text-white'));
      }
      return btns.join('');
    }

    if (s.phase === 'TRUCO_RESPONSE' && teamOf(s.truco.responder) === 0) {
      const callName = TRUCO_NAMES[s.truco.level];
      s.statusHTML = `Cantaron <strong>${callName}</strong> (${s.truco.level + 1} pts). ¿Aceptás?`;
      if (canCallFlor(0)) {
        btns.push(mkBtn('¡FLOR!', `window._trucoCallFlor()`, 'bg-fuchsia-500 hover:bg-fuchsia-400 text-white'));
      }
      if (canCallEnvido(0)) {
        btns.push(mkBtn('¡Envido está primero!', `window._trucoCallEnvido('envido')`, 'bg-sky-500 hover:bg-sky-400 text-stone-950'));
      }
      btns.push(mkBtn('¡Quiero!', `window._trucoRespTruco('quiero')`, 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'));
      btns.push(mkBtn('No Quiero', `window._trucoRespTruco('no_quiero')`, 'bg-stone-600 hover:bg-stone-500 text-white'));
      if (s.truco.level < 3) {
        btns.push(mkBtn(TRUCO_NAMES[s.truco.level + 1], `window._trucoRespTruco('raise')`, 'bg-amber-500 hover:bg-amber-400 text-stone-950'));
      }
      return btns.join('');
    }

    const isMyTurn = s.phase === 'PLAY' && s.turnIndex === 0;
    s.statusHTML = isMyTurn
      ? 'Tu turno — tocá una carta o cantá.'
      : `Turno de <strong>${s.players[s.turnIndex].name}</strong>...`;

    const nextTrucoLabel = s.truco.level === 0 ? 'Truco (2)' : (s.truco.level === 1 ? 'Retruco (3)' : 'Vale 4 (4)');
    btns.push(mkBtn('¡Flor!', `window._trucoCallFlor()`, 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white', !canCallFlor(0)));
    btns.push(mkBtn('Envido (2)', `window._trucoCallEnvido('envido')`, 'bg-sky-500 hover:bg-sky-400 text-stone-950', !canCallEnvido(0)));
    btns.push(mkBtn('Real Envido (3)', `window._trucoCallEnvido('real')`, 'bg-cyan-500 hover:bg-cyan-400 text-stone-950', !canCallEnvido(0)));
    btns.push(mkBtn('Falta Envido', `window._trucoCallEnvido('falta')`, 'bg-indigo-500 hover:bg-indigo-400 text-white', !canCallEnvido(0)));
    btns.push(mkBtn(nextTrucoLabel, `window._trucoCallRaise()`, 'bg-amber-500 hover:bg-amber-400 text-stone-950', !canCallTrucoRaise(0)));
    btns.push(mkBtn('Irse al Mazo', `window._trucoFold()`, 'bg-rose-700 hover:bg-rose-600 text-white', !isMyTurn));

    if (s.playerCount === 4 && s.phase === 'PLAY') {
      btns.push(mkBtn('«Vení a mí»', `window._trucoSignal('veni')`, 'bg-emerald-700 hover:bg-emerald-600 text-emerald-100'));
      btns.push(mkBtn('«Voy a vos»', `window._trucoSignal('voy')`, 'bg-teal-700 hover:bg-teal-600 text-teal-100'));
      btns.push(mkBtn('«Gritá»', `window._trucoSignal('grita')`, 'bg-amber-700 hover:bg-amber-600 text-amber-100'));
    }

    return btns.join('');
  }

  function render() {
    if (!s.stageEl || !s.muestra) return;
    renderScoreboard();
    const actionBarHTML = buildActionBarHTML();
    const debug = RoU.debugMode;

    const canPlay = s.phase === 'PLAY' && s.turnIndex === 0;
    const humanHandHTML = s.players[0].hand.map((card, idx) =>
      RoU.renderCardFaceHTML(card, {
        small: false,
        playable: canPlay,
        isPieza: !!getPiezaInfo(card),
        debugBadge: debug ? `#${getTrucoRank(card)}` : null,
        onClickAttr: canPlay ? `onclick="window._trucoPlay(${idx})"` : ''
      })
    ).join('');

    const activePiezaValues = BASE_PIEZAS.map(p =>
      s.reyReplacedValue === p.value ? '12(Rey)' : String(p.value)
    );

    const f0 = evaluateFlor(s.players[0].initialHand);
    const e0 = evaluateEnvido(s.players[0].initialHand);

    const tricksHTML = [0, 1, 2].map(i => {
      const trick = s.tricks[i];
      let badgeHTML = '';
      if (trick.winner === 0) badgeHTML = `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-200">${s.playerCount === 4 ? 'Nosotros' : 'Vos'}</span>`;
      else if (trick.winner === 1) badgeHTML = `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200">${s.playerCount === 4 ? 'Ellos' : 'IA'}</span>`;
      else if (trick.winner === 'parda') badgeHTML = `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/30 text-amber-200">Parda</span>`;

      const team0Cards = trick.cards.filter(e => teamOf(e.playerIdx) === 0);
      const team1Cards = trick.cards.filter(e => teamOf(e.playerIdx) === 1);

      const renderTrickStack = (arr) => arr.map(e => `
        <div class="flex flex-col items-center card-enter">
          ${RoU.renderCardFaceHTML(e.card, {
            small: true,
            mini: s.playerCount === 4,
            isPieza: !!getPiezaInfo(e.card),
            debugBadge: debug ? `#${getTrucoRank(e.card)}` : null
          })}
          <span class="text-[8px] font-bold text-stone-200 bg-black/60 px-1 rounded mt-0.5">${s.players[e.playerIdx].name.replace('IA ', '')}</span>
        </div>
      `).join('');

      return `
        <div class="bg-black/20 border border-white/10 rounded-2xl p-1.5 flex flex-col justify-between min-h-[104px] md:min-h-[112px]">
          <div class="flex items-center justify-between w-full mb-0.5 px-1">
            <span class="text-[10px] uppercase tracking-wider text-emerald-200/80 font-semibold">${i + 1}ª Baza</span>
            ${badgeHTML}
          </div>
          <div class="flex items-center justify-center gap-1 min-h-[36px]">${renderTrickStack(team1Cards)}</div>
          <div class="flex items-center justify-center gap-1 min-h-[36px] mt-0.5">${renderTrickStack(team0Cards)}</div>
        </div>
      `;
    }).join('');

    const topSeatHTML = s.playerCount === 4 ? renderAISeatHTML(2, false) : renderAISeatHTML(1, false);
    const westSeatHTML = s.playerCount === 4
      ? `<div class="bg-black/20 border border-white/10 rounded-2xl p-2 shrink-0 md:my-auto">${renderAISeatHTML(1, true)}</div>`
      : '';
    const eastSeatHTML = s.playerCount === 4
      ? `<div class="bg-black/20 border border-white/10 rounded-2xl p-2 shrink-0 md:my-auto">${renderAISeatHTML(3, true)}</div>`
      : '';
    const mySpeech = s.speeches[0] || '';
    const voiceBtnClass = s.voiceEnabled
      ? 'bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50'
      : 'bg-stone-800/80 hover:bg-stone-700 text-stone-400 border border-stone-600/60';

    s.stageEl.innerHTML = `
      <div class="flex-1 min-h-0 flex flex-col justify-between gap-1 lg:overflow-hidden">
        <!-- TOP SEAT (IA Norte in 4P, IA in 2P) -->
        <div class="flex justify-center shrink-0">${topSeatHTML}</div>

        <!-- MIDDLE: West AI (4P) + Muestra & 3 Bazas + East AI (4P) -->
        <div class="flex-1 min-h-0 overflow-y-auto custom-scroll flex flex-col md:flex-row items-center md:items-start justify-between gap-2 my-0.5 w-full">
          ${westSeatHTML}

          <div class="flex-1 flex flex-col md:flex-row items-center justify-between gap-2.5 w-full md:my-auto">
            <div class="flex flex-row items-center gap-2.5 bg-black/30 border border-white/15 rounded-2xl px-2.5 py-2 shrink-0">
              <div class="flex items-center gap-1.5">
                <div class="hidden sm:block opacity-90">${RoU.renderCardBackHTML(true)}</div>
                <div class="flex flex-col items-center">
                  <span class="text-[10px] uppercase tracking-widest text-amber-300 font-bold mb-0.5">Muestra</span>
                  ${RoU.renderCardFaceHTML(s.muestra, { small: true })}
                </div>
              </div>
              <div class="text-left">
                <div class="text-xs font-bold text-white whitespace-nowrap">Palo: ${RoU.SUIT_LABELS[s.muestra.suit]}</div>
                <div class="text-[10px] text-amber-200/95 leading-snug">Piezas: ${activePiezaValues.join(' · ')}</div>
                ${s.reyReplacedValue !== null ? `<div class="mt-0.5 text-[10px] font-semibold bg-amber-500/25 text-amber-200 border border-amber-400/40 rounded px-1.5 py-0.5">Rey (12) reemplaza al ${s.reyReplacedValue}</div>` : ''}
              </div>
            </div>

            <div class="flex-1 flex flex-col items-center w-full">
              <div class="mb-1.5 flex flex-wrap items-center justify-center gap-2">
                <div class="bg-black/50 border border-white/20 text-emerald-100 text-xs sm:text-sm font-medium px-3.5 py-1 rounded-full text-center shadow">
                  ${s.statusHTML}
                </div>
              </div>
              <div class="grid grid-cols-3 gap-2 sm:gap-3 w-full max-w-md">${tricksHTML}</div>
            </div>
          </div>

          ${eastSeatHTML}
        </div>

        <!-- BOTTOM: Human Hand & Action Bar -->
        <div class="flex flex-col items-center shrink-0">
          <div class="flex items-center gap-2 mb-1 flex-wrap justify-center">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-emerald-100/90 bg-black/35 px-2.5 py-0.5 rounded-full border border-white/10">
              Tu Mano
            </span>
            <button id="truco-voice-toggle" onclick="window._trucoToggleVoice()" title="${s.voiceEnabled ? 'Silenciar voz uruguaya' : 'Activar voz uruguaya'}" class="text-[10px] font-bold px-2 py-0.5 rounded-full transition ${voiceBtnClass}">
              ${s.voiceEnabled ? '🔊 Voz UY' : '🔇 Voz'}
            </button>
            <div id="truco-speech-0" class="${mySpeech ? '' : 'hidden'} speech-bubble bg-yellow-200 text-stone-950 font-bold text-[10px] px-2.5 py-0.5 rounded-full shadow border border-yellow-400">${mySpeech}</div>
            ${debug ? `<span class="text-[11px] font-mono bg-amber-950/90 text-amber-300 border border-amber-500/50 px-2 py-0.5 rounded-md">Envido: ${e0} | Flor: ${f0.hasFlor ? f0.points : 'No'}</span>` : ''}
            ${debug ? `<button onclick="window._trucoDebugDeal()" class="btn-game bg-amber-500 hover:bg-amber-400 text-stone-950 text-[11px] font-bold px-2.5 py-0.5 rounded-md">↻ Nueva Mano</button>` : ''}
          </div>
          <div class="flex items-center justify-center gap-2 sm:gap-3 min-h-[100px] md:min-h-[116px] mb-1.5">${humanHandHTML}</div>
          <div class="w-full max-w-2xl bg-black/40 border border-white/15 rounded-2xl p-1.5 sm:p-2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            ${actionBarHTML}
          </div>
        </div>
      </div>
    `;
  }

  /* ---- Window Bindings ---- */
  window._trucoPlay = (idx) => playCard(0, idx);
  window._trucoCallFlor = () => callFlor(0);
  window._trucoRespFlor = (act) => respondFlor(0, act);
  window._trucoCallEnvido = (mode) => callEnvido(0, mode);
  window._trucoRespEnvido = (act) => respondEnvido(0, act);
  window._trucoCallRaise = () => callTrucoRaise(0);
  window._trucoRespTruco = (act) => respondTruco(0, act);
  window._trucoFold = () => foldHand(0);
  window._trucoSignal = (sig) => sendPartnerSignal(sig);
  window._trucoNextHand = () => dealNewHand(true);
  window._trucoNewMatch = () => startNewMatch();
  window._trucoToggleVoice = () => toggleVoice();
  window._trucoDebugDeal = () => dealNewHand(false);

  RoU.registerGame({
    id: 'truco',
    name: 'Truco Uruguayo',
    playerModes: [2, 4],
    getPlayerCount: () => s.playerCount,
    setPlayerCount: (n) => {
      if (n !== 2 && n !== 4) return;
      s.playerCount = n;
      startNewMatch();
    },
    rulesHTML: `
      <div>
        <h3 class="text-amber-300 font-bold mb-1">1. Muestra, Piezas y Parejas (2P o 4P)</h3>
        <p>Se juega a 2P o en parejas de 4P (<strong>Nosotros: Vos + IA Norte</strong> vs <strong>Ellos: IA Oeste + IA Este</strong>). Las 5 <strong>Piezas</strong> del palo de la Muestra son (de mayor a menor): <strong>2, 4, 5, 11 (Caballo) y 10 (Sota)</strong>; si la Muestra es una de ellas, el <strong>12 (Rey)</strong> ocupa su lugar.</p>
      </div>
      <div>
        <h3 class="text-amber-300 font-bold mb-1">2. Expresiones, Señas y Voz Uruguaya</h3>
        <p><strong>«Vení a mí» / «Vení»</strong>: tengo carta fuerte, vení conmigo.<br/>
        <strong>«Voy a vos»</strong>: acompaño tu jugada.<br/>
        <strong>«Jugá»</strong>: jugá tu carta normalmente.<br/>
        <strong>«Gritá»</strong>: considerá cantar Truco o subir la apuesta.<br/>
        Usá el botón <strong>🔊 Voz UY</strong> junto a tu mano para activar o silenciar la voz en español del Uruguay (exclusiva de Truco Uruguayo).</p>
      </div>
      <div>
        <h3 class="text-amber-300 font-bold mb-1">3. Jerarquía, Flor, Envido y Truco</h3>
        <p class="text-xs text-stone-300 mb-1">Piezas (2, 4, 5, 11, 10 de Muestra) &gt; 1 Espadas &gt; 1 Bastos &gt; 7 Espadas &gt; 7 Oros &gt; Treses &gt; otros Doses &gt; 1 Oros/Copas &gt; 12 &gt; 11 &gt; 10 &gt; 7 Copas/Bastos &gt; Seises &gt; otros Cincos &gt; otros Cuatros.</p>
        <p>Mano base = 1 pt; Truco (2) → Retruco (3) → Vale 4 (4), a <strong>30 puntos</strong> (15 Malas + 15 Buenas).</p>
      </div>
    `,
    mount: (stageEl) => {
      s.stageEl = stageEl;
      loadVoices();
      bindAudioUnlock();
      preloadCoreClips();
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