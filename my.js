/* 내 타석 기록: 타석마다 상황(주자·아웃) → 공 하나하나 → 결과. 기호와 규칙은 팀 앱(engine.js)과 같음 */
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = o => JSON.parse(JSON.stringify(o));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const BY = BS.BY;
const KEYL = { '1B': '안타', '2B': '2루타', '3B': '3루타', HR: '홈런', BB: '볼넷', HBP: '사구', IBB: '고의4구', E: '실책', FC: '야수선택', CI: '타격방해', GO: '땅볼', FO: '뜬공', LO: '직선타', FF: '파울뜬공', DP: '병살', SH: '희생번트', SF: '희생뜬공', IFF: '인필드', TP: '삼중살', K: '헛스윙', KL: '루킹', KO: '낫아웃', KWP: '폭투출루', KPB: '포일출루', KE: '실책출루' };
const PADS = [['hit', '안타·출루', ['1B', '2B', '3B', 'HR', 'BB', 'HBP', 'IBB', 'E', 'FC', 'CI']], ['out', '아웃', ['GO', 'FO', 'LO', 'FF', 'DP', 'SH', 'SF', 'IFF', 'TP']], ['so', '삼진', ['K', 'KL', 'KO', 'KWP', 'KPB', 'KE']]];
const PN = { B: '볼', S: '스트라이크', M: '헛스윙', F: '파울', X: '타격', H: '사구' }, PS = { B: 'B', S: 'S', M: '헛', F: 'F', X: '타', H: '사' };
const TYPES = ['직구', '슬라이더', '커브', '체인지업', '투심·싱커', '스플리터', '기타'];
const COMP = ['SBC', '킹고배', '하계교류전', '연습경기', '청백전'];
/* 타구: 질(q), 종류(bt), 빠져나간 곳(gap), 타구 메모(qm) */
const QS = ['하드힛', '정타', '보통', '빗맞음'], BTS = ['땅볼', '라이너', '뜬공', '번트'];
const BTC = { GO: '땅볼', DP: '땅볼', TP: '', LO: '라이너', FO: '뜬공', FF: '뜬공', IFF: '뜬공', SF: '뜬공', SH: '번트' };
/* 코드: [표시, 그림 글자, x, y, 기본 외야수, 방향] */
const GAPS = { L3: ['3루 선상', '3루선', .08, .47, '7', 0], G56: ['3-유간', '3-유간', .2, .345, '7', 0], G46: ['2-유간', '2-유간', .5, .295, '8', 2], G34: ['1-2간', '1-2간', .8, .345, '9', 4], L1: ['1루 선상', '1루선', .92, .47, '9', 4], G78: ['좌중간', '좌중간', .333, .14, '', 1], G89: ['우중간', '우중간', .667, .14, '', 3] };
const gapTx = p => p.gap && GAPS[p.gap] ? GAPS[p.gap][0] : '';
const isBB = c => c === 'BB' || c === 'IBB', isK = c => !!BY[c].so, isBat = c => !isBB(c) && !isK(c) && c !== 'HBP' && c !== 'CI';

/* ---------- 저장: 이 기기 + (로그인하면) 본인만 볼 수 있는 서버 공간 ---------- */
let owner = localStorage.getItem('bsk-my-owner') || 'local', games = {}, cfg = {}, dirty = new Set();
const K = (n, o) => 'bsk-my-' + n + ':' + (o || owner);
const rd = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
function loadLocal() { games = rd(K('games'), {}); cfg = rd(K('cfg'), {}); dirty = new Set(rd(K('dirty'), [])); }
function persist() {
  try { localStorage.setItem(K('games'), JSON.stringify(games)); localStorage.setItem(K('cfg'), JSON.stringify(cfg)); localStorage.setItem(K('dirty'), JSON.stringify([...dirty])); return true; }
  catch (e) { toast('이 기기에 저장하지 못했습니다. 저장 공간을 확인해 주세요'); return false; }
}
function save(g) { g.updated = Date.now(); games[g.id] = g; dirty.add(g.id); const ok = persist(); push(); return ok; }
const all = () => Object.values(games).filter(g => !g.del).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.made || 0) - (a.made || 0));
let fs = null, user = null, unsub = null, denied = false;
const setSync = t => { $('sync').textContent = t; };
const col = () => fs.collection('me').doc(user.uid).collection('games');
function push() {
  if (!fs || !user) return;
  if (!dirty.size) { if (!denied) setSync('내 계정에 저장됨'); return; }
  setSync(navigator.onLine ? '저장 중' : '오프라인 · 연결되면 저장');
  const who = user.uid;
  [...dirty].forEach(id => { const g = games[id], at = g && g.updated; if (!g) { dirty.delete(id); return; }
    col().doc(id).set(clone(g)).then(() => { if (!user || user.uid !== who) return; if (games[id] && games[id].updated === at) dirty.delete(id); persist(); denied = false; if (!dirty.size) setSync('내 계정에 저장됨'); })
      .catch(e => { if (e && e.code === 'permission-denied') denied = true; setSync(denied ? '서버 설정 필요 · 이 기기에 저장됨' : '서버 저장 실패 · 이 기기에 저장됨'); });
  });
}
function initCloud() {
  if (!window.firebase || !window.FIREBASE_CONFIG) return;
  try {
    firebase.initializeApp(window.FIREBASE_CONFIG); fs = firebase.firestore();
    fs.enablePersistence({ synchronizeTabs: true }).catch(() => {});
    setSync('로그인 전 · 이 기기에 저장');
    firebase.auth().onAuthStateChanged(u => {
      if (unsub) { unsub(); unsub = null; }
      user = u; denied = false;
      const to = u ? u.uid : 'local';
      if (to !== owner) {
        const from = owner, anon = from === 'local' ? { games, cfg } : null;
        owner = to; localStorage.setItem('bsk-my-owner', owner); loadLocal();
        /* 로그인 전에 적어 둔 기록은 계정으로 옮김 */
        if (anon && u && Object.keys(anon.games).length) { Object.values(anon.games).forEach(g => { if (!games[g.id] || games[g.id].updated < g.updated) { games[g.id] = g; dirty.add(g.id); } }); cfg = Object.assign({}, anon.cfg, cfg); if (persist()) ['games', 'cfg', 'dirty'].forEach(n => localStorage.removeItem(K(n, 'local'))); }
        gid = null; ed = null; D = null; render();
      }
      if (!u) { setSync('로그인 전 · 이 기기에 저장'); return; }
      setSync('내 계정 연결 중');
      unsub = col().onSnapshot(sn => {
        let ch = false; const seen = {};
        sn.docs.forEach(d => { if (d.metadata.hasPendingWrites) { seen[d.id] = 1; return; } const g = d.data(), m = games[d.id]; seen[d.id] = 1; if (!m || (m.updated || 0) < (g.updated || 0)) { games[d.id] = clone(g); dirty.delete(d.id); ch = true; } else if ((m.updated || 0) > (g.updated || 0)) dirty.add(d.id); });
        if (!sn.metadata.fromCache) Object.keys(games).forEach(id => { if (!seen[id]) dirty.add(id); });
        denied = false; if (ch) { persist(); if (!$('sh').classList.contains('on')) render(); } push();
      }, e => { denied = e && e.code === 'permission-denied'; setSync(denied ? '서버 설정 필요 · 이 기기에 저장됨' : '서버 연결 실패 · 이 기기에 저장됨'); });
    });
  } catch (e) { fs = null; setSync('이 기기에 저장'); }
}

/* ---------- 공용 ---------- */
let tt = null;
function toast(t) { $('toast').textContent = t; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), 3000); }
let onClose = null, lastFocus = null;
function sheet(t, s, b) { if (!$('sh').classList.contains('on')) lastFocus = document.activeElement; $('shT').textContent = t; $('shS').textContent = s || ''; $('shB').innerHTML = b; $('sh').classList.add('on'); $('ov').classList.add('on'); $('sh').scrollTop = 0; $('shB').onclick = null; onClose = null; $('sh').tabIndex = -1; $('sh').focus({ preventScroll: true }); }
function closeSheet() { $('sh').classList.remove('on'); $('ov').classList.remove('on'); $('shB').innerHTML = ''; const f = onClose; onClose = null; if (f) f(); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); }
$('ov').onclick = closeSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('sh').classList.contains('on')) closeSheet(); });
$('sh').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
const sg = (attr, opts, v) => '<div class="sg">' + opts.map(([k, l]) => '<button type="button" data-' + attr + '="' + k + '" aria-pressed="' + (String(k) === String(v)) + '">' + l + '</button>').join('') + '</div>';
const opt = (attr, opts, v) => '<div class="opt">' + opts.map(([k, l]) => '<button type="button" data-' + attr + '="' + esc(k) + '" aria-pressed="' + (k === v) + '">' + esc(l) + '</button>').join('') + '</div>';
const stp = (id, v, u) => '<div class="stp"><button type="button" data-st="' + id + ':-1" aria-label="줄이기">−</button><b>' + v + (u || '') + '</b><button type="button" data-st="' + id + ':1" aria-label="늘리기">+</button></div>';
const has = (bs, b) => !!(bs & (1 << (b - 1)));
const baseTx = bs => !bs ? '주자 없음' : bs === 7 ? '만루' : [1, 2, 3].filter(b => has(bs, b)).join('·') + '루';
const miniB = bs => '<svg class="mb" width="28" height="18" viewBox="0 0 28 18" role="img" aria-label="' + baseTx(bs) + '">' + [[1, 22, 12], [2, 14, 5], [3, 6, 12]].map(([b, x, y]) => '<rect x="' + (x - 3.5) + '" y="' + (y - 3.5) + '" width="7" height="7" transform="rotate(45 ' + x + ' ' + y + ')" fill="' + (has(bs, b) ? 'var(--link)' : 'none') + '" stroke="' + (has(bs, b) ? 'var(--link)' : 'var(--mute)') + '"/>').join('') + '</svg>';

const OT = ['무사', '1사', '2사'];
/* ro = 결과만 적은 타석. 이닝·아웃·주자·투구를 모르므로 상황과 투구 통계에서 뺌 */
/* ---------- 카운트 ---------- */
function cnt(ps) { let b = 0, s = 0; for (const p of ps) { if (p.r === 'B') b++; else if (p.r === 'S' || p.r === 'M') s++; else if (p.r === 'F' && s < 2) s++; } return { b, s }; }
const ended = ps => { const c = cnt(ps), l = ps[ps.length - 1]; return c.b >= 4 || c.s >= 3 || !!l && (l.r === 'X' || l.r === 'H'); };
/* 결과에 맞는 마지막 공을 붙임. 공이 모자라면 part(투구 일부만)로 두고 투구 통계에서 뺌 */
function finish(ps, code) {
  let q = clone(ps), old = null; if (ended(q)) old = q.pop();
  const c = cnt(q), add = r => q.push(Object.assign({}, old || {}, { r }));
  if (code === 'IBB' || code === 'CI') return { ps: q, part: true };
  if (code === 'BB') { if (c.b < 3) return { ps: q, part: true }; add('B'); }
  else if (code === 'HBP') add('H');
  else if (isK(code)) { if (c.s < 2) return { ps: q, part: true }; add(code === 'KL' ? 'S' : code !== 'K' && old && old.r === 'S' ? 'S' : 'M'); }
  else add('X');
  return { ps: q, part: false };
}
function autoRBI(code, bs, outs) {
  const n = [1, 2, 3].filter(b => has(bs, b)).length;
  if (code === 'HR') return n + 1;
  if (code === '3B') return n;
  if (code === '2B') return (has(bs, 2) ? 1 : 0) + (has(bs, 3) ? 1 : 0);
  if (code === '1B') return has(bs, 3) ? 1 : 0;
  if (['BB', 'IBB', 'HBP', 'CI'].includes(code)) return bs === 7 ? 1 : 0;
  return code === 'SF' ? 1 : 0;
}
/* 견제(P)·투구판에서 발 뗌(D): 공이 아니므로 ps와 따로 둠. at = 그 전까지 던진 공 수, b = 견제한 베이스, o = 결과 */
/* 주자 움직임(R): c = 종류(팀 앱과 같은 코드), mv = {출발 베이스: 도착 베이스 2·3·4(홈) 또는 'X'(아웃)}. bs·outs는 타석 시작 상황 그대로 두고 여기서 지금 상황을 계산 */
const EN = { P: '견제', D: '발 뗌' }, ES = { P: '견', D: '뗌' }, evs = o => o.ev || [];
const RUNK = ['SB', 'CS', 'WP', 'PB', 'BK', 'RE', 'BR', 'OA'], RS = { BR: '주', OA: '기타' }, BN = { 1: '1루', 2: '2루', 3: '3루', 4: '홈' };
const esOf = e => e.k === 'R' ? RS[e.c] || BS.RBY[e.c].sym : ES[e.k];
const mvTx = e => Object.keys(e.mv || {}).sort((x, y) => y - x).map(b => e.mv[b] === 'X' ? b + '루 주자 아웃' : b + '루→' + BN[e.mv[b]]).join(', ');
/* 이벤트를 차례로 적용한 주자·아웃. upto를 주면 그 이벤트 직전까지 */
function nowS(o, upto) {
  let bs = o.bs || 0, outs = o.outs || 0;
  for (const { e, j } of evs(o).map((e, j) => ({ e, j })).sort((x, y) => x.e.at - y.e.at || x.j - y.j)) {
    if (j === upto) break;
    const mv = e.k === 'R' ? e.mv || {} : e.k === 'P' && e.o === '아웃' && e.b ? { [e.b]: 'X' } : {}; let nb = 0;
    [1, 2, 3].forEach(b => { if (!has(bs, b)) return; const t = mv[b] || b; if (t === 'X') outs++; else if (t < 4) nb |= 1 << (t - 1); });
    bs = nb;
  }
  return { bs, outs };
}
const runDef = (s, c) => { const m = BS.runDefaults({ bases: [null].concat([1, 2, 3].map(b => has(s.bs, b) ? {} : null)) }, c).mv; Object.keys(m).forEach(b => { if (m[b] === +b) delete m[b]; }); return m; };
const curTx = s => (s.outs > 2 ? '3아웃' : OT[s.outs]) + ' ' + baseTx(s.bs);
const seqList = o => { const l = []; for (let i = 0; i <= o.ps.length; i++) { evs(o).forEach((e, j) => { if (Math.min(e.at, o.ps.length) === i) l.push({ e, j }); }); if (i < o.ps.length) l.push({ p: o.ps[i], i }); } return l; };
const evTx = e => e.k === 'R' ? BS.RBY[e.c].ko + (mvTx(e) ? ' ' + mvTx(e) : '') : EN[e.k] + (e.k === 'P' && e.b ? ' ' + e.b + '루' : '') + (e.o ? ' ' + e.o : '');
const seqHTML = pa => '<span class="sq">' + seqList(pa).map(x => x.e ? '<span class="V">' + esOf(x.e) + '</span>' : '<span class="' + x.p.r + '">' + PS[x.p.r] + '</span>').join('') + (pa.part && pa.ps.length ? '…' : '') + '</span>';
const paText = pa => BS.notation(pa.code, pa.fld);
/* 삼진·낫아웃에는 타점이 없음 */
const rb = p => BY[p.code].cat === 'so' ? 0 : p.rbi || 0;
const side = pa => [rb(pa) ? 'RBI ' + rb(pa) : '', pa.sb ? 'SB' + (pa.sb > 1 ? pa.sb : '') : '', pa.cs ? 'CS' : ''].filter(Boolean).join(' ') + (pa.run && pa.code !== 'HR' ? ' <span class="ck" title="득점">✓</span>' : pa.run ? ' <span class="ck" title="득점">✓</span>' : '');

