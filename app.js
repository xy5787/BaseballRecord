{
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASEK = ['타자', '1루', '2루', '3루', '홈'];
const LS = 'bsk-games-v1';

/* ---------- 저장소: 팀 공유 db + 이 기기 사본 ---------- */
let db = null, dl = null, games = {}, G = null, S = null, view = 'rec', sheetT = 0;
let redo = [], overrideSlot = null, draft = null, inflight = false;
let ed = null; // 편집 지점: { cur: 끼워 넣을 위치, fix: 고치는 기록의 위치 | null }
const pending = new Set();

function lsAll() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
function lsPut(g) { try { const a = lsAll(); a[g.id] = g; localStorage.setItem(LS, JSON.stringify(a)); } catch (e) { } }
function lsDel(id) { try { const a = lsAll(); delete a[id]; localStorage.setItem(LS, JSON.stringify(a)); } catch (e) { } }
function setSync(t) {
  $('sync').textContent = t;
  /* 기록 화면에서는 저장에 문제가 있을 때만 알림 */
  const m = $('syncMini'), w = /로그인/.test(t) ? '로그인 전' : /오프라인/.test(t) ? '오프라인' : /보기 전용/.test(t) ? '보기 전용' : /실패|오류|없음|없습니다/.test(t) ? '저장 확인' : '';
  if (m) { m.hidden = !w; m.textContent = w; }
}

function save(g) {
  g.updated = Date.now();
  if (g.lock && g.lock.dev === DEV) { g.lock.at = g.updated; g.lock.who = whoAmI(); }
  games[g.id] = g; lsPut(g);
  if (!g.demo) { clearTimeout(save.rt); save.rt = setTimeout(rosterAuto, 800); }
  if (db && !g.demo) {
    if (fbMode && fbRole !== 'editor') { setSync(fbRole ? '보기 전용 · 이 기기에만 저장' : '기록 권한 없음 · 이 기기에만 저장'); return; }
    pending.add(g.id); flush();
  }
}
async function flush() {
  if (fbMode) { fbFlush(); return; }
  if (inflight || !db || !pending.size) return;
  const id = pending.values().next().value; pending.delete(id);
  inflight = true; setSync('저장 중');
  try { await db.doc('games/' + id).set(JSON.parse(JSON.stringify(games[id]))); setSync('팀 공유 저장됨'); }
  catch (e) { setSync('공유 저장 실패 · 이 기기에는 저장됨'); }
  inflight = false;
  if (pending.size) setTimeout(flush, 300);
}
async function loadRemote() {
  if (!db) return;
  let done = false;
  const timer = setTimeout(() => { if (!done) setSync('공유 저장소 응답 없음 · 이 기기에 저장 중'); }, 10000);
  try {
    const snap = await db.collection('games').get();
    done = true; clearTimeout(timer);
    snap.docs.forEach(d => { if (d.id === RID) { rosterRemote(d.data()); return; } const g = d.data(); if (g && g.id && (!games[g.id] || (games[g.id].updated || 0) < (g.updated || 0))) { games[g.id] = JSON.parse(JSON.stringify(g)); lsPut(games[g.id]); } });
    Object.values(games).forEach(g => { if (!g.demo && !snap.docs.some(d => d.id === g.id)) { pending.add(g.id); } });
    if (!snap.docs.some(d => d.id === RID) && roster.players.length) saveRoster();
    rosterAuto();
    flush();
    setSync('팀 공유 저장됨');
  } catch (e) { done = true; clearTimeout(timer); setSync('공유 저장소 오류 · 이 기기에 저장 중'); }
  if (G && games[G.id] && games[G.id] !== G) G = games[G.id];
  renderAll();
}

/* ---------- 기록 잠금: 한 경기는 한 기기가 기록, 다른 기기는 실시간 보기 ---------- */
const DEV = (() => { try { let d = localStorage.getItem('bsk-dev'); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10); localStorage.setItem('bsk-dev', d); } return d; } catch (e) { return 'd' + Math.random().toString(36).slice(2, 10); } })();
const whoAmI = () => (typeof fbUser !== 'undefined' && fbUser && fbUser.email) || '다른 기기';
const lockedByOther = g => !!(g && !g.demo && g.lock && g.lock.dev !== DEV);
const agoText = at => { const m = Math.max(0, Math.round((Date.now() - (at || 0)) / 60000)); return m < 1 ? '방금' : m < 60 ? m + '분 전' : Math.round(m / 60) + '시간 전'; };
function claim(g) { if (g && !g.demo && (!g.lock || g.lock.dev !== DEV)) g.lock = { dev: DEV, who: whoAmI(), at: Date.now() }; }
function guard(g, fn) {
  if (!g) return;
  if (!lockedByOther(g)) { claim(g); fn(); return; }
  openSheet('기록 넘겨받기', (g.lock.who || '다른 기기') + '에서 이 경기를 기록하고 있습니다 · 마지막 기록 ' + agoText(g.lock.at),
    '<p>같은 경기를 두 기기에서 함께 기록하면 서로 덮어써질 수 있습니다. 그 기기가 꺼졌거나 기록 담당을 바꿀 때만 넘겨받으세요. 다른 경기는 동시에 기록해도 괜찮습니다.</p><div class="foot"><button class="btn" data-close>그냥 보기</button><button class="btn pri" id="tkOk">넘겨받아 기록하기</button></div>');
  $('tkOk').onclick = () => { closeSheet(); g.lock = { dev: DEV, who: whoAmI(), at: Date.now() }; save(g); renderAll(); toast('이 기기에서 기록합니다'); fn(); };
}

/* ---------- 팀 서버 (GitHub 웹앱: Firebase) ---------- */
let fbMode = false, fbUser = null, fbRole = '', fbUnsub = null, fbFs = null;
const roleText = () => fbUser ? fbUser.email : '로그인 전';
function fbOk() { setSync('팀 서버 저장됨'); }
function fbFlush() {
  if (!db || !pending.size) return;
  const ids = [...pending]; pending.clear();
  setSync('팀 서버로 올리는 중');
  ids.forEach(id => { const g = games[id]; if (!g) return;
    db.doc('games/' + id).set(JSON.parse(JSON.stringify(g))).then(fbOk).catch(e => setSync(e && e.code === 'permission-denied' ? '기록 권한 없음 · 이 기기에만 저장' : '서버 저장 실패 · 이 기기에 저장됨'));
  });
  if (!navigator.onLine) setSync('오프라인 · 연결되면 자동 업로드');
}
function initFirebase() {
  try {
    firebase.initializeApp(window.FIREBASE_CONFIG);
    fbFs = firebase.firestore();
    fbFs.enablePersistence({ synchronizeTabs: true }).catch(() => { });
    fbMode = true; setSync('팀 서버 연결 중');
    firebase.auth().onAuthStateChanged(async u => {
      fbUser = u; fbRole = '';
      if (fbUnsub) { fbUnsub(); fbUnsub = null; }
      if (!u) { db = null; setSync('로그인 · 지금은 이 기기에만 저장'); renderAll(); return; }
      db = fbFs;
      fbRole = 'editor'; // 로그인한 사람은 누구나 기록 가능
      fbOk();
      let first = true;
      fbUnsub = fbFs.collection('games').onSnapshot(snap => {
        let ch = false;
        snap.docChanges().forEach(c => {
          const d = c.doc; if (d.metadata.hasPendingWrites) return;
          if (d.id === RID) { if (c.type !== 'removed') { rosterRemote(d.data()); ch = true; } return; }
          if (c.type === 'removed') { if (games[d.id] && !first) { delete games[d.id]; lsDel(d.id); if (G && G.id === d.id) G = null; ch = true; } return; }
          const g = d.data(); if (g && g.id && (!games[g.id] || (games[g.id].updated || 0) < (g.updated || 0))) { const was = games[g.id] && games[g.id].lock && games[g.id].lock.dev === DEV; games[g.id] = JSON.parse(JSON.stringify(g)); lsPut(games[g.id]); if (G && G.id === g.id) { G = games[g.id]; if (was && lockedByOther(G)) toast((G.lock.who || '다른 기기') + '가 이 경기 기록을 넘겨받았습니다'); } ch = true; }
        });
        if (first) { first = false; if (fbRole === 'editor') { const have = new Set(snap.docs.map(d => d.id)); if (!have.has(RID) && roster.players.length) saveRoster(); rosterAuto(); Object.values(games).forEach(g => { if (!g.demo && !have.has(g.id)) pending.add(g.id); }); fbFlush(); } }
        if (ch) renderAll();
      }, () => setSync('팀 기록을 읽을 권한이 없습니다'));
      renderAll();
    });
  } catch (e) { fbMode = false; setSync('이 기기에 저장'); }
}
function openAccount() {
  if (!fbMode) {
    openSheet('저장 위치', db ? 'Claude 팀 공유 저장소에 저장 중입니다.' : '이 기기(브라우저)에만 저장 중입니다.', '<div class="foot"><span></span><button class="btn" data-close>닫기</button></div>'); return;
  }
  if (fbUser) {
    openSheet('팀 서버 계정', fbUser.email,
      '<p>경기를 기록하면 팀 서버에 저장되고, 팀원 기기에도 바로 보입니다.</p>' +
      '<div class="foot"><button class="btn" data-close>닫기</button><button class="btn" id="acOut">로그아웃</button></div>');
    $('acOut').onclick = () => { firebase.auth().signOut(); closeSheet(); toast('로그아웃했습니다'); };
    return;
  }
  openSheet('팀 서버 로그인', '로그인하면 기록이 팀 서버에 저장되고, 팀원이 기록한 경기와 누적 기록을 함께 봅니다.',
    '<button class="btn pri" id="acG" style="width:100%">Google 계정으로 로그인</button>' +
    '<div class="sec"><b>또는 이메일</b><input id="acE" type="email" autocomplete="username" placeholder="이메일" style="margin-bottom:6px"><input id="acP" type="password" autocomplete="current-password" placeholder="비밀번호(6자 이상)"></div>' +
    '<div class="foot"><button class="btn" id="acUp">처음이면 가입</button><button class="btn pri" id="acIn">이메일로 로그인</button></div>');
  const err = e => { const m = { 'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다', 'auth/wrong-password': '비밀번호가 맞지 않습니다', 'auth/user-not-found': '가입되지 않은 이메일입니다', 'auth/email-already-in-use': '이미 가입된 이메일입니다(Google로 가입했다면 Google 로그인)', 'auth/weak-password': '비밀번호는 6자 이상', 'auth/unauthorized-domain': '이 주소(' + location.hostname + ')가 Firebase 승인된 도메인에 없습니다', 'auth/operation-not-allowed': 'Firebase에서 이 로그인 방법이 꺼져 있습니다' }; toast(m[e && e.code] || '로그인하지 못했습니다'); };
  $('acG').onclick = async () => { const p = new firebase.auth.GoogleAuthProvider(); try { await firebase.auth().signInWithPopup(p); closeSheet(); } catch (e) { if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) firebase.auth().signInWithRedirect(p); else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') err(e); } };
  $('acIn').onclick = async () => { try { await firebase.auth().signInWithEmailAndPassword($('acE').value.trim(), $('acP').value); closeSheet(); } catch (e) { err(e); } };
  $('acUp').onclick = async () => { try { await firebase.auth().createUserWithEmailAndPassword($('acE').value.trim(), $('acP').value); closeSheet(); toast('가입하고 로그인했습니다'); } catch (e) { err(e); } };
}

/* ---------- 공용 ---------- */
let toastTimer = null;
function toast(t, undo) {
  $('toastT').textContent = t; $('toastU').hidden = !undo; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(what + ' 복사됨'); }
  catch (e) { openSheet('복사', '아래 내용을 길게 눌러 전체 선택 후 복사하세요.', '<textarea id="cpT" style="min-height:240px">' + esc(text) + '</textarea><div class="foot"><span></span><button class="btn pri" data-close>닫기</button></div>'); $('cpT').select(); }
}
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const bat = () => S.half, fld = () => 1 - S.half;
const P = (t, s) => BS.cur(S, t, s);
const runnerName = b => { const r = S.bases[b]; return r ? BS.pLabel(P(r.t, r.s)) : ''; };

/* ---------- 화면 전환 ---------- */
const PHQ = matchMedia('(max-width:767px)'), isPhone = () => PHQ.matches;
PHQ.addEventListener('change', () => { renderAll(); });
let sheetOpen = false, padTab = 'hit';
const openItem = (id, t, d) => '<button class="btn" data-go="' + id + '">' + t + (d ? '<span>' + esc(d) + '</span>' : '') + '</button>';
function bindItems() {
  $('shB').querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const id = b.dataset.go; closeSheet(); if (id === 'account') openAccount(); else if (id.startsWith('v:')) { show(id.slice(2)); window.scrollTo(0, 0); } else $(id).click(); });
}
/* 더보기: 자주 쓰지 않는 기능을 한곳에 */
function openMore() {
  const live = G && S && !S.over;
  let h = '';
  if (G) h += '<div class="sec"><b>이 경기</b><div class="mlist">' +
    (live ? openItem('bLu', '라인업', '이름·번호·수비 위치') + openItem('bBatter', '타자 바꾸기', '타순이 어긋났을 때') : '') + openItem('bMemo', '메모') +
    (isPhone() ? openItem('v:box', '박스스코어', '이미지·엑셀 저장') : '') + openItem('v:log', '플레이 로그', '지난 기록 고치기') +
    (live && !ed ? openItem('bEnd', '경기 종료') : '') + '</div></div>';
  h += '<div class="sec"><b>팀 · 도움말</b><div class="mlist">' + (isPhone() ? openItem('v:roster', '선수단') : '') + openItem('v:gloss', '기록 용어집') + openItem('account', '저장 · 계정', $('sync').textContent) + '</div></div>';
  openSheet('더보기', G ? $('gameTitle').textContent : '', h + '<div class="foot"><button class="btn" data-close>닫기</button></div>');
  bindItems();
}
function openSwap() {
  openSheet('교체', '무엇을 바꿀까요?', '<div class="mlist">' + openItem('bPc', '투수 교체') + openItem('bSub', '선수 교체', '대타·대주자·수비') + openItem('bLu', '라인업', '수비 위치 이동·이름 고치기') + openItem('bBatter', '타자 바꾸기', '타순이 어긋났을 때') + '</div><div class="foot"><button class="btn" data-close>닫기</button></div>');
  bindItems();
}
function setSheetOpen(v) { sheetOpen = v; document.body.classList.toggle('sheetopen', v); renderRec(); const g = document.querySelector('.recgrid'), nx = $('liveSheet').querySelector('.nx'); g.scrollTop = 0; window.scrollTo(0, 0); if (v && nx) nx.scrollIntoView({ block: 'center' }); }
function show(v) {
  if (ed && v !== 'rec' && v !== 'log') endEdit(true);
  view = v; sheetOpen = false; document.body.dataset.view = v;
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + v));
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.more ? ['log', 'gloss'].concat(isPhone() ? ['box', 'roster'] : []).includes(v) : b.dataset.v === (v === 'player' ? 'stats' : v)));
  renderAll(); hotSnap();
}
$('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.more) openMore(); else show(b.dataset.v); });

const US = () => G.us || 0, THEM = () => 1 - (G.us || 0);
let tab = null, lastHalfKey = '', noteTimer = null;
function halfKey() { return S.over ? 'over' : S.inning + '-' + S.half; }
function autoTab() { return S.half === US() ? 'off' : 'def'; }

function renderAll() {
  document.body.dataset.view = view;
  document.body.classList.toggle('sheetopen', sheetOpen);
  if (G) {
    try { localStorage.setItem('bsk-last', G.id); } catch (e) { }
    if (ed && ed.gid !== G.id) ed = null;
    S = BS.replay(ed ? Object.assign({}, G, { events: G.events.slice(0, ed.cur) }) : G);
    const k = halfKey();
    if (lastHalfKey && k !== lastHalfKey && G.events.length) { tab = null; announce(); }
    lastHalfKey = k;
  }
  const m = G && G.meta;
  $('gameTitle').textContent = G ? (m.date + (m.time ? ' ' + m.time : '') + ' · ' + (US() ? '말공' : '초공') + ' · vs ' + G.teams[THEM()].name + (m.comp ? ' · ' + m.comp.name + (m.comp.stage ? ' ' + m.comp.stage : '') : '') + (m.league ? ' · ' + m.league : '') + (G.demo ? ' (예시)' : '')) : '경기를 고르거나 새로 만드세요';
  document.body.classList.toggle('fit', view === 'rec' && !!G);
  if (view === 'rec') renderRec();
  if (view === 'box') renderBox();
  if (view === 'log') renderLog();
  if (view === 'gloss') renderGloss();
  if (view === 'games') renderGames();
  if (view === 'stats') renderStats();
  if (view === 'player') renderPlayer();
  if (view === 'roster') renderRoster();
}
function announce() {
  if (S.over) return;
  const prev = S.half === 0 ? BS.halfLabel(S.inning - 1, 1) : BS.halfLabel(S.inning, 0);
  const to = S.half === US() ? '공격 시트' : '수비 시트';
  $('switchNote').textContent = prev + ' 종료 (3아웃) · ' + BS.halfLabel(S.inning, S.half) + ' ' + to + '로 넘어왔습니다.';
  clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('switchNote').textContent = ''; }, 6000);
}

/* ---------- 기록 화면 ---------- */
function mini() {
  return [[1, 72, 40], [2, 46, 14], [3, 20, 40]].map(([b, x, y]) => '<rect x="' + (x - 11) + '" y="' + (y - 11) + '" width="22" height="22" transform="rotate(45 ' + x + ' ' + y + ')" fill="' + (S.bases[b] ? '#fff' : 'none') + '" stroke="#fff" stroke-width="2.5"/>').join('');
}
/* 상대 타자는 이름 대신 타순으로 */
const shortName = (t, s) => { const n = P(t, s).name; return !n || (t === THEM() && /^\d+번$/.test(n)) ? (s + 1) + '번' : n; };
const baseName = b => { const r = S.bases[b]; return r ? shortName(r.t, r.s) : ''; };
function curSlot() { return overrideSlot != null ? overrideSlot : S.next[bat()]; }
function slotName(t, s) { const p = P(t, s); return t === THEM() && /^\d+번$/.test(p.name) ? p.name + ' 타자' : BS.pLabel(p); }
function runnerList() { return [1, 2, 3].filter(b => S.bases[b]).map(b => b + '루 ' + runnerName(b)).join(' · '); }

const KEYL = { '1B': '안타', '2B': '2루타', '3B': '3루타', HR: '홈런', BB: '볼넷', HBP: '사구', IBB: '고의4구', E: '실책', FC: '야수선택', CI: '타격방해', GO: '땅볼', FO: '뜬공', LO: '직선타', FF: '파울뜬공', DP: '병살', SH: '희생번트', SF: '희생뜬공', IFF: '인필드', TP: '삼중살', K: '헛스윙', KL: '루킹', KO: '낫아웃', KWP: '폭투출루', KPB: '포일출루', KE: '실책출루', rSB: '도루', rCS: '도루실패', rWP: '폭투', rPB: '포일', rBK: '보크', rPO: '견제사', rBR: '주루사', rRE: '실책진루', rOA: '기타' };
const PADS = [['hit', '안타·출루', ['1B', '2B', '3B', 'HR', 'BB', 'HBP', 'IBB', 'E', 'FC', 'CI']], ['out', '아웃', ['GO', 'FO', 'LO', 'FF', 'DP', 'SH', 'SF', 'IFF', 'TP']], ['so', '삼진', ['K', 'KL', 'KO', 'KWP', 'KPB', 'KE']], ['run', '주자', BS.RUNS.map(d => d.c)]];
const PNAME = { B: '볼', S: '스트라이크', M: '헛스윙', F: '파울' };
let padTurn = '';
function showPad() {
  $('ptabs').innerHTML = PADS.map(([k, l]) => '<button role="tab" data-pt="' + k + '" aria-selected="' + (padTab === k) + '">' + l + '</button>').join('');
  $('pads').querySelectorAll('[data-g]').forEach(g => g.classList.toggle('on', g.dataset.g === padTab));
}
const cellTx = c => isKBO() ? kboText(c) : c.text;
/* 폰: 지금 공격하는 팀의 이닝별 결과. 최근 이닝부터 */
function innStrip(t) {
  const by = {}; S.cells.filter(c => c.t === t).forEach(c => (by[c.inn] = by[c.inn] || []).push(c));
  const live = !S.over && S.half === t; if (live && !by[S.inning]) by[S.inning] = [];
  return Object.keys(by).map(Number).sort((x, y) => y - x).map(n => '<h3>' + n + '회</h3><div class="isr">' + by[n].map(c => { const x = cellTx(c); return '<button data-cell="' + c.id + '"' + (x.length > 6 ? ' class="w"' : '') + '><small>' + (c.s + 1) + '번' + (c.scored ? ' <span class="ck" title="득점">✓</span>' : '') + '</small><b>' + esc(x) + '</b></button>'; }).join('') +
    (live && n === S.inning ? '<div class="cur"><small>' + (curSlot() + 1) + '번</small><b>지금</b></div>' : '') + '</div>').join('');
}

function renderRec() {
  const has = !!G;
  $('recEmpty').hidden = has; $('recMain').hidden = !has;
  if (!has) return;
  const off = S.half === US(), tr = BS.tracked(G, S.half) && !S.over;
  $('strip').classList.toggle('def', !off && !S.over);
  $('mode').textContent = S.over ? '종료' : off ? '우리 공격' : '우리 수비';
  $('innLabel').textContent = S.over ? '경기 종료' : BS.halfLabel(S.inning, S.half) + ' ' + S.outs + '아웃';
  $('runs').textContent = S.over ? '' : [1, 2, 3].some(b => S.bases[b]) ? '주자 ' + [1, 2, 3].filter(b => S.bases[b]).map(b => b + '루 ' + baseName(b)).join(', ') : '주자 없음';
  $('mini').innerHTML = mini(); $('mini').style.visibility = S.over ? 'hidden' : '';
  $('score').innerHTML = '<span>' + esc(G.teams[0].name) + '</span><b>' + BS.total(S.runs[0]) + ' : ' + BS.total(S.runs[1]) + '</b><span>' + esc(G.teams[1].name) + '</span>';

  const tb = tab || (S.over ? 'off' : autoTab());
  $('sheetTab').innerHTML = (isKBO() ? [['off', '우리 공격'], ['def', '상대 공격']] : [['off', '우리 공격'], ['def', '우리 투수']]).map(([k, l]) => '<button data-tab="' + k + '" aria-pressed="' + (tb === k) + '">' + esc(l) + '</button>').join('');
  $('liveTag').textContent = S.over ? '경기 종료 · 열람 중' : tb === autoTab() ? '' : '지금은 ' + (off ? '우리 공격' : '우리 수비') + ' 중 · 여기는 보기만 합니다';
  $('noteBox').innerHTML = noteTg();
  $('liveSheet').classList.toggle('kbomode', isKBO());
  if (tb === 'off') { $('liveSheet').innerHTML = isKBO() ? kboSheet(US()) : offLive(US()); $('sheetExtra').innerHTML = ''; }
  else { $('liveSheet').innerHTML = isKBO() ? kboSheet(THEM()) : defLive(THEM()); $('sheetExtra').innerHTML = defExtra(THEM()); bindDefExtra(); }
  pitchLabels();
  const nx = $('liveSheet').querySelector('.nx');
  if (nx) {
    const box = $('liveSheet'), st = box.querySelector('td.nm'), sw = st ? st.offsetWidth : 0, hd = 34;
    const br = box.getBoundingClientRect(), nr = nx.getBoundingClientRect(), L = nr.left - br.left + box.scrollLeft, R = L + nr.width, T = nr.top - br.top + box.scrollTop, B = T + nr.height;
    if (R > box.scrollLeft + box.clientWidth) box.scrollLeft = R - box.clientWidth + 12; else if (L - sw < box.scrollLeft) box.scrollLeft = Math.max(0, L - sw);
    if (B > box.scrollTop + box.clientHeight) box.scrollTop = B - box.clientHeight + 8; else if (T - hd < box.scrollTop) box.scrollTop = Math.max(0, T - hd);
  }

  const t = bat(), s = curSlot();
  if (S.over) $('now').innerHTML = '<div class="n1"><b>경기가 종료되었습니다</b></div><div class="n2">되돌리기로 다시 열 수 있습니다.</div>';
  else {
    const pa = (S.paN[t + ':' + s] || 0) + 1, pp = BS.curP(S, fld()), sq = String(S.pseq || '');
    $('now').innerHTML = '<div class="n1"><b>' + esc(off ? (s + 1) + '번 ' + slotName(t, s) : (s + 1) + '번 타자') + '</b><span>' + (off ? pa + '번째 타석' : esc(pp.name) + ' ' + pp.NP + '구') + '</span></div>' +
      (overrideSlot != null ? '<div class="n2" style="color:var(--warn)">타순 직접 지정</div>' : '') +
      (tr ? '<div class="n2' + (sq.length > 6 ? ' many' : '') + '"><b>' + S.count.b + '볼 ' + S.count.s + '스트</b>' + sq.split('').map(ch => '<span class="pc ' + ch + '">' + esc(isKBO() ? SEQK[ch] || ch : teamSeq(ch)) + '</span>').join('') + '<span>' + (sq ? '다음 ' + (sq.length + 1) + '구째' : '첫 공') + '</span></div>' : '');
  }
  const vd = S.over && videoOf(G); $('vidBox').innerHTML = vd ? vidLink(vd, '', '▶ 영상') : '';
  $('innStrip').innerHTML = innStrip(t);
  $('pitchRow').hidden = !tr;
  const runs = [1, 2, 3].some(b => S.bases[b]);
  const key = (attr, c, sym, lab, full, dis) => '<button data-' + attr + '="' + c + '" title="' + esc(full) + '"' + (dis ? ' disabled' : '') + '><b' + (sym.length > 5 ? ' class="lg"' : '') + '>' + esc(sym) + '</b><span>' + esc(lab) + '</span></button>';
  $('pads').innerHTML = PADS.map(([k, title, codes]) => '<div class="grp" data-g="' + k + '"><h3>' + title + (k === 'run' && !runs ? ' · 주자 없음' : '') + '</h3><div class="pad ' + k + '">' + codes.map(c => k === 'run'
    ? key('r', c, isKBO() ? KBO_RUN[c][0] : c === 'BR' ? 'BR' : BS.RBY[c].sym, KEYL['r' + c], BS.RBY[c].ko, !runs || S.over)
    : key('c', c, isKBO() ? (['DP', 'TP'].includes(c) ? c : KBO_SYM[c][0].replace(/ \(.*\)$/, '')) : c === 'KO' ? 'K 2→3' : BS.BY[c].sym, KEYL[c], BS.BY[c].ko, S.over)).join('') + '</div></div>').join('');
  const turn = G.id + ':' + S.inning + S.half + ':' + S.cells.length;
  if (turn !== padTurn) { padTurn = turn; padTab = 'hit'; }
  $('ptabs').hidden = S.over; showPad();
  const last = ed ? G.events[ed.cur - 1] : G.events[G.events.length - 1];
  $('bUndo').disabled = !last; $('bUndo').textContent = last ? (ed ? '앞 기록 지우기: ' : '되돌리기: ') + (last.t === 'p' ? PNAME[last.k] : evName(last)) : '되돌리기';
  $('bRedo').hidden = !redo.length || !!ed;
  ['bBatter', 'bSub', 'bPc', 'bEnd', 'bSwap'].forEach(id => $(id).hidden = S.over);
  if (ed) $('bEnd').hidden = true;
  renderEditBar(); pcOffBanner();
  if (S.over) $('switchNote').textContent = '';
  $('endBannerX') && ($('endBannerX').innerHTML = '');
  const lk = lockedByOther(G) && !S.over;
  $('lockNote').hidden = !lk;
  if (lk) $('lockNote').textContent = (G.lock.who || '다른 기기') + '에서 기록 중 · 실시간으로 보는 중 (마지막 기록 ' + agoText(G.lock.at) + '). 버튼을 누르면 넘겨받을지 묻습니다.';
  if (S.over) {
    $('pads').innerHTML = '<div class="grp on"><p class="small">기록지에서 우리 공격과 우리 투수 기록을 볼 수 있습니다. 기록 칸(또는 로그의 편집)을 누르면 그 타석을 고치거나 앞뒤에 빠진 기록을 끼워 넣을 수 있습니다.</p><div class="exp"><button class="btn pri" id="ovX">이미지 · 엑셀로 저장</button><button class="btn" id="ovBox">박스스코어 보기</button></div></div>';
    $('ovX').onclick = () => openExport(false); $('ovBox').onclick = () => show('box');
  }
}
$('sheetTab').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = !S.over && b.dataset.tab === autoTab() ? null : b.dataset.tab; renderRec(); });

/* 공격 시트: 타순 × 타석 번호 (결과 칸 + 주루·타점 칸) */
const KIND = { PH: '대타', PR: '대주자', DEF: '교체' };
function advItems(list) {
  const out = [];
  const sb = list.filter(x => x.code === 'SB').length;
  if (sb) out.push('SB' + (sb > 1 ? ' ' + sb : ''));
  list.filter(x => x.code && x.code !== 'SB' && (x.to === 'X' || ['WP', 'PB', 'BK', 'RE', 'OA'].includes(x.code))).forEach(x => out.push(x.by + (x.to === 'X' ? (x.code === 'BR' ? (x.ob ? ' ' + BS.BASE[x.ob] : '') : ' 아웃') : '')));
  list.filter(x => !x.code && x.to === 'X').forEach(x => out.push(x.ot ? (x.ob ? BS.BASE[x.ob] + ' ' : '') + ({ F: '포스아웃', T: '태그아웃', A: '귀루 아웃' }[x.ot] || '주루사') : '주루사'));
  return out.map(esc);
}
/* 주루·타점 칸. 대주자가 들어오면 그 뒤의 주루·득점은 대주자 이름 아래에 적습니다 */
function sideText(c, plain) {
  const ck = c.scored ? ' <span class="ck">✓</span>' : '', rbi = c.rbi ? ['RBI ' + c.rbi] : [];
  let h;
  if (c.pr) {
    const pre = advItems(c.adv.slice(0, c.pr.at)), post = advItems(c.adv.slice(c.pr.at));
    h = rbi.concat(pre).join('<br>') + (rbi.length + pre.length ? '<br>' : '') + '<span class="prl">' + esc((KIND[c.pr.kind] || '교체') + ' ' + c.pr.name) + '</span>' + (post.length ? '<br>' + post.join('<br>') : '') + ck;
  } else h = rbi.concat(advItems(c.adv)).join('<br>') + ck;
  return h + (c.end && !plain ? '<span class="en">╝</span>' : '');
}
function bench(t) {
  const used = new Set(); S.slots[t].forEach(a => a.forEach(p => used.add(p.name))); S.pit[t].forEach(p => used.add(p.name));
  return (G.teams[t].subs || []).filter(p => !used.has(p.name));
}
function statLine(r) {
  const sum = k => r.reduce((x, b) => x + b[k], 0);
  const parts = [sum('AB') + '타수 ' + sum('H') + '안타'];
  if (sum('RBI')) parts.push(sum('RBI') + '타점'); if (sum('R')) parts.push(sum('R') + '득점');
  if (sum('BB') + sum('HBP')) parts.push('4사구 ' + (sum('BB') + sum('HBP'))); if (sum('SO')) parts.push(sum('SO') + '삼진'); if (sum('SB')) parts.push(sum('SB') + '도루');
  return parts.join(', ');
}
/* 총계: 한 타순에 여러 선수가 나왔으면 선수별로 나눠 적습니다 */
function slotTotalsList(t, s) {
  const r = S.batKeys.map(k => S.bat[k]).filter(b => b.t === t && b.s === s);
  if (!r.length) return [];
  if (r.length === 1 && S.slots[t][s].length === 1) return [statLine(r)];
  return r.map(b => b.name + ': ' + statLine([b]));
}
function slotTotals(t, s) { return slotTotalsList(t, s).join(' / '); }
function offSheet(t) {
  const n = S.slots[t].length, live = !S.over && S.half === t && !exporting;
  let K = 1; for (let s = 0; s < n; s++) K = Math.max(K, (S.paN[t + ':' + s] || 0) + (live ? 1 : 0));
  const cellAt = (s, k) => S.cells.find(c => c.t === t && c.s === s && c.pa === k);
  let h = lineSmall() + '<table class="ps"><thead><tr><th class="l">타순 · 선수</th>';
  for (let k = 1; k <= K; k++) h += '<th colspan="2">' + k + '</th>';
  h += '<th>총계</th><th>비고</th></tr></thead><tbody>';
  for (let s = 0; s < n; s++) {
    const a = S.slots[t][s];
    const cp = a[a.length - 1].pos || '', op = (G.teams[t].lineup[s] || {}).pos || '';
    h += '<tr><td class="nm"><small>' + (s + 1) + '번' + (op ? ' · ' + esc(op) : '') + (cp !== op ? ' → ' + esc(cp) : '') + '</small>' + esc(a[0].name) + a.slice(1).map(p => '<small class="subn">' + esc(KIND[p.kind] || '교체') + ' ' + esc(p.name) + (p.inn ? ' · ' + p.inn + '회' + (p.half ? '말' : '초') : '') + '</small>').join('') + '</td>';
    const nxk = live && curSlot() === s ? (S.paN[t + ':' + s] || 0) + 1 : 0;
    for (let k = 1; k <= K; k++) {
      const c = cellAt(s, k);
      if (!c) { h += '<td class="r' + (k === nxk ? ' nx' : '') + '"></td><td class="sd"></td>'; continue; }
      const first = c.pi > 0 && !S.cells.some(x => x.t === t && x.s === s && x.pi === c.pi && x.pa < c.pa), pl = a[c.pi] || {}, sc = c.pi > 0 ? ' subc' : '';
      h += '<td class="r' + sc + (first ? ' sub1' : '') + '" data-cell="' + c.id + '">' + (first ? '<span class="sl">' + esc((KIND[pl.kind] || '교체') + ' ' + pl.name) + '</span>' : '') + esc(c.text) + (c.seq && BS.tracked(G, t) ? '<div class="small" style="font-weight:400">' + esc(teamSeq(c.seq)) + '</div>' : '') + '</td><td class="sd' + sc + '">' + sideText(c) + '</td>';
    }
    const memos = S.cells.filter(c => c.t === t && c.s === s && c.memo).map(c => c.memo);
    h += '<td class="tot">' + slotTotalsList(t, s).map(esc).join('<br>') + '</td><td class="memo">' + esc(memos.join(' / ')) + '</td></tr>';
  }
  bench(t).forEach(p => { h += '<tr><td class="nm"><small>SUB' + (p.pos ? ' · ' + esc(p.pos) : '') + '</small>' + esc(BS.pLabel(p)) + '</td><td colspan="' + (2 * K + 2) + '" style="background:var(--soft)"></td></tr>'; });
  return h + '</tbody></table>';
}
/* 표시할 이닝 수: 경기 종료 후에는 실제로 타석이 있었던 이닝까지만 */
function playedInnings() {
  let n = Math.max(1, S.runs[0].length, S.runs[1].length);
  if (S.over) { const m = Math.max(1, ...S.cells.map(c => c.inn)); n = Math.min(n, Math.max(m, ...[0, 1].map(t => S.runs[t].reduce((x, v, i) => v ? i + 1 : x, 0)))); }
  return n;
}
function lineSmall() {
  const N = playedInnings();
  let h = '<table class="ps lsc"><thead><tr><th class="l">' + esc(G.meta.date) + '</th>';
  for (let i = 1; i <= N; i++) h += '<th>' + i + '</th>';
  h += '<th>R</th><th>H</th><th>E</th><th>B</th></tr></thead><tbody>';
  [0, 1].forEach(t => {
    h += '<tr><td class="nm">' + esc(G.teams[t].name) + '</td>';
    for (let i = 0; i < N; i++) { const v = S.runs[t][i]; h += '<td' + (!S.over && S.half === t && S.inning === i + 1 ? ' class="cur"' : '') + '>' + (v == null ? '' : v) + '</td>'; }
    h += '<td><b>' + BS.total(S.runs[t]) + '</b></td><td>' + S.hits[t] + '</td><td>' + S.errs[t] + '</td><td>' + S.bb4[t] + '</td></tr>';
  });
  return h + '</tbody></table>';
}

/* 수비 시트: 이닝(투수)별 줄 × 상대한 타자 순서. 위 칸 = 투구, 아래 작은 칸 = 타순 | 결과 */
function defSheet(t) {
  const segs = S.seg[t], f = 1 - t, live = !S.over && S.half === t && !exporting;
  let M = 1; segs.forEach((g, i) => { M = Math.max(M, g.cells.length + (live && i === segs.length - 1 ? 1 : 0)); });
  const N = playedInnings();
  let h = '<table class="ps" style="min-width:0"><thead><tr><th>실점</th>';
  for (let i = 1; i <= N; i++) h += '<th>' + i + '회 ' + (S.runs[t][i - 1] != null ? S.runs[t][i - 1] : '') + '</th>';
  h += '</tr></thead></table><table class="ps"><thead><tr><th class="l">이닝 · 투수</th>';
  for (let k = 1; k <= M; k++) h += '<th>' + k + '</th>';
  h += '<th>S</th><th>B</th><th>T</th><th>4사구</th><th>K</th><th>H</th><th>실점</th></tr></thead><tbody>';
  const shown = segs.filter((g, i) => g.cells.length || g.T || (live && i === segs.length - 1));
  shown.forEach(g => {
    const isLive = live && g === segs[segs.length - 1];
    h += '<tr><td class="nm">' + g.inn + '회<small>' + esc(S.pit[f][g.p].name) + '</small></td>';
    for (let k = 0; k < M; k++) {
      const id = g.cells[k];
      if (id != null) {
        const c = S.cells[id];
        h += '<td class="dc" data-cell="' + id + '"><div class="tp"><span>' + esc(teamSeq(c.seq)) + '</span>' + (c.scored ? '<span class="ck">✓</span>' : '') + '</div><div class="bt"><span>' + (c.s + 1) + '</span><span>' + esc(c.text) + '</span></div></td>';
      } else if (isLive && k === g.cells.length) {
        h += '<td class="dc nx"><div class="tp"><span>' + esc(teamSeq(S.pseq)) + '</span></div><div class="bt"><span>' + (curSlot() + 1) + '</span><span></span></div></td>';
      } else h += '<td class="dc"><div class="tp"></div><div class="bt"><span></span><span></span></div></td>';
    }
    h += '<td class="st">' + g.S + '</td><td class="st">' + g.B + '</td><td class="st"><b>' + g.T + '</b></td><td class="st">' + g.BB + '</td><td class="st">' + g.K + '</td><td class="st">' + g.H + '</td><td class="st">' + g.R + '</td></tr>';
  });
  return h + '</tbody></table>';
}
/* ---------- 화면용 기록지: 폭에 맞춰 줄바꿈(내보내기는 위의 종이 양식 그대로) ---------- */
const brk = x => esc(x).replace(/→/g, '→<wbr>');
function offLive(t) {
  const n = S.slots[t].length, live = !S.over && S.half === t;
  let K = 4; for (let s = 0; s < n; s++) K = Math.max(K, (S.paN[t + ':' + s] || 0) + (live ? 1 : 0));
  const nw = isPhone() ? 84 : 128, map = {}; S.cells.forEach(c => { if (c.t === t) map[c.s + ':' + c.pa] = c; });
  let h = lineSmall() + '<table class="lv"' + (isPhone() && K > 4 ? ' style="min-width:' + (nw + K * 68) + 'px"' : '') + '><colgroup><col style="width:' + nw + 'px"></colgroup><thead><tr><th>타순</th>' + Array.from({ length: K }, (_, k) => '<th>' + (k + 1) + '</th>').join('') + '</tr></thead><tbody>';
  for (let s = 0; s < n; s++) {
    const a = S.slots[t][s], cp = a[a.length - 1].pos || '', op = (G.teams[t].lineup[s] || {}).pos || '';
    h += '<tr><td class="nm"><small>' + (s + 1) + '번' + (op ? ' · ' + esc(op) : '') + (cp !== op ? ' → ' + esc(cp) : '') + '</small>' + esc(a[0].name) + a.slice(1).map(p => '<small class="subn">' + esc(KIND[p.kind] || '교체') + ' ' + esc(p.name) + (p.inn ? ' · ' + p.inn + '회' + (p.half ? '말' : '초') : '') + '</small>').join('') + slotTotalsList(t, s).map(x => '<small>' + esc(x) + '</small>').join('') + '</td>';
    const nxk = live && curSlot() === s ? (S.paN[t + ':' + s] || 0) + 1 : 0;
    for (let k = 1; k <= K; k++) {
      const c = map[s + ':' + k];
      if (!c) { h += '<td class="c' + (k === nxk ? ' nx"><b>지금</b>' : '">') + '</td>'; continue; }
      const first = c.pi > 0 && !S.cells.some(x => x.t === t && x.s === s && x.pi === c.pi && x.pa < c.pa), pl = a[c.pi] || {}, sd = sideText(c);
      h += '<td class="c" data-cell="' + c.id + '">' + (first ? '<span class="sl">' + esc((KIND[pl.kind] || '교체') + ' ' + pl.name) + '</span>' : '') + '<small>' + c.inn + '회' + (c.seq && BS.tracked(G, t) ? ' ' + esc(teamSeq(c.seq)) : '') + '</small><b>' + brk(c.text) + '</b>' + (sd ? '<small>' + sd + '</small>' : '') + (c.memo ? '<small class="mm">' + esc(c.memo) + '</small>' : '') + '</td>';
    }
    h += '</tr>';
  }
  const bn = bench(t);
  return h + (bn.length ? '<tr><td class="sum" colspan="' + (K + 1) + '">SUB ' + bn.map(p => esc(BS.pLabel(p)) + (p.pos ? '(' + esc(p.pos) + ')' : '')).join(', ') + '</td></tr>' : '') + '</tbody></table>';
}
function defLive(t) {
  const segs = S.seg[t], f = 1 - t, live = !S.over && S.half === t, N = isPhone() ? 4 : 6;
  let h = lineSmall() + '<table class="lv"><colgroup><col style="width:' + (isPhone() ? 62 : 88) + 'px"></colgroup><thead><tr><th>이닝</th>' + Array.from({ length: N }, (_, k) => '<th>' + (k + 1) + '</th>').join('') + '</tr></thead><tbody>';
  segs.filter((g, i) => g.cells.length || g.T || (live && i === segs.length - 1)).forEach(g => {
    const isLive = live && g === segs[segs.length - 1], tot = g.cells.length + (isLive ? 1 : 0), rows = Math.max(1, Math.ceil(tot / N));
    for (let r = 0; r < rows; r++) {
      h += '<tr><td class="nm">' + g.inn + '회<small>' + (r ? '이어서' : esc(S.pit[f][g.p].name)) + '</small></td>';
      for (let k = r * N; k < (r + 1) * N; k++) {
        const id = g.cells[k];
        if (id != null) { const c = S.cells[id]; h += '<td class="c" data-cell="' + id + '"><small>' + (c.s + 1) + '번 ' + esc(teamSeq(c.seq)) + (c.scored ? ' <span class="ck" title="득점">✓</span>' : '') + '</small><b>' + brk(c.text) + '</b>' + (c.memo ? '<small class="mm">' + esc(c.memo) + '</small>' : '') + '</td>'; }
        else if (isLive && k === g.cells.length) h += '<td class="c nx"><small>' + (curSlot() + 1) + '번 ' + esc(teamSeq(S.pseq)) + '</small><b>지금</b></td>';
        else h += '<td class="c"></td>';
      }
      h += '</tr>';
    }
    h += '<tr><td class="sum" colspan="' + (N + 1) + '">' + g.T + '구 (S ' + g.S + ', B ' + g.B + ') · 4사구 ' + g.BB + ' · K ' + g.K + ' · H ' + g.H + ' · 실점 ' + g.R + '</td></tr>';
  });
  return h + '</tbody></table>';
}
function defExtra(t) {
  const f = 1 - t, er = G.meta.er || {};
  const op = dxOpen != null ? dxOpen : false;
  let h = '<details id="dxd"' + (op ? ' open' : '') + '><summary>투수 요약 · 수비 코멘트<span class="psum">&nbsp; ' + S.pit[f].filter(p => p.NP || p.outs || p.BF).map(p => '<b>' + esc(p.name) + '</b> ' + ip(p.outs) + '이닝 ' + p.R + '실점' + (p.NP ? ' ' + p.NP + '구' : '')).join(', ') + '</span></summary><h3>투수 요약</h3><div class="scroll"><table class="ps"><thead><tr><th class="l">투수</th><th>이닝</th><th>실점</th><th>자책</th><th>평균자책(7)</th><th>S</th><th>B</th><th>T</th><th>4사구</th><th>K</th><th>H</th></tr></thead><tbody>';
  S.pit[f].forEach((p, i) => {
    h += '<tr><td class="nm">' + esc(BS.pLabel(p)) + '</td><td>' + ip(p.outs) + '</td><td>' + p.R + '</td><td><input inputmode="numeric" data-er="' + f + ':' + i + '" value="' + esc(er[f + ':' + i] != null ? er[f + ':' + i] : '') + '" placeholder="' + p.ER + '" aria-label="자책점(비우면 자동 ' + p.ER + ')"></td><td><b>' + era7(erOf(G, f, i, p), p.outs) + '</b></td><td>' + p.PS + '</td><td>' + p.PB + '</td><td><b>' + p.NP + '</b></td><td>' + (p.BB + p.HBP) + '</td><td>' + p.SO + '</td><td>' + p.H + '</td></tr>';
  });
  h += '</tbody></table></div><h3>수비 코멘트</h3><textarea class="dnote" id="defNote" placeholder="수비 위치, 중계 플레이, 배터리 메모 등">' + esc(G.meta.defNote || '') + '</textarea></details>';
  return h;
}
let noteSave = null, dxOpen = null;
function bindDefExtra() {
  $('sheetExtra').querySelectorAll('[data-er], #defNote').forEach(i => i.onfocus = () => { if (lockedByOther(G)) { i.blur(); guard(G, () => i.focus()); } else claim(G); });
  $('sheetExtra').querySelectorAll('[data-er]').forEach(i => i.onchange = () => { G.meta.er = G.meta.er || {}; const v = i.value.trim(); if (v === '') delete G.meta.er[i.dataset.er]; else G.meta.er[i.dataset.er] = v; save(G); });
  const d = $('dxd'); if (d) d.ontoggle = () => { dxOpen = d.open; };
  const n = $('defNote'); if (n) n.oninput = () => { G.meta.defNote = n.value; clearTimeout(noteSave); noteSave = setTimeout(() => save(G), 600); };
}

function evName(ev) {
  if (ev.t === 'pa') return BS.BY[ev.code].sym;
  if (ev.t === 'run') return BS.RBY[ev.code].sym;
  return { p: ev.k === 'M' ? '헛S' : ev.k, sub: '교체', pos: '수비 위치', pc: '투수 교체', memo: '메모', end: '종료' }[ev.t] || ev.t;
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.c && b.closest('#pads')) guard(G, () => startPA(b.dataset.c));
  else if (b.dataset.r && b.closest('#pads')) guard(G, () => startRun(b.dataset.r));
  else if (b.dataset.p && b.closest('#pitchRow')) guard(G, () => pitchTap(b.dataset.p));
  else if (b.hasAttribute('data-close')) closeSheet();
});
function pitchTap(k) {
  if (!G || S.over) return;
  if (k === 'B' && S.count.b >= 3) { startPA('BB'); return; }
  if ((k === 'S' || k === 'M') && S.count.s >= 2) { openK(); return; }
  commit({ t: 'p', k }, true);
}
function openK() {
  const nao = !(S.bases[1] && S.outs < 2);
  openSheet('세 번째 스트라이크', '삼진 종류를 고르세요.' + (nao ? ' 낫아웃 상황입니다.' : ' 1루 주자가 있고 2아웃 미만이라 낫아웃은 성립하지 않습니다.'),
    '<div class="pad so">' + ['K', 'KL'].concat(nao ? ['KO', 'KWP', 'KPB', 'KE'] : []).map(c => '<button data-k3="' + c + '"><b>' + esc(isKBO() ? KBO_SYM[c][0] : BS.BY[c].sym) + '</b><span>' + esc(BS.BY[c].ko) + '</span></button>').join('') + '</div><div class="foot"><button class="btn" data-close>취소</button><span></span></div>');
  $('shB').querySelectorAll('[data-k3]').forEach(b => b.onclick = () => { const c = b.dataset.k3; closeSheet(); startPA(c); });
}
$('bUndo').onclick = () => guard(G, undo);
$('toastU').onclick = () => guard(G, undo);
$('bRedo').onclick = () => guard(G, () => { const ev = redo.pop(); if (ev) { G.events.push(ev); save(G); renderAll(); toast('다시 적용: ' + evName(ev)); } });
function undo() {
  if (ed) { if (!ed.cur) return; const ev = G.events.splice(ed.cur - 1, 1)[0]; ed.cur--; if (ed.fix != null) ed.fix--; save(G); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); toast('지움: ' + evName(ev)); return; }
  if (!G || !G.events.length) return;
  const ev = G.events.pop(); redo.push(ev); save(G); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); toast('되돌림: ' + evName(ev));
}
function commit(ev, quiet) {
  if (ed) { commitEdit(ev, quiet); return; }
  G.events.push(ev); redo = [];
  if (ev.t === 'pa') overrideSlot = null;
  save(G); closeSheet(); renderAll();
  if (ev.t === 'end') { openExport(true); return; }
  if (!quiet) toast('기록: ' + evName(ev), true);
}

/* ---------- 결과 입력 시트 ---------- */
function startPA(code) {
  const d = BS.BY[code], def = BS.defaults(S, code);
  draft = { t: 'pa', code, fld: d.dflt || '', mv: def.mv, me: {}, mo: {}, ot: {}, ob: {}, bTo: def.bTo, rbiAuto: true, rbi: 0, noRun: false, memo: '' };
  if (overrideSlot != null) draft.slot = overrideSlot;
  if (ed && ed.fix != null && G.events[ed.fix].t === 'pa') draft.memo = G.events[ed.fix].memo || '';
  const ev = buildEv(), v = BS.validate(S, ev, G);
  const needF = d.fld === 'one' || d.fld === 'dir' || (d.fld === 'seq' && code !== 'KO' && code !== 'FC');
  const hasR = [1, 2, 3].some(b => S.bases[b]);
  if (G.meta.quick && !hasR && !needF && !v.E.length && !v.W.length && !(ed && ed.fix != null)) { commit(ev); return; }
  openDraft();
}
function startRun(code) {
  draft = { t: 'run', code, fld: '', mv: BS.runDefaults(S, code).mv, mo: {}, memo: ed && ed.fix != null && G.events[ed.fix].t === 'run' ? G.events[ed.fix].memo || '' : '' };
  openDraft();
}
/* 도루 뒤 이어진 상황(악송구로 더 진루 · 더 뛰다 아웃)을 두 번째 기록으로 만듦 */
function afterSB() {
  const ev = buildEv(), n = ed ? ed.cur : G.events.length;
  return BS.replay(Object.assign({}, G, { events: G.events.slice(0, n).concat([ev]) }));
}
function canAfter() { return draft.t === 'run' && draft.code === 'SB' && !(ed && ed.fix != null); }
function setAfter(k) {
  draft.after = k; draft.fld2 = k === 'RE' ? '2' : ''; draft.ob2 = {}; draft.mv2 = {};
  if (!k) return;
  const S2 = afterSB(), rs = [1, 2, 3].filter(b => S2.bases[b]);
  rs.forEach(b => { draft.mv2[b] = k === 'RE' ? b + 1 : b; });
  if (k === 'BR') { const st = [1, 2, 3].filter(b => S.bases[b] && draft.mv[b] !== b && draft.mv[b] !== 'X' && draft.mv[b] < 4).map(b => draft.mv[b]); const x = st.length ? Math.max(...st) : Math.max(...rs); draft.mv2[x] = 'X'; }
}
function buildAfter() {
  const ev = { t: 'run', code: draft.after, mv: Object.assign({}, draft.mv2) };
  if (draft.fld2) ev.fld = draft.fld2;
  const ob = {}; Object.keys(draft.ob2 || {}).forEach(k => { if (draft.mv2[k] === 'X') ob[k] = draft.ob2[k]; }); if (Object.keys(ob).length) ev.ob = ob;
  return ev;
}
function buildEv() {
  const ev = { t: draft.t, code: draft.code, mv: Object.assign({}, draft.mv) };
  if (draft.memo) ev.memo = draft.memo;
  if (draft.fld) ev.fld = draft.fld;
  const mo = {}; Object.keys(draft.mo || {}).forEach(k => { if (draft.mo[k]) mo[k] = 1; }); if (Object.keys(mo).length) ev.mo = mo;
  ['ot', 'ob'].forEach(key => { const o = {}; Object.keys(draft[key] || {}).forEach(k => { if (draft[key][k] != null) o[k] = draft[key][k]; }); if (Object.keys(o).length) ev[key] = o; });
  if (draft.t === 'pa') {
    ev.bTo = draft.bTo;
    const me = {}; Object.keys(draft.me).forEach(k => { if (draft.me[k]) me[k] = 1; }); if (Object.keys(me).length) ev.me = me;
    if (draft.slot != null) ev.slot = draft.slot;
    const v = BS.validate(S, Object.assign({}, ev, { rbi: 0 }), G);
    ev.noRun = v.autoNoRun || draft.noRun;
    if (!ev.noRun) delete ev.noRun;
    ev.rbi = draft.rbiAuto || BS.BY[ev.code].cat === 'so' ? (ev.noRun ? 0 : BS.autoRBI(S, ev)) : draft.rbi;
    draft.rbi = ev.rbi;
  }
  return ev;
}
function openDraft() {
  const isPA = draft.t === 'pa', d = isPA ? BS.BY[draft.code] : BS.RBY[draft.code];
  const s = isPA ? (draft.slot != null ? draft.slot : S.next[bat()]) : null;
  openSheet(d.sym + ' · ' + d.ko, isPA ? (bat() === THEM() && / 타자$/.test(slotName(bat(), s)) ? '' : (s + 1) + '번 ') + slotName(bat(), s) + ' · ' + BS.halfLabel(S.inning, S.half) + ' ' + S.outs + '아웃' + (S.pseq ? ' · 투구 ' + seqShow(S.pseq) : '') : BS.halfLabel(S.inning, S.half) + ' ' + S.outs + '아웃 · ' + d.desc,
    '<div class="dgrid' + (d.fld ? ' two' : '') + '"><div id="dF"></div><div><div id="dR"></div><div id="dB"></div><div class="sec"><b>메모 (선택)</b><textarea id="dMemo" placeholder="타구 질, 수비 위치, 판정 이슈 등"></textarea></div><div class="chk" id="dC"></div></div></div>' +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="dOk">저장</button></div>');
  $('sh').classList.toggle('wide', !!d.fld);
  $('dMemo').value = draft.memo || '';
  $('dMemo').oninput = e => { draft.memo = e.target.value; };
  $('dOk').onclick = () => { const ev = buildEv(), v = BS.validate(S, ev, G); if (v.E.length) return;
    if (draft.after) { const S2 = afterSB(), e2 = buildAfter(); if (BS.validate(S2, e2, G).E.length) return; commit(ev, true); commit(e2, true); toast('기록: ' + evName(ev) + ' + ' + evName(e2)); return; }
    commit(ev); };
  updDraft();
}
const FPOS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [n, BS.POS[n].replace('수', '')]);
/* 구장 그림에서 수비수를 눌러 타구 방향·송구 순서를 고름 */
const FXY = { 1: [.5, .62], 2: [.5, .9], 3: [.77, .53], 4: [.65, .36], 5: [.23, .53], 6: [.35, .36], 7: [.17, .2], 8: [.5, .1], 9: [.83, .2] };
const BXY = { 1: [.68, .6], 2: [.5, .42], 3: [.32, .6], 4: [.5, .8] };
function fieldPick(attr, seq, home, bases) {
  const W = 390, Hh = 330, X = x => x * W, Y = y => y * Hh, nums = String(seq || '').split('-').filter(n => FXY[n]);
  const pts = (home ? [BXY[4]] : []).concat(nums.map(n => FXY[n]));
  const nm = b => { const r = bases[b]; return r ? shortName(r.t, r.s) : ''; };
  return '<div class="fp" role="group" aria-label="구장"><svg viewBox="0 0 390 330" aria-hidden="true"><rect width="390" height="330" fill="#647c6c"/>' +
    '<path d="M195 277 L-47 66 Q195 -92 437 66 Z" fill="#7b9383"/><path d="M195 284 L86 185 Q195 40 304 185 Z" fill="#b5a08a"/><path d="M195 254 L252 198 L195 150 L138 198 Z" fill="#7b9383"/>' +
    '<path d="M195 264 L-39 69 M195 264 L429 69" stroke="#fff" stroke-width="2" fill="none"/>' +
    (pts.length > 1 ? '<polyline points="' + pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ') + '" fill="none" stroke="#f0dc9a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' : '') +
    [1, 2, 3, 4].map(b => { const x = X(BXY[b][0]), y = Y(BXY[b][1]); return '<rect x="' + (x - 9) + '" y="' + (y - 9) + '" width="18" height="18" transform="rotate(45 ' + x + ' ' + y + ')" fill="' + (bases[b] ? '#f0dc9a' : '#fff') + '" stroke="#1d1d1f" stroke-width="1.5"/>'; }).join('') + '</svg>' +
    [1, 2, 3].filter(b => bases[b]).map(b => '<i style="left:' + (BXY[b][0] * 100 + [0, 5, 0, -5][b]) + '%;top:' + (BXY[b][1] * 100 + 3) + '%">' + esc(nm(b)) + '</i>').join('') +
    FPOS.map(([n, k]) => '<button data-' + attr + '="' + n + '" aria-label="' + n + ' ' + k + '" aria-pressed="' + nums.includes(String(n)) + '" style="left:' + FXY[n][0] * 100 + '%;top:' + FXY[n][1] * 100 + '%"><b>' + n + '</b><span>' + k + '</span></button>').join('') + '</div>';
}
// 타자 쪽 '실책 없으면 아웃'이 필요 없는 결과(안타·4사구는 원래 출루, 실책 출루·낫아웃 포일·실책은 이미 아웃으로 셈)
const NO_MO = ['1B', '2B', '3B', 'HR', 'BB', 'IBB', 'HBP', 'CI', 'E', 'KE', 'KPB', 'KWP'];
function updDraft() {
  const isPA = draft.t === 'pa', d = isPA ? BS.BY[draft.code] : BS.RBY[draft.code];
  let f = '';
  if (d.fld) {
    const quickDir = d.fld === 'dir' && ![1, 2, 3].some(b => S.bases[b]);
    const ttl = { dir: quickDir ? '타구 방향: 수비수를 누르면 바로 저장' : '타구 방향 (선택)', one: '처리한 수비수를 누르세요', seq: '공을 처리한 순서대로 수비수를 누르세요' }[d.fld];
    const cur = draft.fld || '';
    const nt = isPA ? BS.notation(draft.code, cur) : BS.runNotation(draft.code, cur);
    f = '<div class="sec"><b>' + ttl + '</b>' + fieldPick('f', cur, isPA && !['KO', 'KE'].includes(draft.code), S.bases) +
      '<div class="fv">' + esc(nt) + (d.fld === 'seq' && cur ? ' <button class="btn" data-f="bk">지우기</button>' : '') + '</div></div>';
  }
  $('dF').innerHTML = f;
  const rows = [];
  [3, 2, 1].forEach(b => { if (S.bases[b]) rows.push(b); });
  if (isPA) rows.push(0);
  let r = '';
  const oiD = isPA || draft.code === 'BR' ? BS.outInfo(S, buildEv()) : {}, frc = {};
  if (S.bases[1]) { frc[1] = 1; if (S.bases[2]) { frc[2] = 1; if (S.bases[3]) frc[3] = 1; } }
  const FLYC = ['FO', 'LO', 'FF', 'IFF', 'SF'];
  const obLine = (b, o, at) => '<div class="ox"><span>아웃된 곳</span>' + [b, b + 1, b + 2, b + 3].filter(x => x <= 4).map(x => '<button data-' + at + '="' + b + ':' + x + '" aria-pressed="' + (o.ob === x) + '">' + (x === 4 ? '홈' : x + '루') + (x === b ? ' 귀루' : '') + '</button>').join('') + (o.tx ? '<b class="otx">' + esc(o.tx) + '</b>' : '') + '</div>';
  const outLine = b => {
    const o = oiD[b]; if (!o || o.ot === 'C' || o.ot === 'K') return '';
    const opts = b === 0 ? [['F', '1루 포스(송구·베이스 터치)'], ['T', '태그']] : [['F', '포스'], ['T', '태그']].concat(FLYC.includes(draft.code) || draft.code === 'DP' || draft.code === 'TP' ? [['A', '귀루 실패']] : []);
    let h = '<div class="ox"><span>' + (draft.ot[b] ? '아웃 종류' : '아웃 종류 <em>(자동)</em>') + '</span>' + opts.map(([v, l]) => '<button data-ot="' + b + ':' + v + '" aria-pressed="' + (o.ot === v) + '"' + (v === 'F' && b > 0 && !frc[b] ? ' disabled title="뒤 베이스가 비어 있어 포스 상태가 아닙니다"' : '') + '>' + l + '</button>').join('');
    if (b > 0 && o.ot !== 'F') h += '<span>위치</span>' + [b, b + 1, b + 2, 4].filter((x, i, a2) => x <= 4 && a2.indexOf(x) === i).map(x => '<button data-ob="' + b + ':' + x + '" aria-pressed="' + (o.ob === x) + '">' + (x === 4 ? '홈' : x + '루') + '</button>').join('');
    return h + (o.tx ? '<b class="otx">' + esc(o.tx) + '</b>' : '') + '</div>';
  };
  if (rows.length) {
    r = '<div class="sec"><b>' + (isPA ? '타자·주자 결과 (기본값을 제안했어요)' : '주자 결과') + '</b>';
    rows.forEach(b => {
      const to = b === 0 ? draft.bTo : (draft.mv[b] != null ? draft.mv[b] : b);
      const nm = b === 0 ? slotName(bat(), draft.slot != null ? draft.slot : S.next[bat()]) : runnerName(b);
      const opts = [['X', '아웃'], [1, '1루'], [2, '2루'], [3, '3루'], [4, '홈']];
      r += '<div class="rr"><div class="who"><b>' + (b === 0 ? '타자' : b + '루 주자') + '</b>' + esc(nm) + '</div><div class="chips">' +
        opts.map(([v, l]) => '<button data-b="' + b + '" data-to="' + v + '" class="' + (v === 'X' ? 'x' : '') + '" aria-pressed="' + (to === v) + '"' + (v !== 'X' && v < b ? ' disabled' : '') + '>' + l + '</button>').join('') +
        (isPA ? '<button class="e" data-me="' + b + '" aria-pressed="' + !!draft.me[b] + '" title="실책으로 진루">실책</button>' : '') +
        (to !== 'X' && (b > 0 || !NO_MO.includes(draft.code)) ? '<button class="e" data-mo="' + b + '" aria-pressed="' + !!(draft.mo || {})[b] + '" title="실책이 없었다면 이 주자(타자)는 아웃이었음: 자책점 계산에 아웃으로 반영">실책 없으면 아웃</button>' : '') + '</div>' + (isPA && to === 'X' ? outLine(b) : draft.code === 'BR' && to === 'X' && oiD[b] ? obLine(b, oiD[b], 'ob') : '') + '</div>';
    });
    if (!isPA && ['SB', 'CS'].includes(draft.code) && rows.length > 1) r += '<div class="chips" style="margin-top:8px"><button data-dbl="1">' + (draft.code === 'SB' ? '더블스틸: 모두 한 베이스씩' : '더블스틸: 나머지 주자도 한 베이스씩') + '</button></div>';
    r += '</div>';
  }
  let v2 = null;
  if (canAfter()) {
    const v1 = BS.validate(S, buildEv(), G), S2 = v1.E.length ? null : afterSB(), rs = S2 ? [3, 2, 1].filter(b => S2.bases[b]) : [];
    if (!rs.length || [1, 2, 3].some(b => draft.mv[b] === 'X')) draft.after = '';
    else {
      r += '<div class="sec"><b>도루 뒤 이어진 상황</b><div class="chips">' + [['', '없음'], ['RE', '악송구로 더 진루'], ['BR', '더 뛰다 아웃']].map(([k, l]) => '<button data-af="' + k + '" aria-pressed="' + ((draft.after || '') === k) + '">' + l + '</button>').join('') + '</div>';
      if (draft.after) {
        const e2 = buildAfter(), o2 = BS.outInfo(S2, e2); v2 = BS.validate(S2, e2, G);
        r += '<p class="small">' + (draft.after === 'RE' ? '도루와 실책을 함께 기록합니다. 악송구한 수비 번호를 고르세요.' : '도루는 인정하고 주루사로 기록합니다(도루 실패·실책 아님). 공을 처리한 순서대로 누르세요. 예: 2-8-5') + '</p>' + fieldPick('f2', draft.fld2, false, S2.bases) + '<div class="fv">' + esc(BS.runNotation(draft.after, draft.fld2)) + (draft.after === 'BR' && draft.fld2 ? ' <button class="btn" data-f2="bk">지우기</button>' : '') + '</div>';
        rs.forEach(b => {
          const to = draft.mv2[b], rn = S2.bases[b], nm = slotName(rn.t, rn.s);
          r += '<div class="rr"><div class="who"><b>' + b + '루 주자</b>' + esc(nm) + '</div><div class="chips">' + [['X', '아웃'], [1, '1루'], [2, '2루'], [3, '3루'], [4, '홈']].filter(([x]) => draft.after === 'BR' || x !== 'X').map(([x, l]) => '<button data-b2="' + b + '" data-t2="' + x + '" class="' + (x === 'X' ? 'x' : '') + '" aria-pressed="' + (to === x) + '"' + (x !== 'X' && x < b ? ' disabled' : '') + '>' + l + '</button>').join('') + '</div>' + (to === 'X' && o2[b] ? obLine(b, o2[b], 'o2') : '') + '</div>';
        });
      }
      r += '</div>';
    }
  }
  $('dR').innerHTML = r;
  const ev = buildEv(), v = BS.validate(S, ev, G);
  if (v2) { v.E = v.E.concat(v2.E); v.W = v.W.concat(v2.W); v.I = v.I.concat(v2.I); }
  let bh = '';
  if (isPA) {
    bh = d.cat === 'so' ? '<div class="sec"><b>타점 없음</b><p class="small">삼진·낫아웃 중에 들어온 득점은 누구의 타점도 아닙니다.' + (d.nao && draft.code !== 'KO' ? (draft.code === 'KWP' ? ' 폭투로 들어온 점수는 투수 자책점입니다.' : ' 포일·실책으로 들어온 점수는 비자책점입니다.') : '') + '</p></div>' : '<div class="sec"><b>타점 ' + (draft.rbiAuto ? '<span class="small">(자동)</span>' : '<button class="btn" data-rbi="auto" style="min-height:32px;padding:2px 10px">자동으로</button>') + '</b><div class="step"><button data-rbi="-1" aria-label="타점 빼기">−</button><output>' + ev.rbi + '</output><button data-rbi="1" aria-label="타점 더하기">+</button></div></div>';
    const parts = [...[1, 2, 3].filter(b => S.bases[b]).map(b => draft.mv[b] != null ? draft.mv[b] : b), draft.bTo];
    const outsOn = parts.filter(x => x === 'X').length, runsOn = parts.filter(x => x === 4).length;
    if (S.outs + outsOn === 3 && runsOn && !v.autoNoRun) bh += '<div class="sec"><b>3아웃 플레이의 득점</b><div class="chips"><button data-nr="0" aria-pressed="' + !draft.noRun + '">인정</button><button data-nr="1" class="x" aria-pressed="' + !!draft.noRun + '">불인정</button></div></div>';
  }
  $('dB').innerHTML = bh;
  $('dC').innerHTML = v.E.map(x => '<div class="E">' + esc(x) + '</div>').join('') + v.W.map(x => '<div class="W">' + esc(x) + '</div>').join('') + v.I.map(x => '<div class="I">' + esc(x) + '</div>').join('');
  $('dOk').disabled = !!v.E.length;
  $('dOk').textContent = v.E.length ? '오류를 고쳐야 저장' : v.W.length ? '확인했고 저장' : '저장';
}
$('sh').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !draft || !$('dF')) return;
  const d = draft.t === 'pa' ? BS.BY[draft.code] : BS.RBY[draft.code];
  if (b.dataset.af != null) setAfter(b.dataset.af);
  else if (b.dataset.f2) { const n = b.dataset.f2; draft.fld2 = n === 'bk' ? draft.fld2.split('-').slice(0, -1).join('-') : draft.after === 'BR' ? (draft.fld2 ? draft.fld2 + '-' + n : n) : n; }
  else if (b.dataset.b2) { draft.mv2[b.dataset.b2] = b.dataset.t2 === 'X' ? 'X' : +b.dataset.t2; }
  else if (b.dataset.o2) { const [k, x] = b.dataset.o2.split(':'); draft.ob2[k] = +x; }
  else if (b.dataset.dbl) { [1, 2, 3].forEach(x => { if (S.bases[x] && (draft.code === 'SB' || draft.mv[x] !== 'X')) draft.mv[x] = x + 1; }); if (draft.after) setAfter(draft.after); }
  else if (b.dataset.f) {
    const n = b.dataset.f;
    if (n === 'bk') draft.fld = draft.fld.split('-').slice(0, -1).join('-');
    else if (d.fld === 'seq') draft.fld = draft.fld ? draft.fld + '-' + n : n;
    else {
      draft.fld = draft.fld === n ? '' : n;
      if (d.fld === 'dir' && draft.fld && ![1, 2, 3].some(x => S.bases[x])) { const ev = buildEv(), v = BS.validate(S, ev, G); if (!v.E.length && !v.W.length) { commit(ev); return; } }
    }
  } else if (b.dataset.to != null) {
    const bb = +b.dataset.b, to = b.dataset.to === 'X' ? 'X' : +b.dataset.to;
    if (bb === 0) draft.bTo = to; else draft.mv[bb] = to;
    if (to === 'X' && draft.mo) draft.mo[bb] = false;
    if (to !== 'X') { if (draft.ot) delete draft.ot[bb]; if (draft.ob) delete draft.ob[bb]; }
    if (draft.after) setAfter(draft.after);
  } else if (b.dataset.me != null) { const k = b.dataset.me; draft.me[k] = !draft.me[k]; if (!draft.me[k] && draft.mo) draft.mo[k] = false; }
  else if (b.dataset.ot) { const [k, v] = b.dataset.ot.split(':'); draft.ot = draft.ot || {}; draft.ot[k] = v; if (v === 'F' && draft.ob) delete draft.ob[k]; }
  else if (b.dataset.ob) { const [k, v] = b.dataset.ob.split(':'); draft.ob = draft.ob || {}; draft.ob[k] = +v; }
  else if (b.dataset.mo != null) { const k = b.dataset.mo; draft.mo = draft.mo || {}; draft.mo[k] = !draft.mo[k]; if (draft.t === 'pa' && draft.mo[k]) draft.me[k] = true; }
  else if (b.dataset.rbi) {
    if (b.dataset.rbi === 'auto') draft.rbiAuto = true;
    else { draft.rbi = Math.max(0, Math.min(4, (draft.rbi || 0) + +b.dataset.rbi)); draft.rbiAuto = false; }
  } else if (b.dataset.nr != null) draft.noRun = b.dataset.nr === '1';
  else return;
  updDraft();
});

function openSheet(t, s, body) {
  $('sh').classList.remove('wide');
  $('shT').textContent = t; $('shS').textContent = s; $('shB').innerHTML = body;
  $('sh').classList.add('on'); $('scrim').classList.add('on');
  $('sh').scrollTop = 0; $('sh').focus({ preventScroll: true });
}
function closeSheet() { $('sh').classList.remove('on'); $('scrim').classList.remove('on'); draft = null; $('shB').innerHTML = ''; }
$('scrim').onclick = closeSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('sh').classList.contains('on')) closeSheet(); });
$('bMore').onclick = openMore; $('bSwap').onclick = openSwap;
$('bSheet').onclick = () => setSheetOpen(true); $('bBack').onclick = () => setSheetOpen(false);
$('ptabs').onclick = e => { const b = e.target.closest('[data-pt]'); if (b) { padTab = b.dataset.pt; showPad(); } };
$('innStrip').addEventListener('click', e => { const b = e.target.closest('[data-cell]'); if (b) guard(G, () => editMenu(S.cells[+b.dataset.cell].ev)); });
$('goNew').onclick = () => show('games');
$('goDemo').onclick = () => makeDemo();

/* 기록 칸 눌러서 메모 */
$('liveSheet').addEventListener('click', e => {
  const td = e.target.closest('[data-cell]'); if (!td) return;
  guard(G, () => editMenu(S.cells[+td.dataset.cell].ev));
});
function cellMemo(td) {
  const x = S.cells[+td.dataset.cell], d = BS.BY[x.code];
  openSheet(x.text + ' · ' + d.ko, (x.s + 1) + '번 ' + slotName(x.t, x.s) + ' · ' + x.inn + '회' + (x.seq ? ' · 투구 ' + seqShow(x.seq) : ''),
    '<p>' + esc(d.desc) + '</p><div class="sec"><b>메모</b><textarea id="cM">' + esc(G.events[x.ev].memo || '') + '</textarea></div><div class="foot"><button class="btn" data-close>닫기</button><button class="btn pri" id="cOk">메모 저장</button></div>');
  $('cOk').onclick = () => { G.events[x.ev].memo = $('cM').value.trim(); if (!G.events[x.ev].memo) delete G.events[x.ev].memo; save(G); closeSheet(); renderAll(); };
}


/* ---------- 편집 지점: 지난 기록 고치기 · 끼워 넣기 · 지우기 ----------
   기록은 이벤트 목록이라, 중간 위치에 넣거나 바꾸면 뒤의 기록은 자동으로 다시 계산됩니다. */
const evLabel = i => {
  const ev = G.events[i]; if (!ev) return '';
  const S0 = BS.replay(Object.assign({}, G, { events: G.events.slice(0, i) }));
  const t = S0.half, s = ev.t === 'pa' && ev.slot != null ? ev.slot : S0.next[t];
  const nm = (BS.cur(S0, t, s) || {}).name || '';
  return BS.halfLabel(S0.inning, t) + ' · ' + (/^\d+번$/.test(nm) ? nm + ' 타자' : (s + 1) + '번 ' + nm) + (ev.t === 'pa' ? ' 타석 ' : ' 타석 중 ') + evName(ev);
};
// 이 타석의 투구·주자 플레이가 시작된 위치
function paStart(i) { let j = i; while (j > 0 && ['p', 'run'].includes(G.events[j - 1].t)) j--; return j; }
function editMenu(i) {
  const ev = G.events[i]; if (!ev) return;
  const isPA = ev.t === 'pa', canFix = isPA || ev.t === 'run';
  openSheet('이 기록 편집', evLabel(i) + (ev.memo ? ' · 메모: ' + ev.memo : ''),
    '<div class="emenu">' +
    (canFix ? '<button class="btn pri" data-em="fix"><b>결과 고치기</b><span>이 ' + (isPA ? '타석' : '플레이') + ' 직전 상황으로 가서 결과 버튼을 다시 누릅니다. 뒤의 기록은 그대로 두고 다시 계산합니다.</span></button>' : '') +
    '<button class="btn" data-em="before"><b>' + (isPA ? '이 타석 앞에 끼워 넣기' : '이 기록 앞에 끼워 넣기') + '</b><span>빠뜨린 타석·도루·교체 등을 이 앞에 추가합니다.</span></button>' +
    '<button class="btn" data-em="after"><b>' + (isPA ? '이 타석 뒤에 끼워 넣기' : '이 기록 뒤에 끼워 넣기') + '</b><span>이 다음에 있었던 일을 추가합니다.</span></button>' +
    '<button class="btn red" data-em="del"><b>' + (isPA ? '이 타석 지우기' : '이 기록 지우기') + '</b><span>' + (isPA ? '이 타석의 투구까지 함께 지웁니다. 같은 타석의 도루·폭투는 남깁니다.' : '이 기록 하나만 지웁니다.') + '</span></button>' +
    (ev.t === 'pc' ? '<button class="btn" data-em="pcteam"><b>' + (ev.team === US() ? '상대 팀 투수 교체로 바꾸기' : '우리 팀 투수 교체로 바꾸기') + '</b><span>지금: ' + esc(G.teams[ev.team].name) + ' 투수 교체 (' + esc(ev.name) + ')</span></button>' : '') +
    '<button class="btn" data-em="memo"><b>메모</b><span>' + (ev.memo ? esc(ev.memo) : '이 기록에 메모 남기기') + '</span></button></div>' +
    '<div class="foot"><button class="btn" data-close>닫기</button><span></span></div>');
  $('shB').querySelector('.emenu').onclick = e => {
    const b = e.target.closest('[data-em]'); if (!b) return;
    const k = b.dataset.em;
    if (k === 'fix') startEdit(isPA ? i : i, i);
    else if (k === 'before') startEdit(isPA ? paStart(i) : i, null);
    else if (k === 'after') startEdit(i + 1, null);
    else if (k === 'del') confirmDel(i);
    else if (k === 'memo') evMemo(i);
    else if (k === 'pcteam') { closeSheet(); if (ev.team === US()) movePcToOpp([i]); else { ev.team = US(); ev.ok = 1; save(G); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); afterEdit('우리 팀 투수 교체로 바꿨습니다'); } }
  };
}
function evMemo(i) {
  const ev = G.events[i], key = ev.t === 'memo' ? 'text' : 'memo';
  openSheet('메모 · ' + evName(ev), evLabel(i), '<textarea id="eM">' + esc(ev[key] || '') + '</textarea><div class="foot"><button class="btn" data-close>닫기</button><button class="btn pri" id="eMok">저장</button></div>');
  $('eMok').onclick = () => { const v = $('eM').value.trim(); if (v) ev[key] = v; else if (key === 'memo') delete ev.memo; save(G); closeSheet(); renderAll(); };
}
function confirmDel(i) {
  const ev = G.events[i], isPA = ev.t === 'pa';
  const idx = isPA ? G.events.map((e, j) => j).filter(j => j >= paStart(i) && j <= i && (G.events[j].t === 'p' || j === i)) : [i];
  openSheet('지울까요?', evLabel(i), '<p>' + (isPA ? '타석 결과와 그 타석의 투구 ' + (idx.length - 1) + '개를 지웁니다.' : '이 기록을 지웁니다.') + ' 뒤의 기록은 자동으로 다시 계산되고, 타순도 한 칸씩 당겨집니다. 지운 뒤 맞지 않는 기록이 생기면 바로 알려 드립니다.</p>' +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn red" id="delOk">지우기</button></div>');
  $('delOk').onclick = () => {
    const keep = G.events.filter((e, j) => !idx.includes(j)); G.events.length = 0; keep.forEach(e => G.events.push(e));
    redo = []; ed = null; overrideSlot = null; save(G); closeSheet(); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey();
    afterEdit('지웠습니다');
  };
}
function startEdit(cur, fix) {
  closeSheet(); sheetOpen = false;
  ed = { gid: G.id, cur, fix };
  overrideSlot = null;
  if (fix != null && G.events[fix].t === 'pa' && G.events[fix].slot != null) overrideSlot = G.events[fix].slot;
  tab = null; lastHalfKey = '';
  if (view !== 'rec') show('rec'); else renderAll();
  lastHalfKey = halfKey();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function commitEdit(ev, quiet) {
  redo = [];
  if (ev.t === 'end') { toast('편집 중에는 경기 종료를 기록할 수 없습니다'); return; }
  if (ed.fix != null && ev.t === G.events[ed.fix].t) {
    const old = G.events[ed.fix];
    if (!ev.memo && old.memo) ev.memo = old.memo;
    G.events[ed.fix] = ev;
    ed = null; overrideSlot = null; save(G); closeSheet(); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey();
    afterEdit('고쳤습니다: ' + evName(old) + ' → ' + evName(ev));
    return;
  }
  G.events.splice(ed.cur, 0, ev); ed.cur++; if (ed.fix != null) ed.fix++;
  if (ev.t === 'pa') overrideSlot = null;
  save(G); closeSheet(); renderAll();
  if (!quiet) toast('끼워 넣음: ' + evName(ev));
}
function endEdit(quiet) {
  if (!ed) return;
  const wasFix = ed.fix != null; ed = null; overrideSlot = null; lastHalfKey = '';
  if (G) { renderAll(); lastHalfKey = halfKey(); }
  if (!quiet) afterEdit(wasFix ? '고치기를 취소했습니다' : '편집을 마쳤습니다');
}
// 편집 뒤 전체 기록을 다시 검사해 맞지 않는 곳을 알려 줌
function checkAll(g) {
  const bad = [];
  g.events.forEach((ev, i) => {
    if (ev.t !== 'pa' && ev.t !== 'run') return;
    const S0 = BS.replay(Object.assign({}, g, { events: g.events.slice(0, i) }));
    if (S0.over) return;
    const v = BS.validate(S0, ev, g);
    if (v.E.length) bad.push({ i, where: BS.halfLabel(S0.inning, S0.half) + ' ' + ((ev.slot != null ? ev.slot : S0.next[S0.half]) + 1) + '번 · ' + evName(ev), err: v.E[0] });
  });
  return bad;
}
/* 뒤 기록 자동 맞추기: 빈 베이스의 진루 기록은 버리고, 새로 생긴 주자는 기본 진루(볼넷 밀어내기 등)로 채움.
   그래도 안 맞으면 그 기록의 기본 진루로 다시 시도. 둘 다 안 되면 사람이 고치도록 남김 */
function autoRepair(g) {
  let fixed = 0;
  for (let i = 0; i < g.events.length; i++) {
    const ev = g.events[i]; if (ev.t !== 'pa' && ev.t !== 'run') continue;
    const S0 = BS.replay(Object.assign({}, g, { events: g.events.slice(0, i) })); if (S0.over) continue;
    if (!BS.validate(S0, ev, g).E.length) continue;
    const d = ev.t === 'pa' ? BS.defaults(S0, ev.code) : BS.runDefaults(S0, ev.code), old = ev.mv || {};
    const keep = {}; [1, 2, 3].forEach(b => { if (S0.bases[b]) keep[b] = old[b] != null ? old[b] : d.mv[b]; });
    const tries = [keep, Object.assign({}, d.mv)];
    for (const mv of tries) {
      const c = Object.assign({}, ev, { mv });
      if (c.me) { const me = {}; Object.keys(c.me).forEach(k => { if (k === '0' || S0.bases[k]) me[k] = 1; }); c.me = me; }
      if (c.mo) { const m2 = {}; Object.keys(c.mo).forEach(k => { if (k === '0' || (S0.bases[k] && mv[k] !== 'X')) m2[k] = 1; }); c.mo = m2; }
      if (c.t === 'pa') { const v0 = BS.validate(S0, Object.assign({}, c, { rbi: 0 }), g); if (v0.autoNoRun) c.noRun = true; else delete c.noRun; c.rbi = c.noRun ? 0 : BS.autoRBI(S0, c); }
      if (!BS.validate(S0, c, g).E.length) { g.events[i] = c; fixed++; break; }
    }
  }
  return fixed;
}
function afterEdit(msg) {
  const bad = checkAll(G);
  if (!bad.length) { toast(msg + ' · 뒤의 기록도 모두 맞습니다'); return; }
  openSheet('고친 뒤 맞지 않는 기록 ' + bad.length + '개', msg + '. 앞 기록이 바뀌어 아래 기록이 지금 상황과 맞지 않습니다(예: 주자가 없는데 진루 기록). 하나씩 눌러 고치세요.',
    '<div class="emenu">' + bad.slice(0, 12).map(b => '<button class="btn" data-bi="' + b.i + '"><b>' + esc(b.where) + '</b><span>' + esc(b.err) + '</span></button>').join('') + '</div>' +
    '<div class="foot"><button class="btn" data-close>나중에</button><button class="btn pri" id="arOk">자동으로 맞추기</button></div><p class="small">자동으로 맞추기: 빈 베이스의 진루 기록은 지우고, 새로 생긴 주자는 기본 진루(볼넷 밀어내기 등)로 채웁니다. 타점도 다시 계산합니다. 그래도 안 맞는 기록만 남깁니다.</p>');
  $('shB').querySelector('.emenu').onclick = e => { const b = e.target.closest('[data-bi]'); if (b) editMenu(+b.dataset.bi); };
  $('arOk').onclick = () => { const n = autoRepair(G); save(G); closeSheet(); lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); const left = checkAll(G).length; if (left) afterEdit(n + '개를 자동으로 맞췄습니다'); else toast(n + '개를 자동으로 맞췄습니다 · 이제 모두 맞습니다'); };
}
function editBounds() { const out = [0]; G.events.forEach((e, i) => { if (e.t === 'pa') out.push(i + 1); }); return [...new Set(out)]; }
function renderEditBar() {
  const bar = $('editBar'); if (!bar) return;
  bar.hidden = !ed;
  document.body.classList.toggle('editing', !!ed);
  if (!ed) return;
  const after = G.events.slice(ed.fix != null ? ed.fix + 1 : ed.cur).filter(e => e.t === 'pa').length;
  const sn = slotName(S.half, curSlot()), who = /^\d+번 타자$/.test(sn) ? sn : (curSlot() + 1) + '번 ' + sn;
  if (ed.fix != null) {
    const old = G.events[ed.fix];
    bar.innerHTML = '<div><b>결과 고치는 중</b> · ' + esc(BS.halfLabel(S.inning, S.half) + ' ' + who) + ' · 원래 기록 <b>' + esc(evName(old)) + '</b><br><span class="small">' + (old.t === 'pa' ? '아래에서 새 결과 버튼을 누르면 바뀝니다. 빠진 투구가 있으면 먼저 넣으세요.' : '아래 주자 플레이 버튼으로 새로 기록하면 바뀝니다.') + ' 뒤 타석 ' + after + '개는 그대로 두고 다시 계산합니다.</span></div><div class="row"><button class="btn" id="edX">취소</button></div>';
  } else {
    const bs = editBounds(), prev = bs.filter(b => b < ed.cur).pop(), next = bs.find(b => b > ed.cur);
    bar.innerHTML = '<div><b>편집 지점</b> · ' + esc(BS.halfLabel(S.inning, S.half) + ' ' + who + ' 차례 앞') + '<br><span class="small">여기서 누르는 기록은 이 자리에 끼워 넣어집니다. 뒤에 타석 ' + after + '개가 있고, 끝내면 함께 다시 계산합니다.</span></div>' +
      '<div class="row"><button class="btn" id="edP"' + (prev == null ? ' disabled' : '') + '>◀ 앞 타석</button><button class="btn" id="edN"' + (next == null ? ' disabled' : '') + '>다음 타석 ▶</button><button class="btn pri" id="edX">편집 끝내기</button></div>';
    if ($('edP')) $('edP').onclick = () => { ed.cur = prev; overrideSlot = null; lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); };
    if ($('edN')) $('edN').onclick = () => { ed.cur = next; overrideSlot = null; lastHalfKey = ''; renderAll(); lastHalfKey = halfKey(); };
  }
  $('edX').onclick = () => endEdit();
}

/* ---------- 메모 · 교체 · 종료 ---------- */
$('bMemo').onclick = () => guard(G, memoSheet);
function memoSheet() {
  if (!G) return;
  const last = [...G.events].reverse().find(e => e.t === 'pa' || e.t === 'run');
  openSheet('메모', '종이 기록지 여백에 쓰던 내용을 남기세요.', '<textarea id="mT" placeholder="예: 3루수 정면 강습, 판정 애매"></textarea><div class="foot">' +
    (last ? '<button class="btn" id="mLast">직전 플레이(' + esc(evName(last)) + ')에 붙이기</button>' : '<span></span>') + '<button class="btn pri" id="mNew">메모로 남기기</button></div>');
  if (last) $('mLast').onclick = () => { const t = $('mT').value.trim(); if (!t) return; last.memo = (last.memo ? last.memo + ' / ' : '') + t; save(G); closeSheet(); renderAll(); toast('메모를 붙였습니다'); };
  $('mNew').onclick = () => { const t = $('mT').value.trim(); if (!t) return; commit({ t: 'memo', text: t }); };
}
$('bBatter').onclick = () => {
  if (!G || S.over) return;
  const t = bat();
  openSheet('타자 바꾸기', '타순 착오나 기록 누락으로 다른 타자가 들어섰을 때만 쓰세요. 보통은 자동으로 다음 타자가 정해집니다.',
    '<div class="sl">' + S.slots[t].map((a, i) => '<button data-sl="' + i + '" aria-pressed="' + (i === curSlot()) + '"><b>' + (i + 1) + '번</b> ' + esc(slotName(t, i)) + (i === S.next[t] ? ' <span class="small">(순서)</span>' : '') + '</button>').join('') + '</div><div class="foot"><button class="btn" data-close>닫기</button><button class="btn" id="slReset">자동 순서로</button></div>');
  $('shB').querySelectorAll('[data-sl]').forEach(b => b.onclick = () => { const i = +b.dataset.sl; overrideSlot = i === S.next[t] ? null : i; closeSheet(); renderAll(); });
  $('slReset').onclick = () => { overrideSlot = null; closeSheet(); renderAll(); };
};
function benchChips(t) {
  const b = bench(t);
  return b.length ? '<div class="sec"><b>SUB에서 고르기</b><div class="chips" id="bnC">' + b.map((p, i) => '<button data-bn="' + i + '">' + esc(BS.pLabel(p)) + (p.pos ? ' · ' + esc(p.pos) : '') + '</button>').join('') + '</div></div>' : '';
}
$('bSub').onclick = () => guard(G, () => openSub());
function openSub(slot) {
  if (!G) return;
  const t = US(), b = bench(t);
  openSheet('선수 교체', G.teams[t].name + ' · 같은 타순 자리에 들어가는 선수를 기록합니다. 대주자는 베이스 위 주자 이름도 바뀝니다.',
    '<div class="sec"><b>타순 자리</b><select id="sbS">' + S.slots[t].map((a, i) => '<option value="' + i + '">' + (i + 1) + '번 ' + esc(BS.pLabel(a[a.length - 1])) + '</option>').join('') + '</select></div>' +
    '<div class="sec"><b>종류</b><div class="chips" id="sbK"><button data-k="PH" aria-pressed="true">대타</button><button data-k="PR" aria-pressed="false">대주자</button><button data-k="DEF" aria-pressed="false">수비 교체</button></div></div>' +
    benchChips(t) +
    '<div class="sec"><b>새 선수</b><div class="row"><input id="sbN" list="rosterDL" autocomplete="off" placeholder="이름" style="flex:2"><input id="sbNo" placeholder="등번호" inputmode="numeric" style="flex:1"><input id="sbP" placeholder="포지션" style="flex:1"></div></div>' +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="sbOk">교체 기록</button></div>');
  if (slot != null) $('sbS').value = slot; else if (bat() === t) $('sbS').value = curSlot();
  let kind = bat() === t ? 'PH' : 'DEF';
  const setK = k => { kind = k; $('sbK').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === k)); };
  setK(kind);
  $('sbK').onclick = e => { const x = e.target.closest('button'); if (x) setK(x.dataset.k); };
  if ($('bnC')) $('bnC').onclick = e => { const x = e.target.closest('[data-bn]'); if (!x) return; const p = b[+x.dataset.bn]; $('sbN').value = p.name; $('sbNo').value = p.no || ''; $('sbP').value = p.pos || ''; $('bnC').querySelectorAll('button').forEach(y => y.setAttribute('aria-pressed', y === x)); };
  $('sbOk').onclick = () => { const n = $('sbN').value.trim(); if (!n) { $('sbN').focus(); return; } commit({ t: 'sub', team: t, slot: +$('sbS').value, kind, name: n, no: $('sbNo').value.trim(), pos: $('sbP').value.trim() }); };
}
/* 경기 중 라인업: 오타 수정·수비 위치 이동·교체·SUB 명단 */
let luBench = 0;
$('bLu').onclick = () => guard(G, openLineup);
function openLineup() {
  if (!G) return;
  const t = US(), team = G.teams[t], used = new Set(); S.slots[t].forEach(a => a.forEach(p => used.add(p.name))); S.pit[t].forEach(p => used.add(p.name));
  const opt = v => POSLIST.map(x => '<option' + (x === (v || '') ? ' selected' : '') + '>' + x + '</option>').join('');
  const rows = S.slots[t].map((a, s) => { const p = a[a.length - 1];
    return '<tr><td>' + (s + 1) + '</td><td><select id="lpP' + s + '" aria-label="포지션">' + opt(p.pos) + '</select></td><td><input id="lpN' + s + '" value="' + esc(p.name) + '" aria-label="이름"></td><td><input id="lpO' + s + '" value="' + esc(p.no || '') + '" inputmode="numeric" aria-label="등번호"></td><td class="ac"><button class="btn" data-lsub="' + s + '">교체</button></td></tr>'; }).join('');
  const cp = BS.curP(S, t), bs = S.slots[t].findIndex(a => { const x = a[a.length - 1]; return x.pos === 'P' && isSame(x, cp); }), ro = bs >= 0 ? ' readonly' : '';
  const prow = '<tr class="prow"><td>투수</td><td><b>P</b></td><td><input id="lpPn" value="' + esc(cp.name) + '" aria-label="투수 이름"' + ro + '><div class="used">' + (bs >= 0 ? (bs + 1) + '번 타자와 같은 선수' : '타석에 서지 않음') + '</div></td><td><input id="lpPo" value="' + esc(cp.no || '') + '" inputmode="numeric" aria-label="투수 등번호"' + ro + '></td><td class="ac"><button class="btn" id="lpPc">교체</button></td></tr>';
  const subs = team.subs || []; luBench = Math.max(subs.length + 1, 3);
  const brow = (i, p) => { p = p || {}; return '<tr class="subr"><td>SUB</td><td><select id="lbP' + i + '" aria-label="포지션">' + opt(p.pos) + '</select></td><td><input id="lbN' + i + '" list="rosterDL" value="' + esc(p.name || '') + '" placeholder="이름" aria-label="이름">' + (p.name && used.has(p.name) ? '<div class="used">출전함</div>' : '') + '</td><td><input id="lbO' + i + '" value="' + esc(p.no || '') + '" inputmode="numeric" placeholder="번호" aria-label="등번호"></td><td class="ac"></td></tr>'; };
  openSheet('라인업', '이름·번호를 고치면 지금까지의 기록에도 반영됩니다(오타 수정). 포지션을 바꾸면 수비 위치 이동으로 기록됩니다. 다른 선수가 들어가면 교체를 누르세요.',
    '<div class="scroll"><table class="lu"><thead><tr><th>타순</th><th>포지션</th><th>이름</th><th>번호</th><th></th></tr></thead><tbody>' + rows + prow + '</tbody></table></div>' +
    '<div id="lpWarn" style="color:var(--warn);font-size:14px;min-height:20px;margin-top:6px"></div><h3>SUB (후보)</h3><div class="scroll"><table class="lu"><tbody id="lbBody">' + Array.from({ length: luBench }, (_, i) => brow(i, subs[i])).join('') + '</tbody></table></div>' +
    '<button class="btn" id="lbAdd" style="margin-top:8px">SUB 줄 추가</button>' +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="luOk">저장</button></div>');
  const chk = () => { const ps = S.slots[t].map((_, s) => $('lpP' + s).value).filter(x => x && !['DH', 'EH'].includes(x)), d = ps.filter((x, i) => ps.indexOf(x) !== i); $('lpWarn').textContent = d.length ? '포지션 중복: ' + [...new Set(d)].join(', ') + ' (저장은 됩니다)' : ''; };
  $('shB').addEventListener('change', chk); chk();
  $('lbAdd').onclick = () => { $('lbBody').insertAdjacentHTML('beforeend', brow(luBench, null)); luBench++; };
  $('shB').querySelectorAll('[data-lsub]').forEach(b => b.onclick = () => { const s = +b.dataset.lsub; saveLineup(true); openSub(s); });
  $('lpPc').onclick = () => { saveLineup(true); openPc(); };
  $('luOk').onclick = () => { saveLineup(false); };
}
/* 오타 수정. 타자와 투수는 같은 사람일 때만(지명타자 없이 포지션 P) 함께 바뀝니다 */
function pitcherSrc(t) { const i = S.pc[t]; return i === 0 ? G.teams[t].pitcher : G.events.filter(e => e.t === 'pc' && e.team === t)[i - 1]; }
function isSame(x, p) { return x && p && x.name === p.name && (x.no || '') === (p.no || ''); }
function renamePlayer(t, p, name, no) {
  const team = G.teams[t], old = { name: p.name, no: p.no || '' }, set = x => { x.name = name; x.no = no; };
  const src = typeof p.src === 'string' ? team.lineup[+p.src.slice(1)] : G.events[p.src];
  if (src) set(src);
  (team.subs || []).forEach(x => { if (isSame(x, old)) set(x); });
  if (p.pos === 'P') { const ps = pitcherSrc(t); if (isSame(ps, old)) set(ps); }
}
function renamePitcher(t, cp, name, no) {
  const old = { name: cp.name, no: cp.no || '' }, ps = pitcherSrc(t);
  if (ps) { ps.name = name; ps.no = no; }
  (G.teams[t].subs || []).forEach(x => { if (isSame(x, old)) { x.name = name; x.no = no; } });
}
function saveLineup(quiet) {
  const t = US(), team = G.teams[t], moves = [];
  let renamed = 0;
  S.slots[t].forEach((a, s) => {
    const p = a[a.length - 1], n = $('lpN' + s).value.trim() || p.name, o = $('lpO' + s).value.trim(), ps = $('lpP' + s).value;
    if (n !== p.name || o !== (p.no || '')) { renamePlayer(t, p, n, o); renamed++; }
    if (ps !== (p.pos || '')) {
      if (!G.events.some(e => e.t === 'pa' || e.t === 'p' || e.t === 'run') && typeof p.src === 'string' && a.length === 1) team.lineup[+p.src.slice(1)].pos = ps;
      else moves.push({ t: 'pos', team: t, slot: s, pos: ps });
    }
  });
  const cp = BS.curP(S, t), pn = $('lpPn').value.trim() || cp.name, po = $('lpPo').value.trim();
  if (!$('lpPn').readOnly && (pn !== cp.name || po !== (cp.no || ''))) { renamePitcher(t, cp, pn, po); renamed++; }
  const subs = [];
  for (let i = 0; i < luBench; i++) { const el = $('lbN' + i); if (!el) continue; const n = el.value.trim(); if (n) subs.push({ name: n, no: $('lbO' + i).value.trim(), pos: $('lbP' + i).value }); }
  team.subs = subs;
  moves.forEach(m => G.events.push(m)); if (moves.length) redo = [];
  save(G); if (!quiet) closeSheet(); renderAll();
  if (!quiet) toast('라인업 저장' + (moves.length ? ' · 위치 이동 ' + moves.length + '건 기록' : '') + (renamed ? ' · 이름·번호 ' + renamed + '건 수정' : ''));
}
$('bPc').onclick = () => guard(G, () => openPc());
// 투수 교체는 지금 수비 중인 팀이 기본: 우리 공격 중이면 상대 투수, 우리 수비 중이면 우리 투수
function openPc(team) {
  if (!G) return;
  const field = 1 - S.half, t = team != null ? team : field, ours = t === US(), cur = BS.curP(S, t).name;
  const nextNo = S.pit[t].length + 1, auto = nextNo + '번 투수';
  const roster = ours ? S.slots[t].map(a => a[a.length - 1]).concat(bench(t)).filter(p => p.name !== cur) : [];
  openSheet('투수 교체', '지금 ' + G.teams[t].name + ' 투수: ' + cur + (t === field ? '' : ' · 지금 수비 중인 팀이 아닙니다. 다음 수비 때부터 이 투수가 던집니다.'),
    '<div class="sec"><b>어느 팀 투수가 바뀌나요?</b><div class="tg" id="pcT">' + [[THEM(), G.teams[THEM()].name + ' (상대)'], [US(), G.teams[US()].name + ' (우리)']].map(([k, l]) => '<button data-pt="' + k + '" aria-pressed="' + (k === t) + '">' + esc(l) + (k === field ? ' · 수비 중' : '') + '</button>').join('') + '</div></div>' +
    (ours ? '<div class="sec"><b>라인업·SUB에서 고르기</b><div class="chips" id="pcC">' + roster.map((p, i) => '<button data-pi="' + i + '">' + esc(BS.pLabel(p)) + (p.pos ? ' · ' + esc(p.pos) : '') + '</button>').join('') + '</div></div>' +
      '<div class="sec"><b>새 투수</b><div class="row"><input id="pcN" list="rosterDL" autocomplete="off" placeholder="이름" style="flex:2"><input id="pcNo" placeholder="등번호" inputmode="numeric" style="flex:1"></div></div>'
      : '<div class="sec"><b>새 상대 투수</b><div class="row"><input id="pcN" autocomplete="off" placeholder="' + esc(auto) + ' (이름을 모르면 비워 두세요)" style="flex:2"><input id="pcNo" placeholder="등번호" inputmode="numeric" style="flex:1"></div><p class="small">이름을 비워 두면 "' + esc(auto) + '"(으)로 기록됩니다.</p></div>') +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="pcOk">교체 기록</button></div>');
  $('pcT').onclick = e => { const b = e.target.closest('[data-pt]'); if (b && +b.dataset.pt !== t) openPc(+b.dataset.pt); };
  if ($('pcC')) $('pcC').onclick = e => { const x = e.target.closest('[data-pi]'); if (!x) return; const p = roster[+x.dataset.pi]; $('pcN').value = p.name; $('pcNo').value = p.no || ''; $('pcC').querySelectorAll('button').forEach(y => y.setAttribute('aria-pressed', y === x)); };
  $('pcOk').onclick = () => { let n = $('pcN').value.trim(); if (!n) { if (ours) { $('pcN').focus(); return; } n = auto; } commit({ t: 'pc', team: t, name: n, no: $('pcNo').value.trim() }); };
}
// 예전 버전: 우리 공격 중 투수 교체가 우리 팀 투수로 들어감 → 확인해서 고치기
function pcOffBanner() {
  const el = $('pcFix'); if (!el) return;
  const ids = (S && S.pcOff || []).filter(i => G.events[i] && G.events[i].t === 'pc');
  if (!ids.length || ed) { el.hidden = true; return; }
  el.hidden = false;
  const ourNames = new Set(S.slots[US()].flat().concat(bench(US())).map(p => p.name));
  el.innerHTML = '<div style="flex:1 1 100%"><b>공격 중에 기록된 우리 팀 투수 교체 ' + ids.length + '건 확인</b><br><span class="small">예전 버전에서는 우리 공격 중에 투수 교체를 누르면 우리 투수가 바뀌었습니다. 상대 투수 교체를 적으려던 것이면 상대 팀으로 옮기고, 다음 수비 때 나올 우리 투수를 미리 적은 것이면 그대로 두세요.</span></div>' +
    ids.map(i => { const ev = G.events[i], mine = ourNames.has(ev.name); return '<div class="pcrow"><span>' + esc(evLabel(i)) + ' → <b>' + esc(ev.name) + '</b>' + (mine ? ' <em class="small">(우리 선수 이름이라 우리 투수 교체일 가능성이 큽니다)</em>' : ' <em class="small">(우리 라인업에 없는 이름이라 상대 투수일 가능성이 큽니다)</em>') + '</span><span class="row"><button class="btn sm" data-pk="' + i + '">우리 투수 맞음</button><button class="btn sm' + (mine ? '' : ' pri') + '" data-pm="' + i + '">상대 투수로 옮기기</button></span></div>'; }).join('');
  el.onclick = e => {
    const k = e.target.closest('[data-pk]'), m = e.target.closest('[data-pm]');
    if (k) guard(G, () => { G.events[+k.dataset.pk].ok = 1; save(G); renderAll(); toast('우리 투수 교체로 두었습니다'); });
    if (m) guard(G, () => movePcToOpp([+m.dataset.pm]));
  };
}
function movePcToOpp(ids) {
  const them = THEM(), ourNames = new Set(S.slots[US()].flat().concat(bench(US())).map(p => p.name)), moved = [];
  ids.forEach(i => { const ev = G.events[i]; ev.team = them; delete ev.ok; moved.push(ev.name); if (!ev.name || ourNames.has(ev.name)) ev.name = ''; });
  // 이름이 비었거나 우리 선수 이름이던 상대 투수는 등판 순서대로 'n번 투수'
  let n = 1;
  G.events.forEach(ev => { if (ev.t === 'pc' && ev.team === them) { n++; if (!ev.name) ev.name = n + '번 투수'; } });
  save(G);
  // 예전 버그로 선수단에 자동 추가된 상대 투수 이름 정리(어느 경기에도 우리 선수로 나오지 않으면 삭제)
  const app = appearances(); let rc = false;
  moved.forEach(n => { const r = rFind(n); if (r && r.auto && !app[n]) { r.del = true; r.upd = Date.now(); rc = true; } });
  if (rc) saveRoster();
  lastHalfKey = ''; renderAll(); lastHalfKey = halfKey();
  afterEdit(ids.length + '건을 상대 투수 교체로 옮겼습니다');
}
$('bEnd').onclick = () => guard(G, () => openEnd(''));
function openEnd(reason) {
  if (!G || S.over) return;
  openSheet('경기 종료', '종료 후에도 되돌리기로 다시 열 수 있습니다.', '<div class="sec"><b>사유</b><input id="enR" value="' + esc(reason) + '" placeholder="시간 종료, 콜드 등"></div><div class="foot"><button class="btn" data-close>취소</button><button class="btn red" id="enOk">경기 종료 기록</button></div>');
  $('enOk').onclick = () => commit({ t: 'end', reason: $('enR').value.trim() });
}

/* 자책: 직접 입력한 값이 있으면 그 값, 없으면 규칙 기반 자동 계산값 */
function erOver(g, f, i) { const v = ((g.meta || {}).er || {})[f + ':' + i]; return v !== undefined && v !== '' && !isNaN(+v) ? +v : null; }
function erOf(g, f, i, p) { const o = erOver(g, f, i); return o == null ? p.ER : o; }
const era7 = (er, outs) => outs ? (er * 7 / (outs / 3)).toFixed(2) : '-';

/* ---------- 박스스코어 · 내보내기 ---------- */
const BCOL = [['PA', '타석'], ['AB', '타수'], ['R', '득점'], ['H', '안타'], ['D', '2루타'], ['T', '3루타'], ['HR', '홈런'], ['RBI', '타점'], ['BB', '볼넷'], ['HBP', '사구'], ['SO', '삼진'], ['SB', '도루'], ['CS', '도루실패'], ['BRO', '주루사'], ['SAC', '희생']];
/* 우리 팀 승·패 투수. g.dec = {w|l: 직접 고른 이름, '-' = 없음}. 경기가 끝났거나 지난 날짜일 때만 표시 */
function decOf(g, s) {
  s = s || rep(g); if (!s.over && !((g.meta.date || '9') < today())) return null;
  const d = BS.decision(s); if (!d) return null;
  const k = d.win === (g.us || 0) ? 'w' : 'l', o = g.dec && g.dec[k], names = [...new Set(s.pit[g.us || 0].filter(p => p.BF || p.outs).map(p => p.name))], man = !!o && (o === '-' || names.includes(o));
  return Object.assign({ k, lab: k === 'w' ? '승리투수' : '패전투수', auto: d[k], name: man ? (o === '-' ? '' : o) : d[k], man, names }, { d });
}
const decMark = (g, s, name) => { const x = decOf(g, s); return x && x.name === name ? (x.k === 'w' ? '승' : '패') : ''; };
function decWhy(x) {
  if (x.k === 'l') return '우리가 끝까지 되찾지 못한 리드의 결승 주자를 내보낸 투수입니다.';
  const base = '수비 ' + x.d.inn + '이닝 경기의 선발 최소 이닝은 ' + x.d.need + '이닝입니다. ';
  return base + (x.d.short ? '선발 ' + x.d.st + ' 선수가 ' + ip(x.d.stOuts) + '이닝이라, 구원투수 중 가장 오래 던진 투수를 골랐습니다.' : x.auto === x.d.st ? '선발 ' + x.d.st + ' 선수가 ' + ip(x.d.stOuts) + '이닝을 던졌고 리드가 끝까지 유지됐습니다.' : '마지막으로 리드를 잡았을 때의 투수입니다.');
}
function decCard(g, s) { const x = decOf(g, s); return x ? '<div class="vid"><span><b>' + x.lab + ' ' + esc(x.name || '없음') + '</b> <span class="small">(' + (x.man ? '직접 고름' : '자동') + ')</span></span><button class="btn" id="decE">바꾸기</button></div>' : ''; }
function openDec(g) {
  const x = decOf(g); if (!x) return;
  openSheet(x.lab, g.meta.date + ' vs ' + g.teams[1 - (g.us || 0)].name, '<p>자동 판정: <b>' + esc(x.auto) + '</b>. ' + esc(decWhy(x)) + '</p><div class="chips">' + x.names.map(n => '<button data-dn="' + esc(n) + '" aria-pressed="' + (x.name === n) + '">' + esc(n) + '</button>').join('') + '<button data-dn="-" aria-pressed="' + !x.name + '">없음</button></div><div class="foot"><button class="btn" data-close>닫기</button><button class="btn" id="decA"' + (x.man ? '' : ' disabled') + '>자동으로</button></div>');
  const set = v => { const go = () => { g.dec = Object.assign({}, g.dec); if (v) g.dec[x.k] = v; else delete g.dec[x.k]; save(g); closeSheet(); renderAll(); toast(x.lab + ': ' + (decOf(g).name || '없음')); }; if (rep(g).over) go(); else guard(g, go); };
  document.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => set(b.dataset.dn === x.auto ? '' : b.dataset.dn)); $('decA').onclick = () => set('');
}
const PCOL = [['IP', '이닝'], ['BF', '타자'], ['NP', '투구수(T)'], ['PS', 'S'], ['PB', 'B'], ['H', '피안타'], ['HR', '피홈런'], ['BB', '볼넷'], ['HBP', '사구'], ['SO', '삼진'], ['R', '실점'], ['ER', '자책'], ['ERA', '평균자책(7)']];
const ip = o => Math.floor(o / 3) + (o % 3 ? '.' + (o % 3) : '');
const avg = (h, ab) => ab ? (h / ab).toFixed(3).replace(/^0/, '') : '-';
function pcell(t, i, p, k) { if (k === 'IP') return ip(p.outs); if (['NP', 'PS', 'PB'].includes(k) && !BS.tracked(G, 1 - t)) return '-'; if (k === 'ER') return erOf(G, t, i, p); if (k === 'ERA') return era7(erOf(G, t, i, p), p.outs); return p[k]; }
function batRows(t) { return S.batKeys.map(k => S.bat[k]).filter(b => b.t === t).sort((a, b) => a.s - b.s); }
/* ---------- 경기 영상(유튜브 @skku_class) ----------
   g.meta.video: 직접 연결한 영상 ID, '-'는 연결 해제. 없으면 아래 목록에서 날짜와 상대가 모두 맞는 영상을 씀 */
const VIDS = `2026-12-19|CwHRGltVvK8|아가리|2026.12.19. SBC 4강 vs아가리
2026-12-13|LPva3eHxPjA|에코스|2026.12.13. SBC 11차전 vs에코스
2026-12-12|ydS9OX-gNPE|아도니스|2026.12.12. SBC 10차전 vs아도니스
2026-11-15|m3B3gG2KILg|루키스|2026.11.15. 난지야구장 연습경기 vs루키스
2026-11-14|fYHdEhUzyq8|아가리|2026.11.14. SBC 9차전 vs아가리
2026-08-30|vFaTkFXP00s|글로볼|2026.08.30. SBC 8차전 vs글로볼
2026-08-23|UYagd59teVk|파이어뱃|2026.08.23. 하계교류전 결승 vs파이어뱃
2026-08-15|aixBXyRFuog|글로볼|2026.08.15. 하계교류전 4강 vs글로볼
2026-07-26|4sKMkMg2Cz0|제니스|2026.07.26. 하계교류전 예선 2R vs제니스
2026-07-11|KzJTy6D9dqY|아가리|2026.07.11. 하계교류전 예선 1R vs아가리
2026-06-07|A8vUHxMcm_I|아가리|2026.06.07. SBC 7차전 vs아가리
2026-06-03|fbb7BScEQwg|비즈볼|2026.06.03. SBC 6차전 vs비즈볼
2026-05-17|kHHsgk2uSjE|킹고|2026.05.17. SBC 5차전 vs킹고
2026-05-04|gyI41877H7w|제니스|2026.05.04. 킹고배 예선 2차전 vs제니스
2026-04-19|azj4agrhTnk|제니스|2026.04.19. SBC 4차전 vs제니스
2026-03-28|EXoa2uR0ksg|아도니스|2026.03.28. SBC 3차전 vs아도니스
2026-03-21|7Indb4pHrcE|에코스|2026.03.21. SBC 2차전 vs에코스
2025-12-14|2IRARCOLJw4|아가리|20251214 SBC PO 4강(vs 아가리)
2025-08-31|KHab7UpgtaM|아도니스|20250831 SBC 7R(vs 아도니스)
2025-08-10|AFKOo8I7Y8g|비즈볼|20250810 하계리그 PO 4강(vs 비즈볼)
2025-08-03|oMB8XloME9Q|제니스|20250803 하계리그 PO 와일드카드(vs 제니스)
2025-07-26|G_bcNlqUeo4|아가리|20250726 하계리그 예선 2R(vs 아가리)
2025-07-06|Zf7FJ-jTbPQ|에코스|20250706 하계리그 예선 1R(vs 에코스)
2025-06-08|NXRC7qAX59o|글로볼|20250608 SBC 6R(vs 글로볼)
2025-06-06|4NZuYX4Pb6I|제니스|20250606 SBC 5R(vs 제니스)
2025-05-27|CcFKN8XXiEI||25.05.27 클래스 청백전 Team 임재현 vs Team 정현우
2025-04-27|zVzyft_pfg0|비즈볼|20250427 SBC 4R(vs 비즈볼)
2025-03-29|6j_tRuyVLog|에코스|20250329 SBC 3R(vs에코스)
2025-03-16|OdZOGLXHpuk|킹고|20250316 SBC 2R(vs 킹고 야구반)
2025-03-09|iD8y0p2lpIs|아가리|20250309 SBC 1R(vs 아가리)
2024-06-06|hR3uMO_TdGk|고미네즈|20240606 SBC 7R(vs 고미네즈)
2024-06-03|uWl0tzvArUM|비즈볼|20240603 SBC 4R(vs 비즈볼)
2024-04-10|vRLSdY2XZX4|글로볼|20240410 SBC 3R(vs 글로볼)
2024-03-30|opgsgOqzIrE|에코스|20240330 SBC 2R(vs 에코스)
2024-03-10|K6_unV8Q58w|아도니스|20240310 SBC 리그 1R(vs 아도니스)`.split('\n').map(l => { const [date, id, opp, title] = l.split('|'); return { date, id, opp, title }; });
const vidNorm = s => String(s || '').replace(/\s|야구부|야구반|야구단/g, '').toLowerCase();
function vidId(u) {
  const s = String(u || '').trim();
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:live\/|shorts\/|embed\/|(?:watch)?\?(?:[^#\s]*&)?v=|watch\/?\?(?:[^#\s]*&)?v=))([\w-]{11})(?![\w-])/.exec(s);
  return m ? m[1] : '';
}
const vidDay = g => g.demo ? null : VIDS.find(v => v.date === g.meta.date) || null;
const vidOpp = (v, g) => { const a = vidNorm(v.opp), b = vidNorm(g.teams[1 - (g.us || 0)].name); return a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a)); };
/* 날짜를 하루 이틀 다르게 적은 경기: 상대가 같으면 제안만 함 */
const vidNear = g => g.demo ? null : VIDS.find(v => vidOpp(v, g) && Math.abs(new Date(v.date) - new Date(g.meta.date)) <= 2 * 864e5) || null;
function videoOf(g) {
  const m = g.meta.video; if (m === '-') return null;
  if (m) return VIDS.find(v => v.id === m) || { id: m, title: '' };
  const v = vidDay(g); return v && vidOpp(v, g) ? v : null;
}
const vidLink = (v, cls, t) => '<a class="btn ' + cls + '" href="https://www.youtube.com/watch?v=' + esc(v.id) + '" target="_blank" rel="noopener">' + t + '</a>';
function videoCard(g) {
  const v = videoOf(g), d = vidNear(g) || vidDay(g);
  if (v) return '<div class="vid">' + vidLink(v, 'pri', '▶ 경기 영상 보기') + '<span>' + esc(v.title || '유튜브') + '</span><button class="btn" data-vid="edit">링크 바꾸기</button></div>';
  if (d && !g.meta.video) return '<div class="vid"><button class="btn pri" data-vid="' + esc(d.id) + '">이 영상 연결</button><span>' + (d.date === g.meta.date ? '같은 날짜의 영상: ' : '날짜는 다르지만 상대가 같은 영상: ') + esc(d.title) + '</span><button class="btn" data-vid="edit">다른 링크</button></div>';
  return '<div class="vid"><button class="btn" data-vid="edit">경기 영상 연결</button></div>';
}
/* 끝난 경기는 넘겨받지 않고도 링크만 바꿀 수 있음 */
function setVideo(g, id) { const go = () => { g.meta.video = id; save(g); closeSheet(); renderAll(); toast(id === '-' ? '영상 연결을 해제했습니다' : '영상을 연결했습니다'); }; if (rep(g).over) go(); else guard(g, go); }
function openVideoEdit(g) {
  const v = videoOf(g);
  openSheet('경기 영상', g.meta.date + ' vs ' + g.teams[1 - (g.us || 0)].name,
    '<div class="sec"><b>유튜브 주소</b><input id="vdU" type="url" inputmode="url" autocomplete="off" placeholder="https://youtu.be/..." value="' + (v ? 'https://youtu.be/' + esc(v.id) : '') + '"><p class="small" id="vdE" role="alert"></p></div>' +
    '<div class="foot"><button class="btn" data-close>취소</button>' + (v ? '<button class="btn" id="vdX">연결 해제</button>' : '') + '<button class="btn pri" id="vdOk">저장</button></div>');
  $('vdOk').onclick = () => { const id = vidId($('vdU').value); if (!id) { $('vdE').textContent = '유튜브 영상 주소가 아닙니다. 영상의 공유 버튼에서 복사한 주소를 붙여 넣어 주세요.'; $('vdU').focus(); return; } setVideo(g, id); };
  if (v) $('vdX').onclick = () => setVideo(g, '-');
}

function renderBox() {
  if (!G) { $('box').innerHTML = '<p class="small">경기를 먼저 고르세요.</p>'; return; }
  let h = '<div class="scroll">' + lineSmall() + '</div>' + decCard(G, S) + videoCard(G) + pitchInnHTML();
  [0, 1].forEach(t => {
    const rows = batRows(t), sum = k => rows.reduce((x, r) => x + r[k], 0);
    h += '<h3>' + esc(G.teams[t].name) + ' 타격</h3><div class="scroll"><table><thead><tr><th>타순</th><th class="l">선수</th>' + BCOL.map(c => '<th>' + c[1] + '</th>').join('') + '<th>타율</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td>' + (r.s + 1) + '</td><td class="l">' + esc(r.name) + (r.no !== '' ? ' #' + esc(r.no) : '') + '</td>' + BCOL.map(c => '<td>' + r[c[0]] + '</td>').join('') + '<td>' + avg(r.H, r.AB) + '</td></tr>').join('') +
      '<tr style="font-weight:700"><td></td><td class="l">합계</td>' + BCOL.map(c => '<td>' + sum(c[0]) + '</td>').join('') + '<td>' + avg(sum('H'), sum('AB')) + '</td></tr></tbody></table></div>';
    h += '<h3>' + esc(G.teams[t].name) + ' 투수</h3><div class="scroll"><table><thead><tr><th class="l">투수</th>' + PCOL.map(c => '<th>' + c[1] + '</th>').join('') + '</tr></thead><tbody>' +
      S.pit[t].map((p, i) => '<tr><td class="l">' + esc(BS.pLabel(p)) + (t === US() && i === S.pit[t].findIndex(q => q.name === p.name) && decMark(G, S, p.name) ? ' <b>(' + decMark(G, S, p.name) + ')</b>' : '') + '</td>' + PCOL.map(c => '<td>' + pcell(t, i, p, c[0]) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  });
  $('box').innerHTML = h;
  if ($('decE')) $('decE').onclick = () => openDec(G);
  drawPitchInn();
  document.querySelectorAll('#v-box .dl').forEach(b => b.hidden = !dl);
}
const tsv = rows => rows.map(r => r.map(v => String(v == null ? '' : v).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
const csv = rows => '\ufeff' + rows.map(r => r.map(v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n');
function batTable() {
  const head = ['날짜', '대회', '상대', '팀', '타순', '이름', '등번호'].concat(BCOL.map(c => c[1]));
  const rows = [head];
  [US()].forEach(t => batRows(t).forEach(r => rows.push([G.meta.date, G.meta.league || '', G.teams[1 - t].name, G.teams[t].name, r.s + 1, r.name, r.no].concat(BCOL.map(c => r[c[0]])))));
  return rows;
}
function pitTable() {
  const rows = [['날짜', '상대', '팀', '투수', '등번호', '승패'].concat(PCOL.map(c => c[1]))];
  [US()].forEach(t => S.pit[t].forEach((p, i) => rows.push([G.meta.date, G.teams[1 - t].name, G.teams[t].name, p.name, p.no, i === S.pit[t].findIndex(q => q.name === p.name) ? decMark(G, S, p.name) : ''].concat(PCOL.map(c => pcell(t, i, p, c[0]))))));
  return rows;
}
function logTable() { return [['이닝', '기호', '내용', '메모']].concat(S.log.filter(l => l.kind !== 'half').map(l => [l.half || '', l.sym || '', l.text, l.memo || ''])); }
function offTable(t) {
  const n = S.slots[t].length; let K = 1; for (let s = 0; s < n; s++) K = Math.max(K, S.paN[t + ':' + s] || 0);
  const rows = [['타순', '포지션', '이름'].concat(Array.from({ length: K }, (_, i) => [(i + 1) + '타석', '주루·타점']).flat(), ['총계', '비고'])];
  for (let s = 0; s < n; s++) {
    const a = S.slots[t][s], r = [s + 1, a[0].pos || '', a.map(p => p.name).join(' / ')];
    for (let k = 1; k <= K; k++) { const c = S.cells.find(x => x.t === t && x.s === s && x.pa === k); r.push(c ? (c.pi > 0 && !S.cells.some(x => x.t === t && x.s === s && x.pi === c.pi && x.pa < c.pa) ? '[' + (KIND[(a[c.pi] || {}).kind] || '교체') + ' ' + (a[c.pi] || {}).name + '] ' : '') + c.text : '', c ? sideText(c, true).replace(/<br>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''); }
    r.push(slotTotals(t, s), S.cells.filter(c => c.t === t && c.s === s && c.memo).map(c => c.memo).join(' / '));
    rows.push(r);
  }
  return rows;
}
function defTable(t) {
  const f = 1 - t, segs = S.seg[t].filter(g => g.cells.length || g.T); let M = 1; segs.forEach(g => M = Math.max(M, g.cells.length));
  const rows = [['이닝', '투수'].concat(Array.from({ length: M }, (_, i) => [(i + 1) + ' 투구', '타순', '결과']).flat(), ['S', 'B', 'T', '4사구', 'K', 'H', '실점'])];
  segs.forEach(g => { const r = [g.inn, S.pit[f][g.p].name]; for (let k = 0; k < M; k++) { const c = S.cells[g.cells[k]]; r.push(c ? teamSeq(c.seq) + (c.scored ? ' ✓' : '') : '', c ? c.s + 1 : '', c ? c.text : ''); } rows.push(r.concat([g.S, g.B, g.T, g.BB, g.K, g.H, g.R])); });
  rows.push([]); rows.push(['투수', '이닝', '실점', '자책', '평균자책(7)', 'S', 'B', 'T', '4사구', 'K', 'H']);
  const er = G.meta.er || {};
  S.pit[f].forEach((p, i) => rows.push([p.name, ip(p.outs), p.R, erOf(G, f, i, p), era7(erOf(G, f, i, p), p.outs), p.PS, p.PB, p.NP, p.BB + p.HBP, p.SO, p.H]));
  if (G.meta.defNote) rows.push([], ['수비 코멘트', G.meta.defNote]);
  return rows;
}
$('bXp').onclick = () => openExport(false);
$('v-box').addEventListener('click', async e => {
  const vb = e.target.closest('[data-vid]'); if (vb && G) { vb.dataset.vid === 'edit' ? openVideoEdit(G) : setVideo(G, vb.dataset.vid); return; }
  const b = e.target.closest('[data-x]'); if (!b || !G) return;
  const x = b.dataset.x, base = G.meta.date + '_' + G.teams[0].name + '_vs_' + G.teams[1].name;
  if (x === 'off') copy(tsv(offTable(US())), '공격 시트');
  if (x === 'def') copy(tsv(defTable(THEM())), '수비 시트');
  if (x === 'bat') copy(tsv(batTable()), '타자 기록');
  if (x === 'pit') copy(tsv(pitTable()), '투수 기록');
  if (x === 'log') copy(tsv(logTable()), '플레이 로그');
  if (x === 'json') copy(JSON.stringify(G), '백업');
  if ((x === 'csv' || x === 'jsonf') && dl) {
    try { await dl.save(x === 'csv' ? { filename: base + '_타자.csv', data: csv(batTable()) } : { filename: base + '.json', data: JSON.stringify(G, null, 1) }); }
    catch (er) { toast('저장이 취소되었거나 막혔습니다'); }
  }
});

/* ---------- 이미지 · 엑셀 내보내기 ---------- */
let exporting = false;
const LIBS = { html2canvas: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js', ExcelJS: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js' };
function loadLib(name) {
  if (window[name]) return Promise.resolve(window[name]);
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = LIBS[name]; s.onload = () => window[name] ? ok(window[name]) : no(new Error(name)); s.onerror = () => no(new Error(name)); document.head.appendChild(s); });
}
const inArtifact = () => !!(window.claude && window.claude.use);
const safeName = s => String(s).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
function fileBase() { return safeName(G.meta.date + '_vs_' + G.teams[THEM()].name); }
async function saveFile(filename, blob) {
  if (dl) {
    try { await dl.save({ filename, data: blob }); toast('저장했습니다: ' + filename); return true; }
    catch (e) { if (e && e.code === 'declined') { toast('저장을 취소했습니다'); return true; } if (e && e.code === 'rate_limited') { toast('잠시 후 다시 눌러 주세요'); return true; } }
  }
  if (inArtifact()) return false;
  try {
    const u = URL.createObjectURL(blob), x = document.createElement('a');
    x.href = u; x.download = filename; document.body.appendChild(x); x.click(); x.remove();
    setTimeout(() => URL.revokeObjectURL(u), 5000); toast('저장했습니다: ' + filename); return true;
  } catch (e) { return false; }
}
function xpHead(title) {
  const m = G.meta, a = BS.total(S.runs[0]), b = BS.total(S.runs[1]);
  return '<div class="xph"><b>' + esc(G.teams[US()].name) + ' vs ' + esc(G.teams[THEM()].name) + ' · ' + esc(title) + '</b><span>' + esc(m.date) + (m.time ? ' ' + esc(m.time) : '') + ' · ' + (US() ? '말공' : '초공') + (m.comp ? ' · ' + esc(m.comp.name + (m.comp.stage ? ' ' + m.comp.stage : '')) : '') + (m.league ? ' · ' + esc(m.league) : '') + ' · ' + esc(G.teams[0].name) + ' ' + a + ' : ' + b + ' ' + esc(G.teams[1].name) + (S.over ? ' (종료)' : ' (진행 중)') + '</span></div>';
}
function pitSummaryHTML(f) {
  const er = G.meta.er || {};
  return '<table class="ps"><thead><tr><th class="l">투수</th><th>이닝</th><th>실점</th><th>자책</th><th>평균자책(7)</th><th>S</th><th>B</th><th>T</th><th>4사구</th><th>K</th><th>H</th></tr></thead><tbody>' +
    S.pit[f].map((p, i) => '<tr><td class="nm">' + esc(BS.pLabel(p)) + '</td><td>' + ip(p.outs) + '</td><td>' + p.R + '</td><td>' + erOf(G, f, i, p) + '</td><td>' + era7(erOf(G, f, i, p), p.outs) + '</td><td>' + p.PS + '</td><td>' + p.PB + '</td><td><b>' + p.NP + '</b></td><td>' + (p.BB + p.HBP) + '</td><td>' + p.SO + '</td><td>' + p.H + '</td></tr>').join('') + '</tbody></table>';
}
function buildExport(kind) {
  exporting = true;
  let body;
  try {
    body = isKBO() ? (kind === 'off' ? xpHead(G.teams[US()].name + ' 공격 기록지 (KBO 공식 표기)') + kboSheet(US()) : xpHead(G.teams[THEM()].name + ' 공격 기록지 · 우리 투수 (KBO 공식 표기)') + kboSheet(THEM()))
      : kind === 'off' ? xpHead('공격 시트') + offSheet(US())
      : xpHead('수비 시트 · 투수 기록') + defSheet(THEM()) + '<h3>투수 요약</h3>' + pitSummaryHTML(US()) + (G.meta.defNote ? '<h3>수비 코멘트</h3><p class="xpn">' + esc(G.meta.defNote) + '</p>' : '');
  } finally { exporting = false; }
  const box = document.createElement('div'); box.className = 'xpbox'; box.innerHTML = body; return box;
}
async function makeImage(kind) {
  const h2c = await loadLib('html2canvas');
  const box = buildExport(kind); document.body.appendChild(box);
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; const c = await h2c(box, { scale: 2, backgroundColor: '#ffffff', logging: false }); return await new Promise(r => c.toBlob(r, 'image/png')); }
  finally { box.remove(); }
}
async function exportImage(kind, btn) {
  const lbl = btn && btn.textContent; if (btn) { btn.disabled = true; btn.textContent = '만드는 중…'; }
  try {
    const blob = await makeImage(kind), name = fileBase() + (kind === 'off' ? '_공격시트' : '_수비시트') + (isKBO() ? '_KBO공식' : '') + '.png';
    const ok = await saveFile(name, blob);
    const url = URL.createObjectURL(blob);
    $('xpPrev').innerHTML = '<p class="small">' + (ok ? '저장 창이 안 떴다면 ' : '이 화면에서는 파일로 저장할 수 없어요. ') + '아래 이미지를 길게 눌러 사진에 저장하거나 공유하세요.</p><img alt="' + (kind === 'off' ? '공격 시트' : '수비 시트') + ' 이미지" src="' + url + '">';
  } catch (e) { toast('이미지를 만들지 못했습니다(인터넷 연결 확인)'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = lbl; } }
}
async function exportXlsx(btn) {
  const lbl = btn && btn.textContent; if (btn) { btn.disabled = true; btn.textContent = '만드는 중…'; }
  try {
    const X = await loadLib('ExcelJS'), wb = new X.Workbook();
    const thin = { style: 'thin', color: { argb: 'FF9AA5A0' } }, border = { top: thin, left: thin, bottom: thin, right: thin };
    const head = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F1EA' } };
    const sheet = (name, rows, opt) => {
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: opt.fx || 0, ySplit: opt.fy || 0 }] });
      rows.forEach(r => ws.addRow(r));
      ws.eachRow((row, i) => row.eachCell({ includeEmpty: false }, c => {
        c.alignment = { vertical: 'middle', horizontal: typeof c.value === 'number' ? 'center' : 'left', wrapText: true };
        if (!opt.plain || !opt.plain.includes(i)) c.border = border;
        if ((opt.heads || []).includes(i)) { c.fill = head; c.font = { bold: true }; }
      }));
      ws.columns.forEach((col, i) => { let w = 6; col.eachCell({ includeEmpty: false }, c => { w = Math.max(w, Math.min(40, String(c.value == null ? '' : c.value).length * 1.6 + 2)); }); col.width = (opt.widths && opt.widths[i]) || w; });
      return ws;
    };
    const m = G.meta, N = Math.max(1, S.runs[0].length, S.runs[1].length);
    const info = [[G.teams[US()].name + ' vs ' + G.teams[THEM()].name], ['날짜', m.date + (m.time ? ' ' + m.time : ''), '공격', US() ? '말공' : '초공', '대회', m.comp ? m.comp.name + (m.comp.stage ? ' ' + m.comp.stage : '') : '', '라운드', m.league || ''], []];
    const line = [['팀'].concat(Array.from({ length: N }, (_, i) => (i + 1) + '회'), ['R', 'H', 'E', 'B'])].concat([0, 1].map(t => [G.teams[t].name].concat(Array.from({ length: N }, (_, i) => S.runs[t][i] == null ? '' : S.runs[t][i]), [BS.total(S.runs[t]), S.hits[t], S.errs[t], S.bb4[t]])));
    const off = offTable(US());
    const w1 = sheet('공격 시트', info.concat(line, [[]], off), { heads: [4, 8], plain: [1, 2, 3, 7], fy: 8, fx: 3 });
    w1.getCell('A1').font = { bold: true, size: 14 };
    const def = defTable(THEM());
    const w2 = sheet('수비 시트', info.concat(def), { heads: [4, 4 + def.findIndex(r => r[0] === '투수')], plain: [1, 2, 3], fy: 4, fx: 2 });
    w2.getCell('A1').font = { bold: true, size: 14 };
    sheet('타자 기록', batTable(), { heads: [1], fy: 1 });
    sheet('투수 기록', pitTable(), { heads: [1], fy: 1 });
    sheet('플레이 로그', logTable(), { heads: [1], fy: 1, widths: [8, 12, 60, 30] });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const ok = await saveFile(fileBase() + '_기록.xlsx', blob);
    if (!ok) toast('이 화면에서는 파일 저장이 안 됩니다. Claude에 로그인해 열거나 독립 실행판을 쓰세요');
  } catch (e) { toast('엑셀을 만들지 못했습니다(인터넷 연결 확인)'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = lbl; } }
}
function openExport(ended) {
  if (!G) return;
  openSheet(ended ? '경기 종료 · 기록 내보내기' : '기록 내보내기', G.teams[0].name + ' ' + BS.total(S.runs[0]) + ' : ' + BS.total(S.runs[1]) + ' ' + G.teams[1].name + ' · 표 형태 그대로 이미지와 엑셀로 저장합니다. 이미지는 아래에서 고른 표기로 만들어집니다(엑셀은 팀 표기).',
    '<div class="row" style="margin-bottom:10px"><span class="small">이미지 표기</span>' + noteTg() + '</div><div class="exp"><button class="btn pri" id="xpOff">공격 시트 이미지</button><button class="btn pri" id="xpDef">수비 시트 이미지</button><button class="btn pri" id="xpX">엑셀(.xlsx) 저장</button></div><div id="xpPrev" class="xpprev"></div><div class="foot"><button class="btn" data-close>닫기</button><span></span></div>');
  $('xpOff').onclick = e => exportImage('off', e.currentTarget);
  $('xpDef').onclick = e => exportImage('def', e.currentTarget);
  $('xpX').onclick = e => exportXlsx(e.currentTarget);
}

/* ---------- 로그 ---------- */
function renderLog() {
  if (!G) { $('log').innerHTML = '<li class="small">경기를 먼저 고르세요.</li>'; return; }
  const S0 = S; if (ed) S = BS.replay(G);
  try {
  let h = '', lastHalf = '';
  S.log.forEach(l => {
    if (l.kind === 'half') return;
    if (l.half && l.half !== lastHalf) { h += '<li class="half">' + esc(l.half) + '</li>'; lastHalf = l.half; }
    let sym = l.sym || '';
    if (isKBO() && l.kind === 'pa') { const c = S.cells.find(x => x.ev === l.i); if (c) sym = kboText(c); }
    else if (isKBO() && l.kind === 'run') { const ev = G.events[l.i]; if (ev) sym = runSym(ev.code) + (ev.fld ? dsh(ev.fld) : ''); }
    h += '<li><span class="s">' + esc(sym) + '</span><span>' + esc(l.text) + (l.outs != null ? ' <span class="small">(' + l.outs + '아웃)</span>' : '') +
      (l.memo ? '<span class="mm">' + esc(l.memo) + '</span>' : '') + (l.i != null ? '<button class="ed" data-i="' + l.i + '">메모 ' + (l.memo ? '수정' : '추가') + '</button><button class="ed" data-ei="' + l.i + '">편집</button>' : '') + '</span></li>';
  });
  $('log').innerHTML = (ed ? '<li class="half">편집 중 · 기록 화면에서 편집 지점 앞까지의 상태를 보고 있습니다</li>' : '') + (h || '<li class="small">아직 기록이 없습니다.</li>');
  } finally { S = S0; }
}
$('log').addEventListener('click', e => {
  const be = e.target.closest('[data-ei]'); if (be) { guard(G, () => editMenu(+be.dataset.ei)); return; }
  const b = e.target.closest('[data-i]'); if (!b) return;
  guard(G, () => logMemo(b));
});
function logMemo(b) {
  const ev = G.events[+b.dataset.i], key = ev.t === 'memo' ? 'text' : 'memo';
  openSheet('메모 ' + evName(ev), '', '<textarea id="lM">' + esc(ev[key] || '') + '</textarea><div class="foot"><button class="btn" data-close>닫기</button><button class="btn pri" id="lOk">저장</button></div>');
  $('lOk').onclick = () => { const v = $('lM').value.trim(); if (v) ev[key] = v; else if (key === 'memo') delete ev.memo; save(G); closeSheet(); renderAll(); };
}

/* ---------- 용어집 ---------- */
function renderGloss() {
  $('glNote').innerHTML = noteTg();
  if ($('gl').dataset.done) return;
  $('posg').innerHTML = FPOS.map(([n, k]) => '<div><b>' + n + '</b>' + esc(BS.POS[n]) + '</div>').join('');
  $('gl').innerHTML = '<thead><tr><th class="l">팀 표기</th><th class="l">KBO 공식</th><th class="l">명칭</th><th class="l">언제·어떻게</th><th class="l">공식 표기 설명</th><th>타수</th></tr></thead><tbody>' +
    BS.CODES.map(d => '<tr><td><b>' + esc(d.sym) + '</b></td><td><b>' + esc(KBO_SYM[d.c][0]) + '</b></td><td>' + esc(d.ko) + '</td><td>' + esc(d.desc) + '</td><td>' + esc(KBO_SYM[d.c][1]) + '</td><td>' + (d.ab ? '포함' : '제외') + '</td></tr>').join('') + '</tbody>';
  $('gl2').innerHTML = '<thead><tr><th class="l">팀 표기</th><th class="l">KBO 공식</th><th class="l">명칭</th><th class="l">설명</th></tr></thead><tbody>' +
    BS.RUNS.map(d => '<tr><td><b>' + esc(d.sym) + '</b></td><td><b>' + esc(KBO_RUN[d.c][0]) + '</b></td><td>' + esc(d.ko) + '</td><td>' + esc(d.desc) + ' · ' + esc(KBO_RUN[d.c][1]) + '</td></tr>').join('') + '</tbody>';
  $('kboEx').innerHTML = kboSamples();
  $('errList').innerHTML = ['한 이닝에 아웃 4개 이상', '낫아웃 불성립(1루 주자 있음 + 2아웃 미만)인데 낫아웃 생존·아웃 기록', '한 베이스에 주자 2명, 주자 역주행, 앞 주자 추월', '볼넷·사구에서 밀려나는 주자가 진루하지 않음', '2아웃 희생플라이, 득점 없는 희생플라이, 주자 없는 희생번트', '병살·삼중살인데 아웃 수나 주자 수가 맞지 않음', '홈런인데 홈인하지 않은 주자', '아웃 기록인데 타자가 살아 있음(→ 실책·야수선택으로)', '득점보다 많은 타점, 주자 없는데 도루·폭투']
    .map(x => '<li>' + esc(x) + '</li>').join('');
  $('gl').dataset.done = 1;
}

/* ---------- 경기 목록 · 새 경기 ---------- */
/* ---------- 대회·폴더 ---------- */
const COMPS = [{ name: 'SBC', type: '리그', stage: '정규리그' }, { name: '킹고배', type: '토너먼트', stage: '본선' }, { name: '하계교류전', type: '토너먼트', stage: '본선' }, { name: '연습경기', type: '기타', stage: '' }, { name: '청백전', type: '기타', stage: '' }];
const STAGES = ['정규리그', '플레이오프', '예선', '본선', '결승', ''];
const stageLabel = s => s || '구분 없음';
const compOf = g => (g.meta.comp && g.meta.comp.name) || '미분류';
const stageOf = g => (g.meta.comp && g.meta.comp.stage) || '';
const seasonOf = g => (g.meta.date || '').slice(0, 4) || '연도 없음';
const OFFICIAL_NOT = ['연습경기', '청백전', '미분류'];
function compNames() { const s = COMPS.map(c => c.name); Object.values(games).forEach(g => { const n = compOf(g); if (n !== '미분류' && !s.includes(n)) s.push(n); }); return s; }
function compOptions(sel) { return compNames().map(n => { const c = COMPS.find(x => x.name === n); return '<option value="' + esc(n) + '"' + (n === sel ? ' selected' : '') + '>' + esc(n) + (c ? ' (' + c.type + ')' : '') + '</option>'; }).join('') + '<option value="__new">직접 입력…</option>'; }
function stageOptions(sel) { return STAGES.map(s => '<option value="' + esc(s) + '"' + (s === sel ? ' selected' : '') + '>' + esc(stageLabel(s)) + '</option>').join(''); }
function defaultStage(name) { const c = COMPS.find(x => x.name === name); return c ? c.stage : ''; }
function fillCompForm() {
  if ($('ngComp').options.length) return;
  $('ngComp').innerHTML = compOptions('SBC'); $('ngStage').innerHTML = stageOptions('정규리그');
}
$('ngComp').onchange = () => { const v = $('ngComp').value; $('ngCompXL').hidden = v !== '__new'; if (v !== '__new') $('ngStage').value = defaultStage(v); };
function gameResult(S, g) { const us = g.us || 0, rf = BS.total(S.runs[us]), ra = BS.total(S.runs[1 - us]); return { rf, ra, r: !S.over ? '' : rf > ra ? '승' : rf < ra ? '패' : '무' }; }
let openFolds = null;
function renderGames() {
  $('storeNote').textContent = fbMode ? (fbUser ? '팀 서버에 저장됩니다(' + fbUser.email + '). 팀원 기기에도 바로 보입니다. 한 경기는 한 기기에서만 기록하세요.' : '로그인하지 않아 이 기기에만 저장됩니다. 위쪽의 저장 상태 버튼을 눌러 로그인하세요.') : db ? '팀 공유 저장소에 저장됩니다. 이 페이지를 공유받은 팀원도 같은 목록을 봅니다. 한 경기는 한 기기에서만 기록하세요.' : '지금은 이 기기(브라우저)에만 저장됩니다. 경기가 끝나면 각 경기의 "보내기"를 눌러 복사한 내용을 기록 담당에게 카톡 등으로 보내 주세요. 받은 사람은 "백업 불러오기"에 붙여 넣으면 됩니다.';
  if (window.APP_VERSION) $('storeNote').textContent += ' · 앱 버전 ' + window.APP_VERSION;
  fillCompForm();
  const list = Object.values(games).sort((a, b) => (b.meta.date || '').localeCompare(a.meta.date || '') || (b.updated || 0) - (a.updated || 0));
  if (!list.length) { $('games').innerHTML = '<li class="small">저장된 경기가 없습니다.</li>'; if (!$('ngDate').value) $('ngDate').value = today(); return; }
  const folders = new Map();
  list.forEach(g => { const k = seasonOf(g) + '|' + compOf(g); if (!folders.has(k)) folders.set(k, []); folders.get(k).push(g); });
  if (!openFolds) openFolds = new Set([...folders.keys()].slice(0, 2));
  $('games').innerHTML = [...folders].map(([k, gs]) => {
    const [season, comp] = k.split('|'); let W = 0, L = 0, D = 0;
    const items = gs.map(g => {
      const s = rep(g), us = g.us || 0, res = gameResult(s, g); if (res.r === '승') W++; if (res.r === '패') L++; if (res.r === '무') D++;
      const st = stageOf(g), vd = videoOf(g);
      const live = lockedByOther(g) && !s.over && Date.now() - (g.lock.at || 0) < 30 * 60000;
      return '<li class="' + (G && g.id === G.id ? 'cur' : '') + '"><div class="t"><b>' + (live ? '<span class="chip po">기록 중 · ' + esc(g.lock.who || '다른 기기') + '</span>' : '') + (st ? '<span class="chip' + (st !== '정규리그' && st !== '예선' ? ' po' : '') + '">' + esc(st) + '</span>' : '') + esc(g.meta.date) + ' vs ' + esc(g.teams[1 - us].name) + (g.demo ? ' · 예시' : '') + '</b><span class="small">' + (us ? '말공' : '초공') + (g.meta.league ? ' · ' + esc(g.meta.league) : '') + ' · ' + res.rf + ' : ' + res.ra + ' ' + (s.over ? res.r : BS.halfLabel(s.inning, s.half) + ' 진행 중') + (x => x && x.name ? ' · ' + x.lab + ' ' + esc(x.name) : '')(decOf(g, s)) + '</span></div>' +
        '<button class="btn pri" data-open="' + esc(g.id) + '">열기</button>' + (vd ? vidLink(vd, '', '영상') : '') + (g.demo ? '' : '<button class="btn" data-send="' + esc(g.id) + '">보내기</button>') + '<button class="btn" data-comp="' + esc(g.id) + '">대회 변경</button><button class="btn" data-del="' + esc(g.id) + '">삭제</button></li>';
    }).join('');
    return '<li style="display:block;border:0;padding:0"><details class="fold" data-fold="' + esc(k) + '"' + (openFolds.has(k) ? ' open' : '') + '><summary><b>' + esc(season) + ' · ' + esc(comp) + '</b><span class="rec">' + gs.length + '경기 · ' + W + '승 ' + L + '패' + (D ? ' ' + D + '무' : '') + '</span><button class="btn" data-foldstat="' + esc(k) + '">누적 보기</button></summary><ul class="gl">' + items + '</ul></details></li>';
  }).join('');
  $('games').querySelectorAll('details.fold').forEach(d => d.ontoggle = () => { d.open ? openFolds.add(d.dataset.fold) : openFolds.delete(d.dataset.fold); });
  if (!$('ngDate').value) $('ngDate').value = today();
}
function openCompEdit(g) {
  openSheet('대회 변경', g.meta.date + ' vs ' + g.teams[1 - (g.us || 0)].name + ' · 어느 폴더에 모을지 정합니다.',
    '<div class="sec"><b>대회</b><select id="ceC">' + compOptions(compOf(g) === '미분류' ? 'SBC' : compOf(g)) + '</select></div><div class="sec" id="ceXL" hidden><b>대회 이름</b><input id="ceX"></div>' +
    '<div class="sec"><b>단계</b><select id="ceS">' + stageOptions(stageOf(g)) + '</select></div><div class="sec"><b>라운드·메모</b><input id="ceL" value="' + esc(g.meta.league || '') + '"></div>' +
    '<div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="ceOk">저장</button></div>');
  $('ceC').onchange = () => { const v = $('ceC').value; $('ceXL').hidden = v !== '__new'; if (v !== '__new') $('ceS').value = defaultStage(v); };
  $('ceOk').onclick = () => {
    const n = $('ceC').value === '__new' ? $('ceX').value.trim() : $('ceC').value; if (!n) { $('ceX').focus(); return; }
    g.meta.comp = { name: n, stage: $('ceS').value }; g.meta.league = $('ceL').value.trim(); save(g); closeSheet(); renderAll(); toast(n + ' 폴더로 옮겼습니다');
  };
}

/* ---------- 스프레이 차트 ----------
   타구 위치는 기록된 방향·수비 번호(첫 번째로 공을 잡은 수비수)와 타구 종류로 추정합니다.
   좌표: 홈플레이트 기준 각도(0 = 중견수 방향, + = 우익수 쪽)와 거리(피트) */
/* 우리 구장: 성균관대 운동장. 항공사진의 실측 거리(좌 66.5m, 가장 깊은 우중간 101.4m, 우 82.9m)로 축척을 구해 담장과 축구장 선을 딴 것.
   좌표는 피트, 홈 = (0,0), 두 파울라인의 가운데 = +y */
const FIELD = {
  p: [[-23,4],[-66,51],[-109,92],[-150,136],[-155,155],[-137,173],[-118,195],[-100,214],[-80,235],[-53,257],[-25,276],[20,299],[51,316],[62,326],[88,300],[124,265],[163,227],[193,191],[197,187],[178,166],[123,114],[55,48],[0,-5],[-7,-11]],
  soc: [[[60,317],[-131,132],[-5,2],[187,187]],[[-20,20],[16,56],[-76,149],[-115,113]],[[77,298],[39,262],[131,168],[169,204]],[[-46,45],[-35,56],[-76,99],[-88,88]],[[102,272],[90,261],[131,218],[143,229]],[[-36,224],[91,94]]], c: [28,159], cr: 30
};
function fenceDist(th) {
  const P = FIELD.p, d = [Math.sin(th * Math.PI / 180), Math.cos(th * Math.PI / 180)]; let best = 0;
  P.forEach((p, i) => {
    const q = P[(i + 1) % P.length], e = [q[0] - p[0], q[1] - p[1]], den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) return;
    const t = (p[0] * e[1] - p[1] * e[0]) / den, s = (p[0] * d[1] - p[1] * d[0]) / den;
    if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t);
  });
  return best || 250;
}
/* 수비 위치: 내야는 [각도, 피트], 외야는 [각도, 담장까지 거리의 비율] */
const SP_POS = { 1: [0, 60], 2: [0, 18], 3: [36, 95], 4: [14, 135], 5: [-36, 95], 6: [-14, 135], 7: [-27, 0.72], 8: [0, 0.74], 9: [27, 0.72] };
const SP_KIND = { '1B': ['단타', '#b8623f'], '2B': ['2루타', '#6a62a6'], '3B': ['3루타', '#c39a3a'], 'HR': ['홈런', '#a9466f'], OUT: ['아웃', '#85858b'], ROE: ['실책·야수선택', '#5a8ea3'] };
const SP_BALL = ['1B', '2B', '3B', 'HR', 'GO', 'FO', 'LO', 'FF', 'IFF', 'SH', 'SF', 'DP', 'TP', 'FC', 'E'];
function spHash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; }
function spPoint(code, fld, key) {
  const f = +(String(fld || '').match(/\d/) || [0])[0];
  if (!f) return null;
  const of = f >= 7, j1 = spHash(key) - 0.5, j2 = spHash(key + 'r') - 0.5;
  let th = SP_POS[f][0], rr;
  const fr = x => fenceDist(th) * x;
  if (code === '2B' || code === '3B') th = th * 1.25;
  th += j1 * (of || ['2B', '3B', 'HR'].includes(code) ? 16 : 9);
  if (code !== 'FF') th = Math.max(-43, Math.min(43, th));
  if (code === '1B') rr = of ? Math.max(165 + j2 * 14, fr(0.64 + j2 * 0.2)) : SP_POS[f][1] * (0.95 + j2 * 0.14);
  else if (code === '2B') rr = fr(0.86 + j2 * 0.1);
  else if (code === '3B') rr = fr(0.93 + j2 * 0.06);
  else if (code === 'HR') rr = fr(1.07 + Math.abs(j2) * 0.08);
  else if (code === 'FF') { th = f === 2 ? (j1 < 0 ? -62 : 62) : (SP_POS[f][0] < 0 ? -51 : 51) + j1 * 3; rr = f === 2 ? 30 + j2 * 10 : of ? 150 + j2 * 40 : 75 + j2 * 25; }
  else if (of) rr = Math.max(165 + j2 * 14, fr((code === 'LO' ? 0.62 : ['FO', 'SF', 'IFF'].includes(code) ? SP_POS[f][1] : 0.5) + j2 * 0.12));
  else rr = SP_POS[f][1] * ((['FO', 'SF', 'IFF'].includes(code) ? 1.12 : code === 'LO' ? 1.05 : 1) + j2 * 0.14);
  return { th, rr };
}
function sprayData(list, mode, who) {
  const pts = [], noDir = { n: 0 };
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, t = mode === 'bat' ? us : 1 - us;
    S.cells.forEach(c => {
      if (c.t !== t || !SP_BALL.includes(c.code)) return;
      const bat = (S.slots[t][c.s][c.pi] || {}).name || '';
      const pit = S.pit[1 - t][(S.seg[t][c.seg] || {}).p || 0] || {};
      if (who && (mode === 'bat' ? bat : pit.name) !== who) return;
      const ev = g.events[c.ev] || {}, p = spPoint(c.code, ev.fld, g.id + ':' + c.id);
      const kind = ['1B', '2B', '3B', 'HR'].includes(c.code) ? c.code : ['E', 'FC'].includes(c.code) ? 'ROE' : 'OUT';
      if (!p) { if (kind !== 'OUT' && kind !== 'ROE') noDir.n++; return; }
      pts.push(Object.assign(p, { kind, code: c.code, text: c.text, f: +(String(ev.fld).match(/\d/) || [0])[0], tip: g.meta.date + ' vs ' + g.teams[1 - us].name + ' · ' + c.inn + '회 · ' + (mode === 'bat' ? bat : (c.s + 1) + '번 타자 / 투수 ' + (pit.name || '')) + ' · ' + c.text }));
    });
  });
  return { pts, noDir: noDir.n };
}
function sprayNames(list, mode) {
  const s = new Set();
  list.forEach(g => { const S = rep(g), us = g.us || 0; if (mode === 'bat') S.slots[us].forEach(a => a.forEach(p => s.add(p.name))); else S.pit[us].forEach(p => { if (p.BF) s.add(p.name); }); });
  return [...s];
}
function sprayField(pts) {
  const k = 0.95, X0 = -190, Y0 = 385;
  const px = ([x, y]) => [((x - X0) * k).toFixed(1), ((Y0 - y) * k).toFixed(1)];
  const P = (th, r) => px([r * Math.sin(th * Math.PI / 180), r * Math.cos(th * Math.PI / 180)]);
  const poly = (ps, attrs) => '<polygon points="' + ps.map(p => px(p).join(',')).join(' ') + '" ' + attrs + '/>';
  const line = (p, q, attrs) => { const [a1, b1] = px(p), [a2, b2] = px(q); return '<line x1="' + a1 + '" y1="' + b1 + '" x2="' + a2 + '" y2="' + b2 + '" ' + attrs + '/>'; };
  const fl = [fenceDist(-45) * Math.sin(-Math.PI / 4), fenceDist(-45) * Math.cos(Math.PI / 4)], fr = [fenceDist(45) * Math.sin(Math.PI / 4), fenceDist(45) * Math.cos(Math.PI / 4)];
  // 축구장 표시(흐리게)
  const soc = 'fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="1.2"', [ccx, ccy] = px(FIELD.c);
  let h = '<svg viewBox="0 0 390 400" class="spsvg" role="img" aria-label="스프레이 차트 · 성균관대 운동장">' +
    poly(FIELD.p, 'fill="var(--spgrass)" stroke="var(--spline)" stroke-width="2" stroke-linejoin="round"') +
    FIELD.soc.map(l => l.length === 2 ? line(l[0], l[1], soc) : poly(l, soc)).join('') + '<circle cx="' + ccx + '" cy="' + ccy + '" r="' + (FIELD.cr * k).toFixed(1) + '" ' + soc + '/>';
  const dirt = [[0, 0]]; for (let th = -45; th <= 45; th += 5) dirt.push([150 * Math.sin(th * Math.PI / 180), 150 * Math.cos(th * Math.PI / 180)]);
  const b1 = [63.6, 63.6], b2 = [0, 127.3], b3 = [-63.6, 63.6];
  h += poly(dirt, 'fill="var(--spdirt)"') + poly([[0, 0], b1, b2, b3], 'fill="var(--spgrass)" stroke="#fff" stroke-width="1.2"') +
    line([0, 0], fl, 'stroke="#fff" stroke-width="1.6"') + line([0, 0], fr, 'stroke="#fff" stroke-width="1.6"');
  const [mx, my] = px([0, 60]), [hx, hy] = px([0, 0]);
  h += '<circle cx="' + mx + '" cy="' + my + '" r="4" fill="var(--spdirt)" stroke="#fff"/>' +
    [b1, b2, b3].map(p => { const [x, y] = px(p); return '<rect x="' + (x - 3.5) + '" y="' + (y - 3.5) + '" width="7" height="7" fill="#fff" transform="rotate(45 ' + x + ' ' + y + ')"/>'; }).join('') +
    '<path d="M' + (hx - 5) + ' ' + (hy - 4) + 'h10v4l-5 4l-5-4z" fill="#fff"/>';
  const order = { OUT: 0, ROE: 1, '1B': 2, '2B': 3, '3B': 4, HR: 5 };
  pts.slice().sort((a, b) => order[a.kind] - order[b.kind]).forEach(p => {
    const [x, y] = P(p.th, p.rr), col = SP_KIND[p.kind][1], hollow = p.kind === 'OUT';
    h += '<circle class="spd" data-tip="' + esc(p.tip) + '" cx="' + x + '" cy="' + y + '" r="' + (hollow ? 4.6 : 5.4) + '" fill="' + (hollow ? 'none' : col) + '" stroke="' + (hollow ? col : 'rgba(0,0,0,.55)') + '" stroke-width="' + (hollow ? 1.8 : 1) + '"><title>' + esc(p.tip) + '</title></circle>';
  });
  return h + '</svg>';
}
const spState = {};
function renderSpray(list, boxId, fixed) {
  const box = $(boxId || 'spray'); if (!box) return;
  const st = spState[box.id] || (spState[box.id] = { mode: fixed ? fixed.mode : 'bat', who: fixed ? fixed.who : '', outs: true });
  if (fixed) { st.who = fixed.who; if (!fixed.modes.includes(st.mode)) st.mode = fixed.modes[0]; }
  const q = sel => box.querySelector(sel);
  const names = fixed ? [] : sprayNames(list, st.mode); if (!fixed && st.who && !names.includes(st.who)) st.who = '';
  const { pts: all, noDir } = sprayData(list, st.mode, st.who), pts = st.outs ? all : all.filter(p => p.kind !== 'OUT' && p.kind !== 'ROE');
  const cnt = k => all.filter(p => p.kind === k).length;
  const zone = z => pts.filter(p => (z === 'L' ? [5, 6, 7] : z === 'C' ? [1, 2, 8] : [3, 4, 9]).includes(p.f)).length;
  const tot = pts.length || 1, outs = all.filter(p => p.kind === 'OUT'), oc = c => outs.filter(p => c.includes(p.code)).length;
  const bar = (lab, n, d) => '<div class="spbar"><span>' + lab + '</span><i><b style="width:' + Math.round(n / (d || tot) * 100) + '%"></b></i><em>' + n + (d ? '' : ' · ' + Math.round(n / tot * 100) + '%') + '</em></div>';
  const modes = fixed ? fixed.modes : ['bat', 'pit'], ML = { bat: fixed ? '타구' : '우리 타자 타구', pit: fixed ? '피타구(투수)' : '우리 투수 피타구' };
  box.innerHTML = '<div class="row" style="margin-bottom:8px">' + (modes.length > 1 ? '<div class="tg sp-mode">' + modes.map(m => '<button data-sm="' + m + '" aria-pressed="' + (st.mode === m) + '">' + ML[m] + '</button>').join('') + '</div>' : '') +
    (fixed ? '' : '<select class="sp-who" aria-label="선수" style="min-height:44px;font-size:17px;border:1px solid var(--line);border-radius:10px;padding:8px 12px;background:var(--card)"><option value="">' + (st.mode === 'bat' ? '타자 전체' : '투수 전체') + '</option>' + names.map(n => '<option' + (n === st.who ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>') +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="sp-outs"' + (st.outs ? ' checked' : '') + ' style="width:20px;height:20px">아웃·실책 타구도 표시</label></div>' +
    (all.length || noDir ? '' : '<p class="small">이 범위에 방향이 기록된 타구가 없습니다.</p>') +
    '<div class="spwrap"><div class="spchart sp-chart">' + sprayField(pts) +
    '<div class="splg">' + ['1B', '2B', '3B', 'HR', 'ROE', 'OUT'].filter(k => st.outs || !['OUT', 'ROE'].includes(k)).map(k => '<span><i style="' + (k === 'OUT' ? 'border:2px solid ' + SP_KIND[k][1] : 'background:' + SP_KIND[k][1]) + '"></i>' + SP_KIND[k][0] + ' ' + cnt(k) + '</span>').join('') + '</div></div>' +
    '<div class="spside"><b>방향</b>' + bar('좌측 (5·6·7)', zone('L')) + bar('중앙 (1·2·8)', zone('C')) + bar('우측 (3·4·9)', zone('R')) +
    (st.outs && outs.length ? '<b style="margin-top:12px">아웃 타구 종류</b>' + bar('땅볼', oc(['GO', 'DP', 'TP', 'SH']), outs.length) + bar('뜬공', oc(['FO', 'FF', 'IFF', 'SF']), outs.length) + bar('직선타', oc(['LO']), outs.length) : '') +
    '<p class="small">점 위치는 기록한 방향·수비 번호와 타구 종류로 잡은 대략적인 위치입니다. 점을 누르면 어떤 타석인지 보입니다. 구장은 성균관대 운동장 실측(좌 66.5m · 가장 깊은 우중간 101.4m · 우 82.9m)입니다.' + (noDir ? ' 방향을 기록하지 않은 안타 ' + noDir + '개는 빠져 있습니다.' : '') + '</p>' +
    '<button class="btn sp-img">차트 이미지 저장</button></div></div>';
  if (q('.sp-mode')) q('.sp-mode').onclick = e => { const b = e.target.closest('[data-sm]'); if (!b) return; st.mode = b.dataset.sm; if (!fixed) st.who = ''; renderSpray(list, box.id, fixed); };
  if (q('.sp-who')) q('.sp-who').onchange = e => { st.who = e.target.value; renderSpray(list, box.id, fixed); };
  q('.sp-outs').onchange = e => { st.outs = e.target.checked; renderSpray(list, box.id, fixed); };
  q('.sp-chart').onclick = e => { const d = e.target.closest('.spd'); if (d) toast(d.dataset.tip); };
  q('.sp-img').onclick = async e => {
    const btn = e.currentTarget, lbl = btn.textContent; btn.disabled = true; btn.textContent = '만드는 중…';
    try {
      const h2c = await loadLib('html2canvas'), x = document.createElement('div'); x.className = 'xpbox';
      x.innerHTML = '<div class="xph"><b>스프레이 차트 · ' + esc(st.who || (st.mode === 'bat' ? '타자 전체' : '투수 전체')) + (st.mode === 'pit' ? ' (피타구)' : '') + '</b><span>' + esc(scopeLabel()) + '</span></div><div style="width:560px">' + q('.sp-chart').innerHTML + '</div>';
      document.body.appendChild(x); const c = await h2c(x, { scale: 2, backgroundColor: '#ffffff', logging: false }); x.remove();
      const blob = await new Promise(rs => c.toBlob(rs, 'image/png'));
      const ok = await saveFile(safeName('스프레이_' + (st.who || '전체') + (st.mode === 'pit' ? '_피타구' : '') + '_' + scopeLabel()) + '.png', blob);
      if (!ok) openSheet('스프레이 차트', '이미지를 길게 눌러 저장하세요.', '<img alt="스프레이 차트" style="max-width:100%" src="' + URL.createObjectURL(blob) + '"><div class="foot"><span></span><button class="btn" data-close>닫기</button></div>');
    } catch (er) { toast('이미지를 만들지 못했습니다(인터넷 연결 확인)'); }
    finally { btn.disabled = false; btn.textContent = lbl; }
  };
}

/* ---------- 타순별 성적 ---------- */
function orderSplit(list, name) {
  const by = {};
  list.forEach(g => {
    const S = rep(g), us = g.us || 0;
    const seen = new Set();
    S.batKeys.map(k => S.bat[k]).filter(b => b.t === us && b.name === name).forEach(b => {
      const o = by[b.s] || (by[b.s] = { s: b.s, name, G: 0, PA: 0, AB: 0, R: 0, H: 0, D: 0, T: 0, HR: 0, RBI: 0, BB: 0, HBP: 0, SO: 0, SB: 0, CS: 0, BRO: 0, SAC: 0, SF: 0 });
      if (!seen.has(b.s)) { o.G++; seen.add(b.s); }
      Object.keys(o).forEach(k => { if (!['s', 'name', 'G'].includes(k)) o[k] += b[k] || 0; });
    });
  });
  return Object.values(by).filter(o => o.PA).sort((x, y) => x.s - y.s);
}
const OS_M = [['AVG', '타율', 'var(--s1)'], ['OBP', '출루율', 'var(--s2)'], ['SLG', '장타율', 'var(--s3)'], ['OPS', 'OPS', 'var(--s4)']];
let osRows = [], osRO = null;
function drawOrderSplit() {
  const box = $('osChart'); if (!box || !osRows.length) return;
  const rows = osRows, val = (o, k) => Math.max(0, batVal(o, k));
  const top = Math.max(1, Math.ceil(Math.max(...rows.map(o => val(o, 'OPS'))) * 4) / 4);
  const L = 46, Bt = 42, Tp = 20, H = 270, W = Math.max(box.clientWidth || 600, L + 12 + rows.length * 68);
  const pw = W - L - 12, ph = H - Bt - Tp, gw = pw / rows.length, bw = Math.max(6, Math.min(18, (gw - 18) / 4 - 2));
  const y = v => Tp + ph - v / top * ph;
  let svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="ossvg" role="img" aria-label="타순별 타율·출루율·장타율·OPS">';
  for (let t = 0; t <= top + 1e-9; t += 0.25) svg += '<line x1="' + L + '" x2="' + (W - 12) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="osg"/><text x="' + (L - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" class="ost">' + t.toFixed(3).replace(/^0/, '') + '</text>';
  rows.forEach((o, i) => {
    const cx = L + gw * i + gw / 2, x0 = cx - (4 * bw + 3 * 2) / 2;
    OS_M.forEach(([k, lab, col], j) => {
      const v = val(o, k), x = x0 + j * (bw + 2), yy = y(v), hgt = Math.max(0, Tp + ph - yy), rr = Math.min(4, hgt, bw / 2), tip = (o.s + 1) + '번 타순 · ' + lab + ' ' + v.toFixed(3).replace(/^0/, '') + ' (' + o.PA + '타석)';
      svg += '<g class="osb" data-tip="' + esc(tip) + '"><rect x="' + (x - 1) + '" y="' + Tp + '" width="' + (bw + 2) + '" height="' + ph + '" fill="transparent"/>' +
        (hgt > 0 ? '<path d="M' + x + ' ' + (Tp + ph) + 'V' + (yy + rr) + 'q0 -' + rr + ' ' + rr + ' -' + rr + 'H' + (x + bw - rr) + 'q' + rr + ' 0 ' + rr + ' ' + rr + 'V' + (Tp + ph) + 'Z" fill="' + col + '"/>' : '') + '<title>' + esc(tip) + '</title></g>';
    });
    const ops = val(o, 'OPS');
    svg += '<text x="' + (x0 + 3 * (bw + 2) + bw / 2) + '" y="' + (y(ops) - 6) + '" text-anchor="middle" class="osv">' + ops.toFixed(3).replace(/^0/, '') + '</text>' +
      '<text x="' + cx + '" y="' + (H - Bt + 18) + '" text-anchor="middle" class="osx">' + (o.s + 1) + '번</text><text x="' + cx + '" y="' + (H - Bt + 34) + '" text-anchor="middle" class="ost">' + o.PA + '타석</text>';
  });
  box.innerHTML = svg + '<line x1="' + L + '" x2="' + (W - 12) + '" y1="' + (Tp + ph) + '" y2="' + (Tp + ph) + '" class="osa"/></svg>';
  box.querySelectorAll('.osb').forEach(g => g.onclick = () => toast(g.dataset.tip));
}
function orderSplitHTML(list, name) {
  osRows = orderSplit(list, name);
  const rows = osRows;
  if (!rows.length) return '';
  const tb = '<div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th>타순</th><th>경기</th><th>타석</th><th>타수</th><th>안타</th><th>홈런</th><th>타점</th><th>4사구</th><th>삼진</th><th>타율</th><th>출루율</th><th>장타율</th><th>OPS</th></tr></thead><tbody>' +
    rows.map(o => '<tr><td><b>' + (o.s + 1) + '번</b></td><td>' + o.G + '</td><td>' + o.PA + '</td><td>' + o.AB + '</td><td>' + o.H + '</td><td>' + o.HR + '</td><td>' + o.RBI + '</td><td>' + (o.BB + o.HBP) + '</td><td>' + o.SO + '</td>' + OS_M.map(([k]) => '<td>' + batText(o, k) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  return '<h3>타순별 성적</h3><div class="oswrap"><div class="oslg">' + OS_M.map(([, lab, col]) => '<span><i style="background:' + col + '"></i>' + lab + '</span>').join('') + '</div><div id="osChart" class="scroll"></div></div>' +
    (rows.some(o => o.PA < 10) ? '<p class="small">타석이 적은 타순(10타석 미만)은 한두 타석에 따라 숫자가 크게 흔들립니다. 막대 아래 타석 수를 함께 보세요.</p>' : '') + tb;
}

/* ---------- 선수 개별 기록 ---------- */
let plName = '';
function openPlayer(name) { plName = name; show('player'); window.scrollTo(0, 0); }
function playerGames(list, name) {
  const rows = [];
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, res = gameResult(S, g);
    const bats = S.batKeys.map(k => S.bat[k]).filter(b => b.t === us && b.name === name);
    const pits = S.pit[us].map((p, i) => [p, i]).filter(([p]) => p.name === name && (p.BF || p.outs || p.NP));
    if (!bats.length && !pits.length) return;
    const sum = k => bats.reduce((x, b) => x + (b[k] || 0), 0), B = {}; ['PA', 'AB', 'R', 'H', 'D', 'T', 'HR', 'RBI', 'BB', 'HBP', 'SO', 'SB', 'CS', 'BRO', 'SAC', 'SF'].forEach(k => B[k] = sum(k));
    const seq = S.cells.filter(c => c.t === us && (S.slots[us][c.s][c.pi] || {}).name === name).map(c => isKBO() ? kboText(c) : c.text);
    const P = { outs: 0, BF: 0, NP: 0, H: 0, HR: 0, BB: 0, HBP: 0, SO: 0, R: 0, ER: 0 };
    pits.forEach(([p, i]) => { ['outs', 'BF', 'NP', 'H', 'HR', 'BB', 'HBP', 'SO', 'R'].forEach(k => P[k] += p[k] || 0); P.ER += erOf(g, us, i, p); });
    rows.push({ g, res, bat: bats.length ? B : null, seq, pit: pits.length ? P : null, pos: [...new Set(S.slots[us].flatMap(a => a.filter(p => p.name === name).map(p => p.pos)).filter(Boolean))] });
  });
  return rows;
}
function renderPlayer() {
  const out = $('plOut'); if (!out) return;
  const list = filteredGames(), rows = playerGames(list, plName), A = aggregate(list);
  const b = A.bat.find(x => x.name === plName), p = A.pit.find(x => x.name === plName);
  const pos = [...new Set(rows.flatMap(r => r.pos))].join('·'), rp = rFind(plName);
  const k = (v, l) => '<div><b>' + v + '</b><span>' + l + '</span></div>';
  let h = '<div class="row" style="margin-top:14px"><button class="btn" id="plBack">← 누적 기록</button><span class="small">' + esc(scopeLabel()) + ' · 범위는 누적 탭에서 바꿀 수 있습니다</span></div>' +
    '<h2 style="font-size:clamp(30px,6vw,44px);margin:14px 0 2px">' + esc(plName) + (rp && rp.no ? ' <span style="color:var(--mute);font-weight:600">#' + esc(rp.no) + '</span>' : '') + '</h2><p class="small" style="margin:0">' + esc([rp && rp.pos ? '주 포지션 ' + rp.pos : '', rp ? handText(rp) : '', rp && rp.status && rp.status !== '활동' ? rp.status : ''].filter(Boolean).join(' · ')) + (rp ? ' · ' : '') + (pos ? '이 범위 포지션 ' + esc(pos) + ' · ' : '') + rows.length + '경기 출전 <button class="lnk" id="plEdit" style="min-height:0;padding:0 0 0 6px;font-weight:600">' + (rp ? '선수 정보 편집' : '선수단에 등록') + '</button></p>';
  if (!rows.length) { out.innerHTML = h + '<div class="empty"><p>이 범위에는 이 선수의 기록이 없습니다.</p></div>'; $('plBack').onclick = () => show('stats'); $('plEdit').onclick = () => openRosterEdit(rp ? plName : ''); return; }
  if (b && b.PA) {
    h += '<h3>타격</h3><div class="kpi">' + k(batText(b, 'AVG'), '타율') + k(batText(b, 'OBP'), '출루율') + k(batText(b, 'SLG'), '장타율') + k(batText(b, 'OPS'), 'OPS') + k(b.PA, '타석') + k(b.H, '안타') + k(b.HR, '홈런') + k(b.RBI, '타점') + k(b.SB, '도루') + '</div>';
  }
  if (p) {
    h += '<h3>투구</h3><div class="kpi">' + k(pitText(p, 'ERA'), '평균자책(7)') + k(p.W + '-' + p.L, '승-패') + k(pitText(p, 'IP'), '이닝') + k(pitText(p, 'WHIP'), 'WHIP') + k(p.SO, '삼진') + k(p.BB + p.HBP, '4사구') + k(p.H, '피안타') + k(p.R + '/' + pitText(p, 'ER'), '실점/자책') + '</div>';
  }
  h += rollingHTML(list, plName);
  h += orderSplitHTML(list, plName);
  const sitRows = paRows(list, 'us').filter(r => r.bat === plName);
  if (sitRows.length) h += '<h3>상황별 타격</h3>' + sitHTML(sitRows, plName);
  h += '<h3>타구 분포</h3><div id="plSpray"></div>';
  const cntOK = (p && countRows(list, 'pit', plName).length) || countRows(list, 'bat', plName).length;
  if (cntOK) h += '<h3>볼카운트</h3><div id="plCnt"></div>';
  h += '<h3>같은 투수·타자를 몇 번째 만날 때</h3><div id="plTto"></div>';
  const br = rows.filter(r => r.bat && r.bat.PA);
  if (br.length) h += '<h3>경기별 타격</h3><div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th class="l">날짜</th><th class="l">상대</th><th class="l">대회</th><th>타석</th><th>타수</th><th>안타</th><th>홈런</th><th>타점</th><th>득점</th><th>4사구</th><th>삼진</th><th>도루</th><th class="l">타석 결과</th></tr></thead><tbody>' +
    br.map(r => '<tr><td class="l">' + esc(r.g.meta.date) + '</td><td class="l">' + esc(r.g.teams[1 - (r.g.us || 0)].name) + ' <span class="small">' + r.res.rf + ':' + r.res.ra + ' ' + (r.res.r || '') + '</span></td><td class="l">' + esc(compOf(r.g) + (stageOf(r.g) ? ' ' + stageOf(r.g) : '')) + '</td><td>' + r.bat.PA + '</td><td>' + r.bat.AB + '</td><td>' + r.bat.H + '</td><td>' + r.bat.HR + '</td><td>' + r.bat.RBI + '</td><td>' + r.bat.R + '</td><td>' + (r.bat.BB + r.bat.HBP) + '</td><td>' + r.bat.SO + '</td><td>' + r.bat.SB + '</td><td class="l">' + esc(r.seq.join(', ')) + '</td></tr>').join('') + '</tbody></table></div>';
  const pr = rows.filter(r => r.pit);
  if (pr.length) h += '<h3>경기별 투구</h3><div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th class="l">날짜</th><th class="l">상대</th><th>승패</th><th>이닝</th><th>타자</th><th>투구수</th><th>피안타</th><th>4사구</th><th>삼진</th><th>실점</th><th>자책</th><th>평균자책(7)</th></tr></thead><tbody>' +
    pr.map(r => '<tr><td class="l">' + esc(r.g.meta.date) + '</td><td class="l">' + esc(r.g.teams[1 - (r.g.us || 0)].name) + '</td><td>' + (decMark(r.g, null, plName) || '-') + '</td><td>' + ip(r.pit.outs) + '</td><td>' + r.pit.BF + '</td><td>' + (r.pit.NP || '-') + '</td><td>' + r.pit.H + '</td><td>' + (r.pit.BB + r.pit.HBP) + '</td><td>' + r.pit.SO + '</td><td>' + r.pit.R + '</td><td>' + r.pit.ER + '</td><td>' + era7(r.pit.ER, r.pit.outs) + '</td></tr>').join('') + '</tbody></table></div>';
  out.innerHTML = h;
  $('plBack').onclick = () => show('stats');
  $('plEdit').onclick = () => { if (rp) openRosterEdit(plName); else { openRosterEdit(''); $('reN').value = plName; } };
  drawOrderSplit(); drawRolling();
  const rn = out.querySelector('.rl-n'); if (rn) onTg(out, 'rl-n', v => { rlState.n = +v; renderPlayer(); });
  renderTTO(list, 'plTto', { who: plName });
  if (cntOK) { renderCount(list, 'plCnt', { who: plName }); }
  if (!osRO && window.ResizeObserver) { let lw = 0; osRO = new ResizeObserver(en => { const w = Math.round(en[0].contentRect.width); if (w === lw) return; lw = w; if (view === 'player') { drawOrderSplit(); drawRolling(); } }); osRO.observe($('plOut')); }
  const modes = (b && b.PA ? ['bat'] : []).concat(p ? ['pit'] : []);
  renderSpray(list, 'plSpray', { who: plName, modes: modes.length ? modes : ['bat'] });
}

/* ---------- 공용: 재생 캐시 · 타석 단위 데이터 · 색 ---------- */
const RPC = new WeakMap();
function rep(g) { const n = (g.events || []).length, c = RPC.get(g); if (c && c.u === g.updated && c.n === n) return c.S; const S = BS.replay(g); RPC.set(g, { u: g.updated, n, S }); return S; }
const TBC = { '1B': 1, '2B': 2, '3B': 3, HR: 4 };
function paRows(list, side) {
  const out = [];
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, t = side === 'them' ? 1 - us : us, opp = g.teams[1 - us].name;
    S.cells.forEach(c => {
      if (c.t !== t) return;
      const d = BS.BY[c.code] || {}, p = S.slots[t][c.s][c.pi] || {}, sg = S.seg[t][c.seg] || {}, pit = S.pit[1 - t][sg.p != null ? sg.p : c.pp] || {};
      out.push({ g, c, bat: p.name || '', pit: pit.name || '', AB: d.ab ? 1 : 0, H: d.h ? 1 : 0, TB: d.h ? TBC[c.code] || 1 : 0, BB: c.code === 'BB' || c.code === 'IBB' ? 1 : 0, HBP: c.code === 'HBP' ? 1 : 0, SF: c.code === 'SF' ? 1 : 0, SO: d.so ? 1 : 0, RBI: c.rbi || 0, date: g.meta.date || '', opp });
    });
  });
  return out;
}
function sumPA(rows) {
  const o = { PA: rows.length, AB: 0, H: 0, TB: 0, BB: 0, HBP: 0, SF: 0, SO: 0, RBI: 0 };
  rows.forEach(r => { ['AB', 'H', 'TB', 'BB', 'HBP', 'SF', 'SO', 'RBI'].forEach(k => o[k] += r[k]); });
  const ob = o.AB + o.BB + o.HBP + o.SF;
  o.AVG = o.AB ? o.H / o.AB : null; o.OBP = ob ? (o.H + o.BB + o.HBP) / ob : null; o.SLG = o.AB ? o.TB / o.AB : null;
  o.OPS = o.OBP == null && o.SLG == null ? null : (o.OBP || 0) + (o.SLG || 0);
  return o;
}
const r3 = v => v == null ? '-' : v.toFixed(3).replace(/^0(?=\.)/, '');
const pct = (n, d) => d ? Math.round(n / d * 100) + '%' : '-';
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const SEQ = ['#e4ecf3', '#d6e2ec', '#c8d8e6', '#bacee0', '#abc3d9', '#9db9d2', '#8fafcc', '#4a759d', '#426a90', '#3a6083', '#335575', '#2b4b68', '#23405b'];
function seqColor(t) {
  t = Math.max(0, Math.min(1, t || 0));
  const dk = isDark(), i = Math.round(t * (SEQ.length - 1));
  return dk ? [SEQ[SEQ.length - 1 - i], i < 6 ? '#fff' : '#121a15'] : [SEQ[i], i >= 7 ? '#fff' : '#121a15'];
}
const RUN_RED = ['#f4e0dd', '#e9c6c2', '#deada7', '#d3938c', '#a4564f', '#964c46', '#87433d', '#783a34', '#6a302b'];
const RUN_BLUE = ['#e0e9f1', '#c5d6e5', '#aac2d8', '#8fafcc', '#4a759d', '#40688c', '#365a7c', '#2d4d6c', '#23405b'];
// 이닝별 득실: 화면 모드와 상관없이 진할수록 많음, 0점은 무채색
function runColor(ramp, v, max) {
  if (!v) return [isDark() ? '#2c2c2e' : '#f0f0f2', isDark() ? '#f5f5f7' : '#121a15'];
  const i = Math.max(0, Math.min(ramp.length - 1, Math.round(v / (max || 1) * (ramp.length - 1))));
  return [ramp[i], i >= 4 ? '#fff' : '#121a15'];
}
function divColor(v, max) {
  const dk = isDark(), k = !v ? 0 : Math.max(1, Math.min(3, Math.ceil(Math.abs(v) / (max || 1) * 3)));
  const blue = dk ? ['#2c2c2e', '#2b4359', '#37587a', '#46719a'] : ['#f0f0f2', '#d5e1ec', '#9fbad3', '#4a759d'];
  const red = dk ? ['#2c2c2e', '#4f302d', '#74433e', '#9c554e'] : ['#f0f0f2', '#efd8d5', '#dba9a3', '#a4564f'];
  return [(v > 0 ? red : blue)[k], k >= 3 || dk ? '#fff' : '#121a15'];
}
const hmCell = (bg, fg, inner, tip, extra) => '<td class="hc" style="background:' + bg + ';color:' + fg + '"' + (tip ? ' data-tip="' + esc(tip) + '" title="' + esc(tip) + '"' : '') + (extra || '') + '>' + inner + '</td>';
const selBox = (cls, opts, cur, all) => '<select class="' + cls + ' sel" aria-label="선수">' + (all ? '<option value="">' + esc(all) + '</option>' : '') + opts.map(n => '<option' + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>';
const tgl = (cls, items, cur) => '<div class="tg ' + cls + '">' + items.map(([k, l]) => '<button data-k="' + esc(k) + '" aria-pressed="' + (k === cur) + '">' + esc(l) + '</button>').join('') + '</div>';
function onTg(box, cls, fn) { const el = box.querySelector('.' + cls); if (el) el.onclick = e => { const b = e.target.closest('[data-k]'); if (b) fn(b.dataset.k); }; }

/* ---------- 1. 최근 타석 흐름 (롤링 OPS) ---------- */
const rlState = { n: 0 };
let rlRows = null;
function rollingHTML(list, name) {
  rlRows = paRows(list, 'us').filter(r => r.bat === name);
  const rows = rlRows;
  if (!rows.length) return '';
  if (rows.length < 10) { rlRows = null; return '<h3>최근 타석 흐름</h3><p class="small">타석이 10개 이상 쌓이면 최근 N타석 성적의 흐름을 그립니다(지금 ' + rows.length + '타석).</p>'; }
  const opts = [10, 20, 30].filter(n => n <= rows.length);
  if (!opts.includes(rlState.n)) rlState.n = rows.length >= 40 ? 20 : 10;
  return '<h3>최근 타석 흐름</h3><div class="oswrap"><div class="row" style="justify-content:space-between;margin-bottom:4px"><div class="oslg"><span><i style="background:var(--s4)"></i>OPS</span><span><i style="background:var(--s1)"></i>출루율</span><span><i class="dash"></i>이 범위 전체 OPS</span></div>' +
    tgl('rl-n', opts.map(n => [String(n), '최근 ' + n + '타석']), String(rlState.n)) + '</div><div id="rlChart" class="rlbox"></div></div>' +
    '<p class="small">각 점은 그 타석까지 최근 ' + rlState.n + '타석의 성적입니다. 아래 눈금은 경기 경계입니다. 차트를 누르거나 손가락을 대고 움직이면 그 시점의 값이 보입니다.</p>';
}
function drawRolling() {
  const box = $('rlChart'); if (!box || !rlRows) return;
  const rows = rlRows, N = rlState.n, W = Math.max(300, box.clientWidth || 600), H = 240, L = 44, R = 12, T = 12, B = 38;
  const pts = []; for (let i = N - 1; i < rows.length; i++) { const s = sumPA(rows.slice(i - N + 1, i + 1)); pts.push({ i, ops: s.OPS || 0, obp: s.OBP || 0, s }); }
  const all = sumPA(rows), top = Math.max(1, Math.ceil(Math.max(all.OPS || 0, ...pts.map(p => p.ops)) * 4) / 4);
  const i0 = N - 1, i1 = rows.length - 1, x = i => L + (i1 === i0 ? (W - L - R) / 2 : (i - i0) / (i1 - i0) * (W - L - R)), y = v => T + (1 - v / top) * (H - T - B);
  let s = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="최근 ' + N + '타석 OPS·출루율 흐름">';
  for (let t = 0; t <= top + 1e-9; t += 0.25) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="osg"/><text x="' + (L - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" class="ost">' + r3(t) + '</text>';
  const starts = []; for (let i = i0; i <= i1; i++) if (i === 0 || rows[i].g !== rows[i - 1].g) starts.push(i);
  const step = Math.max(1, Math.ceil(starts.length / Math.max(2, Math.floor((W - L - R) / 70))));
  starts.forEach((i, k) => {
    const xx = i === i0 && rows[i - 1] && rows[i - 1].g === rows[i].g ? x(i) : x(Math.max(i0, i - 0.5));
    s += '<line x1="' + xx + '" x2="' + xx + '" y1="' + (H - B) + '" y2="' + (H - B + 5) + '" class="osa"/>';
    if (k % step === 0) s += '<text x="' + Math.min(W - R - 14, Math.max(L + 14, xx)) + '" y="' + (H - B + 18) + '" text-anchor="middle" class="ost">' + esc(rows[i].date.slice(5).replace('-', '/')) + '</text>';
  });
  s += '<text x="' + (W - R) + '" y="' + (H - 4) + '" text-anchor="end" class="ost">' + rows.length + '번째 타석</text><text x="' + L + '" y="' + (H - 4) + '" class="ost">' + N + '번째 타석</text>';
  if (all.OPS != null) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(all.OPS) + '" y2="' + y(all.OPS) + '" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="5 4"/>';
  const path = k => pts.map((p, j) => (j ? 'L' : 'M') + x(p.i).toFixed(1) + ' ' + y(p[k]).toFixed(1)).join('');
  s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" class="osa"/>' +
    '<path d="' + path('obp') + '" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/><path d="' + path('ops') + '" fill="none" stroke="var(--s4)" stroke-width="2.4" stroke-linejoin="round"/>';
  const last = pts[pts.length - 1];
  s += '<text x="' + (x(last.i) - 4) + '" y="' + (y(last.ops) - 8) + '" text-anchor="end" class="osv">' + r3(last.ops) + '</text>';
  s += '<g class="rlx" style="display:none"><line class="rlv" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--ink)" stroke-opacity=".35"/><circle class="rlo" r="4.5" fill="var(--s4)" stroke="var(--card)" stroke-width="2"/><circle class="rlb" r="4.5" fill="var(--s1)" stroke="var(--card)" stroke-width="2"/></g>' +
    '<rect class="rlhit" x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/></svg><div class="rltip" hidden></div>';
  box.innerHTML = s;
  const svg = box.querySelector('svg'), gx = svg.querySelector('.rlx'), tip = box.querySelector('.rltip');
  const at = ev => {
    const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) * W / r.width;
    const i = Math.max(i0, Math.min(i1, Math.round(i0 + (px - L) / ((W - L - R) || 1) * (i1 - i0))));
    const p = pts[i - i0], row = rows[i], xx = x(i);
    gx.style.display = ''; gx.querySelector('.rlv').setAttribute('x1', xx); gx.querySelector('.rlv').setAttribute('x2', xx);
    gx.querySelector('.rlo').setAttribute('cx', xx); gx.querySelector('.rlo').setAttribute('cy', y(p.ops));
    gx.querySelector('.rlb').setAttribute('cx', xx); gx.querySelector('.rlb').setAttribute('cy', y(p.obp));
    tip.hidden = false;
    tip.innerHTML = '<b>' + (i + 1) + '번째 타석</b> · ' + esc(row.date.slice(5).replace('-', '/')) + ' vs ' + esc(row.opp) + ' · ' + esc(row.c.text) + '<br>최근 ' + N + '타석 OPS <b>' + r3(p.ops) + '</b> · 출루율 ' + r3(p.obp) + ' · 타율 ' + r3(p.s.AVG);
    const left = xx * r.width / W; tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, left - tip.offsetWidth / 2)) + 'px';
  };
  svg.addEventListener('pointermove', at); svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { gx.style.display = 'none'; tip.hidden = true; } });
}

/* ---------- 2. 볼카운트 ---------- */
const CNT_M = [['ob', '출루'], ['k', '삼진'], ['bb', '4사구'], ['reach', '도달']];
function countRows(list, mode, who) {
  const out = [];
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, t = mode === 'pit' ? 1 - us : us;
    if (!BS.tracked(g, t)) return;
    S.cells.forEach(c => {
      if (c.t !== t || c.code === 'IBB' || !(c.seq || c.last)) return;
      const sg = S.seg[t][c.seg] || {}, pit = (S.pit[1 - t][sg.p] || {}).name || '', bat = (S.slots[t][c.s][c.pi] || {}).name || '';
      if (who && (mode === 'pit' ? pit : bat) !== who) return;
      const d = BS.BY[c.code] || {};
      out.push({ seq: c.seq || '', last: c.last, ob: d.h || c.code === 'BB' || c.code === 'HBP' ? 1 : 0, k: d.so ? 1 : 0, bb: c.code === 'BB' || c.code === 'HBP' ? 1 : 0, pit, bat });
    });
  });
  return out;
}
function countStats(rows) {
  const grid = {}; for (let b = 0; b < 4; b++) for (let s = 0; s < 3; s++) grid[b + '-' + s] = { n: 0, ob: 0, k: 0, bb: 0 };
  const o = { grid, n: rows.length, fp: 0, fpS: 0, np: 0, three: 0, f2: 0, aS: { n: 0, ob: 0 }, aB: { n: 0, ob: 0 } };
  rows.forEach(r => {
    let b = 0, s = 0; const seen = new Set(['0-0']);
    o.np += r.seq.length + (r.last ? 1 : 0);
    const first = r.seq[0] || r.last;
    if (first) { o.fp++; const a = first === 'B' ? o.aB : o.aS; if (first !== 'B') o.fpS++; a.n++; a.ob += r.ob; }
    for (const ch of r.seq) { if (ch === 'B') b = Math.min(3, b + 1); else if (ch === 'S' || ch === 'M') s = Math.min(2, s + 1); else if (ch === 'F') { if (s < 2) s++; else o.f2++; } seen.add(b + '-' + s); }
    if ([...seen].some(k => k[0] === '3')) o.three++;
    seen.forEach(k => { const c = grid[k]; c.n++; c.ob += r.ob; c.k += r.k; c.bb += r.bb; });
  });
  return o;
}
const cnState = {};
function renderCount(list, boxId, fixed) {
  const box = $(boxId); if (!box) return;
  const st = cnState[boxId] || (cnState[boxId] = { mode: 'pit', who: '', m: 'ob' });
  const avail = ['pit', 'bat'].filter(m => countRows(list, m, fixed ? fixed.who : '').length);
  if (fixed) { st.who = fixed.who; }
  if (!avail.length) { box.innerHTML = '<p class="small">이 범위에는 투구(S·B·F)가 기록된 타석이 없습니다. 수비 때 투구를 기록하면 카운트별 결과가 쌓입니다.</p>'; return; }
  if (!avail.includes(st.mode)) st.mode = avail[0];
  const names = fixed ? [] : [...new Set(countRows(list, st.mode, '').map(r => st.mode === 'pit' ? r.pit : r.bat))].filter(Boolean).sort();
  if (!fixed && st.who && !names.includes(st.who)) st.who = '';
  const rows = countRows(list, st.mode, st.who), C = countStats(rows), pit = st.mode === 'pit';
  const ML = { ob: pit ? '출루 허용률' : '출루율', k: '삼진 비율', bb: '4사구 비율', reach: '이 카운트까지 간 타석 비율' };
  const val = c => st.m === 'reach' ? (C.n ? c.n / C.n : null) : c.n ? c[st.m] / c.n : null;
  const vals = Object.values(C.grid).map(val).filter(v => v != null), mn = Math.min(...vals, 1), mx = Math.max(mn + 0.001, ...vals);
  const fmt = v => v == null ? '–' : st.m === 'ob' ? r3(v) : Math.round(v * 100) + '%';
  let tb = '<table class="hm cnt"><thead><tr><th></th>' + [0, 1, 2, 3].map(b => '<th>' + b + '볼</th>').join('') + '</tr></thead><tbody>';
  for (let s = 0; s < 3; s++) {
    tb += '<tr><th>' + s + '스트라이크</th>';
    for (let b = 0; b < 4; b++) {
      const c = C.grid[b + '-' + s], v = val(c);
      if (!c.n) { tb += '<td class="hc nil">–</td>'; continue; }
      const [bg, fg] = seqColor((v - mn) / (mx - mn));
      tb += hmCell(bg, fg, '<span class="cc">' + b + '-' + s + '</span><b>' + fmt(v) + '</b><small>' + c.n + '타석</small>', b + '-' + s + ' 카운트를 거친 ' + c.n + '타석 · ' + (pit ? '출루 허용 ' : '출루 ') + c.ob + ' · 삼진 ' + c.k + ' · 4사구 ' + c.bb);
    }
    tb += '</tr>';
  }
  tb += '</tbody></table>';
  const k = (v, l) => '<div><b>' + v + '</b><span>' + l + '</span></div>';
  const obA = n => n.n ? r3(n.ob / n.n) : '-';
  box.innerHTML = '<div class="row" style="margin-bottom:8px">' + (avail.length > 1 ? tgl('cn-mode', avail.map(m => [m, fixed ? (m === 'pit' ? '투구 (상대 타자)' : '타격') : (m === 'pit' ? '우리 투수' : '우리 타자')]), st.mode) : '') + (fixed ? '' : selBox('cn-who', names, st.who, pit ? '투수 전체' : '타자 전체')) + '</div>' +
    '<div class="kpi sm">' + k(pct(C.fpS, C.fp), '초구 스트라이크') + k(C.n ? (C.np / C.n).toFixed(1) : '-', '타자당 투구 수') + k(pct(C.three, C.n), '3볼까지 간 타석') + k(obA(C.aS) + ' / ' + obA(C.aB), (pit ? '피출루율' : '출루율') + ' 초구 S / 초구 B') + k(C.f2, '2스트라이크 후 파울') + '</div>' +
    '<div class="row" style="margin:10px 0 6px">' + tgl('cn-m', CNT_M.map(([a, b]) => [a, b === '출루' ? (pit ? '출루 허용' : '출루') : b]), st.m) + '</div>' +
    '<div class="scroll">' + tb + '</div><p class="small">칸마다 그 카운트를 <b>한 번이라도 거친</b> 타석이 결국 어떻게 끝났는지입니다(' + esc(ML[st.m]) + '). 색이 진할수록 값이 큽니다(이 표 안에서 가장 낮은 값이 가장 연함). 칸을 누르면 자세한 수가 보입니다. 결과 ' + C.n + '타석 기준이며, 고의4구는 뺐습니다.</p>';
  onTg(box, 'cn-mode', v => { st.mode = v; if (!fixed) st.who = ''; renderCount(list, boxId, fixed); });
  onTg(box, 'cn-m', v => { st.m = v; renderCount(list, boxId, fixed); });
  const w = box.querySelector('.cn-who'); if (w) w.onchange = e => { st.who = e.target.value; renderCount(list, boxId, fixed); };
  box.querySelector('.hm').onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
}

/* ---------- 3. 이닝별 투구 수 (경기 박스) ---------- */
function pitchInnHTML() {
  if (!G || !S) return '';
  let h = '';
  [US(), THEM()].forEach(f => {
    const t = 1 - f; if (!BS.tracked(G, t)) return;
    const segs = S.seg[t].filter(sg => sg.T || sg.cells.length); if (!segs.length || !segs.some(sg => sg.T)) return;
    const pit = S.pit[f].map((p, i) => [p, i]).filter(([p]) => p.NP || p.BF);
    h += '<h3>' + esc(G.teams[f].name) + ' 투수 · 이닝별 투구 수</h3><div class="oswrap"><div class="oslg"><span><i style="background:var(--s1)"></i>스트라이크(파울·인플레이 포함)</span><span><i style="background:var(--s2)"></i>볼</span></div><div class="pibox scroll" data-pf="' + f + '"></div></div>' +
      '<div class="scroll"><table class="ps" style="min-width:0;margin-top:8px"><thead><tr><th class="l">투수</th><th>이닝</th><th>투구 수</th><th>S</th><th>B</th><th>S 비율</th><th>타자</th><th>타자당</th><th>이닝당</th></tr></thead><tbody>' +
      pit.map(([p]) => '<tr><td class="l">' + esc(BS.pLabel(p)) + '</td><td>' + ip(p.outs) + '</td><td>' + p.NP + '</td><td>' + p.PS + '</td><td>' + p.PB + '</td><td>' + pct(p.PS, p.NP) + '</td><td>' + p.BF + '</td><td>' + (p.BF ? (p.NP / p.BF).toFixed(1) : '-') + '</td><td>' + (p.outs ? (p.NP / (p.outs / 3)).toFixed(1) : '-') + '</td></tr>').join('') + '</tbody></table></div>';
  });
  return h;
}
function drawPitchInn() {
  document.querySelectorAll('.pibox').forEach(box => {
    const f = +box.dataset.pf, t = 1 - f, segs = S.seg[t].filter(sg => sg.T || sg.cells.length);
    const n = segs.length, L = 34, R = 8, T = 18, B = 44, H = 230, W = Math.max(box.clientWidth || 500, L + R + n * 44);
    const top = Math.max(10, Math.ceil(Math.max(...segs.map(sg => sg.T)) / 5) * 5), gw = (W - L - R) / n, bw = Math.min(30, gw * 0.62);
    const y = v => T + (1 - v / top) * (H - T - B), stepv = top <= 20 ? 5 : top <= 40 ? 10 : 15;
    let s = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="이닝별 투구 수">';
    for (let v = 0; v <= top; v += stepv) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="osg"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ost">' + v + '</text>';
    const cum = {};
    segs.forEach((sg, i) => {
      cum[sg.p] = (cum[sg.p] || 0) + sg.T;
      const p = S.pit[f][sg.p] || {}, cx = L + gw * i + gw / 2, x0 = cx - bw / 2, base = H - B;
      const hs = base - y(sg.S), hb = base - y(sg.B), gap = sg.S && sg.B ? 2 : 0, rr = Math.min(4, bw / 2);
      const tip = sg.inn + '회 · ' + BS.pLabel(p) + ' · ' + sg.T + '구 (S ' + sg.S + ' · B ' + sg.B + ') · 타자 ' + sg.cells.length + '명 · 이 투수 누적 ' + cum[sg.p] + '구';
      s += '<g class="osb" data-tip="' + esc(tip) + '"><rect x="' + (cx - gw / 2) + '" y="' + T + '" width="' + gw + '" height="' + (H - T - B) + '" fill="transparent"/>';
      if (sg.S) s += '<rect x="' + x0 + '" y="' + (base - hs) + '" width="' + bw + '" height="' + hs + '" fill="var(--s1)"' + (sg.B ? '' : ' rx="' + rr + '"') + '/>';
      if (sg.B) { const yb = base - hs - gap - hb; s += '<path d="M' + x0 + ' ' + (yb + hb) + 'V' + (yb + Math.min(rr, hb)) + 'q0 -' + Math.min(rr, hb) + ' ' + Math.min(rr, hb) + ' -' + Math.min(rr, hb) + 'H' + (x0 + bw - Math.min(rr, hb)) + 'q' + Math.min(rr, hb) + ' 0 ' + Math.min(rr, hb) + ' ' + Math.min(rr, hb) + 'V' + (yb + hb) + 'Z" fill="var(--s2)"/>'; }
      s += '<title>' + esc(tip) + '</title></g><text x="' + cx + '" y="' + (base - hs - gap - hb - 5) + '" text-anchor="middle" class="osv">' + sg.T + '</text>' +
        '<text x="' + cx + '" y="' + (base + 16) + '" text-anchor="middle" class="osx" style="font-size:13px">' + sg.inn + '회</text>';
      if (!i || segs[i - 1].p !== sg.p) s += '<line x1="' + (cx - gw / 2 + 1) + '" x2="' + (cx - gw / 2 + 1) + '" y1="' + (base + 4) + '" y2="' + (base + 36) + '" class="osa"/><text x="' + (cx - gw / 2 + 5) + '" y="' + (base + 33) + '" class="ost">' + esc(p.name || '') + '</text>';
    });
    box.innerHTML = s + '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" class="osa"/></svg>';
    box.onclick = e => { const g = e.target.closest('[data-tip]'); if (g) toast(g.dataset.tip); };
  });
}

/* ---------- 4. 상황별 타격 · 득점 기대값 ---------- */
const SITS = [['주자 상황', [['주자 없음', c => c.bs === 0], ['주자 있음', c => c.bs > 0], ['득점권', c => (c.bs & 6) > 0], ['만루', c => c.bs === 7]]],
  ['아웃카운트', [['무사', c => c.o0 === 0], ['1사', c => c.o0 === 1], ['2사', c => c.o0 === 2], ['2사 득점권', c => c.o0 === 2 && (c.bs & 6) > 0]]]];
function sitHTML(rows, title) {
  if (!rows.length) return '';
  const all = sumPA(rows), sets = SITS.map(([g, items]) => [g, items.map(([l, f]) => [l, sumPA(rows.filter(r => f(r.c)))])]);
  const top = Math.max(1, Math.ceil(Math.max(all.OPS || 0, ...sets.flatMap(([, it]) => it.map(([, o]) => o.OPS || 0))) * 4) / 4);
  const ref = (all.OPS || 0) / top * 100;
  let h = '<div class="oswrap sit"><div class="oslg" style="justify-content:space-between"><span>' + esc(title) + ' · 막대는 OPS</span><span><i class="dash"></i>전체 OPS ' + r3(all.OPS) + '</span></div>';
  sets.forEach(([g, items]) => {
    h += '<div class="sitg">' + g + '</div>';
    items.forEach(([l, o]) => {
      const w = o.PA ? (o.OPS || 0) / top * 100 : 0;
      h += '<div class="sitr" title="' + esc(l + ' · ' + o.PA + '타석 · 타율 ' + r3(o.AVG) + ' 출루율 ' + r3(o.OBP) + ' 장타율 ' + r3(o.SLG)) + '"><span>' + l + '</span><i><b style="width:' + w.toFixed(1) + '%"></b><u style="left:' + ref.toFixed(1) + '%"></u></i><em>' + (o.PA ? '<b>' + r3(o.OPS) + '</b> · ' + o.PA + '타석' : '기록 없음') + '</em></div>';
    });
  });
  h += '</div><div class="scroll"><table class="ps" style="min-width:0;margin-top:8px"><thead><tr><th class="l">상황</th><th>타석</th><th>타수</th><th>안타</th><th>4사구</th><th>삼진</th><th>타점</th><th>타율</th><th>출루율</th><th>장타율</th><th>OPS</th></tr></thead><tbody>' +
    [['전체', all]].concat(sets.flatMap(([, it]) => it)).map(([l, o], i) => '<tr' + (i ? '' : ' class="sum"') + '><td class="l">' + l + '</td><td>' + o.PA + '</td><td>' + o.AB + '</td><td>' + o.H + '</td><td>' + (o.BB + o.HBP) + '</td><td>' + o.SO + '</td><td>' + o.RBI + '</td><td>' + r3(o.AVG) + '</td><td>' + r3(o.OBP) + '</td><td>' + r3(o.SLG) + '</td><td>' + r3(o.OPS) + '</td></tr>').join('') + '</tbody></table></div>';
  return h;
}
const BSTATE = [[0, '주자 없음'], [1, '1루'], [2, '2루'], [4, '3루'], [3, '1·2루'], [5, '1·3루'], [6, '2·3루'], [7, '만루']];
function reData(list, side) {
  const m = {}; let halves = new Set();
  list.forEach(g => {
    const S = rep(g), us = g.us || 0;
    S.cells.forEach(c => {
      if ((side === 'us' && c.t !== us) || (side === 'them' && c.t === us)) return;
      const end = S.hEnd[c.hz]; if (end == null) return;
      const x = m[c.bs + '-' + c.o0] || (m[c.bs + '-' + c.o0] = { n: 0, r: 0, any: 0 }), runs = end - c.r0;
      x.n++; x.r += runs; if (runs > 0) x.any++; halves.add(g.id + ':' + c.hz);
    });
  });
  return { m, halves: halves.size };
}
const sitState = { who: '', side: 'all', m: 'r' };
function renderSit(list, boxId) {
  const box = $(boxId); if (!box) return;
  const st = sitState, rows = paRows(list, 'us'), names = [...new Set(rows.map(r => r.bat))].filter(n => !PLACE(n)).sort();
  if (st.who && !names.includes(st.who)) st.who = '';
  const D = reData(list, st.side), vals = Object.values(D.m).map(x => st.m === 'r' ? x.r / x.n : x.any / x.n), mn = Math.min(...vals, 0), mx = Math.max(mn + 0.01, ...vals);
  const E = (b, o) => { const x = D.m[b + '-' + o]; return x && x.n >= 5 ? x.r / x.n : null; };
  let re = '<table class="hm re"><thead><tr><th>주자</th><th>무사</th><th>1사</th><th>2사</th></tr></thead><tbody>' + BSTATE.map(([b, l]) => '<tr><th>' + l + '</th>' + [0, 1, 2].map(o => {
    const x = D.m[b + '-' + o]; if (!x) return '<td class="hc nil">–</td>';
    const v = st.m === 'r' ? x.r / x.n : x.any / x.n, [bg, fg] = seqColor((v - mn) / (mx - mn));
    return hmCell(bg, fg, '<b>' + (st.m === 'r' ? v.toFixed(2) : Math.round(v * 100) + '%') + '</b><small>' + x.n + '번</small>', l + ' · ' + ['무사', '1사', '2사'][o] + ': ' + x.n + '번 중 ' + x.any + '번 득점, 이닝 끝까지 평균 ' + (x.r / x.n).toFixed(2) + '점');
  }).join('') + '</tr>').join('') + '</tbody></table>';
  const tips = [];
  const a = E(1, 0), b2 = E(2, 1), c2 = E(2, 0), d2 = E(0, 1);
  if (a != null && b2 != null) tips.push('희생번트(무사 1루 → 1사 2루): ' + a.toFixed(2) + ' → ' + b2.toFixed(2) + '점 ' + (b2 >= a ? '(우리 리그에서는 손해가 아님)' : '(기대 득점이 줄어듦)'));
  if (a != null && c2 != null && d2 != null) tips.push('무사 1루 도루: 성공하면 ' + a.toFixed(2) + ' → ' + c2.toFixed(2) + '점, 실패하면 ' + d2.toFixed(2) + '점. ' + (c2 > a ? '성공률이 ' + Math.round((a - d2) / (c2 - d2) * 100) + '%를 넘어야 이득' : '이 표본에서는 성공해도 기대 득점이 늘지 않음(표본이 더 쌓이면 다시 보세요)'));
  box.innerHTML = '<div class="row" style="margin-bottom:8px">' + selBox('si-who', names, st.who, '팀 전체') + '</div>' +
    sitHTML(rows.filter(r => !st.who || r.bat === st.who), st.who || '우리 팀 전체') +
    '<h3>득점 기대값 (주자·아웃 상황별)</h3><div class="row" style="margin-bottom:8px">' + tgl('si-side', [['all', '양 팀 전체'], ['us', '우리 공격'], ['them', '상대 공격']], st.side) + tgl('si-m', [['r', '평균 득점'], ['p', '득점 확률']], st.m) + '</div>' +
    '<div class="scroll">' + re + '</div><p class="small">그 상황에서 타석이 시작된 뒤 <b>그 이닝이 끝날 때까지</b> ' + (st.m === 'r' ? '평균 몇 점이 났는지' : '1점 이상 낸 비율') + '입니다. 3아웃으로 끝난 ' + D.halves + '개 반이닝 기준(경기 종료로 끊긴 이닝 제외). 횟수가 적은 칸은 참고만 하세요.</p>' +
    (tips.length ? '<ul class="small tips">' + tips.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '');
  const w = box.querySelector('.si-who'); if (w) w.onchange = e => { st.who = e.target.value; renderSit(list, boxId); };
  onTg(box, 'si-side', v => { st.side = v; renderSit(list, boxId); });
  onTg(box, 'si-m', v => { st.m = v; renderSit(list, boxId); });
  box.querySelector('.re').onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
}

/* ---------- 5. 이닝별 득실 ---------- */
const inState = { m: 'net' };
function renderInn(list, boxId) {
  const box = $(boxId); if (!box) return;
  const st = inState;
  const rows = list.map(g => {
    const S = rep(g), us = g.us || 0, pl = new Set(S.cells.map(c => c.t + ':' + c.inn)), n = Math.max(0, ...S.cells.map(c => c.inn));
    const get = (t, i) => pl.has(t + ':' + i) ? (S.runs[t][i - 1] || 0) : null;
    return { g, n, rf: i => get(us, i), ra: i => get(1 - us, i), res: gameResult(S, g) };
  });
  const N = Math.max(1, ...rows.map(r => r.n));
  const v = (r, i) => { const a = r.rf(i), b = r.ra(i); if (st.m === 'rf') return a; if (st.m === 'ra') return b; return a == null && b == null ? null : (a || 0) - (b || 0); };
  const all = rows.flatMap(r => Array.from({ length: N }, (_, i) => v(r, i + 1))).filter(x => x != null), mx = Math.max(1, ...all.map(Math.abs));
  const col = x => st.m === 'net' ? divColor(x, mx) : runColor(st.m === 'rf' ? RUN_RED : RUN_BLUE, x, mx);
  const txt = (r, i) => { const a = r.rf(i), b = r.ra(i); if (a == null && b == null) return ''; return st.m === 'rf' ? (a == null ? '' : a) : st.m === 'ra' ? (b == null ? '' : b) : (a == null ? '-' : a) + ':' + (b == null ? '-' : b); };
  let t = '<table class="hm inn"><thead><tr><th class="l">경기</th>' + Array.from({ length: N }, (_, i) => '<th>' + (i + 1) + '회</th>').join('') + '<th>합</th></tr></thead><tbody>';
  rows.forEach(r => {
    t += '<tr><th class="l">' + esc((r.g.meta.date || '').slice(5).replace('-', '/')) + ' ' + esc(r.g.teams[1 - (r.g.us || 0)].name) + ' <span class="small">' + (r.res.r || '진행') + '</span></th>';
    for (let i = 1; i <= N; i++) {
      const x = v(r, i);
      if (x == null) { t += '<td class="hc nil"></td>'; continue; }
      const [bg, fg] = col(x), a = r.rf(i), b = r.ra(i);
      t += hmCell(bg, fg, '<b>' + txt(r, i) + '</b>', r.g.meta.date + ' vs ' + r.g.teams[1 - (r.g.us || 0)].name + ' · ' + i + '회 득점 ' + (a == null ? '-' : a) + ', 실점 ' + (b == null ? '-' : b));
    }
    t += '<td class="tot"><b>' + r.res.rf + ':' + r.res.ra + '</b></td></tr>';
  });
  const per = i => { const ps = rows.filter(r => r.rf(i) != null || r.ra(i) != null); const f = ps.reduce((s, r) => s + (r.rf(i) || 0), 0), a = ps.reduce((s, r) => s + (r.ra(i) || 0), 0); return { n: ps.length, f, a }; };
  const P = Array.from({ length: N }, (_, i) => per(i + 1));
  t += '</tbody><tfoot><tr><th class="l">합계 득:실</th>' + P.map(p => '<td>' + p.f + ':' + p.a + '</td>').join('') + '<td>' + rows.reduce((s, r) => s + r.res.rf, 0) + ':' + rows.reduce((s, r) => s + r.res.ra, 0) + '</td></tr>' +
    '<tr><th class="l">경기당 득:실</th>' + P.map(p => '<td>' + (p.n ? (p.f / p.n).toFixed(1) + ':' + (p.a / p.n).toFixed(1) : '') + '</td>').join('') + '<td></td></tr></tfoot></table>';
  const ok = P.map((p, i) => [p, i + 1]).filter(([p]) => p.n >= Math.max(2, Math.ceil(rows.length / 3)));
  const best = ok.slice().sort((a, b) => b[0].f / b[0].n - a[0].f / a[0].n)[0], worst = ok.slice().sort((a, b) => b[0].a / b[0].n - a[0].a / a[0].n)[0];
  const ins = [];
  if (best && best[0].f) ins.push('득점이 가장 많은 이닝: ' + best[1] + '회 (경기당 ' + (best[0].f / best[0].n).toFixed(1) + '점)');
  if (worst && worst[0].a) ins.push('실점이 가장 많은 이닝: ' + worst[1] + '회 (경기당 ' + (worst[0].a / worst[0].n).toFixed(1) + '점)');
  const lg = st.m === 'net' ? '<span class="hlg"><i style="background:' + divColor(-mx, mx)[0] + '"></i>실점이 많음<i style="background:' + divColor(0, mx)[0] + '"></i>같음<i style="background:' + divColor(mx, mx)[0] + '"></i>득점이 많음</span>'
    : (R => '<span class="hlg">0점<i style="background:' + runColor(R, 0, mx)[0] + '"></i><i style="background:' + R[0] + '"></i><i style="background:' + R[4] + '"></i><i style="background:' + R[8] + '"></i>' + mx + '점</span>')(st.m === 'rf' ? RUN_RED : RUN_BLUE);
  box.innerHTML = '<div class="row" style="margin-bottom:8px">' + tgl('in-m', [['net', '득실 비교'], ['rf', '득점'], ['ra', '실점']], st.m) + lg + '</div>' +
    (ins.length ? '<p class="ins">' + ins.map(esc).join(' · ') + '</p>' : '') +
    '<div class="scroll">' + t + '</div><p class="small">' + (st.m === 'net' ? '칸 숫자는 득점:실점이고, 색은 그 이닝의 득실 차입니다. ' : '') + '빈칸은 치르지 않은 이닝입니다. 칸을 누르면 자세한 내용이 보입니다.</p>';
  onTg(box, 'in-m', x => { st.m = x; renderInn(list, boxId); });
  box.querySelector('.inn').onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
}

/* ---------- 선수단(로스터) ---------- */
const RID = 'roster', RLS = 'bsk-roster-v1';
let roster = (() => { try { const r = JSON.parse(localStorage.getItem(RLS) || 'null'); if (r && Array.isArray(r.players)) return r; } catch (e) { } return null; })() || { kind: 'roster', players: [], updated: 0 };
delete roster.id; // 이전 버전 앱이 경기로 오인하지 않도록 id 필드를 두지 않음
const PLACE = n => !n || /^선수\d+$/.test(n) || /^\d+번$/.test(n) || ['투수', '상대 투수', '?'].includes(n);
const rLive = () => roster.players.filter(p => !p.del);
const rFind = n => roster.players.find(p => p.name === n && !p.del);
const RSTAT = ['활동', '휴면', '졸업·탈퇴'];
function rosterLocal() { try { localStorage.setItem(RLS, JSON.stringify(roster)); } catch (e) { } rosterDL(); }
function saveRoster() {
  roster.updated = Date.now(); rosterLocal();
  if (db && (!fbMode || fbRole === 'editor')) Promise.resolve(db.doc('games/' + RID).set(JSON.parse(JSON.stringify(roster)))).catch(() => { });
}
function rosterRemote(rm) {
  if (!rm || !Array.isArray(rm.players)) return;
  const by = {}; roster.players.forEach(p => by[p.name] = p);
  let push = false;
  rm.players.forEach(p => { const l = by[p.name]; if (!l || (p.upd || 0) > (l.upd || 0)) by[p.name] = p; });
  Object.values(by).forEach(p => { const r = rm.players.find(x => x.name === p.name); if (!r || (p.upd || 0) > (r.upd || 0)) push = true; });
  roster.players = Object.values(by);
  if (push) saveRoster(); else rosterLocal();
}
function appearances() {
  const m = {};
  Object.values(games).forEach(g => {
    if (g.demo || !g.teams) return;
    const us = g.us || 0, tm = g.teams[us], date = (g.meta || {}).date || '', played = (g.events || []).length > 0;
    const add = (p, pos, play) => {
      if (!p || PLACE(p.name)) return;
      const x = m[p.name] || (m[p.name] = { name: p.name, no: '', pos: {}, games: new Set(), last: '' });
      if (p.no) x.no = p.no;
      if (pos && !['DH', 'EH'].includes(pos)) x.pos[pos] = (x.pos[pos] || 0) + 1;
      if (play && played) { x.games.add(g.id); if (date > x.last) x.last = date; }
    };
    tm.lineup.forEach(p => add(p, p.pos, true)); (tm.subs || []).forEach(p => add(p, p.pos, false)); add(tm.pitcher, 'P', true);
    (g.events || []).forEach(e => { if (e.t === 'sub' && e.team === us) add(e, e.pos, true); if (e.t === 'pc' && e.team === us) add(e, 'P', true); });
  });
  return m;
}
const topPos = o => Object.keys(o).sort((a, b) => o[b] - o[a])[0] || '';
function rosterAuto() {
  const m = appearances(); let ch = false;
  Object.values(m).forEach(a => {
    const p = roster.players.find(x => x.name === a.name);
    if (!p) { roster.players.push({ name: a.name, no: a.no, pos: topPos(a.pos), bats: '', throws: '', status: '활동', note: '', auto: 1, added: a.last || today(), upd: Date.now() }); ch = true; }
    else if (p.del && a.games.size) { p.del = false; p.upd = Date.now(); ch = true; }
    else if (!p.del && !p.no && a.no) { p.no = a.no; p.upd = Date.now(); ch = true; }
  });
  if (ch) saveRoster();
  return m;
}
function rosterDL() {
  let dl = $('rosterDL'); if (!dl) { dl = document.createElement('datalist'); dl.id = 'rosterDL'; document.body.appendChild(dl); }
  dl.innerHTML = rLive().filter(p => p.status !== '졸업·탈퇴').sort((a, b) => a.name.localeCompare(b.name)).map(p => '<option value="' + esc(p.name) + '">' + esc([p.no ? '#' + p.no : '', p.pos, p.status === '휴면' ? '휴면' : ''].filter(Boolean).join(' · ')) + '</option>').join('');
  const ch = $('luRo'); if (ch) luRoster();
}
const handText = p => (p.throws || p.bats) ? (p.throws || '?') + (p.bats || '?') : '';
const roState = { f: '활동', q: '' };
function renderRoster() {
  const out = $('roOut'); if (!out) return;
  const m = rosterAuto(), st = roState;
  const cnt = s => rLive().filter(p => (p.status || '활동') === s).length;
  $('roF').innerHTML = RSTAT.concat(['전체']).map(s => '<button data-rf="' + s + '" aria-pressed="' + (st.f === s) + '">' + s + ' ' + (s === '전체' ? rLive().length : cnt(s)) + '</button>').join('');
  const q = st.q.trim();
  const list = rLive().filter(p => (st.f === '전체' || (p.status || '활동') === st.f) && (!q || p.name.includes(q) || String(p.no || '').includes(q)))
    .sort((a, b) => RSTAT.indexOf(a.status || '활동') - RSTAT.indexOf(b.status || '활동') || ((+a.no || 999) - (+b.no || 999)) || a.name.localeCompare(b.name));
  if (!list.length) { out.innerHTML = '<div class="empty"><p>' + (rLive().length ? '조건에 맞는 선수가 없습니다.' : '아직 선수단이 비어 있습니다. 라인업에 넣은 선수는 자동으로 들어오고, 새 선수는 위의 "선수 추가"로 등록하세요.') + '</p></div>'; return; }
  out.innerHTML = '<div class="scroll"><table class="ps ro" style="min-width:0"><thead><tr><th>번호</th><th class="l">이름</th><th>포지션</th><th>투타</th><th>상태</th><th>출전</th><th>최근 출전</th><th class="l">메모</th><th></th></tr></thead><tbody>' +
    list.map(p => { const a = m[p.name], n = a ? a.games.size : 0; return '<tr><td>' + esc(p.no || '') + '</td><td class="l">' + (n ? '<button class="lnk" data-pl="' + esc(p.name) + '">' + esc(p.name) + '</button>' : '<b>' + esc(p.name) + '</b>') + (p.auto ? '' : ' <span class="chip">직접 등록</span>') + '</td><td>' + esc(p.pos || '') + '</td><td>' + esc(handText(p)) + '</td><td>' + esc(p.status || '활동') + '</td><td>' + n + '경기</td><td>' + esc(a && a.last || '') + '</td><td class="l small">' + esc(p.note || '') + '</td><td><button class="btn sm" data-re="' + esc(p.name) + '">편집</button></td></tr>'; }).join('') +
    '</tbody></table></div><p class="small">출전은 기록이 있는 경기 수입니다(예시 경기 제외). 이름을 누르면 선수 기록 페이지로 갑니다.</p>';
}
function openRosterEdit(name) {
  const p = name ? rFind(name) : null, m = appearances(), has = p && m[p.name] && m[p.name].games.size;
  const opt = (arr, v) => arr.map(x => '<option value="' + esc(x) + '"' + (x === (v || '') ? ' selected' : '') + '>' + esc(x || '-') + '</option>').join('');
  openSheet(p ? '선수 정보' : '선수 추가', p ? (has ? '경기 기록이 있는 선수는 이름을 여기서 바꿀 수 없습니다. 오타라면 그 경기의 라인업에서 고치세요.' : '') : '새로 들어온 선수를 등록하면 라인업을 적을 때 이름·번호·포지션이 자동으로 채워집니다.',
    '<div class="reform"><label>이름<input id="reN" value="' + esc(p ? p.name : '') + '"' + (has ? ' readonly' : '') + ' autocomplete="off"></label><label>등번호<input id="reNo" value="' + esc(p ? p.no || '' : '') + '" inputmode="numeric"></label>' +
    '<label>주 포지션<select id="reP">' + opt(POSLIST, p && p.pos) + '</select></label><label>투<select id="reT">' + opt(['', '우투', '좌투'], p && p.throws) + '</select></label><label>타<select id="reB">' + opt(['', '우타', '좌타', '양타'], p && p.bats) + '</select></label>' +
    '<label>상태<select id="reS">' + opt(RSTAT, p ? p.status || '활동' : '활동') + '</select></label><label class="wide">메모<input id="reM" value="' + esc(p ? p.note || '' : '') + '" placeholder="학번, 입부 시기 등"></label></div>' +
    '<div class="foot">' + (p && !has ? '<button class="btn red" id="reDel">삭제</button>' : '<span></span>') + '<button class="btn" data-close>취소</button><button class="btn pri" id="reOk">저장</button></div>');
  $('reOk').onclick = () => {
    const n = $('reN').value.trim(); if (!n) { $('reN').focus(); return; }
    if ((!p || n !== p.name) && rFind(n)) { toast('같은 이름이 이미 선수단에 있습니다'); return; }
    const x = p || {}; const old = roster.players.find(y => y.name === n && y.del); if (old && !p) roster.players.splice(roster.players.indexOf(old), 1);
    if (p && n !== p.name) roster.players.push({ name: p.name, del: true, upd: Date.now() });
    Object.assign(x, { name: n, no: $('reNo').value.trim(), pos: $('reP').value, throws: $('reT').value, bats: $('reB').value, status: $('reS').value, note: $('reM').value.trim(), upd: Date.now(), del: false });
    if (!p) { x.added = today(); roster.players.push(x); }
    saveRoster(); closeSheet(); renderAll(); toast(p ? '저장했습니다' : n + ' 선수를 추가했습니다');
  };
  if ($('reDel')) $('reDel').onclick = () => { p.del = true; p.upd = Date.now(); saveRoster(); closeSheet(); renderAll(); toast('삭제했습니다'); };
}
$('roAdd').onclick = () => openRosterEdit('');
$('roQ').oninput = e => { roState.q = e.target.value; renderRoster(); };
$('roF').onclick = e => { const b = e.target.closest('[data-rf]'); if (b) { roState.f = b.dataset.rf; renderRoster(); } };
$('roOut').onclick = e => { const pl = e.target.closest('[data-pl]'), ed = e.target.closest('[data-re]'); if (pl) openPlayer(pl.dataset.pl); else if (ed) openRosterEdit(ed.dataset.re); };
/* 라인업 입력: 선수단 이름이면 번호·포지션 자동 채우기 */
const RPEER = [[/^(lu\d+|sub\d+)n$/, m => [m[1] + 'o', m[1] + 'p']], [/^luPn$/, () => ['luPo']], [/^lbN(\d+)$/, m => ['lbO' + m[1], 'lbP' + m[1]]], [/^sbN$/, () => ['sbNo', 'sbP']], [/^pcN$/, () => ['pcNo']]];
document.addEventListener('change', e => {
  const el = e.target; if (!el || !el.id) return;
  for (const [re, f] of RPEER) {
    const mm = el.id.match(re); if (!mm) continue;
    const p = rFind(el.value.trim()); if (!p) return;
    const [no, pos] = f(mm);
    if (no && $(no) && !$(no).value && !$(no).readOnly) $(no).value = p.no || '';
    if (pos && $(pos) && !$(pos).value && p.pos) $(pos).value = p.pos;
    if (el.closest('#ng')) refreshPitchers();
    return;
  }
});
/* 새 경기: 선수단 버튼으로 빈 줄 채우기 */
function luRoster() {
  const box = $('luRo'); if (!box) return;
  const used = new Set(); document.querySelectorAll('#luBody input[id$="n"], #subBody input[id$="n"]').forEach(i => { if (i.value.trim()) used.add(i.value.trim()); });
  const ps = rLive().filter(p => (p.status || '활동') === '활동' && !used.has(p.name)).sort((a, b) => ((+a.no || 999) - (+b.no || 999)) || a.name.localeCompare(b.name));
  box.innerHTML = ps.length ? ps.map(p => '<button type="button" data-rp="' + esc(p.name) + '">' + esc(p.name) + (p.no ? ' <small>#' + esc(p.no) + '</small>' : '') + (p.pos ? ' <small>' + esc(p.pos) + '</small>' : '') + '</button>').join('') : '<span class="small">선수단의 활동 선수가 모두 들어갔습니다.</span>';
}
$('luRo').onclick = e => {
  const b = e.target.closest('[data-rp]'); if (!b) return;
  const p = rFind(b.dataset.rp); if (!p) return;
  const ids = Array.from({ length: 9 }, (_, i) => 'lu' + i).concat(Array.from({ length: subRows }, (_, i) => 'sub' + i));
  const id = ids.find(x => $(x + 'n') && !$(x + 'n').value.trim());
  if (!id) { $('subAdd').click(); return $('luRo').onclick(e); }
  $(id + 'n').value = p.name; if (!$(id + 'o').value) $(id + 'o').value = p.no || ''; if (!$(id + 'p').value && p.pos) $(id + 'p').value = p.pos;
  refreshPitchers(); luRoster();
};

const SEQK = { S: '○', M: '⊖', B: '＼', F: '△' };
const seqShow = s => isKBO() ? String(s || '').split('').map(ch => SEQK[ch] || ch).join(' ') : teamSeq(s);
function pitchLabels() {
  document.querySelectorAll('#pitchRow [data-p]').forEach(b => { b.textContent = PNAME[b.dataset.p]; });
}
/* ---------- KBO 공식 기록법 표기 ----------
   같은 이벤트 기록을 두 가지 표기로 보여 줍니다. 저장 데이터는 하나라서, 이미 적은 경기도 그대로 공식 기록지로 볼 수 있습니다. */
let NOTE = (() => { try { return localStorage.getItem('bsk-notation') || 'team'; } catch (e) { return 'team'; } })();
const isKBO = () => NOTE === 'kbo';
function setNote(v) { NOTE = v; try { localStorage.setItem('bsk-notation', v); } catch (e) { } const g = $('gl'); if (g) delete g.dataset.done; document.querySelectorAll('.notetg [data-note]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.note === v))); renderAll(); if (view === 'gloss') renderGloss(); }
const noteTg = () => '<div class="tg notetg" role="group" aria-label="표기 방식">' + [['team', '팀 표기'], ['kbo', 'KBO 공식']].map(([k, l]) => '<button data-note="' + k + '" aria-pressed="' + (NOTE === k) + '">' + l + '</button>').join('') + '</div>';
document.addEventListener('click', e => { const b = e.target.closest('[data-note]'); if (b && b.dataset.note !== NOTE) setNote(b.dataset.note); });
const HANJA = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const POSNUM = { P: '1', C: '2', '1B': '3', '2B': '4', '3B': '5', SS: '6', LF: '7', CF: '8', RF: '9', DH: 'D', EH: 'E' };
const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ'];
const dsh = f => String(f || '').replace(/→/g, '-').trim();
const teamSeq = s => String(s || '').replace(/M/g, 'S');
const HIT_SEG = { '1B': 1, '2B': 2, '3B': 3, HR: 4 };
const KBO_SYM = {
  '1B': ['/', '안타. 홈→1루 선을 긋고 타구 방향 수비 번호. 내야안타는 둥근 표시'], '2B': ['>', '2루타. 1루·2루까지 두 선'], '3B': ['∧', '3루타. 3루까지 세 선'], HR: ['◇', '홈런. 다이아몬드 전체 + 가운데 득점 표시'],
  BB: ['B', '볼넷'], IBB: ['IB', '고의4구'], HBP: ['HP', '몸에 맞는 볼(사구)'], E: ['E6', '실책 출루. E를 수비 번호 앞에'], FC: ['FC6-4', '야수선택. 송구 순서를 붙임'], CI: ['#2E', '타격방해(포수 실책)'],
  KWP: ['ꓘW', '낫아웃 폭투 출루(거꾸로 K)'], KPB: ['ꓘP', '낫아웃 포일 출루'], KE: ['ꓘE', '낫아웃 실책 출루'], K: ['K', '삼진(볼카운트 칸 마지막이 ⊖ 헛스윙)'], KL: ['K', '삼진(볼카운트 칸 마지막이 ○ 루킹). 공식 기록법에는 거꾸로 K 루킹 표기가 없음'], KO: ['ꓘ2-3', '낫아웃 상황에서 아웃'],
  GO: ['6-3', '땅볼 아웃. 송구 순서. 혼자 베이스를 밟으면 3A(1루 A·2루 B·3루 C·홈 H), 태그하면 3T'], FO: ['F8', '플라이 아웃'], LO: ['L6', '직선타 아웃'], FF: ['f2', '파울 플라이 아웃(소문자 f)'], IFF: ['IF6', '인필드 플라이'],
  SH: ['1-3 (네모+물결)', '희생번트'], SF: ['F8 (네모)', '희생플라이'], DP: ['6-4 / 4-3', '병살. 주자 칸과 타자 칸에 나눠 적고 두 칸 오른쪽에 )) 표시. 1루를 먼저 밟은 역포스 병살은 타자 3A · 주자 3-6T'], TP: ['5 / 5-4 / 4-3', '삼중살']
};
const KBO_RUN = { SB: ['S₂', '도루. 아래 숫자는 그때 타석에 선 타순'], CS: ['CS2-6', '도루 실패'], WP: ['W₂', '폭투 진루. 뒷주자는 (W₂)'], PB: ['P₂', '포일 진루'], BK: ['BK₂', '보크 진루'], PO: ['1-3', '견제사. 송구 순서'], BR: ['2-8-5T', '주루사. 송구 순서 뒤에 태그 T. 별도 공식 기호는 없음'], RE: ['E6', '실책 진루'], OA: ['OA', '기타 진루·아웃(공식 기호 없음)'] };
function kboMain(c) {
  const f = dsh(c.fld), parts = f ? f.split('-') : [];
  switch (c.code) {
    case '1B': case '2B': case '3B': case 'HR': return f;
    case 'BB': return 'B'; case 'IBB': return 'IB'; case 'HBP': return 'HP';
    case 'E': return 'E' + f; case 'FC': return 'FC' + f; case 'CI': return '#2E';
    case 'K': case 'KL': return 'K'; case 'KO': return 'ꓘ' + (c.btx || f || '2-3'); case 'KWP': return 'ꓘW'; case 'KPB': return 'ꓘP'; case 'KE': return 'ꓘE' + f;
    case 'GO': return c.btx || (parts.length > 1 ? f : f + 'A');
    case 'FO': return 'F' + f; case 'LO': return 'L' + f; case 'FF': return 'f' + f; case 'IFF': return 'IF' + f; case 'SF': return 'F' + f; case 'SH': return c.btx || f;
    case 'DP': case 'TP': return c.outNo ? (c.btx || (parts.length > 1 ? parts.slice(-2).join('-') : f)) : f;
  }
  return c.text;
}
function kboText(c) {
  const seg = HIT_SEG[c.code];
  if (seg) return ['', '/', '>', '∧', '◇'][seg] + dsh(c.fld);
  if (c.code === 'SF') return '희F' + dsh(c.fld);
  if (c.code === 'SH') return '희' + dsh(c.fld);
  return kboMain(c);
}
const runSym = code => ({ SB: 'S', CS: 'CS', WP: 'W', PB: 'P', BK: 'BK', PO: '견제', BR: '주루사', RE: 'E', OA: 'OA' }[code] || code);
/* 주자 칸 글자: [텍스트, 동그라미 여부, 아래첨자] */
function advLabel(S, a) {
  if (a.to === 'X' && a.tx) return [a.pa || a.code === 'PO' || a.code === 'OA' || a.code === 'BR' ? a.tx : (a.code === 'CS' ? 'CS' : runSym(a.code)) + a.tx, false];
  if (a.pa) {
    if (a.to === 'X') {
      const pc = S.cells[a.ci] || {}, f = dsh(pc.fld), parts = f ? f.split('-') : [];
      if ((pc.code === 'DP' || pc.code === 'TP') && parts.length > 1) { const k = Math.max(0, (a.on || 1) - (pc.o0 || 0) - 1); return [parts.slice(k, k + 2).join('-'), false]; }
      return [(a.ot === 'T' ? (f ? f + 'T' : 'T') : f || ''), false];
    }
    if (a.e) return ['(E)', false];
    return a.rbi && a.to === 4 ? [HANJA[a.bo] || a.bo, true] : ['(' + (HANJA[a.bo] || a.bo) + ')', false];
  }
  const f = dsh(a.fld);
  if (a.to === 'X') return [a.code === 'CS' ? 'CS' + f : a.code === 'PO' ? (f || '견제') : a.code === 'OA' ? 'OA' : a.code === 'BR' ? (f || '주루사') : runSym(a.code) + f, false];
  const t = a.code === 'RE' ? 'E' + f : a.code === 'OA' ? 'OA' : runSym(a.code), sub = ['SB', 'WP', 'PB', 'BK'].includes(a.code) ? String(a.bo) : '';
  return a.trail && a.code !== 'SB' ? ['(' + t, false, sub, ')'] : [t, false, sub];
}
/* 이미지 저장(html2canvas)에서도 그대로 보이도록 SVG 스타일을 속성으로 넣음 */
const KATTR = { kl: 'stroke="currentColor" stroke-opacity=".25" stroke-width="1"', kd: 'fill="none" stroke="currentColor" stroke-opacity=".4" stroke-width="1"', kh: 'stroke="currentColor" stroke-width="2.6" stroke-linecap="round"',
  ks: 'fill="none" stroke="currentColor" stroke-width="1.3"', ko: 'fill="none" stroke="currentColor" stroke-width="1.3"', kr: 'fill="none" stroke="currentColor" stroke-width="1.6"', kt: 'stroke="currentColor" stroke-width="1.3"', ki: 'fill="none" stroke="currentColor" stroke-width="1.6"',
  kx: 'stroke="currentColor" stroke-width="1.6"', kw: 'fill="none" stroke="#d9534f" stroke-width="1.6"', ka: 'font-size="12.5" font-weight="800" fill="currentColor"', kq: 'font-size="10" font-weight="700" fill="currentColor"',
  kr2: 'font-size="7.5" font-weight="700" fill="currentColor"', ksub: 'font-size="7"', kn: 'font-size="15" font-weight="700" fill="currentColor"' };
const kInline = s => s.replace(/class="(k[a-z0-9]+)"/g, (m, k) => KATTR[k] || m);
/* 볼카운트 칸 기호 */
function ballMarks(c) {
  const out = [];
  if (c.tr) for (const ch of c.seq || '') out.push(ch === 'B' ? 'b' : ch === 'F' ? 'f' : ch === 'M' ? 'm' : 's');
  const d = BS.BY[c.code] || {};
  if (['K', 'KO', 'KWP', 'KPB', 'KE'].includes(c.code)) out.push('m');
  else if (c.code === 'KL') out.push('s');
  else if (c.code === 'BB') { if (c.tr) out.push('b'); }
  else if (!['IBB', 'HBP', 'CI'].includes(c.code) && !d.so) out.push('t');
  return out;
}
const SV = (x, y, t, o) => '<text x="' + x + '" y="' + y + '"' + (o || '') + '>' + esc(t) + '</text>';
const QA = [[97, 80, 'end'], [97, 13, 'end'], [16, 13, 'start'], [16, 80, 'start']];
const DIA = [[56, 67], [80, 43], [56, 19], [32, 43]];
function kboCell(S, c, opt) {
  opt = opt || {};
  let s = '<svg viewBox="0 0 100 84" width="100" height="84" class="kc" aria-hidden="true" font-family="Pretendard, -apple-system, \'Apple SD Gothic Neo\', \'Noto Sans KR\', \'Malgun Gothic\', sans-serif">';
  s += '<line x1="13" y1="0" x2="13" y2="84" class="kl"/><path d="M56 67L80 43L56 19L32 43Z" class="kd"/>';
  if (opt.end) s += '<line x1="40" y1="62" x2="62" y2="24" class="kx"/><line x1="50" y1="62" x2="72" y2="24" class="kx"/>';
  if (opt.dp) s += '<path d="M91 31q4 11 0 22M95.5 31q4 11 0 22" class="ko"/>';
  if (opt.wave) s += '<path d="M0 2' + Array.from({ length: 10 }, (_, i) => 'q2.5 ' + (i % 2 ? 3 : -3) + ' 5 0').join('') + '" class="kw"/>';
  if (!c) return kInline(s + '</svg>');
  // 볼카운트
  const bm = ballMarks(c), st = Math.min(8, 76 / Math.max(1, bm.length + (c.pmk || []).length));
  let y = 6;
  const mk = new Set(c.pmk || []);
  bm.forEach((m, i) => {
    if (mk.has(i) && i < (c.seq || '').length) { s += '<line x1="2" x2="11" y1="' + (y - 1) + '" y2="' + (y - 1) + '" class="kt"/>'; y += st * 0.6; }
    const cx = 6.5;
    if (m === 's') s += '<circle cx="' + cx + '" cy="' + y + '" r="2.6" class="ks"/>';
    else if (m === 'm') s += '<circle cx="' + cx + '" cy="' + y + '" r="2.6" class="ks"/><line x1="1.5" x2="11.5" y1="' + y + '" y2="' + y + '" class="kt"/>';
    else if (m === 'f') s += '<path d="M' + cx + ' ' + (y - 2.8) + 'L' + (cx + 3) + ' ' + (y + 2.4) + 'L' + (cx - 3) + ' ' + (y + 2.4) + 'Z" class="ks"/>';
    else if (m === 'b') s += '<line x1="' + (cx - 2.6) + '" y1="' + (y - 2.6) + '" x2="' + (cx + 2.6) + '" y2="' + (y + 2.6) + '" class="kt"/>';
    else if (m === 't') s += '<ellipse cx="' + cx + '" cy="' + y + '" rx="2.2" ry="3" class="ks"/><line x1="' + (cx - 2.2) + '" x2="' + (cx + 2.2) + '" y1="' + y + '" y2="' + y + '" class="kt"/>';
    y += st;
  });
  // 안타 선
  const seg = HIT_SEG[c.code] || 0;
  for (let i = 0; i < seg; i++) { const [x1, y1] = DIA[i], [x2, y2] = DIA[(i + 1) % 4]; s += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" class="kh"/>'; }
  if (c.code === '1B' && /^[1-6]$/.test(dsh(c.fld))) s += '<path d="M63 63q9 9 16 -4" class="ki"/>';
  // 타자 결과(a칸)
  const main = kboMain(c), Q = {};
  const put = (q, item) => { (Q[q] = Q[q] || []).push(item); };
  put(0, [main, false, '', '', c.code === 'SF' ? 'box' : c.code === 'SH' ? 'bunt' : '']);
  if (c.reach && c.reach < 4 && c.reach > Math.max(1, seg)) put(c.reach - 1, [c.be ? '→E' : '→', false]);
  // 이후 주루
  const adv = c.adv || [];
  adv.forEach(a => { if (a.void) return; const lb = advLabel(S, a); if (a.to === 'X') put(a.ob != null ? (a.ob > a.fr ? a.ob - 1 : a.fr) : (a.fr || 1), lb); else put(a.to - 1, lb); });
  Object.keys(Q).forEach(q => {
    const [x, yy, anc] = QA[q], items = Q[q];
    let tx = '';
    items.forEach((it, i) => {
      const [t, circ, sub, close, box] = it;
      if (i) tx += '<tspan> </tspan>';
      tx += '<tspan>' + esc(t) + '</tspan>' + (sub ? '<tspan class="ksub" dy="2.5">' + esc(sub) + '</tspan><tspan dy="-2.5"></tspan>' : '') + (close ? '<tspan>' + close + '</tspan>' : '');
      if (circ) s += '<circle cx="' + (anc === 'end' ? x - 5 : x + 5) + '" cy="' + (yy - 4) + '" r="6.4" class="ko"/>';
      if (box) s += '<rect x="' + (x - 6.6 * t.length - 4) + '" y="' + (yy - 11) + '" width="' + (6.6 * t.length + 6) + '" height="14" class="ko"/>' + (box === 'bunt' ? '<path d="M' + (x - 6.6 * t.length - 4) + ' ' + (yy + 3) + Array.from({ length: Math.ceil(t.length * 1.4) + 1 }, (_, i) => 'q2.4 ' + (i % 2 ? 2 : -2) + ' 4.8 0').join('') + '" class="ko"/>' : '');
    });
    s += '<text x="' + x + '" y="' + yy + '" text-anchor="' + anc + '" class="' + (q === '0' ? 'ka' : 'kq') + '">' + tx + '</text>';
  });
  // 가운데: 아웃 · 득점 · 잔루
  if (c.scored) s += '<circle cx="56" cy="43" r="8" class="kr"/>' + (c.er ? '<line x1="50.5" y1="48.5" x2="61.5" y2="37.5" class="kt"/>' : '');
  else if (c.outNo) s += SV(56, 49, ROMAN[c.outNo] || c.outNo, ' text-anchor="middle" class="kn"');
  else if (c.lob) s += SV(56, 48, 'ℓ', ' text-anchor="middle" class="kn"');
  // 대주자 Ⓡ
  if (c.pr) { const b = c.pr.at ? (adv[c.pr.at - 1] || {}).to : c.reach; if (b >= 1 && b <= 3) { const [vx, vy] = DIA[b], ox = b === 1 ? 9 : b === 3 ? -9 : 0, oy = b === 2 ? -9 : -7; s += '<circle cx="' + (vx + ox) + '" cy="' + (vy + oy) + '" r="5" class="ko"/>' + SV(vx + ox, vy + oy + 3, 'R', ' text-anchor="middle" class="kr2"'); } }
  return kInline(s + '</svg>');
}
function kboSheet(t, opt) {
  opt = opt || {};
  const f = 1 - t, n = S.slots[t].length, live = !S.over && S.half === t && !exporting;
  let C = S.maxCol[t] != null ? S.maxCol[t] : 0;
  const nxCol = live ? (S.grid[t + ':' + curSlot() + ':' + S.col[t]] != null ? S.col[t] + 1 : S.col[t]) : -1;
  C = Math.max(C, nxCol, 1);
  const innOf = k => S.colInn[t][k] || (k > 1 ? innOf(k - 1) : 1);
  const cells = S.cells.filter(c => c.t === t), at = {};
  cells.forEach(c => at[c.s + ':' + c.col] = c);
  // 이닝 끝 표시 위치
  const endAt = {};
  cells.filter(c => c.end).forEach(c => { const ns = (c.s + 1) % n; if (!at[ns + ':' + c.col]) endAt[ns + ':' + c.col] = 1; });
  // 투수 교체: 새 투수가 처음 상대한 타자 칸
  const dpm = {};
  cells.filter(c => c.code === 'DP' || c.code === 'TP').forEach(c => { dpm[c.id] = 1; cells.forEach(x => { if ((x.adv || []).some(q => q.to === 'X' && q.ci === c.id)) dpm[x.id] = 1; }); });
  const wave = {}; let prevP = null;
  cells.forEach(c => { const p = (S.seg[t][c.seg] || {}).p; if (prevP != null && p !== prevP) wave[c.id] = 1; prevP = p; });
  let h = '<table class="kbo"><thead><tr><th>위치</th><th class="l">선수</th><th>타순</th>';
  for (let k = 1; k <= C; k++) h += '<th>' + innOf(k) + '회' + (k > 1 && innOf(k) === innOf(k - 1) ? '<small> 일순</small>' : '') + '</th>';
  h += '<th>타수</th><th>득점</th><th>안타</th><th>타점</th><th>4사구</th><th>삼진</th></tr></thead><tbody>';
  for (let s = 0; s < n; s++) {
    const a = S.slots[t][s], bs = S.batKeys.map(k => S.bat[k]).filter(b => b.t === t && b.s === s), sum = k => bs.reduce((x, b) => x + (b[k] || 0), 0);
    const code = p => p.kind === 'PH' ? 'H' : p.kind === 'PR' ? 'R' : (POSNUM[p.pos] || p.pos || '');
    h += '<tr><td class="kp">' + a.map(p => '<div>' + esc(code(p)) + '</div>').join('') + '</td><td class="nm kn2">' + a.map((p, i) => '<div' + (i ? ' class="ksb"' : '') + '>' + esc(BS.pLabel(p)) + (i && p.inn ? '<small> ' + p.inn + '회</small>' : '') + '</div>').join('') + '</td><td class="ko2">' + (s + 1) + '</td>';
    for (let k = 1; k <= C; k++) {
      const c = at[s + ':' + k], first = c && c.pi > 0 && !cells.some(x => x.s === s && x.pi === c.pi && x.id < c.id);
      h += '<td class="kcell' + (c ? '' : ' em') + (first ? ' ksub1' : '') + (live && s === curSlot() && k === nxCol ? ' nx' : '') + '"' + (c ? ' data-cell="' + c.id + '"' : '') + '>' + kboCell(S, c, { end: endAt[s + ':' + k], wave: c && wave[c.id], dp: c && dpm[c.id] }) + '</td>';
    }
    h += '<td class="kt2">' + sum('AB') + '</td><td class="kt2">' + sum('R') + '</td><td class="kt2">' + sum('H') + '</td><td class="kt2">' + sum('RBI') + '</td><td class="kt2">' + (sum('BB') + sum('HBP')) + '</td><td class="kt2">' + sum('SO') + '</td></tr>';
  }
  // 이닝별 득점·안타·실책·잔루
  const firstCol = {}; for (let k = 1; k <= C; k++) if (firstCol[innOf(k)] == null) firstCol[innOf(k)] = k;
  const per = (fn) => { let r = ''; for (let k = 1; k <= C; k++) r += '<td>' + (firstCol[innOf(k)] === k ? fn(innOf(k)) : '') + '</td>'; return r; };
  const inn = i => cells.filter(c => c.inn === i);
  const errs = i => inn(i).reduce((x, c) => x + ((BS.BY[c.code] || {}).e ? 1 : 0) + (c.be ? 1 : 0) + (c.adv || []).filter(a => a.e || a.code === 'RE').length, 0);
  const played = i => inn(i).length > 0;
  h += '</tbody><tfoot>' + [['득점', i => played(i) ? S.runs[t][i - 1] || 0 : ''], ['안타', i => played(i) ? inn(i).filter(c => (BS.BY[c.code] || {}).h).length : ''], ['실책', i => played(i) ? errs(i) : ''], ['잔루', i => played(i) ? inn(i).filter(c => c.lob).length : '']]
    .map(([l, fn]) => '<tr><th colspan="3" class="l">' + l + '</th>' + per(fn) + '<td colspan="6"></td></tr>').join('') + '</tfoot></table>';
  // 이 팀을 상대한 투수
  const pr = S.pit[f].map((p, i) => {
    const cs = cells.filter(c => (S.seg[t][c.seg] || {}).p === i);
    return { p, i, AB: cs.filter(c => (BS.BY[c.code] || {}).ab).length, SAC: cs.filter(c => (BS.BY[c.code] || {}).sac).length };
  }).filter(x => x.p.BF || x.p.NP);
  if (pr.length) h += '<table class="ps kpit"><thead><tr><th class="l">투수</th><th>투구 횟수</th><th>타자</th><th>타수</th><th>투구수</th><th>피안타</th><th>피홈런</th><th>희생타</th><th>4구</th><th>사구</th><th>삼진</th><th>실점</th><th>자책</th></tr></thead><tbody>' +
    pr.map(({ p, i, AB, SAC }) => '<tr><td class="l">' + esc(BS.pLabel(p)) + (i ? ' <small>구원</small>' : ' <small>선발</small>') + '</td><td>' + ipKBO(p.outs) + '</td><td>' + p.BF + '</td><td>' + AB + '</td><td>' + (BS.tracked(G, t) ? p.NP : '-') + '</td><td>' + p.H + '</td><td>' + p.HR + '</td><td>' + SAC + '</td><td>' + p.BB + '</td><td>' + p.HBP + '</td><td>' + p.SO + '</td><td>' + p.R + '</td><td>' + erOf(G, f, i, p) + '</td></tr>').join('') + '</tbody></table>';
  return '<div class="kbowrap">' + h + '</div>';
}
const ipKBO = o => { const w = Math.floor(o / 3), r = o % 3; return (w || !r ? w : '') + (r ? (w ? ' ' : '') + r + '/3' : ''); };
/* 용어집용 예시 칸 */
function kboSamples() {
  const fake = (o) => Object.assign({ adv: [], seq: '', tr: true, pmk: [] }, o);
  const ex = [
    [fake({ code: '1B', fld: '9', seq: 'SB', adv: [{ to: 2, pa: 1, bo: 2, fr: 1 }, { to: 4, pa: 1, bo: 4, rbi: 1, fr: 2 }], scored: true, er: true }), '우전 안타 → 2번 타자 때 2루(二) → 4번 타자 안타로 득점(타점이면 동그라미 四), 자책점(⊘)'],
    [fake({ code: '2B', fld: '78', seq: 'BMF' }), '좌중간 2루타. 볼카운트 칸: 볼(＼)·헛스윙(⊖)·파울(△)·타격(θ)'],
    [fake({ code: 'GO', fld: '6-3', seq: 'S', outNo: 1 }), '유격수 땅볼, 1루 송구 아웃. 가운데 Ⅰ = 이 이닝 첫 번째 아웃'],
    [fake({ code: 'FO', fld: '8', outNo: 2 }), '중견수 플라이 아웃(투아웃)'],
    [fake({ code: 'K', seq: 'SFB', outNo: 3 }), '헛스윙 삼진(마지막 ⊖)으로 쓰리아웃'],
    [fake({ code: 'BB', seq: 'BBSB', adv: [{ to: 2, code: 'SB', bo: 5, fr: 1 }, { to: 'X', code: 'CS', fld: '2-5', fr: 2, on: 1 }], outNo: 1 }), '볼넷 → 5번 타자 때 도루(S₅) → 3루 도루 실패(CS2-5)'],
    [fake({ code: 'SF', fld: '9', seq: 'B', outNo: 2 }), '우익수 희생플라이(네모)'],
    [fake({ code: 'E', fld: '6', seq: '', lob: 1 }), '유격수 실책 출루, 잔루(ℓ)']
  ];
  return '<div class="ksmp">' + ex.map(([c, t]) => '<figure><div class="kcell solo">' + kboCell(S || { cells: [] }, c) + '</div><figcaption>' + esc(t) + '</figcaption></figure>').join('') + '</div>';
}

/* ---------- 타순·득점 연결: 선두타자 출루 → 이닝 득점, 누가 누구를 불러들였나 ---------- */
const LO_KIND = c => { const d = BS.BY[c.code] || {}; if (d.h) return '안타'; if (['BB', 'IBB', 'HBP'].includes(c.code)) return '4사구'; if (c.reach) return '실책·야수선택 등'; return '범타'; };
const LO_KINDS = ['안타', '4사구', '실책·야수선택 등', '범타'];
function leadData(list) {
  const side = { us: {}, them: {} }, pl = {};
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, seen = {};
    S.cells.forEach(c => {
      const key = c.t + ':' + c.hz; if (seen[key]) return; seen[key] = 1;
      const sd = c.t === us ? 'us' : 'them', k = LO_KIND(c), runs = S.runs[c.t][c.inn - 1] || 0, on = c.reach ? '출루' : '범타';
      [k, on].forEach(kk => { const x = side[sd][kk] || (side[sd][kk] = { n: 0, sc: 0, r: 0 }); x.n++; if (runs > 0) x.sc++; x.r += runs; });
      if (sd === 'us') {
        const nm = (S.slots[us][c.s][c.pi] || {}).name || ''; if (PLACE(nm)) return;
        const x = pl[nm] || (pl[nm] = { n: 0, ob: 0, sc: 0, slots: {} }); x.n++; if (c.reach) x.ob++; if (runs > 0) x.sc++; x.slots[c.s + 1] = (x.slots[c.s + 1] || 0) + 1;
      }
    });
  });
  return { side, pl };
}
function linkData(list) {
  const M = {}, conv = {}, drv = {}, noRbi = {}, names = new Set();
  const nmAt = (S, us, c) => (S.slots[us][c.s][c.pi] || {}).name || ((c.s + 1) + '번');
  list.forEach(g => {
    const S = rep(g), us = g.us || 0;
    S.cells.filter(c => c.t === us).forEach(c => {
      const bat = nmAt(S, us, c); names.add(bat);
      const cv = conv[bat] || (conv[bat] = { on: 0, sc: 0 }); if (c.reach && c.reach < 4) { cv.on++; if (c.scored) cv.sc++; }
      const dv = drv[bat] || (drv[bat] = { pa: 0, men: 0, in: 0, risp: 0, rispIn: 0 });
      const men = [1, 2, 4].filter(m => c.bs & m).length; if (men) { dv.pa++; dv.men += men; if (c.bs & 6) dv.risp += [2, 4].filter(m => c.bs & m).length; }
      if (!c.scored) return;
      // 득점한 주자(대주자가 들어왔으면 대주자)
      const sa = c.adv.findIndex(a => a.to === 4 && !a.void);
      const runner = c.pr && sa >= c.pr.at ? c.pr.name.replace(/ #\d+$/, '') : bat;
      let d = null;
      if (c.reach === 4) { if (c.rbiSelf) d = c; }
      else { const a = c.adv[sa]; if (a && a.pa && a.rbi) d = S.cells[a.ci]; }
      if (!d) { const x = noRbi; x['s' + c.s] = (x['s' + c.s] || 0) + 1; x['p' + runner] = (x['p' + runner] || 0) + 1; return; }
      const dn = nmAt(S, us, d); names.add(runner);
      const k1 = 's' + d.s + ':' + c.s, k2 = 'p' + dn + ':' + runner; M[k1] = (M[k1] || 0) + 1; M[k2] = (M[k2] || 0) + 1;
      if (d !== c) { const dd = drv[dn] || (drv[dn] = { pa: 0, men: 0, in: 0, risp: 0, rispIn: 0 }); dd.in++; const a = c.adv[sa]; if (a && a.fr >= 2) dd.rispIn++; }
    });
  });
  return { M, conv, drv, noRbi, names: [...names] };
}
const lkState = { m: 'slot' };
function renderLink(list, boxId) {
  const box = $(boxId); if (!box) return;
  const L = leadData(list), K = linkData(list), st = lkState;
  // 1) 선두타자
  const pctS = x => x && x.n ? Math.round(x.sc / x.n * 100) : null;
  const bar = (lab, x, col) => { const p = pctS(x); return '<div class="sitr lor"><span>' + lab + '</span><i><b style="width:' + (p || 0) + '%;background:' + col + '"></b></i><em>' + (x && x.n ? '<b>' + p + '%</b> · ' + x.n + '이닝 · 평균 ' + (x.r / x.n).toFixed(1) + '점' : '기록 없음') + '</em></div>'; };
  let h = '<h3>선두타자 출루 → 그 이닝 득점</h3><div class="oswrap sit"><div class="oslg"><span><i style="background:var(--s1)"></i>선두 출루</span><span><i style="background:var(--s2)"></i>선두 범타</span><span>막대 = 그 이닝에 1점 이상 낸 비율</span></div>' +
    [['us', '우리 공격'], ['them', '상대 공격 (우리 수비)']].map(([k, l]) => '<div class="sitg">' + l + '</div>' + bar('선두 출루', L.side[k]['출루'], 'var(--s1)') + bar('선두 범타', L.side[k]['범타'], 'var(--s2)')).join('') + '</div>';
  const u = L.side.us, th = L.side.them, a1 = pctS(u['출루']), a0 = pctS(u['범타']), b1 = pctS(th['출루']), b0 = pctS(th['범타']);
  const ins = [];
  if (a1 != null && a0 != null) ins.push('우리 공격: 선두타자가 나가면 ' + a1 + '%, 못 나가면 ' + a0 + '% 확률로 득점');
  if (b1 != null && b0 != null) ins.push('우리 수비: 선두타자를 내보내면 ' + b1 + '%, 잡으면 ' + b0 + '% 확률로 실점');
  if (ins.length) h += '<p class="ins">' + ins.map(esc).join('<br>') + '</p>';
  h += '<div class="scroll"><table class="ps" style="min-width:0;margin-top:6px"><thead><tr><th class="l">선두타자 결과</th><th>우리 공격 이닝</th><th>득점 확률</th><th>평균 득점</th><th>상대 공격 이닝</th><th>실점 확률</th><th>평균 실점</th></tr></thead><tbody>' +
    LO_KINDS.map(k => { const x = u[k], y = th[k]; return '<tr><td class="l">' + k + '</td><td>' + (x ? x.n : 0) + '</td><td>' + (x ? pctS(x) + '%' : '-') + '</td><td>' + (x ? (x.r / x.n).toFixed(2) : '-') + '</td><td>' + (y ? y.n : 0) + '</td><td>' + (y ? pctS(y) + '%' : '-') + '</td><td>' + (y ? (y.r / y.n).toFixed(2) : '-') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  const lp = Object.entries(L.pl).sort((a, b) => b[1].n - a[1].n || b[1].ob / b[1].n - a[1].ob / a[1].n);
  if (lp.length) h += '<h3 style="margin-top:14px">선수별: 이닝 첫 타자로 나섰을 때</h3><div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th class="l">선수</th><th>주로 선 타순</th><th>선두 타석</th><th>출루</th><th>선두 출루율</th><th>그 이닝 득점 확률</th></tr></thead><tbody>' +
    lp.map(([n, x]) => { const top = Object.entries(x.slots).sort((a, b) => b[1] - a[1]).map(([s, c]) => s + '번' + (c > 1 ? '(' + c + ')' : '')).slice(0, 3).join(' '); return '<tr' + (x.n < 5 ? ' class="dim"' : '') + '><td class="l"><button class="lnk" data-pl="' + esc(n) + '">' + esc(n) + '</button></td><td>' + top + '</td><td>' + x.n + '</td><td>' + x.ob + '</td><td>' + r3(x.ob / x.n) + '</td><td>' + Math.round(x.sc / x.n * 100) + '%</td></tr>'; }).join('') + '</tbody></table></div><p class="small">선두 타석 5개 미만은 흐리게 표시합니다. 득점 확률은 그 선수가 첫 타자였던 이닝 중 1점 이상 낸 비율입니다.</p>';
  // 2) 누가 누구를 불러들였나
  const slotMode = st.m === 'slot';
  const keys = slotMode ? Array.from({ length: 9 }, (_, i) => i) : K.names.filter(n => !PLACE(n) && (Object.keys(K.M).some(k => k.startsWith('p' + n + ':') || k.endsWith(':' + n)) || K.noRbi['p' + n])).sort((a, b) => ((K.drv[b] || {}).in || 0) - ((K.drv[a] || {}).in || 0));
  const lab = k => slotMode ? (k + 1) + '번' : k;
  const get = (d, r) => K.M[(slotMode ? 's' + d + ':' + r : 'p' + d + ':' + r)] || 0;
  const vals = []; keys.forEach(d => keys.forEach(r => vals.push(get(d, r)))); const mx = Math.max(1, ...vals);
  const colTot = r => keys.reduce((s, d) => s + get(d, r), 0), rowTot = d => keys.reduce((s, r) => s + get(d, r), 0);
  let mtx = '<table class="hm lk"><thead><tr><th class="l">타점 낸 타자 ↓ · 득점한 주자 →</th>' + keys.map(r => '<th>' + esc(lab(r)) + '</th>').join('') + '<th>타점 합</th></tr></thead><tbody>';
  keys.forEach(d => {
    mtx += '<tr><th class="l">' + esc(lab(d)) + '</th>' + keys.map(r => { const v = get(d, r); if (!v) return '<td class="hc nil">' + (d === r ? '<small>·</small>' : '') + '</td>'; const [bg, fg] = seqColor(v / mx); return hmCell(bg, fg, '<b>' + v + '</b>', lab(d) + (d === r ? ' 홈런으로 자기 득점 ' : '이(가) ' + lab(r) + ' 주자를 불러들임 ') + v + '번'); }).join('') + '<td class="tot"><b>' + rowTot(d) + '</b></td></tr>';
  });
  mtx += '</tbody><tfoot><tr><th class="l">타점으로 들어온 득점</th>' + keys.map(r => '<td>' + colTot(r) + '</td>').join('') + '<td></td></tr><tr><th class="l">타점 없이 들어온 득점</th>' + keys.map(r => '<td>' + (K.noRbi[(slotMode ? 's' : 'p') + r] || 0) + '</td>').join('') + '<td></td></tr></tfoot></table>';
  const links = []; keys.forEach(d => keys.forEach(r => { const v = get(d, r); if (v && d !== r) links.push([d, r, v]); })); links.sort((a, b) => b[2] - a[2]);
  h += '<h3 style="margin-top:18px">누가 누구를 불러들였나</h3><div class="row" style="margin-bottom:8px">' + tgl('lk-m', [['slot', '타순 기준'], ['player', '선수 기준']], st.m) + '</div>' +
    (links.length ? '<p class="ins">많이 이어진 연결: ' + links.slice(0, 3).map(([d, r, v]) => esc(lab(d)) + ' → ' + esc(lab(r)) + ' ' + v + '점').join(' · ') + '</p>' : '') +
    '<div class="scroll">' + mtx + '</div><p class="small">줄은 타점을 낸 타자, 칸은 그 타점으로 홈을 밟은 주자입니다. 대각선은 홈런으로 자기 자신을 불러들인 득점입니다. 실책·폭투·병살타 등 타점이 없는 득점은 아래 줄에 따로 셉니다. 대주자가 들어온 뒤의 득점은 대주자에게 붙습니다.</p>';
  // 3) 선수별 득점 전환 · 주자 불러들인 비율
  const pls = K.names.filter(n => !PLACE(n) && ((K.conv[n] || {}).on || (K.drv[n] || {}).pa)).sort((a, b) => ((K.conv[b] || {}).on || 0) - ((K.conv[a] || {}).on || 0));
  if (pls.length) h += '<h3 style="margin-top:18px">출루 뒤 득점 · 주자 불러들이기</h3><div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th class="l">선수</th><th>출루</th><th>득점</th><th>득점 전환율</th><th>주자 있는 타석</th><th>누상 주자</th><th>불러들인 주자</th><th>불러들인 비율</th><th>득점권 주자</th><th>득점권 불러들임</th></tr></thead><tbody>' +
    pls.map(n => { const c = K.conv[n] || { on: 0, sc: 0 }, d = K.drv[n] || { pa: 0, men: 0, in: 0, risp: 0, rispIn: 0 }; return '<tr' + (c.on < 5 && d.men < 5 ? ' class="dim"' : '') + '><td class="l"><button class="lnk" data-pl="' + esc(n) + '">' + esc(n) + '</button></td><td>' + c.on + '</td><td>' + c.sc + '</td><td>' + pct(c.sc, c.on) + '</td><td>' + d.pa + '</td><td>' + d.men + '</td><td>' + d.in + '</td><td>' + pct(d.in, d.men) + '</td><td>' + d.risp + '</td><td>' + pct(d.rispIn, d.risp) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<p class="small"><b>타순 판단에 쓰는 법</b>: 득점 전환율이 높은 선수는 나간 뒤 잘 들어온 선수(주루와 뒤 타순의 힘이 섞인 값)라 앞 타순 후보, 불러들인 비율이 높은 선수는 주자가 있을 때 강한 선수라 그 뒤 타순 후보입니다. 홈런으로 자기 자신을 불러들인 것은 빼고 셉니다. 한 시즌에 선수당 표본이 수십 개뿐이라, 위 연결표와 함께 경향으로만 보세요.</p>';
  box.innerHTML = h;
  onTg(box, 'lk-m', v => { st.m = v; renderLink(list, boxId); });
  const hm = box.querySelector('.lk'); if (hm) hm.onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
}

/* ---------- 같은 경기에서 같은 투수·타자를 몇 번째 만나는가 ----------
   공격: 우리 타자가 상대 투수 한 명을 그 경기에서 1·2·3번째 상대할 때
   수비: 우리 투수가 상대 타순 한 자리(같은 타자)를 그 경기에서 1·2·3번째 상대할 때 */
function ttoRows(list, mode) {
  const out = [];
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, t = mode === 'bat' ? us : 1 - us, seen = {}, tr = BS.tracked(g, t);
    S.cells.forEach(c => {
      if (c.t !== t) return;
      const sg = S.seg[t][c.seg] || {}, p = sg.p != null ? sg.p : c.pp, pl = S.slots[t][c.s][c.pi] || {};
      const key = p + '|' + (mode === 'bat' ? pl.name : c.s + ':' + c.pi), k = seen[key] = (seen[key] || 0) + 1;
      const d = BS.BY[c.code] || {};
      out.push({ k: Math.min(3, k), slot: c.s, bat: pl.name || '', pit: (S.pit[1 - t][p] || {}).name || '', g,
        AB: d.ab ? 1 : 0, H: d.h ? 1 : 0, TB: d.h ? TBC[c.code] || 1 : 0, BB: c.code === 'BB' || c.code === 'IBB' ? 1 : 0, HBP: c.code === 'HBP' ? 1 : 0, SF: c.code === 'SF' ? 1 : 0, SO: d.so ? 1 : 0, RBI: c.rbi || 0, HR: c.code === 'HR' ? 1 : 0,
        np: tr ? (c.seq || '').length + (c.last ? 1 : 0) : null });
    });
  });
  return out;
}
const TTO_L = { bat: ['같은 투수와 첫 대결', '두 번째 대결', '세 번째 이상'], pit: ['같은 타자 첫 상대', '두 번째 상대', '세 번째 이상'] };
const ttoState = {};
function renderTTO(list, boxId, fixed) {
  const box = $(boxId); if (!box) return;
  const st = ttoState[boxId] || (ttoState[boxId] = { mode: fixed ? 'bat' : 'pit', who: '' });
  const pick = (rows, mode, who) => rows.filter(r => !who || (mode === 'bat' ? r.bat : r.pit) === who);
  const all = { bat: ttoRows(list, 'bat'), pit: ttoRows(list, 'pit') };
  const avail = ['bat', 'pit'].filter(m => pick(all[m], m, fixed ? fixed.who : '').length);
  if (!avail.length) { box.innerHTML = '<p class="small">이 범위에는 기록이 없습니다.</p>'; return; }
  if (!avail.includes(st.mode)) st.mode = avail[0];
  if (fixed) st.who = fixed.who;
  const mode = st.mode, pit = mode === 'pit';
  const names = fixed ? [] : [...new Set(all[mode].map(r => pit ? r.pit : r.bat))].filter(n => n && !PLACE(n)).sort();
  if (!fixed && st.who && !names.includes(st.who)) st.who = '';
  const rows = pick(all[mode], mode, st.who), tot = sumPA(rows);
  const grp = [1, 2, 3].map(k => { const rs = rows.filter(r => r.k === k), o = sumPA(rs); const np = rs.filter(r => r.np != null); o.NP = np.length ? np.reduce((s, r) => s + r.np, 0) / np.length : null; o.HR = rs.reduce((s, r) => s + r.HR, 0); return o; });
  const top = Math.max(1, Math.ceil(Math.max(tot.OPS || 0, ...grp.map(o => o.OPS || 0)) * 4) / 4), ref = (tot.OPS || 0) / top * 100;
  const L = TTO_L[mode], vs = pit ? '피' : '';
  let h = '<div class="row" style="margin-bottom:8px">' + (avail.length > 1 ? tgl('tt-mode', avail.map(m => [m, m === 'bat' ? (fixed ? '타격: 같은 투수 상대' : '우리 공격: 타자가 같은 투수를') : (fixed ? '투구: 같은 타자 상대' : '우리 수비: 투수가 같은 타자를')]), mode) : '') +
    (fixed ? '' : selBox('tt-who', names, st.who, pit ? '우리 투수 전체' : '우리 타자 전체')) + '</div>';
  h += '<div class="oswrap sit"><div class="oslg" style="justify-content:space-between"><span>' + esc(st.who || (pit ? '우리 투수 전체' : '우리 타자 전체')) + ' · 막대는 ' + vs + 'OPS</span><span><i class="dash"></i>전체 ' + vs + 'OPS ' + r3(tot.OPS) + '</span></div>' +
    grp.map((o, i) => '<div class="sitr ttr"><span>' + L[i] + '</span><i><b style="width:' + (o.PA ? (o.OPS || 0) / top * 100 : 0).toFixed(1) + '%;background:var(--s' + (i + 1) + ')"></b><u style="left:' + ref.toFixed(1) + '%"></u></i><em>' + (o.PA ? '<b>' + r3(o.OPS) + '</b> · ' + vs + '출루율 ' + r3(o.OBP) + ' · ' + o.PA + '타석' : '기록 없음') + '</em></div>').join('') + '</div>';
  const ins = [];
  if (grp[0].PA >= 10 && grp[1].PA >= 10 && grp[0].OPS != null && grp[1].OPS != null) {
    const dlt = grp[1].OPS - grp[0].OPS;
    ins.push(pit ? (dlt > 0.05 ? '두 번째 상대부터 피OPS가 ' + r3(dlt) + ' 올라갑니다. 타순이 한 바퀴 돈 뒤가 교체를 고민할 시점입니다.' : dlt < -0.05 ? '두 번째 상대에서 오히려 피OPS가 ' + r3(-dlt) + ' 낮습니다.' : '첫 상대와 두 번째 상대의 차이가 크지 않습니다.')
      : (dlt > 0.05 ? '같은 투수를 두 번째 만날 때 OPS가 ' + r3(dlt) + ' 올라갑니다. 투수에 적응하는 모습입니다.' : dlt < -0.05 ? '같은 투수를 두 번째 만날 때 OPS가 ' + r3(-dlt) + ' 떨어집니다.' : '첫 대결과 두 번째 대결의 차이가 크지 않습니다.'));
  }
  if (!pit) {
    const gs = [...new Set(rows.map(r => r.g))], one = gs.filter(g => { const S = rep(g); return S.pit[1 - (g.us || 0)].length <= 1; }).length;
    if (one) h += '<div class="banner" style="margin:8px 0">' + one + '/' + gs.length + '경기는 상대 투수 교체가 기록되지 않아, 그 경기의 상대 투수를 모두 한 명으로 봅니다. 실제로 투수가 바뀌었다면 "두 번째 대결"에 다른 투수와의 첫 대결이 섞여 있습니다. 상대 투수가 바뀔 때 투수 교체 버튼으로 남기면 정확해집니다.</div>';
  }
  if (ins.length) h += '<p class="ins">' + esc(ins[0]) + '</p>';
  h += '<div class="scroll"><table class="ps" style="min-width:0;margin-top:6px"><thead><tr><th class="l">' + (pit ? '같은 타자를' : '같은 투수를') + '</th><th>타석</th><th>타수</th><th>' + vs + '안타</th><th>' + vs + '홈런</th><th>4사구</th><th>삼진</th><th>' + (pit ? '피안타율' : '타율') + '</th><th>' + vs + '출루율</th><th>' + vs + '장타율</th><th>' + vs + 'OPS</th><th>삼진%</th><th>4사구%</th><th>타석당 투구</th></tr></thead><tbody>' +
    grp.map((o, i) => '<tr' + (o.PA && o.PA < 10 ? ' class="dim"' : '') + '><td class="l">' + ['1번째', '2번째', '3번째 이상'][i] + '</td><td>' + o.PA + '</td><td>' + o.AB + '</td><td>' + o.H + '</td><td>' + o.HR + '</td><td>' + (o.BB + o.HBP) + '</td><td>' + o.SO + '</td><td>' + r3(o.AVG) + '</td><td>' + r3(o.OBP) + '</td><td>' + r3(o.SLG) + '</td><td>' + r3(o.OPS) + '</td><td>' + pct(o.SO, o.PA) + '</td><td>' + pct(o.BB + o.HBP, o.PA) + '</td><td>' + (o.NP != null ? o.NP.toFixed(1) : '-') + '</td></tr>').join('') + '</tbody></table></div>';
  // 팀 전체를 볼 때: 선수별 1·2·3번째 OPS 비교
  if (!fixed && !st.who) {
    const ps = names.map(n => { const rs = pick(all[mode], mode, n); return [n, [1, 2, 3].map(k => sumPA(rs.filter(r => r.k === k))), rs.length]; }).filter(x => x[2]).sort((a, b) => b[2] - a[2]);
    h += '<h3 style="margin-top:14px">' + (pit ? '투수별' : '타자별') + ' ' + vs + 'OPS · 몇 번째 ' + (pit ? '상대' : '대결') + '</h3><div class="scroll"><table class="ps" style="min-width:0"><thead><tr><th class="l">' + (pit ? '투수' : '타자') + '</th><th>1번째</th><th>2번째</th><th>3번째 이상</th><th>2번째 − 1번째</th></tr></thead><tbody>' +
      ps.map(([n, o]) => { const d = o[0].PA && o[1].PA ? (o[1].OPS || 0) - (o[0].OPS || 0) : null; const cell = x => x.PA ? r3(x.OPS) + ' <span class="small">(' + x.PA + ')</span>' : '-'; return '<tr><td class="l"><button class="lnk" data-pl="' + esc(n) + '">' + esc(n) + '</button></td><td>' + cell(o[0]) + '</td><td>' + cell(o[1]) + '</td><td>' + cell(o[2]) + '</td><td>' + (d == null ? '-' : (d > 0 ? '+' : d < 0 ? '−' : '') + r3(Math.abs(d))) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="small">괄호 안은 타석 수입니다. 이름을 누르면 선수 페이지로 갑니다.</p>';
  }
  // 수비: 상대 타순 자리 × 몇 번째 상대 (피출루율)
  if (pit) h += ttoTimingHTML(list, st.who);
  if (pit) {
    const cells = {}; rows.forEach(r => { const x = cells[r.slot + ':' + r.k] || (cells[r.slot + ':' + r.k] = []); x.push(r); });
    const v = Object.values(cells).filter(rs => rs.length >= 5).map(rs => sumPA(rs).OBP || 0), mn = v.length ? Math.min(...v) : 0, mx = Math.max(mn + 0.01, ...v);
    let t = '<table class="hm tto"><thead><tr><th class="l">상대 타순</th><th>1번째 상대</th><th>2번째</th><th>3번째 이상</th></tr></thead><tbody>';
    for (let s = 0; s < 9; s++) {
      t += '<tr><th class="l">' + (s + 1) + '번</th>' + [1, 2, 3].map(k => { const rs = cells[s + ':' + k]; if (!rs) return '<td class="hc nil">–</td>'; const o = sumPA(rs), [bg, fg] = seqColor(((o.OBP || 0) - mn) / (mx - mn)); return hmCell(bg, fg, '<b>' + r3(o.OBP) + '</b><small>' + o.PA + '타석</small>', (s + 1) + '번 타자를 ' + k + (k === 3 ? '번째 이상' : '번째') + ' 상대: 피출루율 ' + r3(o.OBP) + ', 피OPS ' + r3(o.OPS) + ', ' + o.PA + '타석', o.PA < 5 ? ' data-lo="1"' : ''); }).join('') + '</tr>';
    }
    t += '</tbody></table>';
    h += '<h3 style="margin-top:14px">상대 타순 × 몇 번째 상대 (피출루율)</h3><div class="scroll">' + t + '</div><p class="small">상대 라인업 이름을 적지 않기 때문에, 한 경기 안에서는 같은 타순 자리를 같은 타자로 봅니다(상대 교체를 기록했다면 교체된 타자는 따로 셉니다). 경기끼리는 "몇 번째 상대"만 묶어서 누적합니다. 색이 진할수록 많이 출루를 허용했습니다. 5타석 미만 칸은 흐리게 표시하고 색 기준에서 뺍니다.</p>';
  } else h += '<p class="small">한 경기 안에서 같은 상대 투수를 몇 번째 만났는지로 나눠, 여러 경기를 합칩니다. 투수가 바뀌면 새 투수와의 대결은 다시 1번째부터 셉니다. 10타석 미만은 흐리게 표시합니다.</p>';
  box.innerHTML = h;
  onTg(box, 'tt-mode', m => { st.mode = m; if (!fixed) st.who = ''; renderTTO(list, boxId, fixed); });
  const w = box.querySelector('.tt-who'); if (w) w.onchange = e => { st.who = e.target.value; renderTTO(list, boxId, fixed); };
  const tm = box.querySelector('.ttm'); if (tm) tm.onclick = e => { const g = e.target.closest('[data-tip]'); if (g) toast(g.dataset.tip); };
  const hm = box.querySelector('.hm.tto'); if (hm) hm.onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
  box.querySelectorAll('[data-pl]').forEach(b => b.onclick = e => { e.stopPropagation(); openPlayer(b.dataset.pl); });
}

/* 우리 투수가 같은 경기에서 타순 두 번째·세 번째 바퀴를 처음 맞는 시점 */
function ttoTiming(list, who) {
  const out = [];
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, t = 1 - us, tr = BS.tracked(g, t);
    const by = {};
    S.cells.filter(c => c.t === t).forEach(c => { const p = (S.seg[t][c.seg] || {}).p; (by[p] = by[p] || []).push(c); });
    Object.entries(by).forEach(([p, cs]) => {
      const name = (S.pit[us][p] || {}).name || ''; if (who && name !== who) return;
      const seen = {}, first = cs[0], rec = { g, name, start: first.inn === 1 && first.o0 === 0 && +p === 0, bf: cs.length, t2: null, t3: null };
      let np = 0;
      cs.forEach((c, i) => {
        const k = seen[c.s + ':' + c.pi] = (seen[c.s + ':' + c.pi] || 0) + 1;
        const at = () => ({ inn: c.inn, o0: c.o0, ipOuts: (c.inn - first.inn) * 3 + c.o0 - first.o0, np: tr ? np : null, bf: i });
        if (k === 2 && !rec.t2) rec.t2 = at();
        if (k === 3 && !rec.t3) rec.t3 = at();
        np += (c.seq || '').length + (c.last ? 1 : 0);
      });
      out.push(rec);
    });
  });
  return out;
}
const ipTxt = o => Math.floor(o / 3) + (o % 3 ? '.' + (o % 3) : '');
const whenTxt = x => x.inn + '회 ' + ['무사', '1사', '2사'][Math.min(2, x.o0)];
function median(a) { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }
function ttoTimingHTML(list, who) {
  const recs = ttoTiming(list, who); if (!recs.length) return '';
  const names = [...new Set(recs.map(r => r.name))].filter(n => n && !PLACE(n));
  const per = names.map(n => {
    const rs = recs.filter(r => r.name === n), r2 = rs.filter(r => r.t2), r3x = rs.filter(r => r.t3);
    const pos = x => x.inn - 1 + x.o0 / 3;
    return { n, app: rs.length, st: rs.filter(r => r.start).length, r2, r3x, m2: median(r2.map(r => pos(r.t2))), ip2: median(r2.map(r => r.t2.ipOuts)), np2: median(r2.filter(r => r.t2.np != null).map(r => r.t2.np)), m3: median(r3x.map(r => pos(r.t3))) };
  }).filter(x => x.app).sort((a, b) => b.r2.length - a.r2.length || b.app - a.app);
  const maxInn = Math.max(7, ...recs.flatMap(r => [r.t2, r.t3].filter(Boolean).map(x => x.inn)));
  const W = 640, L = 86, R = 16, rowH = 40, T = 26, H = T + per.length * rowH + 22, x = v => L + v / maxInn * (W - L - R);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px;display:block" role="img" aria-label="투수별 두 번째·세 번째 바퀴 시작 시점">';
  for (let i = 0; i <= maxInn; i++) s += '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (T - 6) + '" y2="' + (H - 20) + '" class="osg"/>' + (i < maxInn ? '<text x="' + (x(i) + x(i + 1)) / 2 + '" y="' + (T - 10) + '" text-anchor="middle" class="ost">' + (i + 1) + '회</text>' : '');
  per.forEach((p, i) => {
    const cy = T + i * rowH + rowH / 2;
    s += '<text x="' + (L - 8) + '" y="' + (cy + 4) + '" text-anchor="end" class="osx" style="font-size:13px">' + esc(p.n) + '</text>';
    const dots = (arr, key, col, dy) => {
      const grp = {};
      arr.forEach(r => { const v = r[key], k = v.inn + ':' + v.o0; (grp[k] = grp[k] || []).push(r); });
      Object.values(grp).forEach(rs => {
        const v = rs[0][key], px = x(v.inn - 1 + v.o0 / 3 + 1 / 6), n = rs.length, rr = 4.5 + 2.2 * (Math.sqrt(n) - 1);
        const tip = (key === 't2' ? '두 번째' : '세 번째') + ' 바퀴 시작 ' + whenTxt(v) + ' · ' + n + '경기: ' + rs.map(r => r.g.meta.date.slice(5).replace('-', '/') + ' vs ' + r.g.teams[1 - (r.g.us || 0)].name + '(' + ipTxt(r[key].ipOuts) + '이닝' + (r[key].np != null ? ', ' + r[key].np + '구' : '') + ')').join(', ');
        s += '<g class="osb" data-tip="' + esc(tip) + '"><circle cx="' + px + '" cy="' + (cy + dy) + '" r="' + (rr + 4) + '" fill="transparent"/><circle cx="' + px + '" cy="' + (cy + dy) + '" r="' + rr + '" fill="' + col + '" stroke="var(--card)" stroke-width="1.5"/>' + (n > 1 ? '<text x="' + px + '" y="' + (cy + dy + 3.5) + '" text-anchor="middle" fill="#fff" font-size="10" font-weight="700">' + n + '</text>' : '') + '<title>' + esc(tip) + '</title></g>';
      });
    };
    dots(p.r2, 't2', 'var(--s1)', -4); dots(p.r3x, 't3', 'var(--s2)', 5);
    if (p.m2 != null) { const mx2 = x(p.m2 + 1 / 6); s += '<path d="M' + mx2 + ' ' + (cy + 9) + 'l-5 8h10z" fill="var(--ink)"/>'; }
  });
  s += '</svg>';
  const atM = m => { let i = Math.floor(m), o = Math.round((m - i) * 3); if (o > 2) { i++; o = 0; } return (i + 1) + '회 ' + ['무사', '1사', '2사'][o]; };
  const sum = per.filter(p => p.m2 != null).map(p => p.n + ' 투수는 보통 ' + atM(p.m2) + ' 무렵 두 번째 바퀴를 맞습니다(등판 후 ' + ipTxt(Math.round(p.ip2)) + '이닝' + (p.np2 != null ? ', ' + Math.round(p.np2) + '구' : '') + ', ' + p.r2.length + '경기 기준)');
  return '<h3 style="margin-top:16px">두 번째 바퀴는 언제 오나</h3><div class="oswrap"><div class="oslg"><span><i style="background:var(--s1)"></i>두 번째 바퀴 시작</span><span><i style="background:var(--s2)"></i>세 번째 바퀴 시작</span><span>▲ 두 번째 바퀴 중앙값</span></div><div class="ttm">' + s + '</div></div>' +
    (sum.length ? '<p class="ins">' + sum.slice(0, 4).map(esc).join('<br>') + '</p>' : '') +
    '<div class="scroll"><table class="ps" style="min-width:0;margin-top:6px"><thead><tr><th class="l">투수</th><th>등판</th><th>선발</th><th>두 번째 바퀴까지 간 경기</th><th>보통 시작 시점</th><th>그때까지 투구 이닝</th><th>그때 투구 수</th><th>세 번째 바퀴까지 간 경기</th><th>보통 시작 시점</th></tr></thead><tbody>' +
    per.map(p => { const at = m => m == null ? '-' : atM(m); return '<tr><td class="l">' + esc(p.n) + '</td><td>' + p.app + '</td><td>' + p.st + '</td><td>' + p.r2.length + '</td><td>' + at(p.m2) + '</td><td>' + (p.ip2 == null ? '-' : ipTxt(Math.round(p.ip2))) + '</td><td>' + (p.np2 == null ? '-' : Math.round(p.np2) + '구') + '</td><td>' + p.r3x.length + '</td><td>' + at(p.m3) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<p class="small">점 안의 숫자는 같은 시점에 두 번째(세 번째) 바퀴를 맞은 경기 수입니다. 그 투수가 상대한 타순 자리를 다시 만나는 첫 타석을 두 번째 바퀴의 시작으로 봅니다. 구원 투수는 등판한 뒤 9명을 상대하면 두 번째 바퀴가 됩니다. 시작 시점은 중앙값이고, 점을 누르면 그 경기의 정확한 시점이 보입니다.</p>';
}

/* ---------- 베이스 득실: 무엇으로 베이스를 얻고 내줬나 ---------- */
const GB = [['hit', '안타', 'var(--s1)'], ['sb', '도루', 'var(--s3)'], ['adv', '진루타·야수선택 등', 'var(--gbn)'], ['bb', '4사구', 'var(--s2)'], ['err', '실책', 'var(--s6)'], ['wp', '폭투·포일·보크', 'var(--s4)']];
const GB_FREE = ['bb', 'err', 'wp'];
function gbCat(code) { const d = BS.BY[code] || {}; return d.h ? 'hit' : ['BB', 'IBB', 'HBP'].includes(code) ? 'bb' : ['E', 'KE', 'CI'].includes(code) ? 'err' : ['KWP', 'KPB'].includes(code) ? 'wp' : 'adv'; }
function gbGame(g) {
  const S = rep(g), us = g.us || 0, mk = () => { const o = {}; GB.forEach(([k]) => o[k] = 0); return o; }, r = { g, us: mk(), them: mk(), res: gameResult(S, g) };
  S.cells.forEach(c => {
    const o = c.t === us ? r.us : r.them, d = BS.BY[c.code] || {};
    if (c.reach) { const own = c.be && d.b ? Math.min(c.reach, d.b) : c.reach; o[gbCat(c.code)] += own; o.err += c.reach - own; }
    c.adv.forEach(a => {
      if (a.to === 'X' || a.void) return;
      const n = a.to - a.fr, k = a.pa ? (a.e ? 'err' : gbCat((S.cells[a.ci] || {}).code)) : a.code === 'SB' ? 'sb' : a.code === 'RE' ? 'err' : ['WP', 'PB', 'BK'].includes(a.code) ? 'wp' : 'adv';
      o[k] += n;
    });
  });
  const sum = (o, ks) => ks.reduce((x, k) => x + o[k], 0);
  r.fu = sum(r.us, GB_FREE); r.ft = sum(r.them, GB_FREE); r.diff = r.fu - r.ft;
  return r;
}
const gbState = { m: 'avg' };
function renderBases(list, boxId) {
  const box = $(boxId); if (!box) return;
  const rs = list.map(gbGame).filter(r => GB.some(([k]) => r.us[k] || r.them[k])), n = rs.length, st = gbState;
  if (!n) { box.innerHTML = '<p class="small">이 범위에는 기록이 없습니다.</p>'; return; }
  const T = { us: {}, them: {} }; ['us', 'them'].forEach(s => GB.forEach(([k]) => T[s][k] = rs.reduce((x, r) => x + r[s][k], 0)));
  const all = s => GB.reduce((x, [k]) => x + T[s][k], 0), free = s => GB_FREE.reduce((x, k) => x + T[s][k], 0);
  const f = v => st.m === 'avg' ? (v / n).toFixed(1) : String(v), mx = Math.max(all('us'), all('them'), 1);
  const bar = (s, l) => '<div class="gbr"><b>' + l + '</b><div class="gbb">' + GB.map(([k, lab, c]) => { const v = T[s][k], w = v / mx * 100; if (!v) return ''; const tip = l + ' · ' + lab + ': 경기당 ' + (v / n).toFixed(1) + '베이스, 모두 ' + v + '베이스 (' + pct(v, all(s)) + ')'; return '<i data-tip="' + esc(tip) + '" title="' + esc(tip) + '" class="gb-' + k + '" style="width:' + w + '%;background:' + c + '">' + (w > 9 ? f(v) : '') + '</i>'; }).join('') + '</div><em>계 <b>' + f(all(s)) + '</b> · 거저 <b>' + f(free(s)) + '</b> (' + pct(free(s), all(s)) + ')</em></div>';
  const dh = T.us.hit - T.them.hit, df = free('us') - free('them'), sg = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + f(Math.abs(v)), unit = st.m === 'avg' ? '경기당 ' : '모두 ';
  const wl = a => { const c = k => a.filter(r => r.res.r === k).length; return c('승') + '승 ' + c('패') + '패' + (c('무') ? ' ' + c('무') + '무' : ''); }, fin = rs.filter(r => r.res.r);
  const P = fin.filter(r => r.diff > 0), M = fin.filter(r => r.diff < 0);
  let h = '<div class="row" style="margin-bottom:8px">' + tgl('gb-m', [['avg', '경기당'], ['sum', '합계']], st.m) + '</div><div class="oswrap"><div class="oslg">' + GB.map(([k, l, c]) => '<span><i style="background:' + c + '"></i>' + l + '</span>').join('') + '</div>' + bar('us', '우리') + bar('them', '상대') + '</div>' +
    '<p class="ins">안타로 얻은 베이스는 ' + unit + sg(dh) + ', 거저 얻은 베이스는 ' + unit + sg(df) + ' (우리 − 상대)</p>' +
    (P.length + M.length ? '<p class="small">거저 얻은 베이스가 상대보다 많았던 경기 ' + (P.length ? wl(P) : '없음') + ' · 적었던 경기 ' + (M.length ? wl(M) : '없음') + '</p>' : '');
  h += '<div class="scroll"><table class="ps" style="min-width:0;margin-top:6px"><thead><tr><th class="l">베이스를 얻은 방법</th><th>우리</th><th>상대</th><th>차이</th></tr></thead><tbody>' +
    GB.map(([k, l]) => '<tr><td class="l">' + l + (GB_FREE.includes(k) ? ' <span class="small">거저</span>' : '') + '</td><td>' + f(T.us[k]) + '</td><td>' + f(T.them[k]) + '</td><td>' + sg(T.us[k] - T.them[k]) + '</td></tr>').join('') +
    '<tr class="sum"><td class="l">합계</td><td>' + f(all('us')) + '</td><td>' + f(all('them')) + '</td><td>' + sg(all('us') - all('them')) + '</td></tr></tbody></table></div>';
  const md = Math.max(1, ...rs.map(r => Math.abs(r.diff)));
  h += '<h3 style="margin-top:16px">경기별 거저 얻은 베이스 차이</h3><div class="oswrap gbg">' + rs.slice().sort((a, b) => (b.g.meta.date || '').localeCompare(a.g.meta.date || '')).map(r => {
    const w = Math.abs(r.diff) / md * 50, opp = r.g.teams[1 - (r.g.us || 0)].name;
    return '<div class="gbd"><span>' + esc((r.g.meta.date || '').slice(5).replace('-', '/')) + ' ' + esc(opp) + '<small>' + (r.res.r || '진행') + ' ' + r.res.rf + ':' + r.res.ra + '</small></span><i><u style="' + (r.diff >= 0 ? 'left:50%' : 'right:50%') + ';width:' + w + '%;background:var(' + (r.diff >= 0 ? '--s3' : '--s2') + ')"></u></i><em><b>' + (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '') + Math.abs(r.diff) + '</b> <small>' + r.fu + ' / ' + r.ft + '</small></em></div>';
  }).join('') + '</div><p class="small">오른쪽(초록)은 우리가 거저 더 얻은 경기, 왼쪽(주황)은 더 내준 경기입니다. 작은 숫자는 우리 / 상대입니다.</p>' +
    '<p class="small">타자와 주자가 나아간 베이스를 모두 셉니다. 단타는 1, 홈런은 4이고, 그때 주자가 나아간 만큼도 안타 몫입니다. <b>거저</b>는 4사구, 실책(타격방해 포함), 폭투·포일·보크로 나아간 베이스입니다. 상대의 거저 베이스는 우리 투수와 수비가 내준 것입니다.</p>';
  box.innerHTML = h;
  onTg(box, 'gb-m', v => { st.m = v; renderBases(list, boxId); });
  box.querySelector('.oswrap').onclick = e => { const c = e.target.closest('[data-tip]'); if (c) toast(c.dataset.tip); };
}

/* ---------- 누적 기록 ---------- */
const SF_KEY = 'bsk-stats-filter';
let stF = null, stSort = { bat: ['OPS', -1], pit: ['IP', -1] };
function allGames() { return Object.values(games).filter(g => !g.demo && g.events && g.events.length); }
function stValues() {
  const gs = allGames();
  return { seasons: [...new Set(gs.map(seasonOf))].sort().reverse(), comps: [...new Set(gs.map(compOf))], stages: [...new Set(gs.map(stageOf))] };
}
function loadStF() {
  if (stF) return stF;
  try { const x = JSON.parse(localStorage.getItem(SF_KEY) || 'null'); if (x) stF = { seasons: new Set(x.seasons), comps: new Set(x.comps), stages: new Set(x.stages), pre: x.pre == null ? null : x.pre }; } catch (e) { }
  if (!stF) { const v = stValues(); stF = { seasons: new Set(v.seasons.slice(0, 1)), comps: new Set(v.comps.filter(c => !OFFICIAL_NOT.includes(c))), stages: new Set(v.stages) }; }
  return stF;
}
function saveStF() { try { localStorage.setItem(SF_KEY, JSON.stringify({ seasons: [...stF.seasons], comps: [...stF.comps], stages: [...stF.stages], pre: stF.pre })); } catch (e) { } }
const PRESETS = [
  ['SBC 정규리그', v => ({ comps: ['SBC'], stages: ['정규리그'] })],
  ['SBC 정규 + 플레이오프', v => ({ comps: ['SBC'], stages: ['정규리그', '플레이오프'] })],
  ['SBC 플레이오프', v => ({ comps: ['SBC'], stages: ['플레이오프'] })],
  ['하계교류전', v => ({ comps: ['하계교류전'], stages: v.stages })],
  ['킹고배', v => ({ comps: ['킹고배'], stages: v.stages })],
  ['공식전 전체', v => ({ comps: v.comps.filter(c => !OFFICIAL_NOT.includes(c)), stages: v.stages })],
  ['연습 포함 전체', v => ({ comps: v.comps, stages: v.stages })],
];
function aggregate(list) {
  const bat = {}, pit = {}, rec = { n: 0, W: 0, L: 0, D: 0, P: 0, RF: 0, RA: 0 };
  const Z = () => ({ G: 0, PA: 0, AB: 0, R: 0, H: 0, D: 0, T: 0, HR: 0, RBI: 0, BB: 0, HBP: 0, SO: 0, SB: 0, CS: 0, BRO: 0, SAC: 0, SF: 0 });
  list.forEach(g => {
    const S = rep(g), us = g.us || 0, res = gameResult(S, g);
    rec.n++; rec.RF += res.rf; rec.RA += res.ra; if (res.r === '승') rec.W++; else if (res.r === '패') rec.L++; else if (res.r === '무') rec.D++; else rec.P++;
    const seenB = new Set(), seenP = new Set();
    S.batKeys.map(k => S.bat[k]).filter(b => b.t === us).forEach(b => {
      const a = bat[b.name] || (bat[b.name] = Object.assign({ name: b.name, no: b.no }, Z()));
      if (!seenB.has(b.name)) { a.G++; seenB.add(b.name); } if (b.no) a.no = b.no;
      Object.keys(Z()).forEach(k => { if (k !== 'G') a[k] += b[k] || 0; });
    });
    const er = g.meta.er || {};
    S.pit[us].forEach((p, i) => {
      if (!p.BF && !p.outs && !p.NP) return;
      const a = pit[p.name] || (pit[p.name] = { name: p.name, no: p.no, G: 0, W: 0, L: 0, outs: 0, BF: 0, NP: 0, PS: 0, PB: 0, H: 0, HR: 0, BB: 0, HBP: 0, SO: 0, R: 0, ER: 0, erMiss: 0 });
      if (!seenP.has(p.name)) { a.G++; seenP.add(p.name); }
      ['outs', 'BF', 'NP', 'PS', 'PB', 'H', 'HR', 'BB', 'HBP', 'SO', 'R'].forEach(k => a[k] += p[k] || 0);
      a.ER += erOf(g, us, i, p);
    });
    const dc = decOf(g, S); if (dc && dc.name && pit[dc.name]) pit[dc.name][dc.k === 'w' ? 'W' : 'L']++;
  });
  return { bat: Object.values(bat), pit: Object.values(pit), rec };
}
const rate = (n, d, k) => d ? (n / d).toFixed(k == null ? 3 : k).replace(/^0(?=\.)/, '') : '-';
const BCOLS = [['name', '선수'], ['G', '경기'], ['PA', '타석'], ['AB', '타수'], ['H', '안타'], ['D', '2루타'], ['T', '3루타'], ['HR', '홈런'], ['R', '득점'], ['RBI', '타점'], ['BB', '볼넷'], ['HBP', '사구'], ['SO', '삼진'], ['SB', '도루'], ['CS', '도루실패'], ['BRO', '주루사'], ['SAC', '희생'], ['AVG', '타율'], ['OBP', '출루율'], ['SLG', '장타율'], ['OPS', 'OPS']];
const PCOLS = [['name', '투수'], ['G', '경기'], ['W', '승'], ['L', '패'], ['IP', '이닝'], ['BF', '타자'], ['NP', '투구수'], ['PS', 'S'], ['PB', 'B'], ['H', '피안타'], ['HR', '피홈런'], ['BB4', '4사구'], ['SO', '삼진'], ['R', '실점'], ['ER', '자책'], ['ERA', '평균자책(7)'], ['WHIP', 'WHIP']];
function batVal(b, k) {
  const tb = b.H + b.D + 2 * b.T + 3 * b.HR, ob = b.AB + b.BB + b.HBP + b.SF;
  if (k === 'AVG') return b.AB ? b.H / b.AB : -1;
  if (k === 'OBP') return ob ? (b.H + b.BB + b.HBP) / ob : -1;
  if (k === 'SLG') return b.AB ? tb / b.AB : -1;
  if (k === 'OPS') return (ob ? (b.H + b.BB + b.HBP) / ob : 0) + (b.AB ? tb / b.AB : 0);
  return b[k];
}
function batText(b, k) { if (k === 'name') return b.name; const v = batVal(b, k); return ['AVG', 'OBP', 'SLG', 'OPS'].includes(k) ? (v < 0 ? '-' : v.toFixed(3).replace(/^0(?=\.)/, '')) : v; }
function pitVal(p, k) {
  const ip = p.outs / 3;
  if (k === 'IP') return p.outs; if (k === 'BB4') return p.BB + p.HBP;
  if (k === 'ERA') return p.erMiss || !ip ? 99 : p.ER * 7 / ip;
  if (k === 'WHIP') return ip ? (p.H + p.BB) / ip : 99;
  if (k === 'ER') return p.erMiss ? -1 : p.ER;
  return p[k];
}
function pitText(p, k) {
  if (k === 'name') return p.name; if (k === 'IP') return ip(p.outs);
  if (k === 'ERA') return p.erMiss || !p.outs ? '-' : (p.ER * 7 / (p.outs / 3)).toFixed(2);
  if (k === 'WHIP') return p.outs ? ((p.H + p.BB) / (p.outs / 3)).toFixed(2) : '-';
  if (k === 'ER') return p.erMiss ? (p.ER ? p.ER + '+' : '-') : p.ER;
  return pitVal(p, k);
}
function sorted(rows, [k, dir], val) { return rows.slice().sort((a, b) => { const x = k === 'name' ? a.name : val(a, k), y = k === 'name' ? b.name : val(b, k); return (x > y ? 1 : x < y ? -1 : 0) * dir || a.name.localeCompare(b.name); }); }
function filteredGames() { const f = loadStF(); return allGames().filter(g => f.seasons.has(seasonOf(g)) && f.comps.has(compOf(g)) && f.stages.has(stageOf(g))).sort((a, b) => (a.meta.date || '').localeCompare(b.meta.date || '')); }
const ST_TABS = [['spray', '타구 분포'], ['inn', '이닝별 득실'], ['base', '베이스 득실'], ['cnt', '볼카운트'], ['sit', '상황별 · 득점 기대'], ['link', '타순 · 득점 연결'], ['tto', '같은 투수·타자 몇 번째']];
let stTab = (() => { try { return localStorage.getItem('bsk-st-tab') || 'bat'; } catch (e) { return 'bat'; } })();
if (stTab === 'tbl' || !(['bat', 'pit'].includes(stTab) || ST_TABS.some(x => x[0] === stTab))) stTab = 'bat';
let stTeam = ['bat', 'pit'].includes(stTab) ? 'inn' : stTab;
const GRP = {
  bat: [['비율', ['PA', 'AVG', 'OBP', 'SLG', 'OPS'], 'OPS'], ['안타', ['AB', 'H', 'D', 'T', 'HR'], 'H'], ['타점', ['RBI', 'R', 'BB', 'HBP', 'SO'], 'RBI'], ['주루', ['G', 'SB', 'CS', 'BRO', 'SAC'], 'SB'], ['전체', null]],
  pit: [['성적', ['W', 'L', 'IP', 'ERA', 'WHIP', 'SO'], 'IP'], ['내준 것', ['H', 'HR', 'BB4', 'R', 'ER'], 'R'], ['투구', ['G', 'BF', 'NP', 'PS', 'PB'], 'NP'], ['전체', null]]
};
const stGrp = { bat: 0, pit: 0 };
function renderStats() {
  const v = stValues(), f = loadStF();
  const tog = (arr, set, key, lab) => arr.map(x => '<button data-tk="' + key + '" data-tv="' + esc(x) + '" aria-pressed="' + set.has(x) + '">' + esc(lab ? lab(x) : x) + '</button>').join('') || '<span class="small">기록된 경기가 없습니다</span>';
  $('stPre').innerHTML = PRESETS.map((p, i) => '<button data-pre="' + i + '" aria-pressed="' + (f.pre === i) + '">' + esc(p[0]) + '</button>').join('');
  $('stSea').innerHTML = tog(v.seasons, f.seasons, 'seasons');
  $('stComp').innerHTML = tog(v.comps, f.comps, 'comps');
  $('stStage').innerHTML = tog(v.stages, f.stages, 'stages', stageLabel);
  const list = filteredGames(), A = aggregate(list), rc = A.rec;
  const cs = [...f.comps].filter(c => v.comps.includes(c)), scope = f.pre != null && PRESETS[f.pre] ? PRESETS[f.pre][0] : cs.length > 2 ? cs.slice(0, 2).join(', ') + ' 외 ' + (cs.length - 2) : cs.join(', ') || '대회 없음';
  $('stScope').innerHTML = '<b>' + esc([...f.seasons].join('·') + ' ' + scope) + '</b><span>' + rc.n + '경기 ' + rc.W + '승 ' + rc.L + '패' + (rc.D ? ' ' + rc.D + '무' : '') + (rc.P ? ' (진행 중 ' + rc.P + ')' : '') + ', ' + rc.RF + '득점 ' + rc.RA + '실점</span>';
  if (!list.length) { $('stOut').innerHTML = '<div class="empty"><p>고른 범위에 해당하는 경기가 없습니다. 위의 바꾸기를 눌러 시즌·대회·단계를 켜 주세요.</p></div>'; return; }
  const bt = sorted(A.bat, stSort.bat, batVal), pt = sorted(A.pit, stSort.pit, pitVal);
  const kind = ['bat', 'pit'].includes(stTab) ? stTab : 'team';
  const incl = '<details><summary class="small" style="cursor:pointer;min-height:44px;display:flex;align-items:center">포함된 경기 ' + list.length + '개 보기</summary><ul class="gl">' + list.map(g => { const s = rep(g), r = gameResult(s, g); return '<li><div class="t"><b>' + esc(g.meta.date) + ' vs ' + esc(g.teams[1 - (g.us || 0)].name) + '</b><span class="small">' + esc(compOf(g)) + ' · ' + esc(stageLabel(stageOf(g))) + (g.meta.league ? ' · ' + esc(g.meta.league) : '') + ' · ' + r.rf + ' : ' + r.ra + ' ' + (r.r || '진행 중') + '</span></div></li>'; }).join('') + '</ul></details>';
  $('stOut').innerHTML = '<div class="st3" role="tablist">' + [['bat', '타자'], ['pit', '투수'], ['team', '팀 분석']].map(([k, l]) => '<button role="tab" data-stm="' + k + '" aria-pressed="' + (kind === k) + '">' + l + '</button>').join('') + '</div>' +
    (kind === 'team' ? '<div class="tog" style="margin:12px 0" role="tablist">' + ST_TABS.map(([k, l]) => '<button role="tab" data-stt="' + k + '" aria-pressed="' + (stTab === k) + '">' + l + '</button>').join('') + '</div>' : '') + '<div id="stTabOut"></div>';
  const o = $('stTabOut');
  if (kind !== 'team') {
    const B = kind === 'bat', cols = B ? BCOLS : PCOLS, gi = stGrp[kind], keys = GRP[kind][gi][1], use = keys ? ['name'].concat(keys).map(k => cols.find(c => c[0] === k)) : cols, sk = stSort[kind], rows = B ? bt : pt, tx = B ? batText : pitText;
    const lab = (k, l) => k === 'ERA' && keys ? '평균자책' : k === 'PS' ? '스트' : k === 'PB' ? '볼' : l;
    o.innerHTML = '<div class="stg">' + GRP[kind].map((g, i) => '<button data-sg="' + kind + ':' + i + '" aria-pressed="' + (i === gi) + '">' + g[0] + '</button>').join('') + '</div>' +
      '<div class="scroll"><table class="stt' + (keys ? '' : ' all') + '"><thead><tr>' + use.map(([k, l]) => '<th data-sk="' + kind + ':' + k + '"' + (sk[0] === k ? ' aria-sort="' + (sk[1] < 0 ? 'descending' : 'ascending') + '"' : '') + '>' + lab(k, l) + (sk[0] === k ? (sk[1] < 0 ? '▾' : '▴') : '') + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr>' + use.map(([k]) => '<td' + (sk[0] === k ? ' class="on"' : '') + '>' + (k === 'name' ? '<button class="lnk" data-pl="' + esc(r.name) + '">' + esc(r.name) + '</button>' : esc(tx(r, k))) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
      '<p class="small">이름을 누르면 선수 기록이 열리고, 열 이름을 누르면 순서가 바뀝니다. ' + (B ? '타율·출루율·장타율은 이 범위의 합계로 계산합니다.' : '평균자책은 7이닝 기준(자책×7÷이닝)입니다. 자책은 자동 계산하며, 수비 시트에서 직접 고친 값이 있으면 그 값을 씁니다.') + '</p>' + incl +
      '<div class="exp"><button class="btn" id="stCp">' + (B ? '타자' : '투수') + ' 누적 복사</button><button class="btn pri" id="stX">엑셀(.xlsx) 저장</button></div>';
    $('stCp').onclick = () => copy(tsv(stTable(kind, rows)), (B ? '타자' : '투수') + ' 누적');
    $('stX').onclick = e => exportStatsXlsx(e.currentTarget, list, bt, pt);
  } else if (stTab === 'spray') { o.innerHTML = '<p class="small">점 하나가 타구 하나입니다. 우리 타자 타구와 우리 투수가 맞은 타구를 바꿔 볼 수 있습니다.</p><div id="spray"></div>'; renderSpray(list); }
  else if (stTab === 'inn') { o.innerHTML = '<p class="small">경기마다 이닝별로 몇 점을 내고 몇 점을 줬는지 보여 줍니다. 어느 이닝에 강하고 약한지 찾는 데 씁니다.</p><div id="stInn"></div>'; renderInn(list, 'stInn'); }
  else if (stTab === 'cnt') { o.innerHTML = '<p class="small">투구를 S·B·F로 기록한 타석으로 볼카운트별 결과를 봅니다. 기본은 우리 투수 기준이고, 공격 때도 투구를 기록했다면 우리 타자 기준도 볼 수 있습니다.</p><div id="stCnt"></div>'; renderCount(list, 'stCnt'); }
  else if (stTab === 'sit') { o.innerHTML = '<div id="stSit"></div>'; renderSit(list, 'stSit'); }
  else if (stTab === 'base') { o.innerHTML = '<p class="small">안타로 번 베이스와 볼넷·실책·폭투로 거저 얻거나 내준 베이스를 나눠 봅니다. 맞아서 졌는지, 거저 줘서 졌는지 찾는 데 씁니다.</p><div id="stBase"></div>'; renderBases(list, 'stBase'); }
  else if (stTab === 'tto') { o.innerHTML = '<p class="small">한 경기 안에서 같은 투수(공격) 또는 같은 타자(수비)를 몇 번째 만나는지에 따른 성적입니다. 타순이 한 바퀴 돈 뒤 투수가 약해지는지, 타자가 투수에 적응하는지 봅니다.</p><div id="stTto"></div>'; renderTTO(list, 'stTto'); }
  else if (stTab === 'link') { o.innerHTML = '<p class="small">타순을 짤 때 참고하는 화면입니다. 선두타자 출루가 득점으로 얼마나 이어지는지, 누가 누구를 불러들였는지 봅니다.</p><div id="stLink"></div>'; renderLink(list, 'stLink'); }
}
function stTable(kind, rows) { const cols = kind === 'bat' ? BCOLS : PCOLS; return [cols.map(c => c[1])].concat(rows.map(r => cols.map(([k]) => kind === 'bat' ? batText(r, k) : pitText(r, k)))); }
function scopeLabel() { const f = loadStF(); return [...f.seasons].join('·') + ' ' + [...f.comps].join('+') + (f.stages.size < stValues().stages.length ? ' (' + [...f.stages].map(stageLabel).join('+') + ')' : ''); }
async function exportStatsXlsx(btn, list, bt, pt) {
  const lbl = btn.textContent; btn.disabled = true; btn.textContent = '만드는 중…';
  try {
    const X = await loadLib('ExcelJS'), wb = new X.Workbook();
    const add = (name, rows) => { const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] }); rows.forEach(r => ws.addRow(r)); ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7F1EA' } }; ws.columns.forEach((c, i) => c.width = i === 0 ? 14 : 9); };
    add('타자 누적', stTable('bat', bt)); add('투수 누적', stTable('pit', pt));
    add('포함 경기', [['날짜', '대회', '단계', '라운드', '상대', '득점', '실점', '결과']].concat(list.map(g => { const s = rep(g), r = gameResult(s, g); return [g.meta.date, compOf(g), stageLabel(stageOf(g)), g.meta.league || '', g.teams[1 - (g.us || 0)].name, r.rf, r.ra, r.r || '진행 중']; })));
    const buf = await wb.xlsx.writeBuffer();
    const ok = await saveFile(safeName('누적기록_' + scopeLabel()) + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    if (!ok) toast('이 화면에서는 파일 저장이 안 됩니다. 복사 버튼을 쓰세요');
  } catch (e) { toast('엑셀을 만들지 못했습니다(인터넷 연결 확인)'); }
  finally { btn.disabled = false; btn.textContent = lbl; }
}
$('v-stats').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'stChg') { const x = $('stFilt'); x.hidden = !x.hidden; b.textContent = x.hidden ? '바꾸기' : '닫기'; b.setAttribute('aria-expanded', String(!x.hidden)); return; }
  const f = loadStF(), v = stValues();
  if (b.dataset.tk) { const set = f[b.dataset.tk], x = b.dataset.tv; set.has(x) ? set.delete(x) : set.add(x); if (b.dataset.tk !== 'seasons') f.pre = null; }
  else if (b.dataset.pre) { const p = PRESETS[+b.dataset.pre][1](v); f.comps = new Set(p.comps); f.stages = new Set(p.stages); f.pre = +b.dataset.pre; if (!f.seasons.size) f.seasons = new Set(v.seasons.slice(0, 1)); }
  else return;
  saveStF(); renderStats();
});
$('stOut').addEventListener('click', e => {
  const pl = e.target.closest('[data-pl]'); if (pl) { openPlayer(pl.dataset.pl); return; }
  const sg = e.target.closest('[data-sg]'); if (sg) { const [kd, i] = sg.dataset.sg.split(':'), g = GRP[kd][+i]; stGrp[kd] = +i; if (g[1] && !g[1].includes(stSort[kd][0])) stSort[kd] = [g[2], -1]; renderStats(); return; }
  const tb = e.target.closest('[data-stt],[data-stm]'); if (tb) { stTab = tb.dataset.stt || (tb.dataset.stm === 'team' ? stTeam : tb.dataset.stm); if (tb.dataset.stt) stTeam = stTab; try { localStorage.setItem('bsk-st-tab', stTab); } catch (er) { } renderStats(); return; }
  const t = e.target.closest('[data-sk]'); if (!t) return;
  const [kind, k] = t.dataset.sk.split(':'), cur = stSort[kind];
  stSort[kind] = [k, cur[0] === k ? -cur[1] : (k === 'name' || k === 'ERA' || k === 'WHIP' ? 1 : -1)]; renderStats();
});

$('games').addEventListener('click', e => {
  const fs = e.target.closest('[data-foldstat]'), ce = e.target.closest('[data-comp]');
  if (fs) { e.preventDefault(); const [season, comp] = fs.dataset.foldstat.split('|'); const v = stValues(); stF = { seasons: new Set([season]), comps: new Set([comp]), stages: new Set(v.stages), pre: null }; saveStF(); show('stats'); return; }
  if (ce) { const cg = games[ce.dataset.comp]; guard(cg, () => openCompEdit(cg)); return; }
  const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]'), sd = e.target.closest('[data-send]');
  if (sd) { const g = games[sd.dataset.send]; copy('[야구기록] ' + g.meta.date + ' vs ' + g.teams[1 - (g.us || 0)].name + '\n' + JSON.stringify(g), '경기 기록(보내기용)'); return; }
  if (o) { G = games[o.dataset.open]; redo = []; overrideSlot = null; tab = null; lastHalfKey = ''; show('rec'); }
  if (d) {
    const g = games[d.dataset.del];
    openSheet('경기 삭제', g.meta.date + ' ' + g.teams[0].name + ' vs ' + g.teams[1].name + ' 기록을 지웁니다. 되돌릴 수 없습니다.', '<div class="foot"><button class="btn" data-close>취소</button><button class="btn red" id="delOk">영구 삭제</button></div>');
    $('delOk').onclick = async () => {
      const id = g.id; delete games[id]; lsDel(id); if (G && G.id === id) G = null;
      if (db && !g.demo) { if (fbMode) db.doc('games/' + id).delete().catch(() => toast('팀 서버에서 삭제하지 못했습니다(권한 확인)')); else { try { await db.doc('games/' + id).delete(); } catch (er) { toast('공유 저장소에서 삭제 실패'); } } }
      closeSheet(); renderAll();
    };
  }
});
$('bReload').onclick = () => { if (db) { setSync('불러오는 중'); loadRemote(); } else renderGames(); };
$('bImport').onclick = () => {
  openSheet('백업 불러오기', '받은 경기 기록("보내기"로 복사한 글 전체)을 그대로 붙여 넣거나 백업 파일을 고르세요.', '<textarea id="imT" style="min-height:160px"></textarea><input type="file" id="imF" accept=".json,application/json" style="margin-top:8px"><div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="imOk">불러오기</button></div>');
  $('imF').onchange = async e => { const f = e.target.files[0]; if (f) $('imT').value = await f.text(); };
  $('imOk').onclick = () => {
    try {
      const txt = $('imT').value, s = txt.indexOf('{'), g = JSON.parse(txt.slice(s, txt.lastIndexOf('}') + 1));
      if (!g || !g.teams || !g.events || !g.meta) throw 0;
      g.id = g.id || 'g' + Date.now().toString(36); delete g.demo; BS.replay(g);
      const had = games[g.id]; save(g); G = g; closeSheet(); show('rec');
      toast(had ? '같은 경기를 새 기록으로 바꿨습니다' : '불러왔습니다' + (db ? ' · 팀 공유 저장소에 저장' : ''));
    } catch (er) { toast('백업 형식이 아닙니다'); }
  };

};
const POSLIST = ['', 'P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH', 'EH'];
let subRows = 5, pLinked = false;
function luRow(kind, i, p) {
  p = p || {};
  const id = kind + i;
  return '<tr class="' + (kind === 'sub' ? 'subr' : '') + '"><td>' + (kind === 'lu' ? i + 1 : 'SUB') + '</td><td><select id="' + id + 'p" aria-label="포지션">' + POSLIST.map(x => '<option' + (x === (p.pos || '') ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></td>' +
    '<td><input id="' + id + 'n" value="' + esc(p.name || '') + '" placeholder="이름" aria-label="이름" autocomplete="off" list="rosterDL"></td><td><input id="' + id + 'o" value="' + esc(p.no || '') + '" inputmode="numeric" placeholder="번호" aria-label="등번호" autocomplete="off"></td></tr>';
}
function pitRow(p) {
  p = p || {};
  return '<tr class="prow"><td>투수</td><td><b>P</b></td><td><input id="luPn" list="rosterDL" value="' + esc(p.name || '') + '" placeholder="선발 투수" aria-label="선발 투수 이름" autocomplete="off"><div class="used" id="luPmode"></div></td><td><input id="luPo" value="' + esc(p.no || '') + '" inputmode="numeric" placeholder="번호" aria-label="선발 투수 등번호" autocomplete="off"></td></tr>';
}
function buildLineupForm(lineup, subs, pitcher) {
  pLinked = false;
  $('luBody').innerHTML = Array.from({ length: 9 }, (_, i) => luRow('lu', i, lineup && lineup[i])).join('') + pitRow(pitcher);
  subRows = Math.max(5, subs ? subs.length : 0);
  $('subBody').innerHTML = Array.from({ length: subRows }, (_, i) => luRow('sub', i, subs && subs[i])).join('');
  refreshPitchers(); luRoster();
}
function readRow(id) { const n = $(id + 'n').value.trim(); return n ? { name: n, no: $(id + 'o').value.trim(), pos: $(id + 'p').value } : null; }
function readLineup() {
  const lineup = Array.from({ length: 9 }, (_, i) => readRow('lu' + i) || { name: '선수' + (i + 1), no: '', pos: $('lu' + i + 'p').value });
  const subs = Array.from({ length: subRows }, (_, i) => readRow('sub' + i)).filter(Boolean);
  return { lineup, subs };
}
/* 투수 줄: 지명타자 없이 타순에 P가 있으면 그 선수와 같은 사람(잠김). 지명타자가 있으면 투수는 타순 밖에서 따로 입력 */
function refreshPitchers() {
  const { lineup } = readLineup(), hasDH = lineup.some(p => p.pos === 'DH'), bp = lineup.find(p => p.pos === 'P' && !/^선수\d+$/.test(p.name));
  const link = !hasDH && !!bp, n = $('luPn'), o = $('luPo');
  if (link) { n.value = bp.name; o.value = bp.no; }
  else if (pLinked) { n.value = ''; o.value = ''; }
  pLinked = link; n.readOnly = o.readOnly = link;
  n.placeholder = hasDH ? '지명타자 사용: 투수 이름 입력' : '타순에 P를 지정하거나 직접 입력';
  const pos = lineup.map(p => p.pos).filter(x => x && !['DH', 'EH'].includes(x)), dup = pos.filter((x, i) => pos.indexOf(x) !== i);
  const w = [];
  if (dup.length) w.push('포지션 중복: ' + [...new Set(dup)].join(', '));
  if (hasDH && lineup.some(p => p.pos === 'P')) w.push('지명타자를 쓰면 투수는 타순에 넣지 않습니다');
  if (!hasDH && !lineup.some(p => p.pos === 'P')) w.push('지명타자가 없으면 타순에 P가 있어야 합니다');
  if (!n.value.trim()) w.push('투수 칸이 비어 있습니다');
  $('luWarn').textContent = w.join(' · ');
  $('luPmode').textContent = link ? '타순의 P와 같은 선수' : hasDH ? '지명타자 사용 · 타석에 서지 않음' : '';
}
$('ng').addEventListener('change', e => { if (e.target.closest('.lu')) refreshPitchers(); });
$('ng').addEventListener('input', e => {
  if (e.target.id === 'luPn' || e.target.id === 'luPo') { refreshPitchers(); return; }
  if (e.target.closest('.lu') && (e.target.id.endsWith('n') || e.target.id.endsWith('o'))) { clearTimeout(refreshPitchers.t); refreshPitchers.t = setTimeout(() => { refreshPitchers(); luRoster(); }, 400); }
});
$('subAdd').onclick = () => { $('subBody').insertAdjacentHTML('beforeend', luRow('sub', subRows, null)); subRows++; };
buildLineupForm();
$('ngLast').onclick = () => {
  const ours = Object.values(games).filter(g => !g.demo && g.us != null).sort((a, b) => (b.meta.date || '').localeCompare(a.meta.date || ''))[0];
  if (!ours) { toast('불러올 지난 경기가 없습니다'); return; }
  const tm = ours.teams[ours.us];
  $('ngUs').value = tm.name;
  buildLineupForm(tm.lineup, tm.subs, tm.pitcher);
  toast(ours.meta.date + ' 경기 라인업을 불러왔습니다');
};
$('ng').addEventListener('submit', e => {
  e.preventDefault();
  const home = +$('ngHome').value, { lineup, subs } = readLineup();
  const pn = $('luPn').value.trim();
  if (!pn) { $('luPn').focus(); toast('투수 칸을 채워 주세요'); return; }
  const us = { name: $('ngUs').value.trim() || '우리 팀', lineup, subs, pitcher: { name: pn, no: $('luPo').value.trim() } };
  const n = Math.min(15, Math.max(7, +$('ngOppN').value || 9));
  const th = { name: $('ngThem').value.trim() || '상대 팀', lineup: Array.from({ length: n }, (_, i) => ({ name: (i + 1) + '번', no: '', pos: '' })), pitcher: { name: '1번 투수', no: '' } };
  const g = { id: 'g' + Date.now().toString(36), meta: { date: $('ngDate').value || today(), time: $('ngHH').value ? $('ngHH').value + ':' + ($('ngMM').value || '00') : '', league: $('ngLeague').value.trim(), comp: { name: ($('ngComp').value === '__new' ? $('ngCompX').value.trim() : $('ngComp').value) || '연습경기', stage: $('ngStage').value }, trackDef: $('ngTrackDef').checked, trackOff: $('ngTrackOff').checked, quick: $('ngQuick').checked }, us: home, teams: home ? [th, us] : [us, th], events: [], created: Date.now() };
  save(g); G = g; redo = []; overrideSlot = null; tab = null; lastHalfKey = ''; $('ng').reset(); $('ngUs').value = us.name; buildLineupForm(); show('rec');
  toast(home ? '말공: 수비 시트로 시작합니다' : '초공: 공격 시트로 시작합니다');
});

/* ---------- 예시 경기 ---------- */
$('bDemo').onclick = makeDemo;
function makeDemo() {
  const pos = ['2B', 'SS', '3B', 'C', '1B', 'LF', 'P', 'RF', 'CF'];
  const us = { name: '클래스', lineup: pos.map((p, i) => ({ name: '선수' + (i + 1), no: '', pos: p })), subs: [{ name: '정현우', no: '', pos: 'P' }, { name: '후보1', no: '', pos: '' }, { name: '후보2', no: '', pos: '' }], pitcher: { name: '이근영', no: '' } };
  const th = { name: '상대 팀', lineup: Array.from({ length: 9 }, (_, i) => ({ name: (i + 1) + '번', no: '', pos: '' })), pitcher: { name: '1번 투수', no: '' } };
  const g = { id: 'demo' + Date.now().toString(36), demo: true, meta: { date: today(), league: '예시 경기', comp: { name: '연습경기', stage: '' }, trackDef: true, trackOff: false, quick: true }, us: 1, teams: [th, us], events: [], created: Date.now() };
  const pa = (seq, code, o) => { for (const k of seq) g.events.push({ t: 'p', k }); const s = BS.replay(g), d = BS.defaults(s, code), ev = Object.assign({ t: 'pa', code, mv: d.mv, bTo: d.bTo }, o || {}); const v = BS.validate(s, ev, g); if (v.autoNoRun) ev.noRun = true; ev.rbi = ev.noRun ? 0 : BS.autoRBI(s, ev); g.events.push(ev); };
  const run = (code, mv) => g.events.push({ t: 'run', code, mv });
  // 1회초 수비 (첨부 기록지 1회와 같은 투구)
  pa('BBBS', '1B'); pa('SBBSB', 'K'); pa('B', '1B', { mv: { 1: 3 } }); pa('SSFB', 'K'); pa('BS', '1B', { mv: { 1: 4, 3: 4 } }); pa('BBSBF', 'BB'); pa('SSB', 'GO', { fld: '6-3' });
  // 1회말 공격
  pa('', 'BB'); run('SB', { 1: 2 }); pa('', 'BB'); run('WP', { 2: 3, 1: 2 }); pa('', 'GO', { fld: '6-3', mv: { 3: 4, 2: 3 } }); pa('', 'BB');
  g.events[g.events.length - 1].memo = '풀카운트 승부';
  save(g); G = g; redo = []; overrideSlot = null; tab = null; lastHalfKey = ''; show('rec'); toast('예시 경기: 이 기기에만 저장됩니다');
}

/* ---------- 시작 ---------- */
let hotReady = false;
function hotSnap() { if (hotReady) try { window.claude?.hot?.snapshot(() => ({ gid: G && G.id, view })); } catch (e) { } }
function start(data) {
  games = lsAll(); delete games[RID];
  rosterDL(); rosterAuto();
  if (data && data.gid && games[data.gid]) G = games[data.gid];
  if (!G) { let last = null; try { last = localStorage.getItem('bsk-last'); } catch (e) { } G = last && games[last] || null; }
  hotReady = true;
  show(data && data.view || (G ? 'rec' : 'games'));
  setSync('이 기기에 저장');
  $('sync').onclick = openAccount; $('syncMini').onclick = openAccount;
  if (window.firebase && window.FIREBASE_CONFIG && !inArtifact()) initFirebase();
  const use = window.claude && window.claude.use;
  if (use) {
    Promise.resolve(use('db')).then(x => { db = x; if (db) { setSync('공유 저장소 연결 중'); loadRemote(); } else renderGames(); }).catch(() => { });
    Promise.resolve(use('downloads')).then(x => { dl = x; if (view === 'box') renderBox(); }).catch(() => { });
  }
}
try { window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {}); } catch (e) { start({}); }
}
