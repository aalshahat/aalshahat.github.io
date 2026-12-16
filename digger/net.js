/* الحفار — الغرف والاتصال (Firebase Realtime Database) والتحكم والشاشة */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getDatabase, ref, set, get, onValue, onDisconnect, remove
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-database.js';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBItRTBvigrzmaA5uzXM19tHbsmPoMWgV0',
  authDomain: 'digger-online-b3326.firebaseapp.com',
  databaseURL: 'https://digger-online-b3326-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'digger-online-b3326',
  storageBucket: 'digger-online-b3326.firebasestorage.app',
  messagingSenderId: '1095677754775',
  appId: '1:1095677754775:web:322c4e01260d6b18a1d8d2'
};

const D = window.DIGGER;
const S = D.S;

const el = (id) => document.getElementById(id);
const lobby = el('lobby'), game = el('game');
const lobbyHome = el('lobbyHome'), lobbyWait = el('lobbyWait');
const btnHost = el('btnHost'), btnJoin = el('btnJoin'), btnCancel = el('btnCancel');
const codeInput = el('codeInput'), roomCode = el('roomCode');
const lobbyStatus = el('lobbyStatus'), lobbyError = el('lobbyError');
const netChip = el('netChip'), netText = el('netText');
const cv = el('cv'), ctx = cv.getContext('2d');
const overlay = el('overlay'), overTag = el('overTag'), overTitle = el('overTitle');
const overText = el('overText'), overYou = el('overYou'), overThem = el('overThem');
const btnNext = el('btnNext'), btnLeave = el('btnLeave');
const rematchBox = el('rematchBox'), rmPick = el('rmPick'), rmAsk = el('rmAsk');
const rmDur = el('rmDur'), btnRematch = el('btnRematch'), rmAskText = el('rmAskText');
const btnAccept = el('btnAccept'), btnDecline = el('btnDecline'), rmStatus = el('rmStatus');
const youScore = el('youScore'), themScore = el('themScore');
const youLives = el('youLives'), themLives = el('themLives');
const youWins = el('youWins'), themWins = el('themWins');
const roundNum = el('roundNum'), emLeft = el('emLeft'), clockEl = el('clock');
const pad = el('pad');
const btnSolo = el('btnSolo'), durRow = el('durRow');
const sbScore = el('sbScore'), sbCave = el('sbCave'), sbRecord = el('sbRecord'), sbLives = el('sbLives');

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SAVE_KEY = 'digger.room';
const STATE_KEY = 'digger.state.';

let roundSec = 150;
let soloBest = 0;

function saveSession(c, seat, sec) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ code: c, seat: seat, sec: sec })); } catch (e) {}
}
function loadSession() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { return null; }
}
function clearSession() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
}
function saveState(snap) {
  try { localStorage.setItem(STATE_KEY + code, JSON.stringify(snap)); } catch (e) {}
}
function loadState(c) {
  try { return JSON.parse(localStorage.getItem(STATE_KEY + c) || 'null'); } catch (e) { return null; }
}

let actx = null;
function audioCtx() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  }
  if (actx && actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }
  return actx;
}
function tone(freqs, step, type, vol) {
  const a = audioCtx();
  if (!a) return;
  let t = a.currentTime;
  for (let i = 0; i < freqs.length; i++) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freqs[i], t);
    g.gain.setValueAtTime(vol || 0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + step * 0.95);
    o.connect(g);
    g.connect(a.destination);
    o.start(t);
    o.stop(t + step);
    t += step * 0.85;
  }
}
function playWin() { tone([523, 659, 784, 1047], 0.13, 'square', 0.17); }
function playLose() { tone([392, 330, 262, 196], 0.17, 'triangle', 0.2); }
function playPick() { tone([880], 0.06, 'square', 0.09); }
const TICK_MS = 90;
const HOST_WAIT_MS = 180000;
const JOIN_WAIT_MS = 20000;

let app, auth, db;
let uid = null, role = null, myIndex = 0, code = null;
let connecting = false, waitTimer = null, tickTimer = null, seq = 0;
let started = false, lost = false;
let stateUnsub = null, lastStateAt = 0;
let rematchUnsub = null, rmSec = 150, rmPending = false, rmLast = null;
let unsubs = [];

const view = D.createView();
let lastOverKey = '';

