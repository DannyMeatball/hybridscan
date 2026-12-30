'use strict';
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const mem = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const S = { tab: 'dash', on: false, busy: '', car: null, jobs: [], val: {}, log: [], us: mem.get('us', '1') === '1', q: '', codes: null, tests: null, sweep: null, rec: null, minCount: {}, peak: 0, stop: false, session: 0 };
let seq = 0; const wait = {};
const tx = (cmd, t) => new Promise(r => { const id = ++seq; wait[id] = r; Native.send(id, cmd, t); });
const log = (c, r, s) => { S.log.push(new Date().toISOString().slice(11, 23) + '  ' + c + '  ->  ' + String(r).replace(/[\r\n]+/g, ' | ').trim() + (s === 'ok' ? '' : '  [' + s + ']')); if (S.log.length > 6000) S.log.splice(0, 1000); };

/* ---------- units ---------- */
function show(v, unit, dp) {
  if (v === null || v === undefined || !isFinite(v)) return ['--', unitName(unit)];
  if (S.us) { if (unit === 'C') v = v * 9 / 5 + 32; if (unit === 'km/h' || unit === 'km') v *= 0.621371; }
  return [v.toFixed(dp), unitName(unit)];
}
const unitName = u => u === 'C' ? (S.us ? '°F' : '°C') : S.us && u === 'km/h' ? 'mph' : S.us && u === 'km' ? 'mi' : u;
const fmt = (v, u, d) => { const x = show(v, u, d); return x[0] + (x[1] ? ' ' + x[1] : ''); };

/* ---------- connection ---------- */
function status(t, cls) { $('#stat').textContent = t; $('#dot').className = cls || ''; }
let linkWait = null;
window.App = {
  onReply(id, text, state) { const f = wait[id]; delete wait[id]; if (f) f({ text, state }); },
  onLink(ok, err) { if (linkWait) { const f = linkWait; linkWait = null; f([ok, err]); } },
  onPermission(ok) { ok ? pick() : ask('Bluetooth permission is off', 'HybridScan needs the Nearby devices permission to reach the adapter.', [['Open app settings', () => Native.openAppSettings(), 1]]); },
  onSaved(ok) { toast(ok ? 'Saved' : 'Not saved'); }
};
function pick() {
  let p; try { p = JSON.parse(Native.paired()); } catch (e) { p = { state: 'error' }; }
  if (p.state === 'permission') return Native.askPermission();
  if (p.state === 'off') return ask('Bluetooth is off', 'Turn it on, then try again.', [['Open Bluetooth settings', () => Native.openBluetoothSettings(), 1]]);
  if (p.state !== 'ok' || !p.devices.length) return ask('No paired adapter found', 'Pair the adapter first. It is usually called OBDII, and the PIN is 1234.', [['Open Bluetooth settings', () => Native.openBluetoothSettings(), 1]]);
  const score = d => (d.addr === mem.get('addr', '') ? 2 : 0) + (/obd|elm|vee|vgate|v-?link/i.test(d.name) ? 1 : 0);
  p.devices.sort((a, b) => score(b) - score(a));
  ask('Choose your adapter', '', p.devices.map((d, i) => [d.name, () => connect(d), i === 0 && score(d) > 0]));
}
async function connect(d) {
  const me = ++S.session; S.stop = false; S.busy = 'Connecting to ' + d.name; status('Connecting'); render();
  const [ok, err] = await new Promise(r => { linkWait = r; Native.connect(d.addr); });
  if (me !== S.session) return;
  if (!ok) { S.busy = ''; log('CONNECT', err, 'failed'); status('Not connected', 'bad'); render(); return ask('Could not reach ' + d.name, 'Check that it is plugged in and the car is on. Close any other scanner app, then unplug the adapter for 10 seconds and try again.', [['Try again', () => connect(d), 1]]); }
  mem.set('addr', d.addr);
  const car = new Core.Car(tx, log);
  try { await car.start(t => { S.busy = t; render(); }); }
  catch (e) {
    if (me !== S.session) return;
    Native.disconnect(); S.busy = ''; status('Not connected', 'bad'); render();
    return e.message === 'nocar' ? ask('The adapter works, but the car did not answer', 'Press the brake and the Power button so the dash says READY, then try again.', [['Try again', () => connect(d), 1]])
      : ask('The adapter stopped answering', 'Unplug it for 10 seconds, plug it back in, and try again.', [['Try again', () => connect(d), 1]]);
  }
  if (me !== S.session) return;
  S.car = car; S.jobs = car.jobs(); S.val = {}; S.minCount = {}; S.peak = 0; S.codes = S.tests = S.sweep = null; S.on = true; S.busy = '';
  status(car.gen3 ? 'Prius connected' : 'Connected', 'on'); render(); loop(me);
}
function drop(msg) {
  if (!S.on) return; S.on = false; S.session++; S.busy = ''; S.stop = true; Native.disconnect(); status('Not connected', 'bad'); render();
  if (msg) ask('Connection lost', 'The adapter stopped answering. ' + (S.rec ? 'Your recording is still here under More.' : ''), [['Reconnect', pick, 1]]);
}