/* ---------- 통계 ---------- */
function stat(list) {
  const s = { PA: list.length, AB: 0, H: 0, D: 0, T: 0, HR: 0, BB: 0, HBP: 0, SF: 0, SH: 0, SO: 0, R: 0, RBI: 0, SB: 0, CS: 0 };
  list.forEach(p => { const d = BY[p.code]; if (d.ab) s.AB++; if (d.h) s.H++; if (p.code === '2B') s.D++; if (p.code === '3B') s.T++; if (p.code === 'HR') s.HR++; if (isBB(p.code)) s.BB++; if (p.code === 'HBP') s.HBP++; if (p.code === 'SF') s.SF++; if (p.code === 'SH') s.SH++; if (d.so) s.SO++; if (p.run) s.R++; s.RBI += rb(p); s.SB += p.sb || 0; s.CS += p.cs || 0; });
  const ob = s.AB + s.BB + s.HBP + s.SF;
  s.AVG = s.AB ? s.H / s.AB : null; s.OBP = ob ? (s.H + s.BB + s.HBP) / ob : null; s.SLG = s.AB ? (s.H + s.D + 2 * s.T + 3 * s.HR) / s.AB : null;
  s.OPS = s.OBP == null ? null : s.OBP + (s.SLG || 0); return s;
}
const f3 = v => v == null ? '-' : v.toFixed(3).replace(/^0/, '');
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const isSw = r => r === 'M' || r === 'F' || r === 'X';
/* 공 단위로 펼침: 던지기 전 카운트 포함 */
function pitches(list) { const o = []; list.forEach(pa => { if (pa.part || !pa.ps.length) return; pa.ps.forEach((p, i) => o.push(Object.assign({ pa, i, c: cnt(pa.ps.slice(0, i)), last: i === pa.ps.length - 1 }, p))); }); return o; }

/* ---------- 상태 ---------- */
let view = 'rec', gid = null, D = null, ed = null, tab = 'hit', R = null;
const G = () => gid && games[gid] && !games[gid].del ? games[gid] : null;
const fresh = g => { const l = g.pas[g.pas.length - 1]; return { inn: l && l.inn ? l.inn + 2 : 1, outs: 0, bs: 0, pit: l ? l.pit : '', hand: l ? l.hand : '', us: '', them: '', ps: [], ev: [] }; };
const keepD = () => { if (!ed && gid) { try { localStorage.setItem(K('draft'), JSON.stringify({ gid, D })); } catch (e) {} } };
function open(id) { gid = id; ed = null; const d = rd(K('draft'), null); D = d && d.gid === id && d.D ? d.D : fresh(games[id]); tab = 'hit'; view = 'rec'; render(); scrollTo(0, 0); }

/* ---------- 화면 ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.v === view));
  $('v').innerHTML = view === 'log' ? vLog() : view === 'stat' ? vStat() : vRec();
}
const gName = g => esc(g.team || '팀') + ' vs ' + esc(g.opp || '상대');
function vRec() {
  const g = G();
  if (!g) {
    const l = all().slice(0, 5);
    return '<h2>어느 경기인가요?</h2><div class="row"><button class="btn pri" data-a="new">새 경기</button><button class="btn" data-a="imp">팀 기록에서 가져오기</button></div>' +
      (l.length ? '<h3>최근 경기</h3><ul class="gl">' + l.map(x => '<li class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:8px 0"><span><b>' + esc(x.date) + '</b> ' + gName(x) + ' · ' + x.pas.length + '타석</span><button class="btn" data-open="' + esc(x.id) + '">이어서 기록</button></li>').join('') + '</ul>' : '<p class="small">경기를 만들면 타석마다 주자와 아웃, 공 하나하나의 결과를 적을 수 있습니다. 팀 앱에 기록된 내 타석도 불러올 수 있습니다.</p>');
  }
  if (g.ro && (!ed || D.ro)) return vQuick(g);
  const c = cnt(D.ps), end = ended(D.ps), nw = nowS(D), n = ed ? g.pas.findIndex(p => p.id === ed) + 1 : g.pas.length + 1;
  const more = [D.hand ? (D.hand === 'L' ? '좌투' : '우투') : '', D.pit, D.us !== '' && D.them !== '' && D.us != null ? D.us + ':' + D.them : ''].filter(Boolean).join(' · ');
  return '<div class="strip' + (ed ? ' ed' : '') + '"><b>' + n + '번째 타석' + (ed ? ' 고치는 중' : '') + '</b><span>' + esc(g.date.slice(5).replace('-', '.')) + ' ' + gName(g) + '</span><div class="cnt" aria-label="볼카운트">' + Math.min(c.b, 4) + '-' + Math.min(c.s, 3) + '<small>볼-스트라이크</small></div></div>' +
    '<div class="rg"><div>' +
    '<div class="ctx"><div class="dia" role="group" aria-label="주자">' + [2, 3, 1].map(b => '<button type="button" class="b' + b + '" data-b="' + b + '" aria-label="' + b + '루 주자" aria-pressed="' + has(D.bs, b) + '"><i></i></button>').join('') + '<em>' + baseTx(D.bs) + '</em></div>' +
    '<div class="r">' + stp('inn', D.inn, '회') + sg('o', [[0, '무사'], [1, '1사'], [2, '2사']], D.outs) + '</div>' +
    '<button type="button" class="more" data-a="ctx"><span>' + (more ? esc(more) : '투수 좌우 · 이름 · 점수') + '</span><b>' + (more ? '고치기' : '적기') + '</b></button></div>' +
    '<div class="chips">' + (D.ps.length + evs(D).length ? seqList(D).map(({ p, i, e, j }) => e ? '<button type="button" class="pc V" data-ei="' + j + '" aria-label="' + esc(evTx(e)) + '">' + esOf(e) + (e.k === 'R' ? (k => '<small>' + (k.length > 1 ? k.length + '명' : k.length ? k[0] + '→' + ({ X: '✕', 4: '홈' }[e.mv[k[0]]] || e.mv[k[0]]) : '') + '</small>')(Object.keys(e.mv || {})) : e.b ? '<small>' + e.b + '루</small>' : '') + '</button>' : '<button type="button" class="pc ' + p.r + '" data-pi="' + i + '" aria-label="' + (i + 1) + '구 ' + PN[p.r] + (p.t ? ' ' + p.t : '') + '">' + PS[p.r] + (p.t || zoneOf(p) != null ? '<small>' + esc(p.t ? p.t.slice(0, 2) : zoneOf(p) ? '존안' : '존밖') + '</small>' : '') + '</button>').join('') + '<button type="button" class="btn" data-a="undo" style="margin-left:auto">되돌리기</button>' : '<span class="small" style="margin:0">첫 공부터 누르세요. 적은 공을 누르면 구종과 위치를 더할 수 있습니다.</span>') + '</div>' +
    (nw.bs !== D.bs || nw.outs !== D.outs ? '<p class="small nw" style="margin:4px 0 0">지금 <b>' + curTx(nw) + '</b> · 위 그림은 타석을 시작할 때 상황입니다</p>' : '') +
    '<div class="pitch">' + ['B', 'S', 'M', 'F'].map(k => '<button type="button" data-p="' + k + '"' + (end ? ' disabled' : '') + '>' + PN[k] + '</button>').join('') + '</div>' +
    '<div class="evb"><button type="button" class="btn" data-e="P"' + (nw.bs || D.bs ? '' : ' disabled') + '>견제</button><button type="button" class="btn" data-e="D">투구판에서 발 뗌</button></div>' +
    '<div class="tabs" role="tablist">' + PADS.concat([['run', '주자']]).map(([k, l]) => '<button type="button" role="tab" data-t="' + k + '" aria-selected="' + (tab === k) + '">' + l + '</button>').join('') + '</div>' +
    (tab === 'run' ? '<div class="pad">' + RUNK.map(k => { const d = BS.RBY[k]; return '<button type="button" data-rn="' + k + '"' + (nw.bs || D.bs ? '' : ' disabled') + '><b>' + (RS[k] ? (k === 'BR' ? '주루사' : '기타') : d.sym) + '</b><span>' + ({ BR: '더 뛰다 아웃', OA: '진루·아웃' }[k] || d.ko) + '</span></button>'; }).join('') + '</div><p class="small">' + (nw.bs || D.bs ? '내 타석 중에 앞 주자가 움직인 것을 적습니다. 그때 던진 공을 먼저 누르고 고르세요. 견제로 아웃되면 견제 버튼을 쓰세요.' : '위 그림에서 타석을 시작할 때 주자를 먼저 눌러 주세요.') + ' 내가 출루한 뒤의 도루는 결과 창에서 적습니다.</p>' : '<div class="pad">' + PADS.find(x => x[0] === tab)[2].map(k => padBtn(k, 'c')).join('') + '</div>') +
    (ed ? '<div class="row" style="margin-top:12px"><button class="btn" data-a="edX">고치기 취소</button><button class="btn red" data-a="edDel">이 타석 삭제</button><button class="btn pri" data-a="edOk" style="flex:1">결과 확인 · 저장</button></div>' : '') +
    '</div><div><h3>이 경기</h3>' + gameTable([g]) + '<div class="row" style="margin-top:12px"><button class="btn" data-ge="' + esc(g.id) + '">경기 정보</button><button class="btn" data-a="leave">다른 경기</button></div></div></div>';
}
/* 결과만 적는 경기: 결과를 누르면 바로 한 타석 */
function vQuick(g) {
  const all1 = g.pas, s = stat(all1);
  return '<div class="strip"><b>결과만 기록</b><span>' + esc(g.date.slice(5).replace('-', '.')) + ' ' + gName(g) + '</span><div class="cnt">' + all1.length + '<small>타석</small></div></div><div class="rg"><div><h3>' + (all1.length + 1) + '번째 타석 결과를 누르세요</h3>' +
    PADS.map(([, l, cs]) => '<div class="qg"><small>' + l + '</small><div class="pad">' + cs.map(k => padBtn(k, 'qc')).join('') + '</div></div>').join('') + '</div><div><h3>이 경기</h3>' +
    (all1.length ? '<div class="ql">' + all1.map((p, i) => '<div class="qr"><button type="button" class="qm" data-qe="' + esc(p.id) + '"><small>' + (i + 1) + '타석</small><b>' + esc(paText(p)) + '</b><span>' + esc(KEYL[p.code]) + (p.sb ? ' · 도루 ' + p.sb : '') + (p.q ? ' · ' + esc(p.q) : '') + '</span></button><div class="qs"><small>타점</small><div class="stp"><button type="button" data-qi="' + esc(p.id) + ':-1" aria-label="' + (i + 1) + '타석 타점 줄이기">−</button><b>' + rb(p) + '</b><button type="button" data-qi="' + esc(p.id) + ':1" aria-label="' + (i + 1) + '타석 타점 늘리기">+</button></div></div><button type="button" class="btn qn" data-qr="' + esc(p.id) + '" aria-pressed="' + !!p.run + '"' + (p.code === 'HR' || !BY[p.code].b ? ' disabled' : '') + '>득점</button></div>').join('') + '</div><p>' + s.PA + '타석 ' + s.AB + '타수 ' + s.H + '안타' + (s.HR ? ' ' + s.HR + '홈런' : '') + (s.BB + s.HBP ? ' 4사구 ' + (s.BB + s.HBP) : '') + (s.SO ? ' 삼진 ' + s.SO : '') + (s.RBI ? ' 타점 ' + s.RBI : '') + (s.R ? ' 득점 ' + s.R : '') + '</p><p class="small">왼쪽 결과를 누르면 타구 위치, 도루, 메모를 더하거나 결과를 바꾸고 지울 수 있습니다.</p>' : '<p class="small">첫 타석부터 차례로 결과만 누르면 됩니다. 이닝, 주자, 투구는 적지 않습니다.</p>') +
    '<div class="row" style="margin-top:12px"><button class="btn" data-ge="' + esc(g.id) + '">경기 정보</button><button class="btn" data-a="leave">다른 경기</button></div></div></div>';
}
const padBtn = (k, at) => { const y = k === 'KO' ? 'K 2→3' : BY[k].sym; return '<button type="button" data-' + at + '="' + k + '"><b' + (y.length > 4 ? ' class="lg"' : '') + '>' + y + '</b><span>' + KEYL[k] + '</span></button>'; };
const roPA = code => ({ id: uid(), ro: true, inn: 0, outs: 0, bs: 0, pit: '', hand: '', us: '', them: '', ps: [], ev: [], part: true, code, fld: BY[code].dflt || '', q: '', bt: BTC[code] || '', gap: '', qm: '', loc: null, rbi: autoRBI(code, 0, 0), run: code === 'HR', sb: 0, cs: 0, memo: '' });
function quickEdit(g, p) { gid = g.id; ed = p.id; D = { ro: true, inn: 0, outs: 0, bs: 0, pit: '', hand: '', us: '', them: '', ps: [], ev: [] }; openResult(p.code); }
const COLS = () => innerWidth < 700 ? 4 : 6;
function gameTable(list) {
  const N = COLS();
  return '<table class="lv"><colgroup><col style="width:' + (N === 4 ? 74 : 132) + 'px"></colgroup><thead><tr><th>경기</th>' + Array.from({ length: N }, (_, i) => '<th>' + (i + 1) + '</th>').join('') + '</tr></thead><tbody>' + list.map(g => {
    const rows = Math.max(1, Math.ceil(g.pas.length / N)), s = stat(g.pas); let h = '';
    for (let r = 0; r < rows; r++) {
      h += '<tr><td class="nm">' + (r ? '<small>이어서</small>' : esc(g.date.slice(2).replace(/-/g, '.')) + '<small>vs ' + esc(g.opp || '상대') + '</small><small>' + esc([g.team, g.comp].filter(Boolean).join(' · ')) + '</small>' + (g.res ? '<small>' + esc(g.res) + '</small>' : '')) + '</td>';
      for (let i = r * N; i < (r + 1) * N; i++) {
        const p = g.pas[i];
        h += p ? '<td class="c' + (ed === p.id ? ' now' : '') + '" tabindex="0" role="button" data-pa="' + esc(g.id + '|' + p.id) + '">' + (p.ro ? '' : '<small>' + p.inn + '회 ' + OT[p.outs] + '</small>' + miniB(p.bs)) + '<b>' + esc(paText(p)).replace(/→/g, '→<wbr>') + '</b>' + (gapTx(p) || p.q ? '<small>' + [gapTx(p), p.q].filter(Boolean).join(' ') + '</small>' : '') + '<div>' + seqHTML(p) + '</div><small>' + side(p) + '</small></td>' : '<td></td>';
      }
      h += '</tr>';
    }
    return h + '<tr><td class="sum" colspan="' + (N + 1) + '">' + (g.pas.length ? s.PA + '타석 ' + s.AB + '타수 ' + s.H + '안타' + (s.HR ? ' ' + s.HR + '홈런' : '') + (s.BB + s.HBP ? ' 4사구 ' + (s.BB + s.HBP) : '') + (s.SO ? ' 삼진 ' + s.SO : '') + (s.RBI ? ' 타점 ' + s.RBI : '') + (s.R ? ' 득점 ' + s.R : '') + (s.SB ? ' 도루 ' + s.SB : '') : '아직 타석이 없습니다') + '</td></tr>';
  }).join('') + '</tbody></table>';
}
function vLog() {
  const l = all();
  return '<h2>기록지</h2><div class="row"><button class="btn pri" data-a="new">새 경기</button><button class="btn" data-a="imp">팀 기록에서 가져오기</button><button class="btn" data-a="bak">복사 · 백업</button></div>' +
    (l.length ? '<p class="small">칸을 누르면 그 타석의 공 하나하나를 볼 수 있습니다.<br>B=볼, S=스트라이크, 헛=헛스윙, F=파울, 타=타격, 사=사구, 견=견제, 뗌=투구판에서 발 뗌</p>' + gameTable(l) : '<p class="small">아직 경기가 없습니다.</p>');
}