/* ---------------- ui helpers ---------------- */
function setStatus(text, cls) {
  netText.textContent = text;
  netChip.className = 'chip' + (cls ? ' ' + cls : '');
}
function showError(msg) { lobbyError.textContent = msg; lobbyError.hidden = false; }
function clearError() { lobbyError.hidden = true; lobbyError.textContent = ''; }
function setLobbyStatus(msg) { lobbyStatus.textContent = msg; }

function genCode() {
  let out = '';
  for (let i = 0; i < 4; i++) out += CHARS.charAt(Math.floor(Math.random() * CHARS.length));
  return out;
}

function fail(msg) {
  connecting = false;
  clearTimer();
  async function tryResume() {
  const saved = loadSession();
  if (!saved || !saved.code || saved.code.length !== 4) return;
  try {
    await ensureAuth();
  } catch (e) {
    clearSession();
    return;
  }
  code = saved.code;
  roundSec = saved.sec || 150;
  let snap;
  try {
    snap = await get(ref(db, roomPath('players')));
  } catch (e) {
    clearSession();
    code = null;
    return;
  }
  const players = snap.exists() ? snap.val() : null;
  if (!players || !players.p1) {
    clearSession();
    code = null;
    return;
  }

  if (saved.seat === 'p1' && players.p1 === uid) {
    role = 'host';
    myIndex = 0;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    D.setSolo(false);
    D.setRoundTime(roundSec);
    const local = loadState(code);
    if (local) D.restore(local);
    else { S.wins = [0, 0]; D.newLevel(1); }
    D.liveView(view);
    syncHUD();
    resetHeld();
    onDisconnect(ref(db, roomPath('players/online1'))).set(false);
    set(ref(db, roomPath('players/online1')), true).catch(() => {});
    unsubs.push(onValue(ref(db, roomPath('inputs/p2')), (sn) => {
      const v = sn.val();
      if (v) D.setInput(1, v.dx | 0, v.dy | 0);
    }));
    unsubs.push(onValue(ref(db, roomPath('players/online2')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    subscribeRematch();
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(pushState, TICK_MS);
    pushState();
    return;
  }

  if (saved.seat === 'p2' && (!players.p2 || players.p2 === uid)) {
    if (!players.p2) {
      try { await set(ref(db, roomPath('players/p2')), uid); } catch (e) {}
    }
    role = 'client';
    myIndex = 1;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    onDisconnect(ref(db, roomPath('players/online2'))).set(false);
    onDisconnect(ref(db, roomPath('players/p2'))).remove();
    set(ref(db, roomPath('players/online2')), true).catch(() => {});
    subscribeState();
    unsubs.push(onValue(ref(db, roomPath('players/online1')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    return;
  }

  clearSession();
  code = null;
}

setStatus('مش متصل', 'off');
tryResume();
  showError(msg);
  setLobbyStatus('لسه في الرئيسية. جرّب تاني.');
  lobbyWait.hidden = true;
  lobbyHome.hidden = false;
  teardown();
}

function clearTimer() {
  if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
}

function teardown() {
  unsubs.forEach((u) => { try { u(); } catch (e) {} });
  unsubs = [];
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  started = false;
  role = null;
  code = null;
}

/* ---------------- firebase ---------------- */
async function ensureAuth() {
  if (uid) return uid;
  app = app || initializeApp(FIREBASE_CONFIG);
  auth = auth || getAuth(app);
  db = db || getDatabase(app);
  if (!auth.currentUser) {
    const cred = await signInAnonymously(auth);
    uid = cred.user.uid;
  } else {
    uid = auth.currentUser.uid;
  }
  return uid;
}

function roomPath(p) { return 'rooms/' + code + '/' + p; }

/* ---------------- host ---------------- */
async function createRoom() {
  await ensureAuth();
  for (let attempt = 0; attempt < 6; attempt++) {
    const c = genCode();
    const metaRef = ref(db, 'rooms/' + c + '/meta');
    try {
      await set(metaRef, { host: uid, createdAt: Date.now() });
    } catch (e) {
      continue;
    }
    try {
      await set(ref(db, 'rooms/' + c + '/players/p1'), uid);
      return c;
    } catch (e) {
      try { await remove(ref(db, 'rooms/' + c)); } catch (e2) {}
    }
  }
  throw new Error('room-create');
}

async function startHosting() {
  connecting = true;
  clearError();
  lobbyHome.hidden = true;
  lobbyWait.hidden = false;
  roomCode.textContent = '----';
  setLobbyStatus('بنجهّز الغرفة...');
  setStatus('بنجهّز...', 'warn');

  try {
    code = await createRoom();
  } catch (e) {
    fail(messageFor(e, 'host'));
    return;
  }

  role = 'host';
  myIndex = 0;
  roomCode.textContent = code;
  setLobbyStatus('الغرفة جاهزة. مستنيين الخصم يدخل بالكود.');
  setStatus('مستني لاعب', 'warn');

  const onDis1 = onDisconnect(ref(db, roomPath('players/online1')));
  onDis1.set(false);
  set(ref(db, roomPath('players/online1')), true).catch(() => {});

  unsubs.push(onValue(ref(db, roomPath('players/p2')), (snap) => {
    if (snap.exists() && snap.val() && !started) {
      beginHost();
    }
  }));

  clearTimer();
  waitTimer = setTimeout(() => {
    if (!started) fail('محدش دخل الغرفة. ابعت الكود لصاحبك وجرّب تاني.');
  }, HOST_WAIT_MS);
}

function beginHost() {
  if (started) return;
  started = true;
  connecting = false;
  clearTimer();
  setStatus('متصل', 'on');
  lobby.hidden = true;
  game.hidden = false;
  overlay.hidden = true;
  lastOverKey = '';

  S.wins = [0, 0];
  D.setRoundTime(roundSec);
  D.newLevel(1);
  D.liveView(view);
  saveSession(code, 'p1', roundSec);
  syncHUD();
  resetHeld();
  pushState();

  subscribeRematch();

  unsubs.push(onValue(ref(db, roomPath('inputs/p2')), (snap) => {
    const v = snap.val();
    if (!v) return;
    D.setInput(1, v.dx | 0, v.dy | 0);
  }));

  unsubs.push(onValue(ref(db, roomPath('players/online2')), (snap) => {
    if (snap.exists() && snap.val() === false && !lost) showOverlayLost();
  }));

  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(pushState, TICK_MS);
}

function pushState() {
  if (role !== 'host' || !db || !code) return;
  const s = D.snapshot();
  s.seq = ++seq;
  set(ref(db, roomPath('state')), s).catch(() => {});
  if (seq % 10 === 1) saveState(s);
}

/* ---------------- client ---------------- */
async function joinRoom(wanted) {
  connecting = true;
  clearError();
  setLobbyStatus('بندخل الغرفة...');
  setStatus('بندخل...', 'warn');

  clearTimer();
  waitTimer = setTimeout(() => {
    if (!started) fail('مش عارفين ندخل الغرفة في الوقت المناسب. اتأكد من النت وجرّب تاني.');
  }, JOIN_WAIT_MS);

  try {
    await ensureAuth();
  } catch (e) {
    fail(messageFor(e, 'join'));
    return;
  }

  code = wanted;
  let snap;
  try {
    snap = await get(ref(db, roomPath('players')));
  } catch (e) {
    fail(messageFor(e, 'join'));
    return;
  }

  const players = snap.exists() ? snap.val() : null;
  if (!players || !players.p1) {
    fail('مفيش غرفة بالكود دا. راجع الكود مع صاحبك وجرّب تاني.');
    return;
  }
  if (players.p2) {
    fail('الغرفة دي فيها لاعبين خلاص. اطلب من صاحبك كود غرفة جديدة.');
    return;
  }

  try {
    await set(ref(db, roomPath('players/p2')), uid);
  } catch (e) {
    fail(messageFor(e, 'join'));
    return;
  }

  role = 'client';
  myIndex = 1;
  saveSession(code, 'p2', roundSec);
  const onDis2 = onDisconnect(ref(db, roomPath('players/online2')));
  onDis2.set(false);
  onDisconnect(ref(db, roomPath('players/p2'))).remove();
  set(ref(db, roomPath('players/online2')), true).catch(() => {});

  subscribeState();
  subscribeRematch();

  unsubs.push(onValue(ref(db, roomPath('players/online1')), (s) => {
    if (s.exists() && s.val() === false && !lost) showOverlayLost();
  }));
}

function subscribeState() {
  if (!db || !code) return;
  if (stateUnsub) { try { stateUnsub(); } catch (e) {} }
  stateUnsub = onValue(ref(db, roomPath('state')), (s) => {
    if (!s.exists()) return;
    const val = s.val();
    if (!val || !val.g) return;
    lastStateAt = Date.now();
    if (!started) beginClient();
    if (lost && val.ph === 'playing') {
      lost = false;
      overlay.hidden = true;
      lastOverKey = '';
      setStatus('متصل', 'on');
    }
    D.applySnapshot(view, val);
    if (!game.hidden) { syncHUD(); syncOverlay(); }
  });
}

function beginClient() {
  started = true;
  connecting = false;
  clearTimer();
  setStatus('متصل', 'on');
  lobby.hidden = true;
  game.hidden = false;
  overlay.hidden = true;
  lastOverKey = '';
  resetHeld();
}

/* ---------------- errors ---------------- */
function messageFor(e, where) {
  const msg = (e && (e.code || e.message)) || '';
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return where === 'host'
      ? 'مش قادرين نفتح غرفة دلوقتي. جرّب تاني بعد لحظة.'
      : 'مش عارفين ندخل الغرفة دي. جرّب كود تاني أو اطلب كود جديد من صاحبك.';
  }
  if (/network|unavailable|timeout|offline/i.test(msg)) {
    return 'النت واقف أو بطيء. اتأكد من الاتصال وجرّب تاني.';
  }
  if (/operation-not-allowed|admin-restricted|api-key/i.test(msg)) {
    return 'خدمة اللعب أونلاين مش متاحة دلوقتي. جرّب تحدّث الصفحة، ولو المشكلة فضلت قول لصاحبك.';
  }
  return where === 'host'
    ? 'مش قادرين نفتح غرفة دلوقتي. جرّب تاني.'
    : 'مش عارفين ندخل الغرفة دي. جرّب تاني.';
}

/* ---------------- duration + solo ---------------- */
Array.prototype.forEach.call(durRow.querySelectorAll('.chip-btn'), (b) => {
  b.addEventListener('click', () => {
    roundSec = parseInt(b.getAttribute('data-sec'), 10) || 150;
    Array.prototype.forEach.call(durRow.querySelectorAll('.chip-btn'), (x) => {
      x.classList.toggle('on', x === b);
    });
    audioCtx();
  });
});

btnSolo.addEventListener('click', () => {
  if (connecting) return;
  clearError();
  teardown();
  role = 'solo';
  myIndex = 0;
  setStatus('لعب فردي', 'on');
  lobby.hidden = true;
  game.hidden = false;
  overlay.hidden = true;
  lastOverKey = '';
  D.setSolo(true);
  D.setRoundTime(roundSec);
  S.wins = [0, 0];
  D.setRoundTime(roundSec);
  D.newLevel(1);
  D.liveView(view);
  saveSession(code, 'p1', roundSec);
  syncHUD();
  resetHeld();
  audioCtx();
});

/* ---------------- lobby wiring ---------------- */
btnHost.addEventListener('click', () => {
  if (connecting) return;
  startHosting();
});

btnJoin.addEventListener('click', () => {
  if (connecting) return;
  clearError();
  const wanted = (codeInput.value || '').trim().toUpperCase();
  if (wanted.length !== 4) {
    showError('الكود ٤ حروف. اكتبه زي ما صاحبك بعته.');
    codeInput.focus();
    return;
  }
  joinRoom(wanted);
});

codeInput.addEventListener('input', () => {
  codeInput.value = (codeInput.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
});
codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnJoin.click();
});

btnCancel.addEventListener('click', () => {
  connecting = false;
  clearTimer();
  if (code && role === 'host') {
    try { remove(ref(db, 'rooms/' + code)); } catch (e) {}
  }
  teardown();
  lobbyWait.hidden = true;
  lobbyHome.hidden = false;
  async function tryResume() {
  const saved = loadSession();
  if (!saved || !saved.code || saved.code.length !== 4) return;
  try {
    await ensureAuth();
  } catch (e) {
    clearSession();
    return;
  }
  code = saved.code;
  roundSec = saved.sec || 150;
  let snap;
  try {
    snap = await get(ref(db, roomPath('players')));
  } catch (e) {
    clearSession();
    code = null;
    return;
  }
  const players = snap.exists() ? snap.val() : null;
  if (!players || !players.p1) {
    clearSession();
    code = null;
    return;
  }

  if (saved.seat === 'p1' && players.p1 === uid) {
    role = 'host';
    myIndex = 0;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    D.setSolo(false);
    D.setRoundTime(roundSec);
    const local = loadState(code);
    if (local) D.restore(local);
    else { S.wins = [0, 0]; D.newLevel(1); }
    D.liveView(view);
    syncHUD();
    resetHeld();
    onDisconnect(ref(db, roomPath('players/online1'))).set(false);
    set(ref(db, roomPath('players/online1')), true).catch(() => {});
    unsubs.push(onValue(ref(db, roomPath('inputs/p2')), (sn) => {
      const v = sn.val();
      if (v) D.setInput(1, v.dx | 0, v.dy | 0);
    }));
    unsubs.push(onValue(ref(db, roomPath('players/online2')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    subscribeRematch();
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(pushState, TICK_MS);
    pushState();
    return;
  }

  if (saved.seat === 'p2' && (!players.p2 || players.p2 === uid)) {
    if (!players.p2) {
      try { await set(ref(db, roomPath('players/p2')), uid); } catch (e) {}
    }
    role = 'client';
    myIndex = 1;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    onDisconnect(ref(db, roomPath('players/online2'))).set(false);
    onDisconnect(ref(db, roomPath('players/p2'))).remove();
    set(ref(db, roomPath('players/online2')), true).catch(() => {});
    subscribeState();
    unsubs.push(onValue(ref(db, roomPath('players/online1')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    return;
  }

  clearSession();
  code = null;
}

setStatus('مش متصل', 'off');
tryResume();
  setLobbyStatus('اتلغت الغرفة.');
  clearError();
});

/* ---------------- input ---------------- */
let held = [];

function currentDir() {
  if (!held.length) return { dx: 0, dy: 0 };
  const d = held[held.length - 1];
  if (d === 'up') return { dx: 0, dy: -1 };
  if (d === 'down') return { dx: 0, dy: 1 };
  if (d === 'left') return { dx: -1, dy: 0 };
  return { dx: 1, dy: 0 };
}

function pushDir(d) {
  const i = held.indexOf(d);
  if (i !== -1) held.splice(i, 1);
  held.push(d);
  commitInput();
}
function popDir(d) {
  const i = held.indexOf(d);
  if (i !== -1) held.splice(i, 1);
  commitInput();
}
function resetHeld() {
  held = [];
  commitInput();
}

let inputSeq = 0;
function commitInput() {
  if (!role) return;
  const d = currentDir();
  if (role === 'host' || role === 'solo') {
    D.setInput(0, d.dx, d.dy);
    return;
  }
  if (!db || !code) return;
  inputSeq += 1;
  set(ref(db, roomPath('inputs/p2')), { dx: d.dx, dy: d.dy, n: inputSeq }).catch(() => {});
}

const KEYMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
  W: 'up', S: 'down', A: 'left', D: 'right'
};

window.addEventListener('keydown', (e) => {
  const dir = KEYMAP[e.key];
  if (!dir || game.hidden) return;
  e.preventDefault();
  pushDir(dir);
}, { passive: false });

window.addEventListener('keyup', (e) => {
  const dir = KEYMAP[e.key];
  if (!dir || game.hidden) return;
  e.preventDefault();
  popDir(dir);
}, { passive: false });

window.addEventListener('blur', () => { if (role) resetHeld(); });

Array.prototype.forEach.call(pad.querySelectorAll('.pad-btn'), (btn) => {
  const dir = btn.getAttribute('data-dir');
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.classList.add('on');
    if (btn.setPointerCapture) { try { btn.setPointerCapture(e.pointerId); } catch (err) {} }
    pushDir(dir);
  });
  const release = (e) => {
    if (e) e.preventDefault();
    btn.classList.remove('on');
    popDir(dir);
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('lostpointercapture', release);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

let touchStart = null;
cv.addEventListener('touchstart', (e) => {
  if (!e.touches.length) return;
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
cv.addEventListener('touchmove', (e) => {
  if (!touchStart || !e.touches.length) return;
  const dx = e.touches[0].clientX - touchStart.x;
  const dy = e.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
  const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  held = [d];
  commitInput();
}, { passive: true });
cv.addEventListener('touchend', () => {
  touchStart = null;
  if (held.length) { held = []; commitInput(); }
}, { passive: true });

/* ---------------- rematch ---------------- */
function mySeat() { return role === 'host' ? 'p1' : 'p2'; }

function fmtSec(sec) {
  const n = Math.max(0, sec | 0);
  return Math.floor(n / 60) + ':' + (n % 60 < 10 ? '0' + (n % 60) : n % 60);
}

Array.prototype.forEach.call(rmDur.querySelectorAll('.chip-btn'), (b) => {
  b.addEventListener('click', () => {
    rmSec = parseInt(b.getAttribute('data-sec'), 10) || 150;
    Array.prototype.forEach.call(rmDur.querySelectorAll('.chip-btn'), (x) => {
      x.classList.toggle('on', x === b);
    });
  });
});

function subscribeRematch() {
  if (!db || !code) return;
  if (rematchUnsub) { try { rematchUnsub(); } catch (e) {} }
  rematchUnsub = onValue(ref(db, roomPath('rematch')), (snap) => {
    const v = snap.exists() ? snap.val() : null;
    rmLast = v;
    renderRematch(v);
    if (!v) return;
    if (v.status === 'accepted' && role === 'host' && !rmPending) {
      rmPending = true;
      D.setRoundTime(v.sec || 150);
      D.newLevel(S.round + 1);
      lastOverKey = '';
      overlay.hidden = true;
      D.liveView(view);
      syncHUD();
      pushState();
      remove(ref(db, roomPath('rematch'))).catch(() => {});
      rmPending = false;
    }
    if (v.status === 'declined' && v.by === mySeat()) {
      setTimeout(() => {
        if (rmLast && rmLast.status === 'declined' && rmLast.by === mySeat()) {
          remove(ref(db, roomPath('rematch'))).catch(() => {});
        }
      }, 4000);
    }
  });
}

function renderRematch(v) {
  if (role === 'solo') { rematchBox.hidden = true; return; }
  rematchBox.hidden = false;

  const asked = !!(v && v.status === 'pending' && v.by !== mySeat());
  const mineAsked = !!(v && v.status === 'pending' && v.by === mySeat());
  const declined = !!(v && v.status === 'declined');

  rmAsk.hidden = !asked;
  rmPick.hidden = asked;
  rmStatus.hidden = true;

  if (asked) {
    rmAskText.textContent = 'الخصم طلب جولة تانية ' + fmtSec(v.sec || 150) + '. موافق؟';
  } else if (mineAsked) {
    rmStatus.hidden = false;
    rmStatus.textContent = 'طلبت جولة تانية ' + fmtSec(v.sec || 150) + '. مستني رد الخصم...';
  } else if (declined && v.by === mySeat()) {
    rmStatus.hidden = false;
    rmStatus.textContent = 'الخصم رفض الجولة التانية. تقدر تطلب تاني.';
  } else if (declined) {
    rmStatus.hidden = false;
    rmStatus.textContent = 'رفضت الطلب.';
  }
}

btnRematch.addEventListener('click', () => {
  if (role !== 'host' && role !== 'client') return;
  if (!db || !code) return;
  set(ref(db, roomPath('rematch')), { by: mySeat(), sec: rmSec, status: 'pending', at: Date.now() }).catch(() => {});
});

btnAccept.addEventListener('click', () => {
  if (!db || !code || !rmLast) return;
  set(ref(db, roomPath('rematch/status')), 'accepted').catch(() => {});
});

btnDecline.addEventListener('click', () => {
  if (!db || !code || !rmLast) return;
  set(ref(db, roomPath('rematch/status')), 'declined').catch(() => {});
});

/* ---------------- HUD / overlay ---------------- */
function livesHTML(n) {
  let out = '';
  for (let i = 0; i < D.LIVES; i++) out += '<i' + (i < n ? '' : ' class="dead"') + '></i>';
  return out;
}

function syncHUD() {
  const me = view.players[myIndex] || { score: 0, lives: 0 };
  const them = view.players[1 - myIndex] || { score: 0, lives: 0 };
  youScore.textContent = me.score;
  themScore.textContent = them.score;
  youLives.innerHTML = livesHTML(me.lives);
  themLives.innerHTML = livesHTML(them.lives);
  youWins.textContent = 'WINS ' + (view.wins[myIndex] || 0);
  themWins.textContent = 'WINS ' + (view.wins[1 - myIndex] || 0);
  roundNum.textContent = view.round;
  emLeft.textContent = view.emeralds.length;
  const pad3 = (n) => ('00' + Math.max(0, n | 0)).slice(-3);
  sbScore.textContent = pad3(me.score);
  sbCave.textContent = pad3(view.round);
  sbLives.textContent = ('0' + Math.max(0, me.lives | 0)).slice(-2);
  try {
    const prevBest = parseInt(localStorage.getItem('digger.record') || '0', 10) || 0;
    if ((me.score | 0) > prevBest) localStorage.setItem('digger.record', String(me.score | 0));
    sbRecord.textContent = pad3(Math.max(prevBest, me.score | 0));
  } catch (e) {
    sbRecord.textContent = pad3(me.score);
  }

  const tl = Math.max(0, Math.ceil(view.timeLeft || 0));
  const mm = Math.floor(tl / 60), ss = tl % 60;
  clockEl.textContent = mm + ':' + (ss < 10 ? '0' + ss : ss);
  clockEl.classList.toggle('hot', tl <= 20);
}

function showOverlayLost() {
  lost = true;
  overTag.textContent = 'OFFLINE';
  overTitle.textContent = 'الخصم خرج من اللعبة';
  overText.textContent = 'اللاعب التاني قفل الصفحة أو النت قطعه، فالجولة وقفت. اعمل غرفة جديدة وابعت الكود.';
  overYou.textContent = youScore.textContent;
  overThem.textContent = themScore.textContent;
  btnNext.hidden = true;
  btnLeave.textContent = 'تحديث الصفحة';
  overlay.hidden = false;
  setStatus('الخصم خرج', 'off');
}

function syncOverlay() {
  if (view.phase !== 'over' || !view.over) {
    if (overlay.hidden === false && !lost) overlay.hidden = true;
    rematchBox.hidden = true;
    return;
  }
  const key = view.round + ':' + view.over.winner + ':' + view.over.reason;
  if (key === lastOverKey) return;
  lastOverKey = key;
  lost = false;

  const w = view.over.winner;
  const mine = view.players[myIndex] || { score: 0 };
  const theirs = view.players[1 - myIndex] || { score: 0 };

  if (role === 'solo') {
    overTag.textContent = 'SOLO';
    overTitle.textContent = view.over.reason === 'lives' ? 'خلصت أرواحك' : 'خلصت المستوى';
    overText.textContent = 'نقاطك ' + mine.score + '. جولة جديدة بنفس الوقت.';
    overYou.textContent = mine.score;
    overThem.textContent = 0;
    btnNext.hidden = false;
    rematchBox.hidden = true;
    btnLeave.textContent = 'اطلع للرئيسية';
    overlay.hidden = false;
    if (view.over.reason === 'lives') playLose(); else playWin();
    return;
  }

  overTag.textContent = 'ROUND ' + view.round;
  if (w === -1) {
    overTitle.textContent = 'تعادل';
    overText.textContent = view.over.reason === 'time'
      ? 'الوقت خلص والنقاط زي بعض. الجولة دي محدش كسبها.'
      : 'النقاط زي بعض. الجولة دي محدش كسبها.';
  } else if (w === myIndex) {
    overTitle.textContent = 'كسبت الجولة';
    overText.textContent = view.over.reason === 'lives'
      ? 'الخصم خلصت أرواحه. الجولة خلصت لصالحك.'
      : (view.over.reason === 'time' ? 'الوقت خلص ونقاطك أعلى.' : 'الإميرالد خلصت كلها ونقاطك أعلى.');
  } else {
    overTitle.textContent = 'خسرت الجولة';
    overText.textContent = view.over.reason === 'lives'
      ? 'أرواحك خلصت. الخصم كسب الجولة.'
      : (view.over.reason === 'time' ? 'الوقت خلص ونقاط الخصم أعلى.' : 'الإميرالد خلصت كلها ونقاط الخصم أعلى.');
  }
  overYou.textContent = mine.score;
  overThem.textContent = theirs.score;
  btnLeave.textContent = 'اطلع للرئيسية';
  btnNext.hidden = true;
  overlay.hidden = false;
  renderRematch(rmLast);
  if (w === myIndex) playWin(); else if (w !== -1) playLose();
}

btnNext.addEventListener('click', () => {
  if (role === 'solo') {
    D.newLevel(S.round + 1);
    lastOverKey = '';
    overlay.hidden = true;
    D.liveView(view);
    syncHUD();
    return;
  }
  if (role !== 'host') return;
  D.newLevel(S.round + 1);
  lastOverKey = '';
  overlay.hidden = true;
  D.liveView(view);
  syncHUD();
  pushState();
});

btnLeave.addEventListener('click', () => {
  if (role === 'host' && db && code) {
    try { remove(ref(db, 'rooms/' + code)).catch(() => {}); } catch (e) {}
  }
  clearSession();
  setTimeout(() => location.reload(), 150);
});

/* ---------------- main loop ---------------- */
let lastT = 0;
function loop(t) {
  const dt = lastT ? Math.min(0.06, (t - lastT) / 1000) : 0.016;
  lastT = t;

  if (role === 'client' && started && Date.now() - lastStateAt > 6000) {
    lastStateAt = Date.now();
    subscribeState();
  }

  if (!game.hidden && view.ready) {
    if (role === 'host' || role === 'solo') {
      D.update(dt);
      D.liveView(view);
      syncHUD();
      syncOverlay();
    }
    D.renderView(view, ctx, dt);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

async function tryResume() {
  const saved = loadSession();
  if (!saved || !saved.code || saved.code.length !== 4) return;
  try {
    await ensureAuth();
  } catch (e) {
    clearSession();
    return;
  }
  code = saved.code;
  roundSec = saved.sec || 150;
  let snap;
  try {
    snap = await get(ref(db, roomPath('players')));
  } catch (e) {
    clearSession();
    code = null;
    return;
  }
  const players = snap.exists() ? snap.val() : null;
  if (!players || !players.p1) {
    clearSession();
    code = null;
    return;
  }

  if (saved.seat === 'p1' && players.p1 === uid) {
    role = 'host';
    myIndex = 0;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    D.setSolo(false);
    D.setRoundTime(roundSec);
    const local = loadState(code);
    if (local) D.restore(local);
    else { S.wins = [0, 0]; D.newLevel(1); }
    D.liveView(view);
    syncHUD();
    resetHeld();
    onDisconnect(ref(db, roomPath('players/online1'))).set(false);
    set(ref(db, roomPath('players/online1')), true).catch(() => {});
    unsubs.push(onValue(ref(db, roomPath('inputs/p2')), (sn) => {
      const v = sn.val();
      if (v) D.setInput(1, v.dx | 0, v.dy | 0);
    }));
    unsubs.push(onValue(ref(db, roomPath('players/online2')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    subscribeRematch();
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(pushState, TICK_MS);
    pushState();
    return;
  }

  if (saved.seat === 'p2' && (!players.p2 || players.p2 === uid)) {
    if (!players.p2) {
      try { await set(ref(db, roomPath('players/p2')), uid); } catch (e) {}
    }
    role = 'client';
    myIndex = 1;
    setStatus('متصل', 'on');
    lobby.hidden = true;
    game.hidden = false;
    overlay.hidden = true;
    lastOverKey = '';
    onDisconnect(ref(db, roomPath('players/online2'))).set(false);
    onDisconnect(ref(db, roomPath('players/p2'))).remove();
    set(ref(db, roomPath('players/online2')), true).catch(() => {});
    subscribeState();
    unsubs.push(onValue(ref(db, roomPath('players/online1')), (sn) => {
      if (sn.exists() && sn.val() === false && !lost) showOverlayLost();
    }));
    return;
  }

  clearSession();
  code = null;
}

setStatus('مش متصل', 'off');
tryResume();


/* ---------- fit the board to the screen while playing ---------- */
(function () {
  var g = document.getElementById('game');
  var stage = document.querySelector('.stage');
  var cv = document.getElementById('cv');
  var bar = document.querySelector('.statusbar');
  if (!g || !stage || !cv || !bar) return;
  function fit() {
    document.body.classList.toggle('in-game', !g.hidden);
    if (g.hidden) return;
    stage.style.flex = '1 1 auto';
    stage.style.width = '';
    stage.style.height = '';
    var aw = stage.clientWidth - 10;
    var ah = stage.clientHeight - 10 - bar.offsetHeight;
    if (aw < 60 || ah < 60) return;
    var k = Math.min(aw / 480, ah / 336);
    var w = Math.floor(480 * k), h = Math.floor(336 * k);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    stage.style.flex = '0 0 auto';
    stage.style.width = (w + 10) + 'px';
    stage.style.height = (h + 10 + bar.offsetHeight) + 'px';
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', function () { setTimeout(fit, 120); });
  new MutationObserver(fit).observe(g, { attributes: true, attributeFilter: ['hidden'] });
  fit();
})();