/* ---------- polling ---------- */
const DASH = ['h81', 'e0C', 'e05', 'e0D', 'e04', 'soc', 'h98', 'h87', 'h75', 'h61', 'h62', 'h70', 'h8E'];
function due(now) {
  let j = S.jobs;
  if (!S.rec) {
    if (S.tab === 'dash') j = j.filter(x => DASH.includes(x.id));
    else if (S.tab === 'batt') j = j.filter(x => ['h81', 'h98', 'h87', 'h95', 'h92', 'soc'].includes(x.id));
    else if (S.tab !== 'all') j = j.filter(x => x.id === 'e0C' || x.id === 'e0D');
  }
  return j.filter(x => !x.dead && now >= (x.next || 0)).sort((a, b) => a.ecu - b.ecu);
}
async function loop(me) {
  let volt = 0;
  try {
    while (me === S.session) {
      const now = Date.now(), js = due(now);
      if (now > volt) { volt = now + 5000; const v = await S.car.volts(); if (v) put('v12', v); }
      for (const j of js) {
        if (me !== S.session) return;
        const r = await S.car.poll(j);
        if (r) { j.miss = 0; for (const k in r) put(k, r[k]); if (j.id === 'h81') blocks(); }
        else { j.miss = (j.miss || 0) + 1; if (j.miss >= 4) j.dead = true; }
        j.next = Date.now() + (j.slow ? 20000 : 0);
      }
      if (S.rec) record();
      tick();
      await new Promise(r => setTimeout(r, js.length ? 20 : 300));
    }
  } catch (e) { if (me === S.session) { log('APP', e.message, 'error'); drop(true); } }
}
function put(k, v) { const o = S.val[k] || (S.val[k] = { lo: v, hi: v }); o.v = v; o.t = Date.now(); if (v < o.lo) o.lo = v; if (v > o.hi) o.hi = v; }
const val = k => S.val[k] ? S.val[k].v : null;
const blk = () => Array.from({ length: 14 }, (_, i) => val('blk' + (i + 1)));
function blocks() {
  const b = blk(); if (b.some(x => x === null)) return;
  const lo = Math.min(...b), gap = Math.max(...b) - lo, i = b.indexOf(lo) + 1;
  if (gap > 0.1) S.minCount[i] = (S.minCount[i] || 0) + 1;
  if (gap > S.peak) { S.peak = gap; S.peakBlk = i; }
}
const items = () => [{ key: 'v12', name: '12 V battery (at the plug)', unit: 'V', dp: 1, group: 'Engine' }].concat(...S.jobs.filter(j => !j.dead).map(j => j.items.map(i => ({ ...i, group: j.group }))));