/* ---------- 분석 ---------- */
const own = new WeakMap();
let fl = { y: '', t: '', c: '' }, grp = 0, zf = 'a', sf = '', cgr = 'A';
const SPK = p => p.code === '1B' ? 0 : BY[p.code].h ? 1 : 2;
const GR = [['비율', ['PA', 'AVG', 'OBP', 'SLG', 'OPS']], ['안타', ['AB', 'H', 'D', 'T', 'HR']], ['타점', ['RBI', 'R', 'BB', 'HBP', 'SO']], ['주루', ['SB', 'CS', 'SF', 'SH']]];
const HN = { PA: '타석', AVG: '타율', OBP: '출루율', SLG: '장타율', OPS: 'OPS', AB: '타수', H: '안타', D: '2루타', T: '3루타', HR: '홈런', RBI: '타점', R: '득점', BB: '볼넷', HBP: '사구', SO: '삼진', SB: '도루', CS: '도실', SF: '희비', SH: '희번' };
const cell = (s, k) => ['AVG', 'OBP', 'SLG', 'OPS'].includes(k) ? f3(s[k]) : s[k];
const tbl = (head, rows) => '<div class="scroll"><table class="stt"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr' + (r.tt ? ' class="tt"' : '') + '>' + r.map(x => '<td>' + x + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
/* 95% 범위: 비율은 윌슨 구간, 평균은 표준오차 */
function wil(k, n) { if (!n) return null; const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [Math.max(0, c - m), Math.min(1, c + m)]; }
const P0 = v => Math.round(100 * v);
const rng = (k, n) => { const w = wil(k, n); return w ? P0(w[0]) + '~' + P0(w[1]) + '%' : ''; };
const met = (l, k, n, u) => { if (!n) return ''; const w = wil(k, n); return '<div class="mt"><span>' + l + '</span><b>' + P0(k / n) + '%</b><div class="br" aria-hidden="true"><i style="left:' + 100 * w[0] + '%;width:' + 100 * (w[1] - w[0]) + '%"></i><u style="left:' + 100 * k / n + '%"></u></div><small>' + rng(k, n) + ' · ' + u + ' ' + n + '</small></div>'; };
const two = (k, n) => n ? '<b>' + P0(k / n) + '%</b><small>' + rng(k, n) + '</small>' : '-';
function vStat() {
  const L = all(), ys = [...new Set(L.map(g => g.date.slice(0, 4)))], ts = [...new Set(L.map(g => g.team).filter(Boolean))], cs = [...new Set(L.map(g => g.comp).filter(Boolean))];
  if (!L.some(g => g.pas.length)) return '<h2>분석</h2><p class="small">타석을 기록하면 여기에 상황별, 카운트별 결과가 나옵니다.</p>';
  const gs = L.filter(g => (!fl.y || g.date.slice(0, 4) === fl.y) && (!fl.t || g.team === fl.t) && (!fl.c || g.comp === fl.c)), P = gs.flatMap(g => g.pas), Q = pitches(P), tr = P.filter(p => !p.part && p.ps.length);
  const sel = (k, a, l) => '<select data-f="' + k + '" aria-label="' + l + '"><option value="">' + l + ' 전체</option>' + a.map(x => '<option' + (fl[k] === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
  let h = '<h2>분석</h2><div class="fil">' + sel('y', ys, '연도') + sel('t', ts, '팀') + sel('c', cs, '대회') + '</div>';
  if (!P.length) return h + '<p class="small">이 조건에 맞는 타석이 없습니다.</p>';
  P.forEach(p => { if (!own.has(p)) own.set(p, gs.find(g => g.pas.includes(p))); });
  const s = stat(P), ks = GR[grp][1], line = (n, x, t) => { const r = [esc(n)].concat(ks.map(k => cell(x, k))); r.tt = t; return r; };
  const sw = Q.filter(p => isSw(p.r)), wh = sw.filter(p => p.r === 'M'), fp = Q.filter(p => p.i === 0), bt = P.filter(p => p.q);
  h += '<h3>타석 과정</h3>';
  if (tr.length) {
    const m = Q.length / tr.length, sd = Math.sqrt(tr.reduce((x, p) => x + (p.ps.length - m) ** 2, 0) / Math.max(1, tr.length - 1)), e = 1.96 * sd / Math.sqrt(tr.length);
    h += '<div class="mt"><span>타석당 투구 수</span><b>' + m.toFixed(1) + '개</b><div></div><small>' + (tr.length > 1 ? Math.max(1, m - e).toFixed(1) + '~' + (m + e).toFixed(1) + '개 · ' : '') + '타석 ' + tr.length + '</small></div>' + met('스윙', sw.length, Q.length, '공') + met('스윙 중 헛스윙', wh.length, sw.length, '스윙') + met('초구 스윙', fp.filter(p => isSw(p.r)).length, fp.length, '타석');
  }
  h += met('볼넷', s.BB, s.PA, '타석') + met('삼진', s.SO, s.PA, '타석') + met('하드힛', bt.filter(p => p.q === '하드힛').length, bt.length, '타구') + met('정타 이상 (하드힛 포함)', bt.filter(p => p.q === '하드힛' || p.q === '정타').length, bt.length, '타구');
  h += '<p class="small">점이 기록된 값이고, 막대와 옆의 숫자가 우연을 감안한 95% 범위입니다. 막대가 길수록 아직 믿기 이릅니다. 상대 투수 수준의 차이는 반영하지 않았습니다.' + (P.length > tr.length ? ' 투구가 없거나 일부만 있는 ' + (P.length - tr.length) + '타석은 투구 지표에서 뺐습니다.' : '') + '</p>';
  if (Q.length) {
    const half = tr.slice().sort((x, y) => { const a = own.get(x), b = own.get(y); return a.date.localeCompare(b.date) || (a.made || 0) - (b.made || 0) || a.pas.indexOf(x) - b.pas.indexOf(y); }), early = new Set(half.slice(0, half.length >> 1));
    const row = (n, l) => { const w = l.filter(p => isSw(p.r)); return l.length ? [n, l.length, two(w.length, l.length), two(w.filter(p => p.r === 'M').length, w.length)] : null; };
    const G2 = [['2스트라이크 전', p => p.c.s < 2], ['2스트라이크 후', p => p.c.s === 2], ['직구 계열', p => p.t === '직구' || p.t === '투심·싱커'], ['변화구', p => ['슬라이더', '커브', '체인지업', '스플리터'].includes(p.t)]].concat(tr.length >= 40 ? [['앞쪽 절반', p => early.has(p.pa)], ['뒤쪽 절반', p => !early.has(p.pa)]] : []);
    h += '<h3>묶어서 비교</h3><div class="cmp">' + tbl(['', '공', '스윙', '헛스윙'], G2.map(([n, f]) => row(n, Q.filter(f))).filter(Boolean)) + '</div><p class="small">두 범위가 많이 겹치면 차이가 있다고 보기 어렵습니다. 직구 계열은 투심·싱커를 포함하고, 구종은 적어 둔 공만 셉니다.</p>';
  }
  const FB = p => p.t === '직구' || p.t === '투심·싱커', BR = p => ['슬라이더', '커브', '체인지업', '스플리터'].includes(p.t), n = (l, f) => l.filter(f).length;
  /* 존 안과 밖 */
  if (Q.length) {
    const zi = Q.filter(p => zoneOf(p) === true), zo = Q.filter(p => zoneOf(p) === false), zs1 = zi.filter(p => isSw(p.r));
    h += '<h3>존 안과 밖</h3>' + (zi.length + zo.length ? met('존 밖 공에 스윙', n(zo, p => isSw(p.r)), zo.length, '존 밖') + met('존 안 공을 그냥 보냄', n(zi, p => !isSw(p.r)), zi.length, '존 안') + met('존 안 스윙에서 맞힘', n(zs1, p => p.r !== 'M'), zs1.length, '스윙') + '<p class="small">위치를 적은 공 ' + (zi.length + zo.length) + '개로 계산합니다.</p>' : '<p class="small">공마다 존 안인지 밖인지 적으면 나쁜 공에 나가는 비율이 나옵니다.</p>');
    /* 투수의 공략 */
    const frac = (l, f) => l.length ? two(n(l, f), l.length) : '-', AT = [['초구', Q.filter(p => p.i === 0)], ['볼이 많을 때', Q.filter(p => p.c.b > p.c.s)], ['2스트라이크', Q.filter(p => p.c.s === 2)]], kt = l => TYPES.map(t => [t, n(l, p => p.t === t)]).filter(x => x[1]).sort((x, y) => y[1] - x[1]).map(x => x[0] + ' ' + x[1]).join(', ');
    h += '<h3>투수들의 공략</h3>' + (Q.some(p => FB(p) || BR(p) || zoneOf(p) != null) ? '<div class="cmp" id="atk">' + tbl(['', '공', '직구 계열', '존 안'], AT.filter(x => x[1].length).map(([t, l]) => [t, l.length, frac(l.filter(p => FB(p) || BR(p)), FB), frac(l.filter(p => zoneOf(p) != null), p => zoneOf(p))])) + '</div>' + AT.filter(x => x[0] !== '볼이 많을 때' && kt(x[1])).map(([t, l]) => '<p class="small">' + t + ' 구종: ' + kt(l) + '</p>').join('') + '<p class="small">직구 계열은 구종을 적은 공 중 비율(나머지는 변화구), 존 안은 위치를 적은 공 중 비율입니다.</p>' : '<p class="small">구종이나 존 안팎을 적으면 초구와 2스트라이크에 어떤 공이 오는지 나옵니다.</p>');
    /* 2스트라이크 */
    const q2 = Q.filter(p => p.c.s === 2), s2 = q2.filter(p => isSw(p.r)), t2 = [...new Set(q2.map(p => p.pa))];
    if (t2.length) h += '<h3>2스트라이크에서</h3><div id="two">' + met('스윙했을 때 맞힘 (파울 포함)', n(s2, p => p.r !== 'M'), s2.length, '스윙') + met('삼진으로 끝남', n(t2, p => BY[p.code].so), t2.length, '타석') + '<div class="mt"><span>몰린 뒤 본 공</span><b>' + (q2.length / t2.length).toFixed(1) + '개</b><div></div><small>타석 ' + t2.length + '</small></div></div>';
  }
  /* 견제·발 뗌과 바로 다음 공 */
  const ea = P.flatMap(pa => evs(pa).filter(e => e.k !== 'R').map(e => ({ e, pa }))), nx = k => Q.filter(q => evs(q.pa).some(e => e.k === k && e.at === q.i));
  if (ea.length) { const rn = P.filter(p => p.bs).length, pk = ea.filter(x => x.e.k === 'P'); h += '<h3>견제와 발 뗌</h3><p>견제 <b>' + pk.length + '번</b>' + (pk.length && rn ? ' (주자 있는 ' + rn + '타석에서)' : '') + ', 발 뗌 <b>' + (ea.length - pk.length) + '번</b></p><div id="evt">' + tbl(['바로 다음 공', '공', '직구', '변화구', '스윙'], ['P', 'D'].map(k => [EN[k] + ' 뒤', nx(k)]).filter(x => x[1].length).map(([t, l]) => [t, l.length, l.filter(p => p.t === '직구' || p.t === '투심·싱커').length, l.filter(p => ['슬라이더', '커브', '체인지업', '스플리터'].includes(p.t)).length, l.filter(p => isSw(p.r)).length])) + '</div><p class="small">개수가 적어 비율 대신 개수로 보여줍니다. 직구와 변화구는 구종을 적은 공만 셉니다.</p>'; }
  /* 운의 균형: 두 개수 차이가 우연 범위(부호 검정 근사)를 넘을 때만 방향을 말함 */
  const wl = bt.filter(p => p.q === '하드힛' || p.q === '정타'), pl = bt.filter(p => p.q === '보통' || p.q === '빗맞음'), bad = n(wl, p => !BY[p.code].b), good = n(pl, p => BY[p.code].h);
  if (bt.length) h += '<h3>운의 균형</h3><div id="luck">' + tbl(['', '타구', '안타', '아웃'], [['잘 맞음', wl.length, n(wl, p => BY[p.code].h), bad], ['잘 맞지 않음', pl.length, good, n(pl, p => !BY[p.code].b)]]) + '<p>' + '잘 맞았는데 아웃 <b>' + bad + '개</b>, 잘 맞지 않은 안타 <b>' + good + '개</b>. ' + (Math.abs(bad - good) < 1.96 * Math.sqrt(bad + good) || bad === good ? '차이가 작아 운이 어느 쪽이었다고 말하기 어렵습니다.' : bad > good ? '타구에 비해 안타가 적게 나왔습니다. 타율이 실력보다 낮게 보일 수 있습니다.' : '타구에 비해 안타가 많이 나왔습니다. 타율이 실력보다 높게 보일 수 있습니다.') + '</p></div>';
  const wa = wil(s.H, s.AB), ob = s.AB + s.BB + s.HBP + s.SF, wo = wil(s.H + s.BB + s.HBP, ob);
  h += '<h3>성적</h3>' + sg('gr', GR.map((g, i) => [i, g[0]]), grp) + '<div id="slash">' + tbl([''].concat(ks.map(k => HN[k])), (ts.length > 1 && !fl.t ? ts.map(t => [t, gs.filter(g => g.team === t).flatMap(g => g.pas)]).filter(x => x[1].length).map(([t, l]) => line(t, stat(l))) : []).concat([line(gs.length + '경기', s, true)])) + '</div>' +
    (grp === 0 && wa && wo ? '<p class="small">95% 범위: 타율 ' + f3(wa[0]) + '~' + f3(wa[1]) + ', 출루율 ' + f3(wo[0]) + '~' + f3(wo[1]) + '</p>' : '');
  /* 상황별: 비율 대신 타석을 하나씩 돌아보는 목록 */
  const PC = P.filter(p => !p.ro), lc = p => cnt(ended(p.ps) ? p.ps.slice(0, -1) : p.ps), SIT = [['득점권', PC.filter(p => p.bs & 6)], ['만루', PC.filter(p => p.bs === 7)], ['주자 있음', PC.filter(p => p.bs)], ['주자 없음', PC.filter(p => !p.bs)], ['타석 중 주자가 움직임', PC.filter(p => evs(p).some(e => e.k === 'R'))], ['무사', PC.filter(p => p.outs === 0)], ['1사', PC.filter(p => p.outs === 1)], ['2사', PC.filter(p => p.outs === 2)], ['초구에 끝난 타석', tr.filter(p => p.ps.length === 1)], ['2스트라이크까지 간 타석', tr.filter(p => lc(p).s === 2)], ['잘 맞았는데 아웃', bt.filter(p => (p.q === '하드힛' || p.q === '정타') && !BY[p.code].b)], ['잘 맞지 않은 안타', bt.filter(p => (p.q === '보통' || p.q === '빗맞음') && BY[p.code].h)], ['좌투수', P.filter(p => p.hand === 'L')], ['우투수', P.filter(p => p.hand === 'R')]];
  h += '<h3>상황별 복기</h3><p class="small">표본이 작아 비율은 보여주지 않습니다. 상황을 누르면 그 타석들이 펼쳐지고, 타석을 누르면 공 하나하나를 볼 수 있습니다.' + (PC.length < P.length ? ' 결과만 적은 ' + (P.length - PC.length) + '타석은 주자·아웃별 목록에서 뺐습니다.' : '') + '</p>' + SIT.filter(x => x[1].length).map(([n, l]) => { const t = stat(l); return '<details class="rv"><summary><span>' + n + '</span><small>' + t.PA + '타석 ' + t.H + '안타' + (t.BB + t.HBP ? ' 4사구 ' + (t.BB + t.HBP) : '') + (t.SO ? ' 삼진 ' + t.SO : '') + '</small></summary>' + l.map(p => { const g = own.get(p); return '<button type="button" class="ri" data-pa="' + esc(g.id + '|' + p.id) + '"><span><small>' + esc(g.date.slice(2).replace(/-/g, '.')) + ' vs ' + esc(g.opp || '상대') + '</small>' + (p.ro ? '결과만 기록' : p.inn + '회 ' + OT[p.outs] + ' ' + miniB(p.bs) + ' ' + baseTx(p.bs)) + '</span><span class="re"><b>' + esc(paText(p)) + '</b>' + (gapTx(p) || p.q || p.qm ? '<small>' + esc([gapTx(p), p.bt, p.q, p.qm].filter(Boolean).join(' · ')) + '</small>' : '') + (p.ps.length ? seqHTML(p) : '<small>투구 없음</small>') + '</span></button>'; }).join('') + '</details>'; }).join('');
  const dir = { 5: 0, 6: 0, 7: 0, 1: 2, 2: 2, 8: 2, 3: 4, 4: 4, 9: 4 }, dz = p => p.loc ? Math.max(0, Math.min(4, Math.floor((polar(p.loc).th + 45) / 18))) : p.gap && GAPS[p.gap] ? GAPS[p.gap][5] : p.fld ? dir[p.fld[0]] : null, hitP = P.filter(p => isBat(p.code) && dz(p) != null), zs = Q.filter(p => p.z != null), ty = P.filter(p => isBat(p.code) && p.bt), gp = P.filter(p => gapTx(p)), H = l => l.filter(p => BY[p.code].h).length, hh = l => l.filter(p => p.q === '하드힛').length;
  const lp = P.filter(p => p.loc && isBat(p.code));
  if (lp.length) {
    const gs2 = [...new Set(lp.map(p => grOf(own.get(p))))], cg = gs2.length === 1 ? gs2[0] : gs2.includes(cgr) ? cgr : 'A', sh = lp.filter(p => (cg === 'A' || grOf(own.get(p)) === cg) && (!sf || p.bt === sf));
    h += '<h3>스프레이 차트</h3>' + (gs2.length > 1 ? sg('cgr', [['A', '전체 구장']].concat(Object.keys(GRD).filter(k => gs2.includes(k)).map(k => [k, GRD[k].n])), cg) + '<div style="height:8px"></div>' : '') + sg('sf', [['', '전체'], ['땅볼', '땅볼'], ['라이너', '라이너'], ['뜬공', '뜬공']], sf) +
      '<div class="spr">' + ground(cg === 'A' ? Object.keys(GRD).filter(k => gs2.includes(k)) : cg, sh.map(p => { const k = SPK(p), g = own.get(p); return '<g data-pa="' + esc(g.id + '|' + p.id) + '" role="button" tabindex="0" aria-label="' + esc(g.date + ' ' + paText(p)) + '"><circle cx="' + p.loc[0] + '" cy="' + -p.loc[1] + '" r="15" fill="transparent"/><circle cx="' + p.loc[0] + '" cy="' + -p.loc[1] + '" r="7.5" fill="' + (k === 2 ? 'none' : k ? '#a9466f' : '#fff') + '" stroke="' + (k === 2 ? '#fff' : '#1d1d1f') + '" stroke-width="' + (k === 2 ? 3 : 1.5) + '"/>' + (p.q === '하드힛' ? '<circle cx="' + p.loc[0] + '" cy="' + -p.loc[1] + '" r="12" fill="none" stroke="#f0dc9a" stroke-width="3"/>' : '') + '</g>'; }).join(''), 'aria-label="스프레이 차트"') + '</div>' +
      '<p class="lg"><span><i style="background:#fff;border-color:#1d1d1f"></i>단타</span><span><i style="background:#a9466f;border-color:#1d1d1f"></i>장타</span><span><i style="background:#5a7062;border:3px solid #fff;outline:1px solid var(--mute)"></i>아웃·실책 등</span><span><i style="border:3px solid #cbb35f"></i>하드힛</span></p><p class="small">타구 ' + sh.length + '개. 점을 누르면 그 타석이 열립니다. 땅볼은 처음 잡힌 곳, 뜬공과 라이너는 떨어진 곳입니다.' + (cg === 'A' ? ' 여러 구장을 홈플레이트 기준으로 겹쳤고 점선이 각 구장의 담장입니다.' : ' ' + GRD[cg].n + ': ' + GRD[cg].d) + '</p>';
  }
  if (hitP.length || zs.length || ty.length) h += '<div class="ag">' + (ty.length ? '<section><h3>타구 종류</h3>' + tbl(['', '타구', '하드힛', '안타'], BTS.map(n => [n, ty.filter(p => p.bt === n)]).filter(x => x[1].length).map(([n, l]) => [n, l.length, hh(l), H(l)])) + '</section>' : '') +
    (hitP.length ? '<section><h3>타구 방향</h3>' + tbl(['', '타구', '하드힛', '안타'], ['왼쪽', '좌중간', '가운데', '우중간', '오른쪽'].map((n, i) => [n, hitP.filter(p => dz(p) === i)]).filter(x => x[1].length).map(([n, l]) => [n, l.length, hh(l), H(l)])) + '<p class="small">찍은 위치가 있으면 그 각도, 없으면 빠져나간 곳이나 처음 잡은 수비수 기준입니다.</p></section>' : '') +
    (gp.length ? '<section><h3>안타가 빠져나간 곳</h3>' + tbl(['', '안타', '땅볼', '하드힛'], Object.keys(GAPS).map(k => [GAPS[k][0], gp.filter(p => p.gap === k)]).filter(x => x[1].length).map(([n, l]) => [n, l.length, l.filter(p => p.bt === '땅볼').length, hh(l)])) + '</section>' : '') +
    (zs.length ? '<section><h3>위치별 스윙</h3>' + sg('zf', [['a', '전체'], ['f', '초구'], ['t', '2스트라이크']], zf) + '<div class="zg" style="margin-top:12px">' + Array.from({ length: 25 }, (_, z) => { const l = zs.filter(p => p.z === z && (zf === 'a' || (zf === 'f' ? p.i === 0 : p.c.s === 2))); return '<div class="' + (inZ(z) ? 'in' : '') + '">' + (l.length ? l.filter(p => isSw(p.r)).length + '/' + l.length : '') + '</div>'; }).join('') + '</div>' + zLab() + '<p class="small">스윙한 공 / 온 공. 굵은 테두리가 스트라이크존이고 포수가 보는 방향입니다.</p></section>' : '') + '</div>';
  return h;
}
const inZ = z => z % 5 > 0 && z % 5 < 4 && z > 4 && z < 20;
/* 위치: 칸(z)을 짚었으면 그 칸, 아니면 존 안(I)/밖(O)만 고른 값. 모르면 null */
const zoneOf = p => p.z != null ? inZ(p.z) : p.io === 'I' ? true : p.io === 'O' ? false : null;
const zPick = p => sg('io', [['I', '존 안'], ['O', '존 밖'], ['', '모름']], zoneOf(p) == null ? '' : zoneOf(p) ? 'I' : 'O') + '<p class="small">정확한 위치를 알면 아래 칸을 누르세요. 몰라도 됩니다.</p>' + zGrid(p.z);
const setIO = (p, v) => { p.z = null; p.io = v; }, setZ = (p, z) => { if (p.z === z) p.z = null; else { p.z = z; p.io = ''; } };
const zLab = () => cfg.bats ? '<div class="zl"><span>' + (cfg.bats === 'L' ? '바깥쪽' : '몸쪽') + '</span><span>' + (cfg.bats === 'L' ? '몸쪽' : '바깥쪽') + '</span></div>' : '';

/* ---------- 입력 시트 ---------- */
const zGrid = v => '<div class="zg" role="group" aria-label="공 위치">' + Array.from({ length: 25 }, (_, z) => '<button type="button" data-z="' + z + '" class="' + (inZ(z) ? 'in' : '') + '" aria-label="위치 ' + (Math.floor(z / 5) + 1) + '행 ' + (z % 5 + 1) + '열" aria-pressed="' + (v === z) + '"></button>').join('') + '</div>' + zLab();
function pitchSheet(i) {
  const p = D.ps[i], fin = p.r === 'X' || p.r === 'H', prev = cnt(D.ps.slice(0, i));
  sheet((i + 1) + '구 · ' + PN[p.r], prev.b + '볼 ' + prev.s + '스트라이크에서 온 공', (fin ? '' : '<div class="sec"><b>결과</b>' + sg('r', ['B', 'S', 'M', 'F'].map(k => [k, PN[k]]), p.r) + '</div>') +
    '<div class="sec"><b>구종</b>' + opt('ty', TYPES.map(t => [t, t]), p.t) + '</div><div class="sec"><b>위치 (포수가 보는 방향)</b>' + zPick(p) + '</div><div class="foot">' + (fin ? '' : '<button class="btn red" data-del>이 공 삭제</button>') + '<button class="btn pri" data-close>확인</button></div>');
  const top = $('sh').scrollTop;
  $('shB').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset; let again = true;
    if (d.r) { const q = clone(D.ps); q[i].r = d.r; if (q.some((_, j) => j < q.length - 1 && ended(q.slice(0, j + 1)))) { toast('그러면 이 공 뒤에 타석이 이미 끝납니다'); return; } p.r = d.r; }
    else if (d.ty) p.t = p.t === d.ty ? '' : d.ty; else if (d.z != null) setZ(p, +d.z); else if (d.io != null) setIO(p, d.io);
    else if ('del' in d) { D.ps.splice(i, 1); evs(D).forEach(e => { if (e.at > i) e.at--; }); keepD(); closeSheet(); render(); return; } else again = false;
    if (again) { keepD(); const y = $('sh').scrollTop; render(); pitchSheet(i); $('sh').scrollTop = y; }
  };
}
function evSheet(j) {
  const e = D.ev[j], prev = cnt(D.ps.slice(0, e.at)), run = e.k === 'R', s = nowS(D, j), mx = D.ps.length - (ended(D.ps) ? 1 : 0);
  const rs = [3, 2, 1].filter(b => has(s.bs, b)), to = b => e.mv[b] || b;
  const bad = run && rs.some(b => rs.some(c => c < b && to(b) !== 'X' && to(c) !== 'X' && to(b) < 4 && to(c) >= to(b)));
  const w = !run ? '' : bad ? '뒤 주자가 앞 주자와 같은 베이스에 있거나 앞질렀습니다.' : !rs.length ? '이때는 주자가 없었습니다. 시점이나 시작 상황을 확인해 주세요.' : !Object.keys(e.mv).length ? '움직인 주자를 골라 주세요.' : ['CS', 'BR'].includes(e.c) && !rs.some(b => to(b) === 'X') ? '아웃된 주자를 골라 주세요.' : nowS(D).outs > 2 ? '3아웃이 되어 이 타석은 끝나지 않은 것이 됩니다. 다음 이닝에 처음부터 다시 적으세요.' : '';
  sheet(run ? BS.RBY[e.c].ko : EN[e.k], prev.b + '볼 ' + prev.s + '스트라이크에서' + (run ? ' · ' + curTx(s) : ''),
    (D.ps.length ? '<div class="sec"><b>언제</b>' + stp('at', e.at ? e.at + '구 뒤' : '첫 공 전') + '</div>' : '') +
    (run ? (w ? '<div class="warn">' + w + '</div>' : '') + rs.map(b => '<div class="sec"><b>' + b + '루 주자</b>' + sg('mv' + b, [[b, '그대로']].concat([2, 3, 4].filter(x => x > b).map(x => [x, BN[x]]), ['SB', 'BK'].includes(e.c) ? [] : [['X', '아웃']]), to(b)) + '</div>').join('')
      : e.k === 'P' ? '<div class="sec"><b>베이스</b>' + sg('eb', [1, 2, 3].map(b => [b, b + '루']), e.b) + '</div><div class="sec"><b>결과</b>' + sg('eo', [['', '세이프'], ['아웃', '아웃'], ['악송구', '악송구']], e.o || '') + (e.o === '악송구' ? '<p class="small">주자가 더 갔다면 주자 탭의 "실책 진루"도 적어 주세요.</p>' : '') + '</div>' : '<p>투수가 투구판에서 발을 뺀 것으로 기록됐습니다.</p>') + '<div class="foot"><button class="btn red" data-del>삭제</button><button class="btn pri" data-close>확인</button></div>');
  $('shB').onclick = x => {
    const b = x.target.closest('button'); if (!b) return; const d = b.dataset, m = [1, 2, 3].find(n => d['mv' + n] != null);
    if (m) { const v = d['mv' + m]; if (v === String(m)) delete e.mv[m]; else e.mv[m] = v === 'X' ? 'X' : +v; }
    else if (d.st) { e.at = Math.max(0, Math.min(mx, e.at + +d.st.split(':')[1])); if (run) { const q = nowS(D, j); if (!Object.keys(e.mv).some(n => has(q.bs, n))) e.mv = runDef(q, e.c); } }
    else if (d.eb) e.b = +d.eb; else if (d.eo != null) e.o = d.eo; else if ('del' in d) { D.ev.splice(j, 1); keepD(); closeSheet(); render(); return; } else return;
    keepD(); const y = $('sh').scrollTop; render(); evSheet(j); $('sh').scrollTop = y;
  };
}
function ctxSheet() {
  const names = [...new Set(all().flatMap(g => g.pas.map(p => p.pit)).filter(Boolean))].slice(0, 30);
  sheet('투수와 점수', '모르면 비워 두세요.', '<div class="sec"><b>투수</b>' + sg('h', [['R', '우투'], ['L', '좌투'], ['', '모름']], D.hand || '') + '</div><div class="sec"><label for="cxP">투수 이름</label><input id="cxP" list="cxL" value="' + esc(D.pit) + '" autocomplete="off"><datalist id="cxL">' + names.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist></div>' +
    '<div class="sec"><b>타석에 들어설 때 점수</b><div class="two"><input id="cxU" type="number" inputmode="numeric" min="0" placeholder="우리" aria-label="우리 점수" value="' + esc(D.us) + '"><input id="cxT" type="number" inputmode="numeric" min="0" placeholder="상대" aria-label="상대 점수" value="' + esc(D.them) + '"></div></div><div class="foot"><button class="btn" data-close>취소</button><button class="btn pri" id="cxOk">확인</button></div>');
  let hd = D.hand || '';
  $('shB').onclick = e => { const b = e.target.closest('[data-h]'); if (b) { hd = b.dataset.h; $('shB').querySelectorAll('[data-h]').forEach(x => x.setAttribute('aria-pressed', x === b)); } };
  $('cxOk').onclick = () => { D.hand = hd; D.pit = $('cxP').value.trim(); const n = v => v === '' ? '' : Math.max(0, parseInt(v, 10) || 0); D.us = n($('cxU').value); D.them = n($('cxT').value); keepD(); closeSheet(); render(); };
}
/* 구장 그림 */
const FP = [[1, '투수', .5, .62], [2, '포수', .5, .9], [3, '1루', .77, .53], [4, '2루', .65, .36], [5, '3루', .23, .53], [6, '유격', .35, .36], [7, '좌익', .17, .2], [8, '중견', .5, .1], [9, '우익', .83, .2]];
const BXY = { 1: [.68, .6], 2: [.5, .42], 3: [.32, .6], 4: [.5, .8] };
function field(seq, bs, gap, gaps) {
  const nums = String(seq || '').split('-').filter(Boolean), X = v => v * 390, Y = v => v * 330, pts = [BXY[4]].concat(nums.map(n => { const f = FP[n - 1]; return [f[2], f[3]]; }));
  if (gap && GAPS[gap]) pts.splice(1, 0, [GAPS[gap][2], GAPS[gap][3]]);
  return '<div class="fp" role="group" aria-label="구장"><svg viewBox="0 0 390 330" aria-hidden="true"><rect width="390" height="330" fill="#647c6c"/><path d="M195 277 L-47 66 Q195 -92 437 66 Z" fill="#7b9383"/><path d="M195 284 L86 185 Q195 40 304 185 Z" fill="#b5a08a"/><path d="M195 254 L252 198 L195 150 L138 198 Z" fill="#7b9383"/><path d="M195 264 L-39 69 M195 264 L429 69" stroke="#fff" stroke-width="2"/>' +
    (pts.length > 1 ? '<polyline points="' + pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ') + '" fill="none" stroke="#f0dc9a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' : '') +
    [1, 2, 3, 4].map(b => { const x = X(BXY[b][0]), y = Y(BXY[b][1]); return '<rect x="' + (x - 9) + '" y="' + (y - 9) + '" width="18" height="18" transform="rotate(45 ' + x + ' ' + y + ')" fill="' + (b < 4 && has(bs, b) ? '#f0dc9a' : '#fff') + '" stroke="#1d1d1f" stroke-width="1.5"/>'; }).join('') + '</svg>' +
    FP.map(([n, k, x, y]) => '<button type="button" data-fn="' + n + '" aria-label="' + n + ' ' + k + '" aria-pressed="' + nums.includes(String(n)) + '" style="left:' + x * 100 + '%;top:' + y * 100 + '%"><b>' + n + '</b><span>' + k + '</span></button>').join('') +
    (gaps || []).map(k => { const g = GAPS[k]; return '<button type="button" class="gp" data-gap="' + k + '" aria-label="' + g[0] + '" aria-pressed="' + (gap === k) + '" style="left:' + g[2] * 100 + '%;top:' + g[3] * 100 + '%">' + g[1] + '</button>'; }).join('') + '</div>';
}
/* ---------- 타구 위치 ----------
   loc = [x, y] 피트. 홈 = (0,0), 중견수 방향 = +y, 우익수 쪽 = +x.
   기준: 뜬공·라이너는 처음 떨어진(또는 잡힌) 곳, 땅볼은 수비수가 처음 잡은 곳
   구장 윤곽은 항공사진의 실측 거리(좌/중/우)로 축척을 구해 담장을 따라 딴 것. 두 파울라인의 가운데를 +y로 둠 */
const RT = Math.PI / 180, GRD = {
  SKKU: { n: '성균관대', d: '좌 66.5 · 중 101.4 · 우 82.9m', p: [[-23,4],[-66,51],[-109,92],[-150,136],[-155,155],[-137,173],[-118,195],[-100,214],[-80,235],[-53,257],[-25,276],[20,299],[51,316],[62,326],[88,300],[124,265],[163,227],[193,191],[197,187],[178,166],[123,114],[55,48],[0,-5],[-7,-11]] },
  YDP: { n: '영등포', d: '좌 83.5 · 중 98.8 · 우 78.0m', p: [[-34,-10],[-50,5],[-87,51],[-136,101],[-182,145],[-203,172],[-195,191],[-182,225],[-165,250],[-148,268],[-131,286],[-111,298],[-80,311],[-47,320],[-14,325],[2,325],[22,325],[58,318],[92,304],[126,281],[158,245],[178,205],[183,179],[161,148],[140,123],[118,97],[100,76],[70,39],[31,-1],[4,-13]] },
  SDH: { n: '디자인고', d: '좌 85.9 · 중 100.0 · 우 68.7m', p: [[-3,-15],[-24,6],[-48,26],[-69,51],[-95,73],[-118,96],[-145,120],[-176,152],[-207,189],[-204,200],[-174,224],[-150,245],[-116,276],[-87,302],[-51,329],[-23,328],[-2,324],[28,300],[54,272],[80,243],[113,208],[140,181],[165,156],[155,127],[127,95],[102,74],[65,40],[28,5],[12,-15]] },
  N: { n: '기타', d: '실측이 없어 좌우 91m, 중앙 116m로 그린 그림', p: [[0, -40], [-235, 190]].concat(Array.from({ length: 31 }, (_, i) => { const th = (-45 + i * 3) * Math.PI / 180, r = 300 + 80 * Math.cos(2 * th); return [r * Math.sin(th), r * Math.cos(th)]; }), [[235, 190]]) }
};
function fence(gr, th) {
  const P = GRD[gr].p, d = [Math.sin(th * RT), Math.cos(th * RT)]; let best = 0;
  P.forEach((p, i) => { const q = P[(i + 1) % P.length], e = [q[0] - p[0], q[1] - p[1]], den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) return; const t = (p[0] * e[1] - p[1] * e[0]) / den, s = (p[0] * d[1] - p[1] * d[0]) / den; if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t); });
  return best || 250;
}
const VBR = [-235, -385, 470, 425], VB = { SKKU: VBR, YDP: VBR, SDH: VBR, N: [-240, -412, 480, 466] };
const polar = l => ({ th: Math.atan2(l[0], l[1]) / RT, r: Math.hypot(l[0], l[1]) });
const FT = (n, gr) => { const [th, r] = { 1: [0, 60], 2: [0, 8], 3: [36, 95], 4: [14, 135], 5: [-36, 95], 6: [-14, 135], 7: [-27, .72], 8: [0, .74], 9: [27, .72] }[n], q = n > 6 ? Math.max(168, fence(gr, th) * r) : r; return [q * Math.sin(th * RT), q * Math.cos(th * RT)]; };
function nearF(l, gr) { const of = polar(l).r > 145; return String((of ? [7, 8, 9] : [1, 2, 3, 4, 5, 6]).map(n => { const f = FT(n, gr); return [Math.hypot(f[0] - l[0], f[1] - l[1]), n]; }).sort((x, y) => x[0] - y[0])[0][1]); }
function nearG(l, bt) { const { th, r } = polar(l), t = Math.abs(th); if (r <= 145 || t > 50) return ''; if (t >= 40) return th < 0 ? 'L3' : 'L1'; if (bt === '땅볼') return t < 12 ? 'G46' : th < 0 ? 'G56' : 'G34'; return t > 7 && t < 20 ? (th < 0 ? 'G78' : 'G89') : ''; }
function ground(gr, inner, attrs) {
  /* gr이 배열이면 여러 구장의 윤곽을 겹쳐 그림 */
  const gs = [].concat(gr), g0 = gs.length > 1 && gs.includes('N') ? 'N' : gs[0], p = l => l[0].toFixed(1) + ' ' + (-l[1]).toFixed(1), at = (th, r) => [r * Math.sin(th * RT), r * Math.cos(th * RT)], ff = th => Math.max(...gs.map(g => fence(g, th))), fL = at(-45, ff(-45)), fR = at(45, ff(45)), v = VB[g0];
  const shapes = gs.map(g => '<path d="M' + GRD[g].p.map(p).join('L') + 'Z" fill="#7b9383"/>').join('') + (gs.length > 1 ? gs.map(g => '<path d="M' + GRD[g].p.map(p).join('L') + 'Z" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.5" stroke-dasharray="6 5"/>').join('') : '');
  const q = 90 * Math.SQRT1_2;
  return '<svg class="gd" viewBox="' + v.join(' ') + '" ' + (attrs || '') + '><rect x="' + v[0] + '" y="' + v[1] + '" width="' + v[2] + '" height="' + v[3] + '" fill="#5a7062"/>' + shapes + '<path d="M0 12L-100 -88A142 142 0 0 1 100 -88Z" fill="#b5a08a"/><path d="M0 -14L' + (q - 10) + ' ' + -q + 'L0 ' + (-2 * q + 12) + 'L' + (10 - q) + ' ' + -q + 'Z" fill="#7b9383"/><path d="M0 0L' + p(fL) + 'M0 0L' + p(fR) + '" stroke="#fff" stroke-width="2"/>' +
    [[0, 0], [q, q], [0, 2 * q], [-q, q]].map(([x, y]) => '<rect x="' + (x - 5) + '" y="' + (-y - 5) + '" width="10" height="10" fill="#fff" transform="rotate(45 ' + x + ' ' + -y + ')"/>').join('') +
    FP.filter(f => f[0] !== 2).map(([n, k]) => { const f = FT(n, g0); return '<text x="' + f[0].toFixed(1) + '" y="' + (4 - f[1]).toFixed(1) + '" text-anchor="middle" font-size="15" fill="#fff" fill-opacity=".85">' + k + '</text>'; }).join('') + inner + '</svg>';
}
const mark = l => '<path d="M0 0L' + l[0] + ' ' + -l[1] + '" stroke="#f0dc9a" stroke-width="3" stroke-dasharray="7 5"/><circle cx="' + l[0] + '" cy="' + -l[1] + '" r="9" fill="#f0dc9a" stroke="#1d1d1f" stroke-width="2.5"/>';
const mtr = l => Math.round(polar(l).r * .3048);
/* 찍은 곳에서 수비수와 빠져나간 곳을 채움. 직접 고른 값은 건드리지 않음 */
function autoLoc() {
  if (!R.loc) return; const d = BY[R.code], gr = grOf(G());
  if (R.af && d.fld && (d.fld !== 'seq' || !R.fld.includes('-')) && R.code !== 'HR') R.fld = nearF(R.loc, gr);
  if (R.af && R.code === 'HR') { const t = polar(R.loc).th; R.fld = t < -15 ? '7' : t > 15 ? '9' : '8'; }
  if (R.ag && d.h) { const g = nearG(R.loc, R.bt); R.gap = R.code === 'HR' && !['G78', 'G89'].includes(g) ? '' : g; }
}
const grOf = g => g && GRD[g.gr] ? g.gr : 'SKKU';
/* 담장까지 남은(넘어간) 거리. 외야 페어 타구만 */
const wall = (l, gr) => { const { th, r } = polar(l); if (r <= 145 || Math.abs(th) > 45 || gr === 'N') return ''; const m = Math.round((fence(gr, th) - r) * .3048); return m > 0 ? '담장 앞 ' + m + 'm' : m < 0 ? '담장 넘어 ' + -m + 'm' : '담장'; };
function openResult(code) {
  const g = G(), old = ed && g.pas.find(p => p.id === ed);
  const pr = [], N = D.ro ? D : nowS(D);
  if (['DP', 'TP', 'SF', 'IFF', 'SH', 'FC'].includes(code) && !N.bs) pr.push('주자가 없는데 고른 결과입니다. 위의 주자를 확인해 주세요.');
  if (code === 'SF' && !has(N.bs, 3)) pr.push('희생플라이는 3루 주자가 있어야 합니다.');
  if (['DP', 'SF', 'IFF', 'SH'].includes(code) && N.outs === 2) pr.push('2사에는 나올 수 없는 결과입니다. 아웃카운트를 확인해 주세요.');
  if (code === 'TP' && N.outs) pr.push('삼중살은 무사에만 나옵니다.');
  if (['KO', 'KWP', 'KPB', 'KE'].includes(code) && has(N.bs, 1) && N.outs < 2) pr.push('1루에 주자가 있고 2사가 아니면 낫아웃이 성립하지 않습니다.');
  if (N.outs > 2) pr.unshift('주자 아웃으로 이미 3아웃입니다. 이 타석은 성적에 들어가지 않으니 저장하지 말고 다음 이닝에 다시 적으세요.');
  if (D.ro) pr.length = 0;
  const f = D.ro ? { ps: [], part: true } : finish(D.ps, code), same = old && old.code === code;
  R = { code, warn: [...new Set(pr)].slice(0, 1), ps: f.ps, part: f.part, first: !D.ro && !D.ps.length && isBat(code), noP: !!(old && old.part && !D.ps.length && isBat(code)), fld: same ? old.fld : BY[code].dflt || '', loc: old && isBat(code) && old.loc ? old.loc.slice() : null, af: !(same && old.fld), ag: !(old && old.gap), q: old && isBat(code) ? old.q || '' : '', bt: BTC[code] || (old && isBat(code) && (same || !BTC[old.code]) ? old.bt || '' : ''), gap: old && BY[code].h ? old.gap || '' : '', qm: old && isBat(code) ? old.qm || '' : '', rbi: same ? old.rbi : autoRBI(code, N.bs, N.outs), run: old ? old.run && (BY[code].b > 0) : code === 'HR', sb: old && BY[code].b ? old.sb || 0 : 0, cs: old && BY[code].b ? old.cs || 0 : 0, memo: old ? old.memo || '' : '' };
  if (code === 'HR') R.run = true;
  drawR();
}
function drawR() {
  const d = BY[R.code], y = $('sh').classList.contains('on') ? $('sh').scrollTop : 0, on = d.b > 0, lp = R.ps[R.ps.length - 1], c = cnt(R.ps), part = !D.ro && R.part && !['IBB', 'CI'].includes(R.code);
  if ($('rM')) R.memo = $('rM').value; if ($('rQ')) R.qm = $('rQ').value;
  const gs = d.h ? (R.code === 'HR' ? ['G78', 'G89'] : Object.keys(GAPS)) : null;
  const t1 = { dir: '타구 방향: 빠져나간 곳과 잡은 수비수', one: '처리한 수비수', seq: '공을 처리한 순서대로' }[d.fld], detOpen = $('rD') && $('rD').open, fOpen = $('rF') ? $('rF').open : false;
  sheet(paText(R) + ' ' + d.ko, D.ro ? (G().pas.findIndex(p => p.id === ed) + 1) + '번째 타석 · 결과만 기록' : D.inn + '회 ' + curTx(nowS(D)) + (R.ps.length && !(R.first && R.noP) ? ' · 공 ' + R.ps.length + '개' : ''),
    R.warn.map(w => '<div class="warn">' + w + '</div>').join('') +
    (D.ro ? '<div class="sec"><label for="rC">결과</label><select id="rC">' + PADS.map(([, l, cs]) => '<optgroup label="' + l + '">' + cs.map(k => '<option value="' + k + '"' + (k === R.code ? ' selected' : '') + '>' + BY[k].ko + '</option>').join('') + '</optgroup>').join('') + '</select></div>' : '') +
    (part ? '<div class="warn">' + (R.code === 'BB' ? '볼이 ' + c.b + '개만' : '스트라이크가 ' + c.s + '개만') + ' 적혀 있습니다. 그대로 저장하면 이 타석은 투구 통계에서 빠집니다.</div>' : '') +
    (R.first ? '<div class="sec"><b>적은 공이 없습니다</b>' + sg('fp', [['1', '초구를 쳤음'], ['0', '투구는 기록 안 함']], R.noP ? '0' : '1') + '</div>' : '') +
    (!D.ro && R.code[0] === 'K' ? '<div class="sec"><b>삼진 종류</b>' + opt('kc', PADS[2][2].map(k => [k, KEYL[k]]), R.code) + '</div>' : '') +
    (isBat(R.code) ? '<div class="sec"><b>타구 위치: ' + (R.code === 'HR' ? '넘어간 곳' : R.bt === '땅볼' || R.bt === '번트' ? '수비수가 처음 잡은 곳' : R.bt ? '떨어진 곳, 바로 잡혔으면 잡힌 곳' : '그림을 눌러 찍기') + '</b>' + ground(grOf(G()), R.loc ? mark(R.loc) : '', 'id="rG" role="img" aria-label="구장. 타구 위치를 누르세요"') +
      '<div class="fv">' + (R.loc ? esc(paText(R)) + ' <small>' + [gapTx(R), '약 ' + mtr(R.loc) + 'm', wall(R.loc, grOf(G()))].filter(Boolean).join(' · ') + '</small><button type="button" class="btn" data-lx>지우기</button>' : '<span class="small">땅볼은 처음 잡힌 곳, 뜬공과 라이너는 떨어진 곳</span>') + '</div></div>' : '') +
    (d.fld && d.fld !== 'seq' && isBat(R.code) ? '<details id="rF"' + (fOpen ? ' open' : '') + '><summary>수비수' + (d.h ? ' · 빠져나간 곳' : '') + ' 직접 고르기</summary>' : '') +
    (d.fld ? '<div class="sec"><b>' + t1 + '</b>' + field(R.fld, nowS(D).bs, R.gap, gs) + '<div class="fv">' + esc(paText(R)) + (gapTx(R) ? ' <small>' + gapTx(R) + '</small>' : '') + (R.fld || R.gap ? '<button type="button" class="btn" data-fn="x">지우기</button>' : '') + '</div></div>' : '') + (d.fld && d.fld !== 'seq' && isBat(R.code) ? '</details>' : '') +
    (isBat(R.code) ? '<div class="sec"><b>타구 질</b>' + sg('q', QS.map(x => [x, x]), R.q) + '<p class="small">하드힛은 강하게, 정타는 강하지는 않아도 중심에 맞은 타구입니다.</p></div>' +
      (BTC[R.code] ? '' : '<div class="sec"><b>타구 종류</b>' + sg('bt', BTS.map(x => [x, x]), R.bt) + '</div>') +
      '<div class="sec"><label for="rQ">타구 메모</label>' + '<div class="opt" style="margin-bottom:8px">' + (d.h ? ['굴러서 뚫음', '코스가 좋았음', '빗맞고 떨어짐', '내야안타'] : ['정면으로 감', '호수비에 잡힘', '타이밍 늦음', '타이밍 빠름']).map(x => '<button type="button" data-qm="' + x + '" aria-pressed="' + R.qm.split(', ').includes(x) + '">' + x + '</button>').join('') + '</div><input id="rQ" value="' + esc(R.qm) + '" autocomplete="off" placeholder="직접 적기"></div>' : '') +
    '<div class="sec two"><div><b>타점</b>' + (d.cat === 'so' ? '<p class="small">삼진·낫아웃은 타점 없음</p>' : stp('rbi', R.rbi)) + '</div><div><b>득점</b>' + sg('run', [['1', '홈인'], ['0', '없음']], R.run ? '1' : '0') + '</div></div>' +
    (on && R.code !== 'HR' ? '<div class="sec two"><div><b>도루</b>' + stp('sb', R.sb) + '</div><div><b>도루 실패</b>' + stp('cs', R.cs) + '</div></div>' : '') +
    (lp && !R.part && !(R.first && R.noP) ? '<details id="rD"' + (detOpen ? ' open' : '') + '><summary>마지막 공 구종 · 위치' + (lp.t ? ': ' + esc(lp.t) : '') + '</summary>' + opt('ty', TYPES.map(t => [t, t]), lp.t) + '<div style="height:12px"></div>' + zPick(lp) + '</details>' : '') +
    '<div class="sec"><label for="rM">메모</label><textarea id="rM" rows="2" placeholder="노린 공, 타이밍, 느낀 점">' + esc(R.memo) + '</textarea></div>' +
    '<div class="foot">' + (D.ro ? '<button class="btn red" data-rx>삭제</button>' : '') + '<button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>');
  $('sh').scrollTop = y;
  if (D.ro) { onClose = () => { leaveEdit(); render(); }; $('rC').onchange = () => { const m = $('rM').value, k = $('rC').value; openResult(k); R.memo = m; $('rM').value = m; }; }
  $('shB').onclick = e => {
    const m = e.target.closest('#rG');
    if (m) { const r = m.getBoundingClientRect(), v = VB[grOf(G())]; R.loc = [Math.round(v[0] + (e.clientX - r.left) / r.width * v[2]), -Math.round(v[1] + (e.clientY - r.top) / r.height * v[3])]; autoLoc(); drawR(); return; }
    const b = e.target.closest('button'); if (!b) return; const q = b.dataset;
    if ('lx' in q) { R.loc = null; if (R.af) R.fld = d.dflt || ''; if (R.ag) R.gap = ''; drawR(); return; }
    if ('ok' in q) { saveR(); return; }
    if ('rx' in q) { const g = G(), i = g.pas.findIndex(p => p.id === ed); g.pas.splice(i, 1); save(g); closeSheet(); toast((i + 1) + '번째 타석을 지웠습니다'); return; } if ('close' in q) return;
    if (q.fn) { R.af = false; if (q.fn === 'x') R.ag = false; if (q.fn === 'x') { if (d.fld !== 'seq') R.gap = ''; } if (q.fn === 'x') R.fld = d.fld === 'seq' ? R.fld.split('-').slice(0, -1).join('-') : ''; else R.fld = d.fld === 'seq' && R.fld ? R.fld + '-' + q.fn : q.fn; }
    else if (q.gap) { R.ag = R.af = false; const o = GAPS[R.gap], n = R.gap === q.gap ? '' : q.gap; if (!R.fld || (o && R.fld === o[4])) R.fld = n ? GAPS[n][4] : ''; R.gap = n; }
    else if (q.bt) { R.bt = R.bt === q.bt ? '' : q.bt; autoLoc(); }
    else if (q.qm) { const l = $('rQ').value.split(',').map(x => x.trim()).filter(Boolean), i = l.indexOf(q.qm); i < 0 ? l.push(q.qm) : l.splice(i, 1); $('rQ').value = l.join(', '); }
    else if (q.fp) R.noP = q.fp === '0'; else if (q.kc) { R.memo = $('rM').value; const m = R.memo; openResult(q.kc); R.memo = m; $('rM').value = m; return; }
    else if (q.q) R.q = R.q === q.q ? '' : q.q; else if (q.run) R.run = q.run === '1' || R.code === 'HR';
    else if (q.ty) lp.t = lp.t === q.ty ? '' : q.ty; else if (q.z != null) setZ(lp, +q.z); else if (q.io != null) setIO(lp, q.io);
    else if (q.st) { const [k, n] = q.st.split(':'); R[k] = Math.max(0, Math.min(k === 'rbi' ? 4 : 3, R[k] + +n)); } else return;
    drawR();
  };
}
function saveR() {
  const g = G(); if ($('rM')) R.memo = $('rM').value.trim(); if ($('rQ')) R.qm = $('rQ').value.trim();
  const np = R.first && R.noP, pa = { id: ed || uid(), ro: !!D.ro, inn: D.inn, outs: D.outs, bs: D.bs, pit: D.pit || '', hand: D.hand || '', us: D.us === undefined ? '' : D.us, them: D.them === undefined ? '' : D.them, ps: np ? [] : R.ps, ev: clone(evs(D)).map(e => Object.assign(e, { at: Math.min(e.at, np ? 0 : R.ps.length) })), part: !!(R.part || np), code: R.code, fld: R.fld, q: R.q, bt: R.bt, gap: R.gap, qm: R.qm, loc: R.loc, rbi: rb(R), run: !!R.run, sb: R.sb, cs: R.cs, memo: R.memo };
  if (ed) { const i = g.pas.findIndex(p => p.id === ed); g.pas[i] = pa; } else g.pas.push(pa);
  const was = ed, ok = save(g); ed = null; D = fresh(g); tab = 'hit'; if (was) { const d = rd(K('draft'), null); if (d && d.gid === gid && d.D) D = d.D; } else keepD();
  const ro = pa.ro; closeSheet(); render(); if (!ro) scrollTo(0, 0); if (ok) toast((was ? '고쳤습니다: ' : '저장했습니다: ') + paText(pa));
}

/* ---------- 타석 자세히 ---------- */
function paSheet(g, p) {
  const n = g.pas.indexOf(p) + 1;
  sheet(n + '번째 타석 · ' + paText(p), g.date + ' vs ' + (g.opp || '상대'), '<div class="sec"><b>들어설 때</b>' + (p.ro ? '결과만 적은 타석이라 상황 기록이 없습니다.' : miniB(p.bs) + ' ' + p.inn + '회 ' + OT[p.outs] + ' ' + baseTx(p.bs)) + (p.us !== '' && p.us != null && p.them !== '' ? ' · ' + esc(p.us) + ':' + esc(p.them) : '') + (p.pit || p.hand ? '<br>투수 ' + esc([p.pit, p.hand ? (p.hand === 'L' ? '좌투' : '우투') : ''].filter(Boolean).join(' ')) : '') + '</div>' +
    '<div class="sec"><b>공 하나하나</b>' + (p.ps.length + evs(p).length ? tbl(['', '카운트', '결과', '구종', '존'], seqList(p).map(({ p: x, i, e }) => { if (e) { const c = cnt(p.ps.slice(0, e.at)); return ['', c.b + '-' + c.s, esc(evTx(e)), '', '']; } const c = cnt(p.ps.slice(0, i)); return [(i + 1) + '구', c.b + '-' + c.s, PN[x.r], esc(x.t || ''), zoneOf(x) == null ? '' : zoneOf(x) ? '안' : '밖']; })) : '<span class="small">투구 기록이 없습니다.</span>') + (p.part && p.ps.length ? '<p class="small">투구가 일부만 기록된 타석입니다.</p>' : '') + '</div>' +
    '<div class="sec"><b>결과</b>' + esc(paText(p)) + ' ' + esc(BY[p.code].ko) + [gapTx(p), p.bt, p.q].filter(Boolean).map(x => ' · ' + esc(x)).join('') + ' ' + side(p) + (p.qm ? '<p>타구: ' + esc(p.qm) + '</p>' : '') + (p.loc ? '<div class="gs"><small class="sub">' + GRD[grOf(g)].n + ' · ' + ['약 ' + mtr(p.loc) + 'm', wall(p.loc, grOf(g))].filter(Boolean).join(' · ') + '</small>' + ground(grOf(g), mark(p.loc), 'role="img" aria-label="타구 위치"') + '</div>' : '') + (p.memo ? '<p>' + esc(p.memo) + '</p>' : '') + '</div>' +
    '<div class="foot"><button class="btn" data-close>닫기</button><button class="btn pri" id="pE">고치기</button></div>');
  $('pE').onclick = () => {
    if (p.ro && g.ro) { closeSheet(); if (view === 'rec' && !ed) keepD(); quickEdit(g, p); return; } if (gid !== g.id) { gid = g.id; } if (!ed && D && D.ps && view === 'rec') keepD(); ed = p.id; D = clone({ inn: p.inn, outs: p.outs, bs: p.bs, pit: p.pit, hand: p.hand, us: p.us, them: p.them, ps: p.ps, ev: evs(p) }); tab = PADS.find(x => x[2].includes(p.code))[0]; view = 'rec'; closeSheet(); render(); scrollTo(0, 0); };
}

/* ---------- 경기 ---------- */
function gameSheet(g) {
  const L = all(), last = L[0] || {}, x = g || { date: today(), team: last.team || '', comp: last.comp || '', opp: '', res: '', ord: '', gr: last.gr }, uq = k => [...new Set(L.map(a => a[k]).filter(Boolean))];
  const inp = (id, l, v, list, a) => '<div class="sec"><label for="' + id + '">' + l + '</label><input id="' + id + '" value="' + esc(v) + '" ' + (a || '') + ' autocomplete="off"' + (list ? ' list="' + id + 'L"' : '') + '>' + (list ? '<datalist id="' + id + 'L">' + list.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist>' : '') + '</div>';
  let gg = grOf(x), gm = !!x.ro;
  sheet(g ? '경기 정보' : '새 경기', '', inp('gD', '날짜', x.date, null, 'type="date"') + '<div class="two">' + inp('gT', '내 팀', x.team, uq('team')) + inp('gO', '상대팀', x.opp, uq('opp')) + '</div><div class="two">' + inp('gC', '대회', x.comp, [...new Set(uq('comp').concat(COMP))]) + inp('gR', '경기 결과 (선택)', x.res || '', null, 'placeholder="예: 7:3 승"') + '</div><div class="sec"><b>기록 방식</b>' + sg('gm', [['0', '공 하나하나'], ['1', '결과만']], x.ro ? '1' : '0') + '<p class="small">영상이 없어 투구를 모르면 결과만 고르세요. 나중에 바꿀 수 있습니다.</p></div><div class="sec"><b>구장 그림</b>' + sg('gg', Object.keys(GRD).map(k => [k, GRD[k].n]), gg) + '<p class="small" id="gD2">' + GRD[gg].d + '</p></div>' +
    '<div class="foot">' + (g ? '<button class="btn red" id="gX">경기 삭제</button>' : '<button class="btn" data-close>취소</button>') + '<button class="btn pri" id="gOk">' + (g ? '저장' : '기록 시작') + '</button></div>');
  $('shB').onclick = e => { const m = e.target.closest('[data-gm]'); if (m) { gm = m.dataset.gm === '1'; $('shB').querySelectorAll('[data-gm]').forEach(y => y.setAttribute('aria-pressed', y === m)); return; } const b = e.target.closest('[data-gg]'); if (b) { gg = b.dataset.gg; $('gD2').textContent = GRD[gg].d; $('shB').querySelectorAll('[data-gg]').forEach(y => y.setAttribute('aria-pressed', y === b)); } };
  $('gOk').onclick = () => { if (!$('gD').value) { $('gD').focus(); return; } const n = g || { id: 'm' + uid(), made: Date.now(), pas: [] }; Object.assign(n, { date: $('gD').value, team: $('gT').value.trim(), opp: $('gO').value.trim(), comp: $('gC').value.trim(), res: $('gR').value.trim(), gr: gg, ro: gm }); save(n); closeSheet(); if (g) render(); else open(n.id); };
  if (g) $('gX').onclick = () => { sheet('경기를 삭제할까요?', g.date + ' vs ' + (g.opp || '상대') + ' · ' + g.pas.length + '타석', '<p>이 경기의 타석 기록이 모두 지워지고 되돌릴 수 없습니다.</p><div class="foot"><button class="btn" data-close>취소</button><button class="btn red" id="gXX">삭제</button></div>'); $('gXX').onclick = () => { save({ id: g.id, del: true, date: g.date, pas: [] }); if (gid === g.id) { gid = null; ed = null; } closeSheet(); render(); toast('삭제했습니다'); }; };
}

/* ---------- 팀 앱 기록에서 내 타석 가져오기 ---------- */
async function teamGames() {
  const o = {}; Object.values(rd('bsk-games-v1', {})).forEach(g => { o[g.id] = g; });
  if (fs && user) try { (await fs.collection('games').get()).docs.forEach(d => { const g = d.data(); if (g && g.events && (!o[d.id] || (o[d.id].updated || 0) < (g.updated || 0))) o[d.id] = clone(g); }); } catch (e) {}
  return Object.values(o).filter(g => g && !g.demo && g.teams && g.events);
}
function fromTeam(g, name) {
  const S = BS.replay(clone(g)), us = g.us || 0, th = 1 - us, tr = BS.tracked(g, us), out = [];
  S.cells.filter(c => c.t === us && ((S.slots[us][c.s] || [])[c.pi] || {}).name === name).forEach((c, i) => {
    let ps = tr ? String(c.seq || '').split('').filter(r => 'BSMF'.includes(r)).map(r => ({ r })) : [];
    const f = tr ? finish(ps, c.code) : { ps: [], part: true };
    const pit = S.pit[th][c.pp != null ? c.pp : (S.seg[us][c.seg] || {}).p] || {};
    const n = k => (c.adv || []).filter(a => a.code === k && !a.pa).length;
    /* 타석 도중 도루 등으로 주자가 움직였을 수 있으니, 바로 앞 타석이 끝난 시점의 상황을 씀 */
    let j = c.ev - 1; while (j >= 0 && g.events[j].t !== 'pa') j--;
    const S0 = BS.replay(Object.assign(clone(g), { events: g.events.slice(0, j + 1) })), same = S0.half === us && S0.inning === c.inn;
    const o0 = same ? S0.outs : 0, b0 = same ? [1, 2, 3].reduce((x, b) => x | (S0.bases[b] ? 1 << (b - 1) : 0), 0) : 0;
    /* 타석 중 주자 플레이(도루·폭투 등)를 몇 구 뒤인지와 함께 옮김. 견제사는 견제 아웃으로 */
    const rv = [];
    for (let q = j + 1; q < c.ev; q++) {
      const v = g.events[q]; if (v.t !== 'run') continue;
      const Q = BS.replay(Object.assign(clone(g), { events: g.events.slice(0, q) })); if (Q.half !== us || Q.inning !== c.inn) continue;
      const mv = {}; [1, 2, 3].forEach(b => { const t = (v.mv || {})[b]; if (Q.bases[b] && t != null && t !== b) mv[b] = t; });
      const at = tr ? (Q.pseq || '').length : 0, k = Object.keys(mv); if (!k.length) continue;
      rv.push(v.code === 'PO' && k.length === 1 && mv[k[0]] === 'X' ? { k: 'P', at, b: +k[0], o: '아웃' } : { k: 'R', c: v.code, at, mv });
    }
    out.push({ id: g.id + '-' + i, inn: c.inn, outs: o0, bs: b0, pit: /^\d*번? ?투수/.test(pit.name || '') ? '' : pit.name || '', hand: '', us: '', them: '', ps: f.ps, ev: rv, part: f.part, code: c.code, fld: String(c.fld || ((g.events[c.ev] || {}).fld) || ''), q: '', bt: BTC[c.code] || '', gap: '', qm: '', rbi: c.rbi || 0, run: !!c.scored, sb: n('SB'), cs: n('CS'), memo: c.memo || '' });
  });
  const t = a => a.reduce((x, y) => x + (y || 0), 0), a = t(S.runs[us]), b = t(S.runs[th]);
  return { pas: out, res: S.over ? a + ':' + b + ' ' + (a > b ? '승' : a < b ? '패' : '무') : '' };
}
async function importSheet() {
  sheet('팀 기록에서 가져오기', '팀 앱의 기록을 읽는 중입니다.', '');
  const T = await teamGames(), names = {};
  T.forEach(g => { try { new Set(BS.replay(clone(g)).slots[g.us || 0].flat().map(p => p.name)).forEach(n => { if (n) names[n] = (names[n] || 0) + 1; }); } catch (e) {} });
  const ns = Object.keys(names).sort((a, b) => names[b] - names[a]);
  if (!ns.length) { sheet('팀 기록에서 가져오기', '', '<p>불러올 팀 경기가 없습니다. 팀 기록은 로그인해야 보입니다. 오른쪽 위 저장 상태를 눌러 로그인해 주세요.</p><div class="foot"><button class="btn pri" data-close>닫기</button></div>'); return; }
  let me = ns.includes(cfg.name) ? cfg.name : '', picked = null;
  const draw = () => {
    const rows = me ? T.map(g => { try { return { g, r: fromTeam(g, me), had: Object.values(games).find(x => x.src === g.id && !x.del) }; } catch (e) { return null; } }).filter(x => x && x.r.pas.length).sort((a, b) => (b.g.meta.date || '').localeCompare(a.g.meta.date || '')) : [];
    if (!picked) picked = new Set(rows.filter(x => !x.had).map(x => x.g.id));
    /* 전에 가져온 경기: 주자 움직임이 비어 있는 타석만 채울 수 있게 함 */
    const fillL = rows.filter(x => x.had).flatMap(x => x.r.pas.filter(p => p.ev.length).map(p => ({ g: x.had, p, my: x.had.pas.find(m => m.id === p.id) })).filter(y => y.my && !y.my.ro && !evs(y.my).some(e => e.k === 'R' || e.o === '아웃')));
    sheet('팀 기록에서 가져오기', '주자·아웃·결과가 그대로 옮겨집니다.', '<div class="sec"><label for="iN">내 이름</label><select id="iN"><option value="">고르세요</option>' + ns.map(n => '<option' + (n === me ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></div>' +
      (me ? '<div class="sec"><b>경기</b>' + (rows.map(x => '<label class="row" style="min-height:44px;font-weight:400;flex-wrap:nowrap"><input type="checkbox" style="width:22px;min-height:22px;flex:none" data-ig="' + esc(x.g.id) + '"' + (x.had ? ' disabled' : picked.has(x.g.id) ? ' checked' : '') + '><span>' + esc(x.g.meta.date) + ' vs ' + esc(x.g.teams[1 - (x.g.us || 0)].name) + ' · ' + x.r.pas.length + '타석' + (x.had ? ' (가져옴)' : x.r.pas.every(p => p.part) ? ' · 투구 기록 없음' : '') + '</span></label>').join('') || '<p>이 이름으로 기록된 타석이 없습니다.</p>') + '</div><p class="small">팀 앱에서 우리 공격의 투구를 기록하지 않았다면 공 하나하나는 비어 있습니다. 가져온 뒤 직접 채울 수 있습니다.</p>' : '') +
      (fillL.length ? '<div class="sec"><b>가져온 경기에 주자 움직임 채우기</b><p class="small">팀 앱에 적힌 타석 중 도루·폭투 등이 ' + fillL.length + '타석에 있습니다. 직접 적은 내용은 그대로 둡니다.</p><button type="button" class="btn" id="iFill">' + fillL.length + '타석 채우기</button></div>' : '') +
      '<div class="foot"><button class="btn" data-close>닫기</button><button class="btn pri" id="iOk"' + (rows.some(x => !x.had) ? '' : ' disabled') + '>가져오기</button></div>');
    if ($('iFill')) $('iFill').onclick = () => { fillL.forEach(y => { y.my.ev = evs(y.my).concat(clone(y.p.ev)); }); [...new Set(fillL.map(y => y.g))].forEach(save); toast(fillL.length + '타석에 주자 움직임을 채웠습니다'); render(); draw(); };
    $('iN').onchange = () => { me = $('iN').value; picked = null; draw(); };
    $('shB').onchange = e => { const c = e.target.closest('[data-ig]'); if (c) c.checked ? picked.add(c.dataset.ig) : picked.delete(c.dataset.ig); };
    $('iOk').onclick = () => {
      let n = 0; cfg.name = me;
      rows.filter(x => !x.had && picked.has(x.g.id)).forEach(x => { const m = x.g.meta; save({ id: 'm' + x.g.id, src: x.g.id, made: Date.now(), date: m.date || today(), team: x.g.teams[x.g.us || 0].name, opp: x.g.teams[1 - (x.g.us || 0)].name, comp: (m.comp || {}).name || '', res: x.r.res, pas: x.r.pas }); n++; });
      persist(); closeSheet(); view = 'log'; render(); toast(n + '경기를 가져왔습니다');
    };
  };
  draw();
}

/* ---------- 복사 · 백업 · 설정 ---------- */
async function copy(t, w) { try { await navigator.clipboard.writeText(t); toast(w + ' 복사했습니다'); } catch (e) { sheet('복사', '길게 눌러 전체를 복사하세요.', '<textarea rows="10" id="cp">' + esc(t) + '</textarea><div class="foot"><button class="btn pri" data-close>닫기</button></div>'); $('cp').select(); } }
function tsv() {
  const c = v => String(v == null ? '' : v).replace(/[\t\n]/g, ' ');
  return [['날짜', '팀', '상대', '대회', '구장', '타석', '이닝', '아웃', '주자', '우리', '상대점수', '투수', '좌우', '투구', '견제', '발뗌', '주자움직임', '볼', '스트라이크', '결과', '표기', '타구질', '타구종류', '빠진곳', '타구각도', '타구거리(m)', '타구메모', '타점', '득점', '도루', '도루실패', '메모']].concat(all().slice().reverse().flatMap(g => g.pas.map((p, i) => { const k = cnt(p.ps.slice(0, ended(p.ps) ? -1 : undefined)); return [g.date, g.team, g.opp, g.comp, GRD[grOf(g)].n, i + 1, p.ro ? '' : p.inn, p.ro ? '' : p.outs, p.ro ? '' : baseTx(p.bs), p.us, p.them, p.pit, p.hand === 'L' ? '좌' : p.hand === 'R' ? '우' : '', seqList(p).map(x => x.e ? esOf(x.e) : PS[x.p.r]).join(' '), evs(p).filter(e => e.k === 'P').length, evs(p).filter(e => e.k === 'D').length, evs(p).filter(e => e.k === 'R').map(e => evTx(e) + (p.ps.length ? '(' + (e.at ? e.at + '구 뒤' : '첫 공 전') + ')' : '')).join('; '), p.ps.length ? k.b : '', p.ps.length ? k.s : '', BY[p.code].ko, paText(p), p.q, p.bt, gapTx(p), p.loc ? Math.round(polar(p.loc).th) : '', p.loc ? mtr(p.loc) : '', p.qm, rb(p), p.run ? 1 : 0, p.sb, p.cs, p.memo]; }))).map(r => r.map(c).join('\t')).join('\n');
}
function bakSheet() {
  sheet('복사 · 백업', '', '<div class="sec"><button class="btn" id="bT" style="width:100%">구글 시트용으로 복사 (타석마다 한 줄)</button></div><div class="sec"><button class="btn" id="bD" style="width:100%">백업 파일 저장</button></div><div class="sec"><label for="bF">백업 파일 불러오기</label><input type="file" id="bF" accept=".json,application/json"></div><div class="foot"><button class="btn pri" data-close>닫기</button></div>');
  $('bT').onclick = () => { closeSheet(); copy(tsv(), '타석 기록을'); };
  $('bD').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'bsk-my', games })], { type: 'application/json' })); a.download = '내 타석 기록 ' + today() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  $('bF').onchange = async e => {
    try { const j = JSON.parse(await e.target.files[0].text()); if (j.app !== 'bsk-my' || !j.games) throw 0; let n = 0;
      Object.values(j.games).forEach(g => { if (!g || !/^[\w-]+$/.test(g.id || '') || !Array.isArray(g.pas) || !g.pas.every(p => BY[p.code] && Array.isArray(p.ps) && p.ps.every(x => PN[x.r]) && /^[1-9]?(-[1-9])*$/.test(p.fld || '') && (p.ro || +p.inn > 0) && [0, 1, 2].includes(p.outs) && (!p.gap || GAPS[p.gap]) && (!p.loc || (Array.isArray(p.loc) && p.loc.length === 2 && p.loc.every(Number.isFinite))) && (!p.ev || (Array.isArray(p.ev) && p.ev.every(e => (EN[e.k] || (e.k === 'R' && BS.RBY[e.c] && e.mv && Object.keys(e.mv).every(b => [1, 2, 3].includes(+b) && ['X', 2, 3, 4].includes(e.mv[b])))) && e.at >= 0 && [1, 2, 3, '', undefined].includes(e.b)))))) return; if (!games[g.id] || (games[g.id].updated || 0) < (g.updated || 0)) { games[g.id] = g; dirty.add(g.id); n++; } });
      persist(); push(); closeSheet(); render(); toast(n + '경기를 불러왔습니다'); } catch (x) { toast('이 페이지의 백업 파일이 아닙니다'); }
  };
}
function account() {
  const set = '<div class="sec"><b>타석 (공 위치의 몸쪽·바깥쪽 표시에 씁니다)</b>' + sg('bats', [['R', '우타'], ['L', '좌타'], ['', '표시 안 함']], cfg.bats || '') + '</div>';
  const bind = () => { $('shB').onclick = e => { const b = e.target.closest('[data-bats]'); if (b) { cfg.bats = b.dataset.bats; persist(); $('shB').querySelectorAll('[data-bats]').forEach(x => x.setAttribute('aria-pressed', x === b)); if (view === 'stat') render(); } }; };
  if (!fs) { sheet('저장', '이 기기에만 저장합니다.', set + '<div class="foot"><button class="btn pri" data-close>닫기</button></div>'); bind(); return; }
  if (user) {
    sheet('저장 · 계정', user.email || '', (denied ? '<div class="warn">서버에 개인 기록 공간이 아직 열려 있지 않습니다. 저장소의 firestore.rules 내용을 Firebase 콘솔의 Firestore Database → 규칙에 붙여 넣고 게시해 주세요. 그전까지는 이 기기에만 저장됩니다.</div>' : '<p>기록은 이 계정으로 로그인한 기기에서만 보입니다.</p>') + set + '<div class="foot"><button class="btn" id="aO">로그아웃</button>' + (denied ? '<button class="btn pri" id="aR">다시 연결</button>' : '<button class="btn pri" data-close>닫기</button>') + '</div>'); bind();
    $('aO').onclick = () => { closeSheet(); firebase.auth().signOut(); toast('로그아웃했습니다'); }; if ($('aR')) $('aR').onclick = () => location.reload(); return;
  }
  sheet('로그인', '팀 앱과 같은 계정을 쓰면 됩니다. 개인 기록은 다른 팀원에게 보이지 않습니다.', '<div class="sec"><button class="btn pri" id="aG" style="width:100%">Google 계정으로 로그인</button></div><div class="sec"><b>또는 이메일</b><input id="aE" type="email" autocomplete="username" placeholder="이메일" aria-label="이메일" style="margin-bottom:8px"><input id="aP" type="password" autocomplete="current-password" placeholder="비밀번호(6자 이상)" aria-label="비밀번호"></div>' + set + '<div class="foot"><button class="btn" id="aU">처음이면 가입</button><button class="btn pri" id="aI">이메일로 로그인</button></div>'); bind();
  const A = firebase.auth(), err = e => toast({ 'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다', 'auth/wrong-password': '비밀번호가 맞지 않습니다', 'auth/user-not-found': '가입되지 않은 이메일입니다', 'auth/email-already-in-use': '이미 가입된 이메일입니다', 'auth/weak-password': '비밀번호는 6자 이상이어야 합니다' }[e && e.code] || '로그인하지 못했습니다');
  $('aG').onclick = async () => { const p = new firebase.auth.GoogleAuthProvider(); try { await A.signInWithPopup(p); closeSheet(); } catch (e) { if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) A.signInWithRedirect(p); else if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) err(e); } };
  $('aI').onclick = () => A.signInWithEmailAndPassword($('aE').value.trim(), $('aP').value).then(closeSheet, err);
  $('aU').onclick = () => A.createUserWithEmailAndPassword($('aE').value.trim(), $('aP').value).then(closeSheet, err);
}

