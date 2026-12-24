/* 야구 기록 엔진: 이벤트 로그 → 경기 상태 재생, 자동 검사, 통계
   기호·명칭을 팀 매뉴얼에 맞추려면 CODES / RUNS 표만 고치면 됩니다. */
(function (root) {
'use strict';

const POS = ['', '투수', '포수', '1루수', '2루수', '3루수', '유격수', '좌익수', '중견수', '우익수'];

/* cat: hit 안타 / reach 출루 / so 삼진류 / out 아웃
   b: 타자 기본 도착(0=아웃) · ab 타수 포함 · fld: dir(방향 선택) one(수비 1명) seq(수비 순서) */
const CODES = [
  { c: '1B', sym: 'H', ko: '안타(1루타)', cat: 'hit', b: 1, ab: 1, h: 1, fld: 'dir', desc: '안타로 1루까지. 타구 방향은 선택', ex: 'H, H(8)' },
  { c: '2B', sym: '2H', ko: '2루타', cat: 'hit', b: 2, ab: 1, h: 1, fld: 'dir', desc: '안타로 2루까지', ex: '2H, 2H(7)' },
  { c: '3B', sym: '3H', ko: '3루타', cat: 'hit', b: 3, ab: 1, h: 1, fld: 'dir', desc: '안타로 3루까지', ex: '3H' },
  { c: 'HR', ko: '홈런', cat: 'hit', b: 4, ab: 1, h: 1, fld: 'dir', desc: '타자·주자 전원 득점. 앞 숫자는 득점 수(자동)', ex: '1HR, 2HR' },
  { c: 'BB', ko: '볼넷', cat: 'reach', b: 1, ab: 0, force: 1, desc: '볼 4개. 밀려나는 주자만 한 베이스 진루. 타수 제외', ex: 'BB' },
  { c: 'IBB', ko: '고의4구', cat: 'reach', b: 1, ab: 0, force: 1, desc: '자동 고의4구 포함. 타수 제외', ex: 'IBB' },
  { c: 'HBP', ko: '몸에 맞는 공', cat: 'reach', b: 1, ab: 0, force: 1, desc: '사구. 타수 제외', ex: 'HBP' },
  { c: 'E', ko: '실책 출루', cat: 'reach', b: 1, ab: 1, e: 1, fld: 'one', desc: '수비 실책으로 출루. 실책한 수비 번호를 붙임. 타수 포함, 안타 아님', ex: 'E(6) = 유격수 실책' },
  { c: 'FC', sym: 'F.C', ko: '야수선택', cat: 'reach', b: 1, ab: 1, fld: 'seq', desc: '수비가 다른 주자를 노리는 사이 타자 출루. 타수 포함, 안타 아님', ex: 'F.C(6→4) = 1루 주자 2루 포스아웃' },
  { c: 'CI', ko: '타격방해 출루', cat: 'reach', b: 1, ab: 0, e: 1, force: 1, desc: '포수 미트 등에 배트가 닿음. 타수 제외, 포수 실책 1', ex: 'CI' },
  { c: 'KWP', sym: 'K-WP', ko: '낫아웃 생존(폭투)', cat: 'so', b: 1, ab: 1, so: 1, nao: 1, desc: '3스트라이크 공이 폭투 → 타자 1루 생존. 삼진은 기록됨', ex: 'K-WP' },
  { c: 'KPB', sym: 'K-PB', ko: '낫아웃 생존(포일)', cat: 'so', b: 1, ab: 1, so: 1, nao: 1, desc: '3스트라이크 공을 포수가 놓침(포일) → 1루 생존', ex: 'K-PB' },
  { c: 'KE', sym: 'K-E', ko: '낫아웃 생존(실책)', cat: 'so', b: 1, ab: 1, so: 1, nao: 1, e: 1, fld: 'one', desc: '낫아웃 후 송구·포구 실책으로 생존. 실책 수비 번호를 붙임', ex: 'K-E(2)' },
  { c: 'K', ko: '헛스윙 삼진', cat: 'so', b: 0, ab: 1, so: 1, desc: '헛스윙 또는 파울팁 3스트라이크', ex: 'K' },
  { c: 'KL', sym: 'ꓘ', ko: '루킹 삼진', cat: 'so', b: 0, ab: 1, so: 1, desc: '서서 3스트라이크(거꾸로 K)', ex: 'ꓘ' },
  { c: 'KO', sym: 'K(2→3)', ko: '낫아웃 아웃', cat: 'so', b: 0, ab: 1, so: 1, nao: 1, fld: 'seq', dflt: '2-3', desc: '낫아웃 상황에서 포수가 1루 송구 등으로 아웃', ex: 'K(2→3)' },
  { c: 'GO', sym: 'G.O', ko: '땅볼 아웃', cat: 'out', b: 0, ab: 1, fld: 'seq', desc: '공을 처리한 순서대로 수비 번호', ex: 'G.O(6→3), G.O(3)' },
  { c: 'FO', sym: 'F.O', ko: '뜬공 아웃', cat: 'out', b: 0, ab: 1, fld: 'one', desc: '플라이 아웃. 잡은 수비 번호', ex: 'F.O(8)' },
  { c: 'LO', sym: 'L.O', ko: '직선타 아웃', cat: 'out', b: 0, ab: 1, fld: 'one', desc: '라인드라이브 아웃', ex: 'L.O(6)' },
  { c: 'FF', sym: 'F.F', ko: '파울 뜬공 아웃', cat: 'out', b: 0, ab: 1, fld: 'one', desc: '파울 지역 플라이 아웃', ex: 'F.F(2)' },
  { c: 'IFF', sym: 'IF', ko: '인필드 플라이', cat: 'out', b: 0, ab: 1, fld: 'one', desc: '무사·1사, 1·2루 또는 만루에서 선언되는 내야 뜬공', ex: 'IF(6)' },
  { c: 'SH', ko: '희생번트', cat: 'out', b: 0, ab: 0, sac: 1, fld: 'seq', desc: '번트로 주자를 보내고 타자 아웃. 타수 제외', ex: 'SH(1→3)' },
  { c: 'SF', ko: '희생플라이', cat: 'out', b: 0, ab: 0, sac: 1, fld: 'one', desc: '뜬공 아웃 후 3루 주자 득점. 타수 제외', ex: 'SF(8)' },
  { c: 'DP', ko: '병살', cat: 'out', b: 0, ab: 1, fld: 'seq', desc: '한 플레이에 아웃 2개', ex: 'DP(6→4→3)' },
  { c: 'TP', ko: '삼중살', cat: 'out', b: 0, ab: 1, fld: 'seq', desc: '한 플레이에 아웃 3개', ex: 'TP(5→4→3)' },
];
const BY = {};
CODES.forEach(d => { d.sym = d.sym || d.c; BY[d.c] = d; });

/* 타석 중(타자 결과와 무관) 주자 플레이 */
const RUNS = [
  { c: 'SB', ko: '도루', def: 'lead', desc: '주자가 투구 사이에 다음 베이스 진루' },
  { c: 'CS', ko: '도루 실패', def: 'leadOut', fld: 'seq', desc: '도루 시도 중 아웃' },
  { c: 'WP', ko: '폭투', def: 'all', desc: '투수의 폭투로 주자 진루' },
  { c: 'PB', ko: '포일', def: 'all', desc: '포수가 잡을 수 있는 공을 놓쳐 주자 진루' },
  { c: 'BK', ko: '보크', def: 'all', must: 1, desc: '투수 반칙. 모든 주자 한 베이스 진루' },
  { c: 'PO', sym: 'P.O', ko: '견제사', def: 'leadOut', fld: 'seq', desc: '견제구로 주자 아웃' },
  { c: 'BR', sym: '주루사', ko: '더 뛰다 아웃', lg: '주루사', def: 'leadOut', fld: 'seq', desc: '도루·안타·실책 등으로 진루한 주자가 더 가려다(또는 귀루하다) 아웃. 도루 실패가 아님' },
  { c: 'RE', sym: 'E', ko: '실책 진루', def: 'lead', e: 1, fld: 'one', desc: '수비 실책으로 주자 진루' },
  { c: 'OA', sym: 'OA', ko: '기타 진루·아웃', def: 'lead', desc: '무관심 진루 등 다른 버튼에 없는 진루·아웃' },
];
const RBY = {};
RUNS.forEach(d => { d.sym = d.sym || d.c; RBY[d.c] = d; });

const FLY_FIRST = ['FO', 'LO', 'FF', 'IFF', 'SF'];
const BASE = ['타자', '1루', '2루', '3루', '홈'];

const arrow = f => String(f || '').replace(/-/g, '→');
function notation(code, f) {
  const d = BY[code]; f = (f || '').trim();
  if (code === 'KO') return 'K(' + arrow(f || '2-3') + ')';
  if (code === 'KE') return 'K-E' + (f ? '(' + f + ')' : '');
  return f ? d.sym + '(' + arrow(f) + ')' : d.sym;
}
function runNotation(code, f) { const d = RBY[code]; f = (f || '').trim(); return f ? d.sym + '(' + arrow(f) + ')' : d.sym; }
function tracked(game, t) { const m = game.meta || {}, us = game.us || 0; return t === us ? !!m.trackOff : (m.trackDef != null ? !!m.trackDef : !!m.track); }

function halfLabel(inn, half) { return inn + '회' + (half ? '말' : '초'); }

function forcedBases(bases) { // 타자가 타자주자가 될 때 밀려나는 베이스
  const f = {};
  if (bases[1]) { f[1] = 1; if (bases[2]) { f[2] = 1; if (bases[3]) f[3] = 1; } }
  return f;
}


/* 포스·태그 판별 (공식기록법 ⑨~⑪)
   - 땅볼·번트·야수선택·병살: 뒤 베이스가 모두 찬 주자(타자주자 포함)는 포스, 나머지는 태그
   - 역포스 병살(1루수가 먼저 1루를 밟고 2루 송구 등)이면 앞 주자의 포스가 풀려 태그
   - 뜬공 뒤 주자 아웃은 귀루 실패(원래 베이스에서 아웃), 도루 실패·견제사·안타 뒤 주루사는 태그
   - 혼자 처리한 포스·귀루 아웃은 베이스 기호(1루 A, 2루 B, 3루 C, 홈 H), 태그 아웃은 T
   ev.ot / ev.ob 로 사람이 바꾼 값이 있으면 그것을 따름 */
const LET = { 1: 'A', 2: 'B', 3: 'C', 4: 'H' };
const CHAIN = ['GO', 'FC', 'DP', 'TP', 'SH', 'KO'];
function outInfo(S, ev) {
  const res = {}, mv = ev.mv || {}, ov = ev.ot || {}, obv = ev.ob || {};
  const p = String(ev.fld || '').replace(/→/g, '-').split('-').filter(Boolean);
  const rOut = [3, 2, 1].filter(b => S.bases[b] && mv[b] === 'X');
  if (ev.t === 'run') {
    rOut.forEach(b => {
      const ob = obv[b] != null ? +obv[b] : (ev.code === 'PO' ? b : Math.min(4, b + 1)), ot = ov[b] === 'A' ? 'A' : 'T';
      res[b] = { ot, ob, tx: p.length ? p.join('-') + (ot === 'T' ? 'T' : p.length === 1 ? LET[ob] : '') : '' };
    });
    return res;
  }
  const d = BY[ev.code]; if (!d) return res;
  const forced = forcedBases(S.bases), fly = FLY_FIRST.includes(ev.code);
  const batOut = ev.bTo === 'X', nOut = rOut.length + (batOut ? 1 : 0);
  const multi = ev.code === 'DP' || ev.code === 'TP', ground = ['GO', 'FC', 'DP', 'TP', 'SH'].includes(ev.code);
  const reverse = multi && batOut && p[0] === '3' && p.length === nOut;
  const flyDP = multi && batOut && (/^[789]$/.test(p[0] || '') || rOut.some(b => ov[b] === 'A'));
  rOut.forEach(b => {
    let ot = fly || flyDP ? 'A' : ground && forced[b] && !reverse ? 'F' : 'T';
    if (ov[b] && (ov[b] !== 'F' || forced[b])) ot = ov[b];
    let ob = ot === 'A' ? b : Math.min(4, b + 1);
    if (ot !== 'F' && obv[b] != null) ob = +obv[b];
    res[b] = { ot, ob };
  });
  if (batOut) {
    let ot;
    if (fly || flyDP) ot = 'C';
    else if (d.cat === 'so' && ev.code !== 'KO') ot = 'K';
    else if (ev.code === 'KO') ot = p.length === 1 ? 'T' : 'F';
    else if (d.cat === 'hit') ot = 'T';
    else ot = 'F';
    if ((ov[0] === 'F' || ov[0] === 'T') && ot !== 'C' && ot !== 'K') ot = ov[0];
    res[0] = { ot, ob: d.cat === 'hit' ? (obv[0] != null ? +obv[0] : Math.min(4, d.b + 1)) : 1 };
  }
  if (CHAIN.includes(ev.code) && p.length) {
    const order = (reverse || flyDP) ? [0].concat(rOut) : rOut.concat(batOut ? [0] : []);
    const seg = order.map((k, i) => p.length === order.length + 1 ? p.slice(i, i + 2) : p.length === order.length ? (i ? p.slice(i - 1, i + 1) : [p[0]]) : (k === 0 && p.length > 1 ? p.slice(-2) : p));
    order.forEach((k, i) => {
      const r = res[k], s = seg[i]; if (!r || !s) return;
      r.tx = r.ot === 'C' ? 'F' + s[0] : s.join('-') + (r.ot === 'T' ? 'T' : s.length === 1 ? LET[r.ob] : '');
    });
  }
  res.reverse = reverse; res.flyDP = flyDP;
  res.forceDP = multi && batOut && !flyDP && [0].concat(rOut).every(k => res[k] && (res[k].ot === 'F' || (reverse && k !== 0)));
  return res;
}
const OT_KO = { F: '포스아웃', T: '태그아웃', A: '귀루 아웃' };

function newState(game) {
  const L = game.teams.map(tm => tm.lineup.map((p, i) => [Object.assign({}, p, { src: 'L' + i })]));
  const S = {
    inning: 1, half: 0, outs: 0, bases: [null, null, null, null], next: [0, 0],
    runs: [[0], []], hits: [0, 0], errs: [0, 0], lob: [0, 0],
    cells: [], grid: {}, col: [1, 0], maxCol: [0, 0], colInn: [{}, {}], lastCell: [null, null],
    slots: L, pit: game.teams.map((tm, i) => [newP(i !== (game.us || 0) && (!tm.pitcher || !tm.pitcher.name || tm.pitcher.name === '상대 투수') ? Object.assign({}, tm.pitcher, { name: '1번 투수' }) : tm.pitcher)]), pc: [0, 0], pcOff: [],
    bat: {}, batKeys: [], count: { b: 0, s: 0 }, log: [], over: false, halfPA: 0, suggest: null, evCount: 0,
    pseq: '', seg: [[], []], bb4: [0, 0], paN: {}, xo: 0, xoAt: {}, sl: [], lastP: [0, 0], fp: [null, null], hz: 0, hEnd: {},
  };
  newSeg(S);
  return S;
}
function newP(p) { p = p || {}; return { name: p.name || '투수', no: p.no || '', outs: 0, BF: 0, H: 0, HR: 0, BB: 0, HBP: 0, SO: 0, R: 0, ER: 0, NP: 0, PS: 0, PB: 0 }; }
function newSeg(S) { const t = S.half, f = 1 - t; S.seg[t].push({ inn: S.inning, team: f, p: S.pc[f], cells: [], S: 0, B: 0, T: 0, BB: 0, K: 0, H: 0, R: 0 }); }
function curSeg(S) { const a = S.seg[S.half]; return a[a.length - 1]; }
function pitch(S, kind) { const P = curP(S, 1 - S.half), g = curSeg(S); P.NP++; g.T++; if (kind === 'B') { P.PB++; g.B++; } else { P.PS++; g.S++; } }
function cur(S, t, s) { const a = S.slots[t][s]; return a[a.length - 1]; }
function pLabel(p) { return (p.name || '?') + (p.no !== '' && p.no != null ? ' #' + p.no : ''); }
function getBat(S, t, s) {
  const p = cur(S, t, s), k = t + '|' + s + '|' + p.name + '|' + p.no;
  if (!S.bat[k]) { S.bat[k] = { t, s, name: p.name, no: p.no, pos: p.pos || '', PA: 0, AB: 0, R: 0, H: 0, D: 0, T: 0, HR: 0, RBI: 0, BB: 0, HBP: 0, SO: 0, SB: 0, CS: 0, BRO: 0, SAC: 0, SF: 0 }; S.batKeys.push(k); }
  return S.bat[k];
}
function curP(S, f) { return S.pit[f][S.pc[f]]; }
function addRun(S, t) { const i = S.inning - 1; S.runs[t][i] = (S.runs[t][i] || 0) + 1; curSeg(S).R++; }
function total(a) { return a.reduce((x, y) => x + (y || 0), 0); }

function endHalf(S) {
  const t = S.half;
  S.lob[t] += [1, 2, 3].filter(b => S.bases[b]).length;
  [1, 2, 3].forEach(b => { const r = S.bases[b]; if (r && S.cells[r.cell]) S.cells[r.cell].lob = b; });
  if (S.lastCell[t] != null) S.cells[S.lastCell[t]].end = true;
  S.hEnd[S.hz] = total(S.runs[t]); S.hz++;
  S.log.push({ kind: 'half', text: halfLabel(S.inning, S.half) + ' 종료 · 잔루 ' + [1, 2, 3].filter(b => S.bases[b]).length });
  S.bases = [null, null, null, null]; S.outs = 0; S.count = { b: 0, s: 0 }; S.halfPA = 0; S.pseq = ''; S.pmk = []; S.xo = 0; S.xoAt = {};
  if (S.half === 0) S.half = 1; else { S.half = 0; S.inning++; }
  newSeg(S);
  const n = S.half;
  S.col[n] = S.maxCol[n] + 1;
  S.colInn[n][S.col[n]] = S.inning;
  if (S.runs[n][S.inning - 1] == null) S.runs[n][S.inning - 1] = 0;
}

/* 실점·자책 (규칙 기반)
   - 실점은 그 주자를 내보낸 투수(책임 투수)에게. 교체 뒤 들어온 주자가 득점해도 이전 투수 실점
   - 구원 투수 타자의 야수선택으로 이전 투수의 주자가 아웃되면, 출루한 타자가 그 책임을 이어받음
   - 실책·타격방해·낫아웃 포일로 출루한 주자, 실책·포일로 진루해 득점한 주자는 비자책
   - 실책이 없었다면 3아웃이었을 시점 이후의 득점은 비자책(구원 투수는 등판 전 실책을 제외하고 셈) */
const UNEARNED_REACH = ['E', 'KE', 'KPB', 'CI'];
const XOUT = ['E', 'KE', 'KPB'];
function chargeRun(S, f, r, effTeam) {
  const idx = r.resp != null ? r.resp : S.pc[f], P = S.pit[f][idx];
  P.R++;
  S.sl.push({ t: 1 - f, resp: idx, rec: S.lastP[1 - f] }); // 승패 판정용: 득점한 팀, 책임 투수, 득점 팀의 직전 투수
  const eff = idx === S.pc[f] ? effTeam - (S.xoAt[idx] || 0) : effTeam;
  if (r.earned !== false && !r.aided && eff < 3) { P.ER++; return true; }
  return false;
}

function moveText(from, to) {
  const who = from === 0 ? '타자' : BASE[from] + ' 주자';
  if (to === 'X') return who + ' 아웃';
  if (to === 4) return who + ' 홈인';
  if (to === from) return null;
  return who + ' → ' + BASE[to];
}

function applyPA(S, ev, game, idx) {
  const t = S.half, f = 1 - t, d = BY[ev.code];
  const n = S.slots[t].length;
  const s = ev.slot != null ? ev.slot : S.next[t];
  S.lastP[f] = S.pc[f]; if (S.fp[f] == null) S.fp[f] = S.pc[f];
  let col = S.col[t];
  if (S.grid[t + ':' + s + ':' + col] != null) { col = ++S.col[t]; S.colInn[t][col] = S.inning; }
  S.colInn[t][col] = S.colInn[t][col] || S.inning;
  S.maxCol[t] = Math.max(S.maxCol[t], col);
  const p = cur(S, t, s);
  const pk = t + ':' + s; S.paN[pk] = (S.paN[pk] || 0) + 1;
  const tr = tracked(game, t), last = ev.code === 'IBB' ? '' : (['BB', 'HBP'].includes(ev.code) ? 'B' : 'S');
  const cell = { id: S.cells.length, t, s, col, pa: S.paN[pk], inn: S.inning, code: ev.code, text: notation(ev.code, ev.fld), adv: [], scored: false, outNo: 0, reach: 0, memo: ev.memo || '', ev: idx, who: pLabel(p), pi: S.slots[t][s].length - 1, rbi: ev.rbi || 0, seq: S.pseq, last: tr ? last : '', seg: S.seg[t].length - 1, o0: S.outs, bs: (S.bases[1] ? 1 : 0) | (S.bases[2] ? 2 : 0) | (S.bases[3] ? 4 : 0), r0: total(S.runs[t]), hz: S.hz, pp: S.pc[f], tr, pmk: S.pmk || [], fld: ev.fld || '', be: !!(ev.me || {})[0] };
  const SG = curSeg(S); SG.cells.push(cell.id);
  if (tr && last) pitch(S, last);
  if (d.h) SG.H++; if (d.so) SG.K++; if (['BB', 'IBB', 'HBP'].includes(ev.code)) { SG.BB++; S.bb4[t]++; }
  S.cells.push(cell); S.grid[t + ':' + s + ':' + col] = cell.id; S.lastCell[t] = cell.id;
  const B = getBat(S, t, s), P = curP(S, f);
  B.PA++; P.BF++;
  if (d.ab) B.AB++;
  if (d.h) { B.H++; P.H++; S.hits[t]++; if (ev.code === '2B') B.D++; if (ev.code === '3B') B.T++; if (ev.code === 'HR') { B.HR++; P.HR++; } }
  if (ev.code === 'BB' || ev.code === 'IBB') { B.BB++; P.BB++; }
  if (ev.code === 'HBP') { B.HBP++; P.HBP++; }
  if (d.so) { B.SO++; P.SO++; }
  if (d.sac) B.SAC++;
  if (ev.code === 'SF') B.SF++;
  if (d.e) S.errs[f]++;
  const label = String(s + 1), mv = ev.mv || {}, me = ev.me || {};
  const oi = outInfo(S, ev);
  if (oi[0]) { cell.bot = oi[0].ot; cell.bob = oi[0].ob; cell.btx = oi[0].tx || ''; }
  if (oi.forceDP) cell.gdp = true;
  const old = S.bases.slice(); S.bases = [null, null, null, null];
  const noRun = !!ev.noRun, parts = [], eff0 = S.outs + S.xo, inhOut = [], sc = [];
  /* 자책 재구성(9.16): '실책이 없었다면 아웃'인 주자·타자는 아웃으로 셈. 재구성 아웃이 3개에 닿는 플레이의 득점은 비자책 */
  const mo = ev.mo || {};
  const moN = [0, 1, 2, 3].filter(b => mo[b] && (b === 0 ? ev.bTo !== 'X' : old[b] && (mv[b] != null ? mv[b] : b) !== 'X')).length + (XOUT.includes(ev.code) ? 1 : 0);
  const outsOnPlay = [1, 2, 3].filter(b => old[b] && mv[b] === 'X').length + (ev.bTo === 'X' ? 1 : 0);
  const effRun = eff0 + outsOnPlay + moN >= 3 && moN ? 3 : eff0;
  const doRunner = b => {
    const r = old[b]; if (!r) return;
    const to = mv[b] != null ? mv[b] : b, rc = S.cells[r.cell];
    const tag = label + (me[b] ? 'E' : '');
    if (me[b] || mo[b]) { S.errs[f]++; r.aided = true; }
    if ((ev.code === 'KPB' || ev.code === 'KE') && to !== b && to !== 'X') r.aided = true; // 포일·실책 낫아웃으로 진루·득점한 주자는 비자책(폭투는 자책)
    if (to === 'X') { if (d.cat === 'hit') getBat(S, r.t, r.s).BRO++; S.outs++; rc.outNo = S.outs; rc.adv.push({ to: 'X', by: tag, fr: b, bo: s + 1, pa: 1, ci: cell.id, on: S.outs, e: !!me[b], ot: (oi[b] || {}).ot, ob: (oi[b] || {}).ob, tx: (oi[b] || {}).tx || '' }); P.outs++; if (r.resp != null && r.resp !== S.pc[f]) inhOut.push(r); }
    else if (to === 4) {
      const a = { to: 4, by: tag, fr: b, bo: s + 1, pa: 1, ci: cell.id, e: !!me[b] }; rc.adv.push(a);
      if (noRun) a.void = true; else { rc.scored = true; addRun(S, t); getBat(S, r.t, r.s).R++; a.er = rc.er = chargeRun(S, f, r, effRun); sc.push(a); }
    } else { if (to !== b) rc.adv.push({ to, by: tag, fr: b, bo: s + 1, pa: 1, ci: cell.id, e: !!me[b] }); S.bases[to] = r; }
    const m = to === 'X' && oi[b] ? (b + '루 주자 ' + BASE[oi[b].ob] + ' ' + OT_KO[oi[b].ot]) : moveText(b, to); if (m) parts.push(m + (me[b] ? '(실책)' : ''));
  };
  const doBatter = () => {
    const to = ev.bTo;
    if (me[0] || mo[0]) S.errs[f]++;
    if (to === 'X') { S.outs++; cell.outNo = S.outs; P.outs++; }
    else {
      cell.reach = to;
      const br = { t, s, cell: cell.id, resp: S.pc[f], earned: !UNEARNED_REACH.includes(ev.code) && !mo[0], aided: !!me[0] };
      if (inhOut.length) br.resp = inhOut[0].resp; // 이전 투수 주자가 아웃되고 타자가 살면 책임 승계
      if (to === 4) { if (noRun) cell.void = true; else { cell.scored = true; addRun(S, t); B.R++; cell.er = chargeRun(S, f, br, effRun); sc.push({ self: cell }); } }
      else S.bases[to] = br;
    }
    if (to !== d.b && !(to === 'X' && d.b === 0)) { const m = moveText(0, to); if (m) parts.push(m + (me[0] ? '(실책)' : '')); }
  };
  if (FLY_FIRST.includes(ev.code)) { doBatter(); [3, 2, 1].forEach(doRunner); }
  else { [3, 2, 1].forEach(doRunner); doBatter(); }
  const rbi = noRun || d.cat === 'so' ? 0 : (ev.rbi || 0); // 삼진·낫아웃 중 득점은 누구의 타점도 아님(예전에 저장된 값도 무시)
  B.RBI += rbi; cell.rbi = rbi;
  sc.forEach((x, i) => { if (i < rbi) { if (x.self) x.self.rbiSelf = true; else x.rbi = true; } });
  S.xo += moN;
  if (moN) cell.mo = moN;
  if (d.cat === 'hit' && ev.bTo === 'X') B.BRO++;
  if (ev.code === 'HR') cell.text = (1 + [1, 2, 3].filter(b => old[b] && (mv[b] == null ? b : mv[b]) === 4).length) + cell.text;
  S.next[t] = (s + 1) % n;
  S.count = { b: 0, s: 0 }; S.halfPA++; S.pseq = ''; S.pmk = [];
  let text = (p.name === label + '번' ? label + '번 타자' : label + '번 ' + pLabel(p)) + ' · ' + d.ko;
  if (parts.length) text += ' · ' + parts.join(', ');
  if (rbi) text += ' · ' + rbi + '타점';
  if (noRun) text += ' · 득점 불인정';
  S.log.push({ kind: 'pa', i: idx, half: halfLabel(S.inning, t), sym: cell.text, text, memo: ev.memo || '', outs: Math.min(S.outs, 3) });
  if (S.outs >= 3) endHalf(S);
}

function applyRun(S, ev, game, idx) {
  const t = S.half, f = 1 - t, d = RBY[ev.code], mv = ev.mv || {}, P = curP(S, f), nt = runNotation(ev.code, ev.fld);
  const oi = outInfo(S, ev);
  const old = S.bases.slice(); S.bases = [null, null, null, null];
  const parts = [], eff0 = S.outs + S.xo, bo = S.next[t] + 1, mo = ev.mo || {};
  const moN = [1, 2, 3].filter(b => mo[b] && old[b] && (mv[b] != null ? mv[b] : b) !== 'X').length;
  const outsOnPlay = [1, 2, 3].filter(b => old[b] && mv[b] === 'X').length;
  const effRun = eff0 + outsOnPlay + moN >= 3 && moN ? 3 : eff0;
  let lead = true;
  if (d.e) S.errs[f]++;
  [3, 2, 1].forEach(b => {
    const r = old[b]; if (!r) return;
    const to = mv[b] != null ? mv[b] : b, rc = S.cells[r.cell];
    if (to !== b && to !== 'X' && (ev.code === 'RE' || ev.code === 'PB')) r.aided = true;
    if (mo[b] && to !== 'X') { r.aided = true; if (ev.code !== 'RE') S.errs[f]++; }
    const base = { by: nt, code: ev.code, fr: b, bo, fld: ev.fld || '', trail: !lead, pi: S.pseq.length };
    if (to !== b) lead = false;
    if (to === 'X') { S.outs++; rc.outNo = S.outs; rc.adv.push(Object.assign(base, { to: 'X', on: S.outs, ot: (oi[b] || {}).ot, ob: (oi[b] || {}).ob, tx: (oi[b] || {}).tx || '' })); P.outs++; if (ev.code === 'CS') getBat(S, r.t, r.s).CS++; if (ev.code === 'BR' || ev.code === 'OA') getBat(S, r.t, r.s).BRO++; }
    else if (to === 4) { const a = Object.assign(base, { to: 4 }); rc.adv.push(a); rc.scored = true; addRun(S, t); getBat(S, r.t, r.s).R++; a.er = rc.er = chargeRun(S, f, r, effRun); if (ev.code === 'SB') getBat(S, r.t, r.s).SB++; }
    else { if (to !== b) { rc.adv.push(Object.assign(base, { to })); if (ev.code === 'SB') getBat(S, r.t, r.s).SB++; } S.bases[to] = r; }
    const m = to === 'X' && ['BR', 'OA', 'CS'].includes(ev.code) && oi[b] ? b + '루 주자 ' + BASE[oi[b].ob] + '에서 아웃' : moveText(b, to); if (m) parts.push(m);
  });
  S.xo += moN;
  S.pmk = (S.pmk || []).concat([S.pseq.length]);
  S.log.push({ kind: 'run', i: idx, half: halfLabel(S.inning, t), sym: nt, text: (ev.code === 'OA' && outsOnPlay ? '주루사' : d.lg || d.ko) + (parts.length ? ' · ' + parts.join(', ') : ''), memo: ev.memo || '', outs: Math.min(S.outs, 3) });
  if (S.outs >= 3) endHalf(S);
}

function applyEvent(S, ev, game, idx) {
  switch (ev.t) {
    case 'pa': applyPA(S, ev, game, idx); break;
    case 'run': applyRun(S, ev, game, idx); break;
    case 'p': {
      if (ev.k === 'B') S.count.b = Math.min(4, S.count.b + 1);
      else if (ev.k === 'S' || ev.k === 'M') S.count.s = Math.min(3, S.count.s + 1);
      else if (ev.k === 'F' && S.count.s < 2) S.count.s++;
      S.pseq += ev.k;
      pitch(S, ev.k === 'B' ? 'B' : 'S');
      break;
    }
    case 'sub': {
      const tm = S.slots[ev.team][ev.slot];
      const before = tm[tm.length - 1];
      tm.push({ name: ev.name, no: ev.no, pos: ev.pos || before.pos, kind: ev.kind, src: idx, inn: S.inning, half: S.half });
      [1, 2, 3].forEach(b => { const r = S.bases[b]; if (r && r.t === ev.team && r.s === ev.slot) { const rc = S.cells[r.cell]; rc.pr = { name: pLabel(ev), at: rc.adv.length, kind: ev.kind }; } });
      const k = { PH: '대타', PR: '대주자', DEF: '수비 교체' }[ev.kind] || '교체';
      S.log.push({ kind: 'sub', i: idx, half: halfLabel(S.inning, S.half), sym: k, text: game.teams[ev.team].name + ' ' + (ev.slot + 1) + '번 ' + k + ': ' + pLabel(before) + ' → ' + pLabel(ev), memo: ev.memo || '' });
      break;
    }
    case 'pos': {
      const tm = S.slots[ev.team][ev.slot], p = tm[tm.length - 1], from = p.pos || '-';
      tm[tm.length - 1] = Object.assign({}, p, { pos: ev.pos, moved: (p.moved || []).concat(ev.pos) });
      S.log.push({ kind: 'sub', i: idx, half: halfLabel(S.inning, S.half), sym: '위치', text: game.teams[ev.team].name + ' ' + (ev.slot + 1) + '번 ' + pLabel(p) + ' 수비 위치 ' + from + ' → ' + (ev.pos || '-'), memo: ev.memo || '' });
      break;
    }
    case 'pc': {
      const prev = curP(S, ev.team);
      if (ev.team === S.half && !ev.ok) S.pcOff.push(idx);
      S.pit[ev.team].push(newP(ev)); S.pc[ev.team] = S.pit[ev.team].length - 1;
      if (ev.team === 1 - S.half) S.xoAt[S.pc[ev.team]] = S.xo;
      if (ev.team === 1 - S.half) { const g = curSeg(S); if (!g.cells.length && !g.T) g.p = S.pc[ev.team]; else newSeg(S); }
      S.log.push({ kind: 'sub', i: idx, half: halfLabel(S.inning, S.half), sym: '투수', text: game.teams[ev.team].name + ' 투수 교체: ' + pLabel(prev) + ' → ' + pLabel(ev), memo: ev.memo || '' });
      break;
    }
    case 'memo': S.log.push({ kind: 'memo', i: idx, half: halfLabel(S.inning, S.half), sym: '메모', text: '', memo: ev.text }); break;
    case 'end': S.over = true; S.log.push({ kind: 'end', i: idx, sym: '종료', text: '경기 종료' + (ev.reason ? ' · ' + ev.reason : ''), memo: '' }); break;
  }
  S.evCount++;
}

function replay(game) {
  const S = newState(game);
  (game.events || []).forEach((ev, i) => {
    try { applyEvent(S, ev, game, i); } catch (e) { S.broken = (S.broken || []).concat(i); }
  });
  return S;
}

/* 자동 검사. errors: 저장 불가 / warns: 확인 후 저장 / info: 자동 처리 안내 */
function validate(S, ev, game) {
  const E = [], W = [], I = [];
  if (S.over) E.push('경기가 종료된 상태입니다. 되돌리기로 다시 열 수 있습니다.');
  if (ev.t !== 'pa' && ev.t !== 'run') return { E, W, I };
  const mv = ev.mv || {}, parts = [];
  [1, 2, 3].forEach(b => { if (S.bases[b]) parts.push({ from: b, to: mv[b] != null ? mv[b] : b }); });
  if (ev.t === 'pa') parts.push({ from: 0, to: ev.bTo });
  const nm = p => p.from === 0 ? '타자' : p.from + '루 주자';
  parts.forEach(p => { if (p.to !== 'X' && p.to < p.from) E.push(nm(p) + '가 뒤로 이동할 수 없습니다.'); });
  const occ = {};
  parts.forEach(p => { if (p.to !== 'X' && p.to >= 1 && p.to <= 3) { if (occ[p.to]) E.push(p.to + '루에 주자가 2명이 됩니다.'); occ[p.to] = 1; } });
  parts.forEach(a => parts.forEach(b => {
    if (a.from > b.from && a.to !== 'X' && b.to !== 'X' && a.to !== 4 && b.to > a.to) E.push(nm(b) + '가 앞 주자(' + nm(a) + ')를 추월합니다.');
  }));
  const outsOn = parts.filter(p => p.to === 'X').length, after = S.outs + outsOn;
  const runsOn = parts.filter(p => p.to === 4).length;
  if (after > 3) E.push('이 플레이로 아웃이 ' + after + '개가 됩니다(현재 ' + S.outs + '아웃). 한 이닝은 3아웃까지입니다.');
  const runners = [1, 2, 3].filter(b => S.bases[b]);
  let autoNoRun = false;

  if (ev.t === 'pa') {
    const d = BY[ev.code], n = S.slots[S.half].length;
    const forced = forcedBases(S.bases);
    if (ev.slot != null && ev.slot !== S.next[S.half]) W.push('타순 착오: 이번 타자는 ' + (S.next[S.half] + 1) + '번 순서입니다. ' + (ev.slot + 1) + '번으로 기록합니다.');
    if (d.nao && S.bases[1] && S.outs < 2) E.push('낫아웃 불성립: 1루에 주자가 있고 2아웃 미만이면 3스트라이크 즉시 아웃입니다. K 또는 ꓘ로 기록하세요.');
    if (d.cat === 'hit' && ev.bTo !== 'X' && ev.bTo < d.b) E.push(d.ko + '인데 타자가 ' + BASE[ev.bTo] + '에 있습니다.');
    if (d.cat === 'hit' && ev.bTo === 'X') W.push('안타 후 추가 진루 중 타자 아웃으로 기록합니다.');
    if (ev.code === 'HR' && parts.some(p => p.to !== 4)) E.push('홈런은 타자와 모든 주자가 홈인해야 합니다.');
    if ((d.cat === 'out' || (d.cat === 'so' && !d.nao) || ev.code === 'KO') && ev.bTo !== 'X') E.push(d.ko + '은(는) 타자가 아웃이어야 합니다. 살았다면 실책(E)·야수선택(FC)·낫아웃 생존으로 기록하세요.');
    if ((d.cat === 'reach' || (d.nao && ev.code !== 'KO')) && ev.bTo === 'X') E.push(d.ko + '은(는) 타자가 출루해야 합니다.');
    if (d.force) [1, 2, 3].forEach(b => { if (forced[b] && mv[b] != null && mv[b] !== 'X' && mv[b] <= b) E.push(d.ko + ': ' + b + '루 주자는 밀려서 진루해야 합니다.'); });
    if (d.force) [1, 2, 3].forEach(b => { if (S.bases[b] && !forced[b] && mv[b] != null && mv[b] !== b) W.push(d.ko + '에서 밀리지 않는 ' + b + '루 주자가 움직였습니다. 별도 플레이(도루·폭투 등)였다면 따로 기록하는 편이 정확합니다.'); });
    if (ev.code === 'SF') {
      if (S.outs >= 2) E.push('2아웃에서는 희생플라이가 성립하지 않습니다.');
      if (!runsOn) E.push('희생플라이는 득점이 있어야 합니다. 득점이 없으면 뜬공 아웃(F)으로 기록하세요.');
    }
    if (ev.code === 'SH') {
      if (!runners.length) E.push('주자가 없으면 희생번트가 아닙니다. 땅볼 아웃으로 기록하세요.');
      if (S.outs >= 2) W.push('2아웃 희생번트는 보통 기록하지 않습니다(번트 아웃).');
    }
    if (ev.code === 'DP') {
      if (!runners.length) E.push('주자가 없으면 병살이 될 수 없습니다.');
      if (S.outs >= 2) E.push('2아웃에서는 병살이 나올 수 없습니다.');
      if (outsOn !== 2) E.push('병살은 이 플레이의 아웃이 2개여야 합니다(현재 ' + outsOn + '개).');
    }
    if (ev.code === 'TP') {
      if (runners.length < 2) E.push('주자가 2명 이상이어야 삼중살이 가능합니다.');
      if (S.outs !== 0) E.push('삼중살은 무사에서만 가능합니다.');
      if (outsOn !== 3) E.push('삼중살은 아웃 3개여야 합니다(현재 ' + outsOn + '개).');
    }
    if (d.cat !== 'hit' && !['DP', 'TP', 'FC'].includes(ev.code) && outsOn >= 2 && ev.code !== 'KO') W.push('아웃이 ' + outsOn + '개인 플레이입니다. 병살(DP)이 맞는지 확인하세요.');
    if (ev.code === 'FC' && !runners.length) W.push('주자가 없는 야수선택입니다. 실책(E)이나 안타가 아닌지 확인하세요.');
    if (ev.code === 'IFF' && !(S.bases[1] && S.bases[2] && S.outs < 2)) W.push('인필드 플라이는 무사·1사에 1·2루 또는 만루일 때만 선언됩니다.');
    if ((d.fld === 'one' || (d.fld === 'seq' && ev.code !== 'KO')) && !ev.fld && ev.code !== 'FC') W.push('수비 번호가 비어 있습니다(예: ' + d.ex + ').');
    const ov = ev.ot || {}, oiv = outInfo(S, ev);
    [1, 2, 3].forEach(b => { if (ov[b] === 'F' && !forced[b] && mv[b] === 'X') W.push(b + '루 주자는 포스 상태가 아니어서 태그 아웃으로 기록합니다.'); });
    if (oiv.reverse) I.push('1루를 먼저 밟아 타자를 잡았으므로 앞 주자의 포스가 풀려 태그 아웃입니다(역포스 병살).');
    if (after === 3 && runsOn > 0) {
      const forceOut = [1, 2, 3].some(b => oiv[b] && oiv[b].ot === 'F');
      const fly = FLY_FIRST.includes(ev.code);
      if ((ev.bTo === 'X' && !fly) || forceOut || (fly && S.outs === 2)) { autoNoRun = true; I.push('3번째 아웃이 타자(포구 포함) 또는 포스아웃이라 이 플레이의 득점은 인정되지 않습니다(자동 처리).'); }
      else W.push('3아웃 플레이 중 득점: 아웃보다 먼저 홈을 밟았을 때만 인정됩니다. 아래에서 인정 여부를 고르세요.');
    }
    if (ev.rbi > runsOn) E.push('타점(' + ev.rbi + ')이 득점(' + runsOn + ')보다 많습니다.');
    if (ev.rbi && (oiv.forceDP || oiv.reverse)) W.push('포스 병살타(역포스 포함)에는 타점을 주지 않습니다.');
    const mo = ev.mo || {}, me = ev.me || {};
    [1, 2, 3].forEach(b => { if (mo[b] && mv[b] === 'X') E.push(b + '루 주자는 아웃인데 "실책 없으면 아웃"이 켜져 있습니다.'); });
    if (mo[0] && ev.bTo === 'X') E.push('타자가 아웃인데 "실책 없으면 아웃"이 켜져 있습니다.');
    const forceOut = [1, 2, 3].some(b => oiv[b] && oiv[b].ot === 'F');
    const moN = [0, 1, 2, 3].filter(b => mo[b]).length + (XOUT.includes(ev.code) ? 1 : 0);
    if (mo[0] && forceOut && ev.bTo !== 'X') I.push('1루 송구 실책으로 포스 병살이 무산된 플레이: 타점은 주지 않습니다(규칙 9.04(b)(2)).');
    if (ev.code === 'E' && runsOn) {
      if (S.outs < 2 && S.bases[3] && mv[3] === 4 && !me[3]) I.push('2아웃 전 실책: 실책이 없었어도 3루 주자가 들어왔을 플레이라 타점 1을 넣었습니다(규칙 9.04(a)(3)). 실책 때문에만 들어온 득점이면 타점을 빼세요.');
      else if (S.outs >= 2) I.push('2아웃 뒤 실책으로 들어온 득점에는 타점을 주지 않습니다.');
    }
    if (moN && S.outs + (S.xo || 0) + outsOn + moN >= 3 && runsOn) I.push('실책이 없었다면 이 플레이로 이닝이 끝났으므로 이 득점은 비자책입니다(규칙 9.16).');
    else if (moN) I.push('자책점 계산: 실책이 없었다면 아웃 ' + Math.min(3, S.outs + (S.xo || 0) + outsOn + moN) + '개로 보고 이 이닝의 이후 득점을 판단합니다.');
    [1, 2, 3].forEach(b => { if (me[b] && !mo[b] && forced[b] && mv[b] === b + 1 && ['FC', 'GO'].includes(ev.code)) I.push(b + '루 주자를 노린 포스 송구·포구 실책이었다면 그 주자의 "실책 없으면 아웃"을 켜세요. 자책점 계산에 아웃으로 반영됩니다.'); });
  } else {
    const d = RBY[ev.code];
    if (!runners.length) E.push('베이스에 주자가 없습니다.');
    const moved = parts.filter(p => p.to !== p.from);
    if (runners.length && !moved.length) E.push('움직인 주자가 없습니다. 주자의 결과를 골라 주세요.');
    if (d.must && parts.some(p => p.to !== 'X' && p.to !== Math.min(4, p.from + 1))) W.push('보크는 모든 주자가 한 베이스씩 진루합니다.');
    if (['CS', 'PO', 'BR'].includes(ev.code) && !parts.some(p => p.to === 'X')) E.push((d.lg || d.ko) + '는 아웃된 주자가 있어야 합니다.');
    if (ev.code === 'SB' && parts.some(p => p.to === 'X')) W.push('도루 중 아웃이면 도루 실패(CS)로 기록하세요.');
    if (ev.code === 'RE' && parts.some(p => p.to === 'X')) W.push('아웃된 주자가 있는데 수비 실책 1개가 기록됩니다. 악송구 뒤 더 뛰다 잡힌 것이고 다른 주자의 추가 진루가 없으면 실책이 아니라 주루사로 적으세요(규칙 9.07(b)).');
    if (ev.code === 'CS') [1, 2, 3].forEach(b => {
      const r = S.bases[b]; if (!r || mv[b] !== 'X') return;
      const l = (S.cells[r.cell].adv || []).slice(-1)[0];
      if (l && l.code === 'SB' && l.bo === S.next[S.half] + 1) W.push(b + '루 주자는 이 타석에서 이미 도루에 성공했습니다. 빠진 공을 보고 더 뛰다 잡혔다면 도루 실패가 아니라 주루사입니다. 새로 다음 베이스 도루를 시도한 것이면 그대로 저장하세요.');
    });
    const mo = ev.mo || {};
    [1, 2, 3].forEach(b => { if (mo[b] && mv[b] === 'X') E.push(b + '루 주자는 아웃인데 "실책 없으면 아웃"이 켜져 있습니다.'); });
    if ([1, 2, 3].some(b => mo[b])) I.push('자책점 계산: 실책이 없었다면 아웃이었던 주자를 아웃으로 보고, 그 주자의 득점과 이닝이 끝났어야 할 뒤의 득점은 비자책으로 처리합니다.');
  }
  return { E: uniq(E), W: uniq(W), I, autoNoRun };
}
function uniq(a) { return [...new Set(a)]; }

/* 기본 진루 제안 */
function defaults(S, code) {
  const d = BY[code], mv = {}, forced = forcedBases(S.bases), rs = [1, 2, 3].filter(b => S.bases[b]);
  let bTo = d.b === 0 ? 'X' : d.b;
  rs.forEach(b => { mv[b] = b; });
  if (d.cat === 'hit') rs.forEach(b => { mv[b] = Math.min(4, b + d.b); });
  else if (d.cat === 'reach' || (d.nao && code !== 'KO')) rs.forEach(b => { if (forced[b]) mv[b] = b + 1; });
  if (code === 'FC') { const fb = rs.filter(b => forced[b]); if (fb.length) mv[Math.max(...fb)] = 'X'; }
  if (code === 'GO') rs.forEach(b => { if (forced[b]) mv[b] = b + 1; });
  if (code === 'SH') rs.forEach(b => { mv[b] = b + 1; });
  if (code === 'SF' && S.bases[3]) mv[3] = 4;
  if (code === 'DP' && rs.length) { const o = S.bases[1] ? 1 : Math.max(...rs); rs.forEach(b => { mv[b] = b === o ? 'X' : (forced[b] && o === 1 ? b + 1 : b); }); }
  if (code === 'TP') rs.slice(0, 2).forEach(b => { mv[b] = 'X'; });
  return { mv, bTo };
}
function runDefaults(S, code) {
  const d = RBY[code], mv = {}, rs = [1, 2, 3].filter(b => S.bases[b]);
  rs.forEach(b => { mv[b] = b; });
  if (!rs.length) return { mv };
  const lead = Math.max(...rs);
  if (d.def === 'all') rs.forEach(b => { mv[b] = b + 1; });
  else if (d.def === 'lead') { const free = rs.filter(b => b === 3 || !S.bases[b + 1]); const r = free.length ? Math.max(...free) : lead; mv[r] = r + 1; }
  else if (d.def === 'leadOut') mv[lead] = 'X';
  return { mv };
}
/* 타점(규칙 9.04)
   - 포스 병살·역포스 병살 타구: 타점 없음 (b)(1). 뜬공 병살(귀루 실패)·태그 병살 중 득점은 타점 인정
   - 1루 송구 실책으로 포스 병살이 무산(타자 '실책 없으면 아웃' + 포스 주자 아웃): 타점 없음 (b)(2)
   - 실책이 끼어도 2아웃 전이고 3루 주자가 실책 없이도 들어왔을 플레이면 타점 (a)(3)
     → 실책 출루(E)에서 2아웃 전 3루 주자가 실책 도움 없이 홈인하면 1타점을 기본으로 제안
   - 2아웃에서 실책으로 3번째 아웃을 못 잡은 플레이의 득점: 타점 없음
   - 실책으로 진루해 들어온 주자, 삼진·낫아웃(아웃·폭투·포일·실책) 중 득점: 타점 없음 */
function autoRBI(S, ev) {
  const d = BY[ev.code]; if (!d || d.cat === 'so') return 0;
  const mv = ev.mv || {}, me = ev.me || {}, mo = ev.mo || {}, oi = outInfo(S, ev);
  if (oi.forceDP || oi.reverse) return 0; // 포스·역포스 병살타 (9.04(b)(1))
  const forceOut = [1, 2, 3].some(b => oi[b] && oi[b].ot === 'F');
  const anyMo = [0, 1, 2, 3].some(b => mo[b]);
  if (mo[0] && forceOut && ev.bTo !== 'X') return 0;
  if (S.outs >= 2 && (anyMo || ev.code === 'E')) return 0;
  if (ev.code === 'E') return S.bases[3] && mv[3] === 4 && !me[3] && !mo[3] ? 1 : 0;
  let n = [1, 2, 3].filter(b => S.bases[b] && mv[b] === 4 && !me[b] && !mo[b]).length;
  if (ev.bTo === 4 && !me[0] && !mo[0]) n++;
  return n;
}

/* 승리투수·패전투수. 선발 최소 이닝은 팀 수비 이닝에 따라: 7이닝 이상 4, 5~6이닝 3, 4이닝 이하 2
   승: 마지막으로 잡은 리드(동점이 되면 다시 계산) 때의 투수. 선발이 최소 이닝을 못 채우면 가장 오래 던진 구원(같으면 실점 적은, 먼저 나온 투수)
   패: 그 리드를 내준 결승 주자의 책임 투수 */
function winNeed(inn) { return inn >= 7 ? 4 : inn >= 5 ? 3 : Math.min(2, Math.max(1, inn)); }
function decision(S) {
  const R = [total(S.runs[0]), total(S.runs[1])]; if (R[0] === R[1]) return null;
  const w = R[0] > R[1] ? 0 : 1, sc = [0, 0]; let k = null;
  S.sl.forEach(x => { const was = sc[w] > sc[1 - w]; sc[x.t]++; if (!was && sc[w] > sc[1 - w]) k = x; });
  if (!k) return null;
  const by = {}; S.pit[w].forEach((p, i) => { if (!p.BF && !p.outs) return; const a = by[p.name] || (by[p.name] = { name: p.name, i, outs: 0, R: 0 }); a.outs += p.outs; a.R += p.R; });
  const L = Object.values(by), inn = Math.ceil(L.reduce((x, a) => x + a.outs, 0) / 3), need = winNeed(inn), st = S.pit[w][S.fp[w] || 0].name, rec = S.pit[w][k.rec].name, rel = L.filter(a => a.name !== st).sort((x, y) => y.outs - x.outs || x.R - y.R || x.i - y.i);
  const short = rec === st && (by[st] || { outs: 0 }).outs < need * 3 && rel.length > 0;
  return { win: w, w: short ? rel[0].name : rec, l: S.pit[1 - w][k.resp].name, need, inn, short, st, stOuts: (by[st] || { outs: 0 }).outs };
}
/* 다음 타자가 기록지 몇 번째 열에 적히는지 */
function nextCell(S) {
  const t = S.half, s = S.next[t];
  const col = S.grid[t + ':' + s + ':' + S.col[t]] != null ? S.col[t] + 1 : S.col[t];
  return { t, s, col, newCol: col !== S.col[t] || !S.halfPA };
}

const api = { outInfo, POS, CODES, BY, RUNS, RBY, BASE, notation, runNotation, tracked, halfLabel, replay, validate, defaults, runDefaults, autoRBI, decision, nextCell, cur, pLabel, total, curP };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BS = api;
})(typeof window !== 'undefined' ? window : globalThis);