/* ---------- recording ---------- */
function record() {
  const now = Date.now(); if (now - S.rec.last < 900) return; S.rec.last = now;
  S.rec.rows.push([new Date(now).toISOString()].concat(S.rec.keys.map(k => { const o = S.val[k.key]; return o ? show(o.v, k.unit, Math.max(k.dp, 1))[0] : ''; })).join(','));
  if (S.rec.rows.length > 20000) S.rec.rows.shift();
}
const csv = r => ['Time'].concat(r.keys.map(k => '"' + (k.name + (unitName(k.unit) ? ' (' + unitName(k.unit) + ')' : '')).replace(/"/g, '""') + '"')).join(',') + '\n' + r.rows.join('\n') + '\n';
const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + '_' + z(d.getHours()) + z(d.getMinutes()); };

/* ---------- screens ---------- */
const TABS = [['dash', 'Dash'], ['all', 'Sensors'], ['batt', 'Battery'], ['codes', 'Codes'], ['more', 'More']];
const coolCls = v => v === null ? '' : v >= 110 ? 'bad' : v >= 105 ? 'warn' : '';
const tile = (id, label) => `<div class="tile"><span>${label}</span><div class="num" id="t_${id}">--</div></div>`;
function gate() {
  if (S.busy) return `<h2>${esc(S.busy)}</h2><p>This can take up to 30 seconds.</p>`;
  return `<h2>Connect to your car</h2><p>1. Plug the adapter in under the dash.<br>2. Outside, press the brake and Power so the dash says READY.<br>3. Close any other scanner app.</p><button class="btn go" data-a="connect">Connect</button>`;
}
const V = {
  dash: () => !S.on ? gate() : `<div class="tiles">${tile('e05', 'Engine coolant')}${tile('e0C', 'Engine RPM')}${tile('e0D', 'Speed')}${tile('e04', 'Engine load')}${S.car.gen3 ? tile('soc', 'Hybrid battery') + tile('hvA', 'Battery current') + tile('tb', 'Hottest battery temp') + tile('gap', 'Block voltage gap') + tile('invC', 'Inverter coolant') + tile('pump', 'Inverter pump') + tile('mg1', 'Motor MG1') + tile('mg2', 'Motor MG2') : ''}${tile('v12', '12 V battery')}</div>${S.car.gen3 ? '' : '<p>This car did not answer as a 2010-2015 Prius, so only standard engine data is shown.</p>'}`,
  all: () => !S.on ? gate() : `<input type="search" id="q" placeholder="Find a sensor" aria-label="Find a sensor" value="${esc(S.q)}"><div id="list"></div>`,
  batt: () => !S.on ? gate() : !S.car.gen3 ? '<h2>No hybrid battery data</h2><p>This car did not answer the 2010-2015 Prius battery request.</p>' :
    `<p class="ink" id="b_sum">Reading blocks</p><div>${Array.from({ length: 14 }, (_, i) => `<div class="blk" id="b${i + 1}"><em>${i + 1}</em><div class="bar"><i></i></div><b>--</b><em>--</em></div>`).join('')}</div><p>Voltage, then resistance. Blocks should rise and fall together. The gap matters most while accelerating or charging hard, so have a passenger watch or use Record.</p><div id="b_more"></div><button class="btn" data-a="resetgap">Reset the gap tracker</button>`,
  codes: () => !S.on ? gate() : codesView(),
  more: () => `<h2>Record a drive</h2>${S.rec ? `<p id="recn">${S.rec.rows.length} rows recorded</p><button class="btn go" data-a="recstop">Stop and save</button><button class="btn danger" data-a="recdrop">Discard recording</button>` : `<button class="btn" data-a="recstart" ${S.on ? '' : 'disabled'}>Start recording<small>Saves every sensor to a spreadsheet file (CSV)</small></button>`}
    <h2>Extra Toyota data</h2><button class="btn" data-a="sweep" ${S.on && S.car.addr ? '' : 'disabled'}>Find extra data pages<small>Reads every Toyota page the car offers. Park first. Takes 1-3 minutes.</small></button>${S.sweep ? `<p>${S.sweep.length} pages answered. They are raw numbers that still need formulas.</p><button class="btn" data-a="sweepsave">Save raw pages</button>` : ''}
    <h2>Settings</h2><button class="btn" data-a="units">Units: ${S.us ? '°F and mph' : '°C and km/h'}</button>
    <h2>If something looks wrong</h2><button class="btn" data-a="logcopy">Copy the connection log<small>Useful for bug reports. It includes your VIN, so remove that before sharing.</small></button><button class="btn" data-a="logsave">Save the connection log</button>
    ${S.on ? `<h2>Connection</h2><p>${esc(S.car.adapter)}${S.car.vin ? '<br>VIN ' + esc(S.car.vin) : ''}<br>${S.car.std.length} standard and ${S.car.hyb.length} hybrid pages</p><button class="btn danger" data-a="disconnect">Disconnect</button>` : ''}`
};
function codesView() {
  if (S.busy) return `<h2>Reading</h2><p id="prog">${esc(S.busy)}</p>`;
  let h = `<button class="btn go" data-a="read">${S.codes ? 'Read again' : 'Read codes'}</button>`;
  if (S.codes) {
    const c = S.codes; let n = 0, asked = 0;
    for (const e of c.ecus) {
      const seen = {}; for (const [k, l] of [['stored', 'Stored'], ['pending', 'Pending'], ['permanent', 'Permanent']]) { if (e[k]) asked++; for (const x of e[k] || []) (seen[x] = seen[x] || []).push(l); }
      const ks = Object.keys(seen); n += ks.length;
      h += `<h2>${e.name}</h2>` + (ks.length ? ks.map(x => `<div class="code"><b>${x}</b> ${seen[x].join(', ')}<br>${esc(Core.describe(x))}</div>`).join('') : e.stored ? '<p class="ok">No codes</p>' : '<p class="warn">Did not answer</p>');
    }
    if (c.ready) h += `<h2>Check engine light: ${c.ready.mil ? '<span class="bad">on</span>' : 'off'}</h2><p>Emissions self-checks</p>` + c.ready.mon.map(m => `<div class="row"><div>${m[0]}</div><b class="${m[1] ? 'ok' : 'warn'}">${m[1] ? 'Done' : 'Not finished'}</b></div>`).join('');
    if (c.freeze) h += `<h2>Freeze frame for ${c.freeze.code}</h2><p>What the engine was doing when the code set.</p>` + c.freeze.rows.map(r => `<div class="row"><div>${r.name}</div><b>${fmt(r.v, r.unit, r.dp)}</b></div>`).join('');
    if (n) h += `<button class="btn danger" data-a="clear">Clear engine and hybrid codes</button>`;
    h += `<p>Covers the engine and hybrid computers. It does not read ABS or airbag codes.</p>`;
  }
  h += `<h2>Misfires and self-tests</h2><button class="btn" data-a="tests">Read self-test results<small>Shows misfire counts for each cylinder, if your car reports them</small></button>`;
  if (S.tests) {
    const mis = S.tests.filter(t => t.mid >= 0xA2 && t.mid <= 0xAD && (t.tid === 0x0B || t.tid === 0x0C)), rest = S.tests.filter(t => !mis.includes(t));
    h += mis.map(t => `<div class="row"><div>${t.name}<small>${t.tid === 0x0C ? 'This or the last drive' : 'Average of the last 10 drives'}</small></div><b class="${t.v ? 'warn' : 'ok'}">${t.v}</b></div>`).join('');
    h += rest.map(t => `<div class="row"><div>${esc(t.name)}<small>Test ${Core.h2(t.tid)}, value ${t.v}, limits ${t.lo} to ${t.hi}</small></div><b class="${t.ok ? 'ok' : 'bad'}">${t.ok ? 'Pass' : 'Fail'}</b></div>`).join('');
    if (!S.tests.length) h += '<p>The car did not report any.</p>';
  }
  return h;
}
function render() {
  $('#nav').innerHTML = TABS.map(t => `<button data-t="${t[0]}" class="${S.tab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('');
  $('#main').innerHTML = V[S.tab](); tick();
}
function num(id, v, u, d, cls) { const e = $('#t_' + id); if (!e) return; const x = show(v, u, d); e.innerHTML = x[0] + (x[1] ? '<i>' + x[1] + '</i>' : ''); e.className = 'num ' + (cls || ''); }
function tick() {
  if (!S.on || S.busy) return;
  if (S.tab === 'dash') {
    num('e05', val('e05'), 'C', 0, coolCls(val('e05'))); num('e0C', val('e0C'), 'rpm', 0); num('e0D', val('e0D'), 'km/h', 0); num('e04', val('e04'), '%', 0);
    num('soc', val('soc'), '%', 0); num('hvA', val('hvA'), 'A', 0);
    const t = ['tb1', 'tb2', 'tb3'].map(val).filter(x => x !== null); num('tb', t.length ? Math.max(...t) : null, 'C', 0, t.length && Math.max(...t) >= 50 ? 'warn' : '');
    const b = blk().filter(x => x !== null); num('gap', b.length === 14 ? Math.max(...b) - Math.min(...b) : null, 'V', 2);
    num('invC', val('invC'), 'C', 0); num('pump', val('pump'), 'rpm', 0); num('mg1', val('mg1'), 'C', 0); num('mg2', val('mg2'), 'C', 0); num('v12', val('v12'), 'V', 1);
  } else if (S.tab === 'all') {
    const q = S.q.toLowerCase(), L = $('#list'), it = items().filter(i => i.name.toLowerCase().includes(q)); let g = '', h = '';
    for (const i of it) { if (i.group !== g) { g = i.group; h += `<h2>${g}</h2>`; } const o = S.val[i.key]; h += `<div class="row"><div>${esc(i.name)}${o ? `<small>Low ${fmt(o.lo, i.unit, i.dp)}, high ${fmt(o.hi, i.unit, i.dp)}</small>` : ''}</div><b>${o ? fmt(o.v, i.unit, i.dp) : '--'}</b></div>`; }
    if (L) L.innerHTML = h || '<p>No sensor matches that.</p>';
  } else if (S.tab === 'batt' && S.car.gen3) {
    const b = blk(); if (b.some(x => x === null)) return; const lo = Math.min(...b), hi = Math.max(...b);
    b.forEach((v, i) => { const e = $('#b' + (i + 1)); if (!e) return; e.className = 'blk' + (hi - lo > 0.3 && v === lo ? ' low' : ''); e.querySelector('i').style.width = Math.max(3, Math.min(100, (v - 12) / 7 * 100)) + '%'; e.querySelector('b').textContent = v.toFixed(2); const r = val('res' + (i + 1)); e.lastChild.textContent = r === null ? '--' : r + ' mΩ'; });
    const m = Object.entries(S.minCount).sort((a, c) => c[1] - a[1])[0];
    $('#b_sum').innerHTML = `Gap now <b>${(hi - lo).toFixed(2)} V</b>. Biggest gap seen <b class="${S.peak >= 1 ? 'warn' : ''}">${S.peak.toFixed(2)} V</b>${m ? `. Block ${m[0]} is lowest most often` : ''}.`;
    $('#b_more').innerHTML = [['Charge', 'soc', '%', 0], ['Current', 'hvA', 'A', 1], ['Air going in', 'tIn', 'C', 0], ['Temp 1', 'tb1', 'C', 0], ['Temp 2', 'tb2', 'C', 0], ['Temp 3', 'tb3', 'C', 0], ['Weakest block (car\'s own pick)', 'weak', '', 0]].map(r => `<div class="row"><div>${r[0]}</div><b>${fmt(val(r[1]), r[2], r[3])}</b></div>`).join('');
  } else if (S.tab === 'more' && S.rec && $('#recn')) $('#recn').textContent = S.rec.rows.length + ' rows recorded';
}

/* ---------- dialogs + actions ---------- */
let acts = [];
function ask(title, body, buttons) { acts = buttons; $('#dlgIn').innerHTML = `<h2>${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}` + buttons.map((b, i) => `<button class="btn ${b[2] ? 'go' : ''}" data-d="${i}">${esc(b[0])}</button>`).join('') + '<button class="btn" data-d="x">Cancel</button>'; $('#dlg').className = 'on'; }
const closeDlg = () => { $('#dlg').className = ''; };
let tt; function toast(t) { const o = $('#stat'), was = S.on ? (S.car.gen3 ? 'Prius connected' : 'Connected') : 'Not connected'; o.textContent = t; clearTimeout(tt); tt = setTimeout(() => { o.textContent = was; }, 2500); }
async function work(first, fn) {
  if (S.busy) return; const me = S.session; S.busy = first; render();
  try { await fn(t => { S.busy = String(t); const p = $('#prog'); if (p) p.textContent = S.busy; }); } catch (e) { S.busy = ''; if (me === S.session) drop(true); return; }
  S.busy = ''; render();
}
const parked = () => !val('e0D');
const A = {
  connect: pick, disconnect: () => { drop(false); status('Not connected'); },
  units: () => { S.us = !S.us; mem.set('us', S.us ? '1' : '0'); render(); }, resetgap: () => { S.peak = 0; S.minCount = {}; tick(); },
  read: () => work('Starting', async p => { S.codes = await S.car.readCodes(p); }),
  tests: () => work('Starting', async p => { S.tests = await S.car.readTests(p) || []; }),
  clear: () => { if (!parked()) return toast('Park first'); if (val('e0C') > 0) return ask('Turn the engine off first', 'Turn the car off, then press Power twice without the brake so the dash lights up but READY stays off. Reconnect and try again.', []); ask('Clear engine and hybrid codes?', 'This also wipes the freeze frame and resets the emissions self-checks, so you may not pass inspection for several days. Write the codes down first.', [['Clear codes', () => work('Clearing', async () => { const n = await S.car.clearCodes(); S.codes = await S.car.readCodes(() => {}); toast(n ? 'Cleared' : 'The car refused'); })]]); },
  recstart: () => { S.rec = { keys: items(), rows: [], last: 0 }; render(); },
  recstop: () => { const r = S.rec; if (!r.rows.length) return toast('Nothing recorded yet'); Native.save('drive_' + stamp() + '.csv', 'text/csv', csv(r)); ask('Did it save?', 'Discard the copy in the app once your file is saved.', [['It saved, clear it', () => { S.rec = null; render(); }, 1], ['Keep recording', () => {}]]); },
  recdrop: () => ask('Discard this recording?', '', [['Discard', () => { S.rec = null; render(); }]]),
  sweep: () => { if (!parked()) return toast('Park first'); const me = S.session; S.tab = 'codes'; work('0% done', async p => { S.sweep = await S.car.sweep(n => p(n + '% done'), () => me !== S.session); S.tab = 'more'; }); },
  sweepsave: () => Native.save('toyota_pages_' + stamp() + '.txt', 'text/plain', S.sweep.map(x => x.ecu + ' ' + x.page + ': ' + x.data).join('\n')),
  logcopy: () => { Native.copy(S.log.slice(-800).join('\n')); toast('Copied'); }, logsave: () => Native.save('hybridscan_log_' + stamp() + '.txt', 'text/plain', S.log.join('\n'))
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.t) { S.tab = b.dataset.t; render(); $('#main').scrollTop = 0; }
  else if (b.dataset.a) A[b.dataset.a]();
  else if (b.dataset.d) { closeDlg(); if (b.dataset.d !== 'x') acts[+b.dataset.d][1](); }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; tick(); } });
render();