/* ---------- 누르기 ---------- */
function leaveEdit() { ed = null; const g = G(), d = rd(K('draft'), null); D = g ? (d && d.gid === gid && d.D ? d.D : fresh(g)) : null; }
$('nav').onclick = e => { const b = e.target.closest('button'); if (b) { if (ed) leaveEdit(); view = b.dataset.v; render(); scrollTo(0, 0); } };
$('sync').onclick = () => { account(); if (window.APP_VERSION) $('shB').insertAdjacentHTML('beforeend', '<p class="small">앱 버전 ' + window.APP_VERSION + '</p>'); };
$('v').addEventListener('change', e => { const s = e.target.closest('[data-f]'); if (s) { fl[s.dataset.f] = s.value; render(); } });
$('v').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('td[data-pa],g[data-pa]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
$('v').addEventListener('click', e => {
  const b = e.target.closest('button,td[data-pa],g[data-pa]'); if (!b) return; const d = b.dataset, g = G();
  if (d.pa) { const [a, p] = d.pa.split('|'), x = games[a]; paSheet(x, x.pas.find(y => y.id === p)); return; }
  if (d.open) { open(d.open); return; } if (d.ge) { gameSheet(games[d.ge]); return; }
  if (d.qc) { const p = roPA(d.qc); g.pas.push(p); save(g); render(); toast(g.pas.length + '타석: ' + paText(p)); return; }
  if (d.qe) { quickEdit(g, g.pas.find(p => p.id === d.qe)); return; }
  if (d.qi) { const k = d.qi.lastIndexOf(':'), p = g.pas.find(y => y.id === d.qi.slice(0, k)); if (BY[p.code].cat === 'so') { toast('삼진·낫아웃에는 타점이 없습니다'); return; } p.rbi = Math.max(0, Math.min(4, (p.rbi || 0) + +d.qi.slice(k + 1))); save(g); render(); return; }
  if (d.qr) { const p = g.pas.find(y => y.id === d.qr); p.run = !p.run; save(g); render(); return; }
  if (d.gr) { grp = +d.gr; render(); return; }
  if (d.sf != null || d.cgr) { const y = scrollY; if (d.cgr) cgr = d.cgr; else sf = d.sf; render(); scrollTo(0, y); return; }
  if (d.zf) { const y = scrollY; zf = d.zf; render(); scrollTo(0, y); return; }
  if (d.a === 'new') gameSheet(); else if (d.a === 'imp') importSheet(); else if (d.a === 'bak') bakSheet(); else if (d.a === 'ctx') ctxSheet();
  else if (d.a === 'leave') { if (ed) leaveEdit(); keepD(); gid = null; render(); }
  else if (d.a === 'edX') { leaveEdit(); render(); }
  else if (d.a === 'edOk') openResult(g.pas.find(p => p.id === ed).code);
  else if (d.a === 'edDel') { const i = g.pas.findIndex(p => p.id === ed); sheet('이 타석을 삭제할까요?', (i + 1) + '번째 타석 ' + paText(g.pas[i]), '<div class="foot"><button class="btn" data-close>취소</button><button class="btn red" id="pX">삭제</button></div>'); $('pX').onclick = () => { g.pas.splice(i, 1); save(g); leaveEdit(); closeSheet(); render(); toast('삭제했습니다'); }; }
  else if (d.a === 'undo') { const l = seqList(D).pop(); if (l.e) D.ev.splice(l.j, 1); else D.ps.pop(); keepD(); render(); }
  else if (d.b) { D.bs ^= 1 << (d.b - 1); keepD(); render(); }
  else if (d.o) { D.outs = +d.o; keepD(); render(); }
  else if (d.st) { D.inn = Math.max(1, Math.min(20, D.inn + +d.st.split(':')[1])); keepD(); render(); }
  else if (d.pi) pitchSheet(+d.pi);
  else if (d.ei) evSheet(+d.ei);
  else if (d.e || d.rn) {
    /* 이미 끝난 타석을 고칠 때는 마지막 공 앞에 넣고, 시점을 고르도록 창을 염 */
    const end = ended(D.ps), at = D.ps.length - (end ? 1 : 0), s = nowS(D), r = [1, 2, 3].filter(x => has(s.bs, x)), v = d.rn ? { k: 'R', c: d.rn, at, mv: runDef(s, d.rn) } : { k: d.e, at };
    if (d.e === 'P') { v.b = r.length === 1 ? r[0] : ''; v.o = ''; } D.ev = evs(D).concat(v); if (d.rn) tab = 'hit'; keepD(); render();
    if (end || (d.e === 'P' && r.length > 1) || (d.rn && (r.length !== 1 || !['SB', 'CS'].includes(d.rn) || nowS(D).outs > 2))) evSheet(D.ev.length - 1); else if (d.rn) toast('적었습니다: ' + evTx(v));
  }
  else if (d.t) { tab = d.t; render(); }
  else if (d.p) { D.ps.push({ r: d.p }); keepD(); const c = cnt(D.ps), so = c.s >= 3, bb = c.b >= 4; if (so) tab = 'so'; if (bb) tab = 'hit'; render(); if (bb) openResult('BB'); else if (so) openResult(d.p === 'S' ? 'KL' : 'K'); }
  else if (d.c) openResult(d.c);
});
let wc = COLS(); addEventListener('resize', () => { if (COLS() !== wc) { wc = COLS(); if (!$('sh').classList.contains('on')) render(); } });
addEventListener('online', push);
loadLocal(); render();
/* 자동 업데이트로 새로고침된 경우 보던 경기로 돌아감 */
try { const k = JSON.parse(sessionStorage.getItem('bsk-my-back')); sessionStorage.removeItem('bsk-my-back'); if (k) { if (games[k.gid]) open(k.gid); view = k.view; render(); } } catch (e) {}
initCloud();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  /* 새 버전이 올라오면 자동으로 적용. 입력 창이 열려 있으면 닫힌 뒤에 새로고침(적던 공은 임시 저장돼 있음) */
  const sw = navigator.serviceWorker; let had = !!sw.controller, done = false;
  const apply = () => { if (done) return; if (ed || $('sh').classList.contains('on')) { setTimeout(apply, 2000); return; } done = true; try { sessionStorage.setItem('bsk-my-back', JSON.stringify({ gid, view })); } catch (e) {} location.reload(); };
  sw.addEventListener('controllerchange', () => { if (had) apply(); had = true; });
  sw.register('sw.js').then(r => { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => {}); }); }).catch(() => {});
}
})();
