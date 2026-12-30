// Decoding + ELM327 protocol. No DOM here, so it can be tested in Node.
(function (root) {
'use strict';
const w = (b, i) => b[i] * 256 + b[i + 1];
const s16 = v => v > 32767 ? v - 65536 : v;
const pct = b => b[0] * 100 / 255, tmp = b => b[0] - 40, trim = b => b[0] / 1.28 - 100;

// Standard SAE J1979 live data: pid -> [bytes, [name, unit, fn, decimals] ...]
const STD = {
 0x04:[1,['Engine load','%',pct,0]], 0x05:[1,['Engine coolant','C',tmp,0]],
 0x06:[1,['Short fuel trim','%',trim,1]], 0x07:[1,['Long fuel trim','%',trim,1]],
 0x08:[1,['Short fuel trim bank 2','%',trim,1]], 0x09:[1,['Long fuel trim bank 2','%',trim,1]],
 0x0A:[1,['Fuel pressure','kPa',b=>b[0]*3,0]], 0x0B:[1,['Intake manifold pressure','kPa',b=>b[0],0]],
 0x0C:[2,['Engine RPM','rpm',b=>w(b,0)/4,0]], 0x0D:[1,['Speed','km/h',b=>b[0],0]],
 0x0E:[1,['Ignition timing','°',b=>b[0]/2-64,1]], 0x0F:[1,['Intake air temp','C',tmp,0]],
 0x10:[2,['Air flow (MAF)','g/s',b=>w(b,0)/100,2]], 0x11:[1,['Throttle position','%',pct,0]],
 0x14:[2,['O2 B1S1 voltage','V',b=>b[0]/200,2]], 0x15:[2,['O2 B1S2 voltage','V',b=>b[0]/200,2]],
 0x16:[2,['O2 B1S3 voltage','V',b=>b[0]/200,2]], 0x17:[2,['O2 B1S4 voltage','V',b=>b[0]/200,2]],
 0x18:[2,['O2 B2S1 voltage','V',b=>b[0]/200,2]], 0x19:[2,['O2 B2S2 voltage','V',b=>b[0]/200,2]],
 0x1F:[2,['Run time since start','s',b=>w(b,0),0]], 0x21:[2,['Distance with check engine on','km',b=>w(b,0),0]],
 0x22:[2,['Fuel rail pressure (relative)','kPa',b=>w(b,0)*0.079,0]], 0x23:[2,['Fuel rail pressure','kPa',b=>w(b,0)*10,0]],
 0x24:[4,['Air/fuel ratio B1S1 (lambda)','λ',b=>w(b,0)*2/65536,3],['Air/fuel sensor B1S1 voltage','V',b=>w(b,2)*8/65536,2]],
 0x28:[4,['Air/fuel ratio B2S1 (lambda)','λ',b=>w(b,0)*2/65536,3],['Air/fuel sensor B2S1 voltage','V',b=>w(b,2)*8/65536,2]],
 0x2C:[1,['EGR commanded','%',pct,0]], 0x2D:[1,['EGR error','%',trim,1]],
 0x2E:[1,['EVAP purge commanded','%',pct,0]], 0x2F:[1,['Fuel level','%',pct,0]],
 0x30:[1,['Warm-ups since codes cleared','',b=>b[0],0]], 0x31:[2,['Distance since codes cleared','km',b=>w(b,0),0]],
 0x32:[2,['EVAP system pressure','Pa',b=>s16(w(b,0))/4,1]], 0x33:[1,['Barometric pressure','kPa',b=>b[0],0]],
 0x34:[4,['Air/fuel ratio B1S1 (lambda)','λ',b=>w(b,0)*2/65536,3],['Air/fuel sensor B1S1 current','mA',b=>w(b,2)/256-128,2]],
 0x38:[4,['Air/fuel ratio B2S1 (lambda)','λ',b=>w(b,0)*2/65536,3],['Air/fuel sensor B2S1 current','mA',b=>w(b,2)/256-128,2]],
 0x3C:[2,['Catalyst temp B1S1','C',b=>w(b,0)/10-40,0]], 0x3D:[2,['Catalyst temp B2S1','C',b=>w(b,0)/10-40,0]],
 0x3E:[2,['Catalyst temp B1S2','C',b=>w(b,0)/10-40,0]], 0x3F:[2,['Catalyst temp B2S2','C',b=>w(b,0)/10-40,0]],
 0x42:[2,['Computer supply voltage','V',b=>w(b,0)/1000,2]], 0x43:[2,['Absolute load','%',b=>w(b,0)*100/255,0]],
 0x44:[2,['Commanded lambda','λ',b=>w(b,0)*2/65536,3]], 0x45:[1,['Relative throttle','%',pct,0]],
 0x46:[1,['Outside air temp','C',tmp,0]], 0x47:[1,['Throttle position B','%',pct,0]], 0x48:[1,['Throttle position C','%',pct,0]],
 0x49:[1,['Gas pedal position D','%',pct,0]], 0x4A:[1,['Gas pedal position E','%',pct,0]], 0x4B:[1,['Gas pedal position F','%',pct,0]],
 0x4C:[1,['Commanded throttle','%',pct,0]], 0x4D:[2,['Run time with check engine on','min',b=>w(b,0),0]],
 0x4E:[2,['Time since codes cleared','min',b=>w(b,0),0]], 0x52:[1,['Ethanol in fuel','%',pct,0]],
 0x5A:[1,['Relative gas pedal','%',pct,0]], 0x5B:[1,['Hybrid battery charge','%',pct,1]],
 0x5C:[1,['Engine oil temp','C',tmp,0]], 0x5E:[2,['Fuel rate','L/h',b=>w(b,0)/20,2]]
};

// Gen 3 Prius hybrid computer (7E2, service 21). Formulas: PriusChat Gen III list, sample-checked in OBDb Toyota-Prius PR 3286.
const HYB = {
 0x81:{min:28, items:Array.from({length:14},(_,i)=>['Battery block '+(i+1),'V',b=>w(b,i*2)*79.99/65535,2,'blk'+(i+1)])},
 0x98:{min:4, items:[['Hybrid battery current','A',b=>w(b,0)/100-327.68,1,'hvA'],
   ['Battery power limit (C)','kW',b=>b[2]/2-64,1,'limC'],['Battery power limit (D)','kW',b=>b[3]/2-64,1,'limD']]},
 0x87:{min:8, items:[['Battery intake air','C',b=>w(b,0)*255.9/65535-50,1,'tIn'],['Battery temp 1','C',b=>w(b,2)*255.9/65535-50,1,'tb1'],
   ['Battery temp 2','C',b=>w(b,4)*255.9/65535-50,1,'tb2'],['Battery temp 3','C',b=>w(b,6)*255.9/65535-50,1,'tb3']]},
 0x95:{min:14, slow:1, items:Array.from({length:14},(_,i)=>['Block '+(i+1)+' resistance','mΩ',b=>b[i],0,'res'+(i+1)])},
 0x92:{min:3, slow:1, items:[['Weakest block (car\'s own pick)','',b=>b[2],0,'weak']]},
 0x61:{min:1, items:[['Motor MG1 temp','C',tmp,0,'mg1']]}, 0x62:{min:1, items:[['Motor MG2 temp','C',tmp,0,'mg2']]},
 0x70:{min:1, items:[['Inverter temp MG1','C',tmp,0,'inv1']]}, 0x71:{min:1, items:[['Inverter temp MG2','C',tmp,0,'inv2']]},
 0x74:{min:2, items:[['Boost converter upper','C',tmp,0,'boU'],['Boost converter lower','C',b=>b[1]-40,0,'boL']]},
 0x75:{min:4, items:[['Inverter coolant','C',b=>b[3]-40,0,'invC'],['Inverter coolant pump','rpm',b=>w(b,1),0,'pump']]},
 0x7D:{min:3, items:[['A/C electric power','W',b=>b[2]*50,0,'acW']]},
 0x8E:{min:1, items:[['Battery fan speed','%',b=>b[0],0,'fan']]}, 0x9B:{min:1, slow:1, items:[['Battery fan mode','',b=>b[0],0,'fanM']]}
};

const DTC = {
P0010:'Intake cam timing actuator circuit',P0011:'Intake cam timing too advanced',P0012:'Intake cam timing too retarded',P0016:'Crank and cam timing do not match',
P0031:'Air/fuel sensor heater circuit low (B1S1)',P0032:'Air/fuel sensor heater circuit high (B1S1)',P0037:'O2 sensor heater circuit low (B1S2)',P0038:'O2 sensor heater circuit high (B1S2)',
P0101:'Air flow (MAF) sensor out of range',P0102:'Air flow (MAF) sensor signal low',P0103:'Air flow (MAF) sensor signal high',P0112:'Intake air temp sensor low',P0113:'Intake air temp sensor high',
P0115:'Coolant temp sensor circuit',P0116:'Coolant temp sensor out of range',P0117:'Coolant temp sensor low',P0118:'Coolant temp sensor high',P0120:'Throttle/pedal sensor circuit',P0121:'Throttle/pedal sensor out of range',
P0122:'Throttle/pedal sensor low',P0123:'Throttle/pedal sensor high',P0125:'Not enough coolant heat for fuel control',P0128:'Engine warming up too slowly (often the thermostat)',P0136:'O2 sensor circuit (B1S2)',P0137:'O2 sensor low (B1S2)',P0138:'O2 sensor high (B1S2)',
P0141:'O2 sensor heater (B1S2)',P0171:'Engine running too lean',P0172:'Engine running too rich',P0217:'Engine overheated',P0300:'Random or multiple cylinder misfire',P0301:'Cylinder 1 misfire',P0302:'Cylinder 2 misfire',P0303:'Cylinder 3 misfire',P0304:'Cylinder 4 misfire',
P0325:'Knock sensor circuit',P0327:'Knock sensor low',P0328:'Knock sensor high',P0335:'Crankshaft position sensor',P0340:'Camshaft position sensor',P0351:'Ignition coil 1 circuit',P0352:'Ignition coil 2 circuit',P0353:'Ignition coil 3 circuit',P0354:'Ignition coil 4 circuit',
P0401:'EGR flow too low (often a clogged EGR cooler or passage)',P0403:'EGR control circuit',P0420:'Catalytic converter efficiency low',P0441:'EVAP purge flow incorrect',P0442:'Small EVAP leak',P0446:'EVAP vent control',P0455:'Large EVAP leak (check the gas cap)',P0456:'Very small EVAP leak',
P0500:'Vehicle speed sensor',P0505:'Idle control',P0560:'System voltage',P0562:'12 V system voltage low',P0571:'Brake switch circuit',P0604:'Computer memory error',P0606:'Computer processor fault',P0607:'Control module performance',P0657:'Actuator supply voltage',
P0A08:'DC/DC converter status',P0A0D:'High-voltage interlock circuit high',P0A0F:'Engine failed to start',P0A1A:'Generator control module',P0A1B:'Drive motor control module',P0A1D:'Hybrid control module',P0A1F:'Battery energy control module',
P0A37:'Generator temp sensor',P0A3F:'Drive motor position sensor',P0A78:'Drive motor inverter performance',P0A7A:'Generator inverter performance',P0A7F:'Hybrid battery worn out (high resistance)',P0A80:'Replace hybrid battery pack',P0A82:'Hybrid battery fan performance',
P0A93:'Inverter cooling system performance (often the inverter pump)',P0A94:'DC/DC converter performance',P0AA6:'High-voltage isolation fault',P0ABF:'Hybrid battery current sensor',P0B3B:'Battery block voltage sensing',P2601:'Coolant pump control performance',P261B:'Engine water pump performance',
P2118:'Throttle motor current',P2119:'Throttle performance',P2135:'Throttle sensor mismatch',P2195:'Air/fuel sensor stuck lean',P2196:'Air/fuel sensor stuck rich',P2238:'Air/fuel sensor circuit low',P2239:'Air/fuel sensor circuit high',P3190:'Poor engine power',P3191:'Engine does not start',P3193:'Fuel run out',
U0100:'Lost communication with the engine computer',U0110:'Lost communication with the drive motor computer',U0111:'Lost communication with the battery computer',U0129:'Lost communication with the brake computer',U0131:'Lost communication with power steering',U0146:'Lost communication with the gateway',U0293:'Lost communication with the hybrid computer'
};
for (let i = 1; i <= 14; i++) DTC['P30' + (10 + i)] = 'Battery block ' + i + ' becomes weak';
function describe(c) {
  if (DTC[c]) return DTC[c];
  if (/^[PCBU][13]/.test(c)) return 'Toyota-specific code. Search "' + c + ' Prius".';
  return 'No built-in description. Search "' + c + '".';
}

const hex = s => { const o = []; for (let i = 0; i + 1 < s.length; i += 2) o.push(parseInt(s.substr(i, 2), 16)); return o; };
const h2 = n => n.toString(16).toUpperCase().padStart(2, '0');
const BAD = /NO ?DATA|UNABLE|ERROR|STOPPED|BUFFER|BUSBUSY|ACT ALERT|LV RESET|LP ALERT|\?/i;

/** ELM text -> {msgs:[[bytes]...], bad:string|null, short:boolean}. Works with headers off. */
function parse(text) {
  const lines = text.split(/[\r\n]+/).map(l => l.replace(/\s+/g, '').toUpperCase()).filter(l => l && !/^SEARCHING/.test(l) && !/^BUSINIT:?\.*OK$/.test(l));
  let len = 0, multi = null, bad = null, seq = 0, broken = false; const msgs = [];
  for (const l of lines) {
    let m;
    if (/^[0-9A-F]{3}$/.test(l)) { len = parseInt(l, 16); multi = ''; seq = 0; }
    else if ((m = /^([0-9A-F]):([0-9A-F]+)$/.exec(l))) {
      if (parseInt(m[1], 16) !== seq % 16) broken = true;
      seq++; multi = (multi || '') + m[2];
    }
    else if (/^([0-9A-F]{2})+$/.test(l)) msgs.push(hex(l));
    else if (BAD.test(l)) bad = l;
  }
  let short = false;
  if (multi !== null) {
    const b = hex(multi);
    if (broken || b.length < len) short = true; else msgs.unshift(len ? b.slice(0, len) : b);
  }
  return { msgs, bad, short };
}
/** Find the positive reply to a request and return the data after the echo. */
function reply(p, svc, pid) {
  for (const m of p.msgs) if (m[0] === svc + 0x40 && (pid === undefined || m[1] === pid)) return m.slice(pid === undefined ? 1 : 2);
  return null;
}
const dtcName = (a, b) => 'PCBU'[a >> 6] + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() + h2(b);
/** Trouble codes out of a 43/47/4A reply. CAN replies start with a count byte, older cars do not. */
function codes(p, svc, can) {
  const out = []; let answered = false;
  for (const m of p.msgs) {
    if (m[0] !== svc + 0x40) continue;
    answered = true;
    const n = can ? m[1] * 2 : m.length - 1, d = m.slice(can ? 2 : 1).slice(0, n);
    for (let i = 0; i + 1 < d.length; i += 2) if (d[i] || d[i + 1]) { const c = dtcName(d[i], d[i + 1]); if (!out.includes(c)) out.push(c); }
  }
  return answered ? out : null;
}
function supported(b, base) { const o = []; for (let i = 0; i < 32; i++) if (b[i >> 3] & (0x80 >> (i & 7))) o.push(base + i + 1); return o; }

const MON = [[0,'Misfire'],[1,'Fuel system'],[2,'Components']];
const MON2 = ['Catalyst','Heated catalyst','EVAP system','Secondary air','A/C refrigerant','O2 sensor','O2 sensor heater','EGR system'];
function readiness(b) {
  const r = [];
  for (const [i, n] of MON) if (b[1] & (1 << i)) r.push([n, !(b[1] & (16 << i))]);
  if (!(b[1] & 8)) MON2.forEach((n, i) => { if (b[2] & (1 << i)) r.push([n, !(b[3] & (1 << i))]); });
  return { mil: !!(b[0] & 128), count: b[0] & 127, mon: r };
}
const MID = {0x01:'O2 / air-fuel sensor B1S1',0x02:'O2 sensor B1S2',0x05:'O2 sensor B2S1',0x06:'O2 sensor B2S2',0x21:'Catalyst bank 1',0x22:'Catalyst bank 2',0x31:'EGR bank 1',0x35:'Variable valve timing bank 1',0x39:'EVAP (cap off)',0x3A:'EVAP (0.090")',0x3B:'EVAP (0.040")',0x3C:'EVAP (0.020")',0x3D:'EVAP purge flow',0x41:'Sensor heater B1S1',0x42:'Sensor heater B1S2',0x81:'Fuel system bank 1',0xA1:'Misfire, all cylinders',0xA2:'Misfire cylinder 1',0xA3:'Misfire cylinder 2',0xA4:'Misfire cylinder 3',0xA5:'Misfire cylinder 4',0xA6:'Misfire cylinder 5',0xA7:'Misfire cylinder 6'};
/** Service 06 on CAN: repeated 9-byte records MID TID UASID value min max. */
function tests(p) {
  const o = [];
  for (const m of p.msgs) if (m[0] === 0x46) for (let i = 1; i + 9 <= m.length; i += 9) {
    const sg = m[i + 2] >= 0x80 ? s16 : v => v, v = sg(w(m, i + 3)), lo = sg(w(m, i + 5)), hi = sg(w(m, i + 7));
    o.push({ mid: m[i], tid: m[i + 1], uas: m[i + 2], v, lo, hi, ok: v >= lo && v <= hi, name: MID[m[i]] || 'Test ' + h2(m[i]) });
  }
  return o;
}

/** One car session. tx(cmd, timeout) -> Promise<{text,state}> */
class Car {
  constructor(tx, log) { this.tx = tx; this.log = log || (() => {}); this.ecu = null; this.can = false; this.addr = false; this.fails = 0; this.fc = false; this.chain = Promise.resolve(); this.gen3 = false; this.std = []; this.vin = ''; this.adapter = ''; }
  lock(fn) { const r = this.chain.then(fn); this.chain = r.catch(() => {}); return r; }
  async raw(cmd, t) {
    const r = await this.tx(cmd, t || 3000);
    this.log(cmd, r.text, r.state);
    if (r.state === 'lost') throw new Error('lost');
    if (r.state === 'timeout') { if (++this.fails >= 4) throw new Error('lost'); } else this.fails = 0;
    return r.text;
  }
  async start(step) {
    step('Waking the adapter');
    let id = await this.raw('ATZ', 5000);
    this.adapter = (/ELM327[^\r\n]*/i.exec(id) || ['Unknown adapter'])[0].trim();
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await this.raw(c, 3000);
    step('Looking for the car');
    let p = null;
    for (let i = 0; i < 3 && !p; i++) { const r = parse(await this.raw('0100', 15000)); if (r.msgs.some(m => m[0] === 0x41)) p = r; }
    if (!p) throw new Error('nocar');
    const prot = (await this.raw('ATDPN')).replace(/[^0-9A-F]/gi, '').slice(-1).toUpperCase();
    this.protocol = prot; this.can = '6789ABC'.includes(prot); this.addr = prot === '6' || prot === '8';
    step('Checking which sensors it has');
    this.std = [];
    for (let base = 0; base < 0xA0; base += 32) {
      const b = await this.req(0x7E0, 1, base); if (!b || b.length < 4) break;
      const s = supported(b, base); this.std.push(...s.filter(x => x % 32)); if (!s.includes(base + 32)) break;
    }
    if (this.can) { const p9 = await this.ask(0x7E0, '0902'), v = reply(p9, 9, 2); if (v) this.vin = String.fromCharCode(...v.slice(1).filter(c => c > 31)).trim(); }
    this.hyb = [];
    if (this.addr) {
      step('Looking for the hybrid computer');
      const b = await this.req(0x7E2, 0x21, 0x81);
      if (b && b.length >= 28) {
        const v = w(b, 0) * 79.99 / 65535;
        if (v > 8 && v < 25) { this.gen3 = true; for (const k in HYB) { const x = await this.req(0x7E2, 0x21, +k); if (x && x.length >= HYB[k].min) this.hyb.push(+k); } }
      }
      const soc = await this.req(0x7E2, 1, 0x5B); this.soc = !!(soc && soc.length);
    }
  }
  async select(ecu) {
    if (!this.addr || this.ecu === ecu) return;
    this.ecu = null;
    const a = await this.raw('ATSH' + ecu.toString(16).toUpperCase()), b = await this.raw('ATCRA' + (ecu + 8).toString(16).toUpperCase());
    if (this.fc) await this.raw('ATFCSH' + ecu.toString(16).toUpperCase());
    if (/OK/i.test(a) && /OK/i.test(b)) this.ecu = ecu; else throw new Error('address');
  }
  async ask(ecu, cmd, t) {
    try { await this.select(ecu); } catch (e) { if (e.message === 'address') return { msgs: [], bad: 'ADDRESS', short: false }; throw e; }
    let p = parse(await this.raw(cmd, t || 3000));
    if (p.short && this.addr && !this.fc) { // long reply got cut off: take over flow control ourselves, once
      this.fc = true;
      await this.raw('ATFCSH' + ecu.toString(16).toUpperCase()); await this.raw('ATFCSD300000'); await this.raw('ATFCSM1');
      p = parse(await this.raw(cmd, t || 3000));
    }
    return p;
  }
  async req(ecu, svc, pid) { return reply(await this.ask(ecu, h2(svc) + h2(pid)), svc, pid); }

  /** All sensors this car answered for, as poll jobs. */
  jobs() {
    const j = [];
    for (const pid of this.std) if (STD[pid]) j.push({ id: 'e' + h2(pid), ecu: 0x7E0, svc: 1, pid, group: 'Engine', items: STD[pid].slice(1).map((x, i) => ({ key: 'e' + h2(pid) + (i ? '_' + i : ''), name: x[0], unit: x[1], fn: x[2], dp: x[3], min: STD[pid][0] })) });
    if (this.soc) { const x = STD[0x5B][1]; j.push({ id: 'soc', ecu: 0x7E2, svc: 1, pid: 0x5B, group: 'Hybrid system', items: [{ key: 'soc', name: x[0], unit: x[1], fn: x[2], dp: 1, min: 1 }] }); }
    for (const k of this.hyb) j.push({ id: 'h' + h2(k), ecu: 0x7E2, svc: 0x21, pid: k, slow: HYB[k].slow, group: (k === 0x81 || k === 0x95) ? 'Battery blocks' : 'Hybrid system', items: HYB[k].items.map(x => ({ key: x[4], name: x[0], unit: x[1], fn: x[2], dp: x[3], min: HYB[k].min })) });
    return j;
  }
  poll(job) { return this.lock(async () => { const b = await this.req(job.ecu, job.svc, job.pid); if (!b) return null; const o = {}; for (const i of job.items) if (b.length >= i.min) o[i.key] = i.fn(b); return o; }); }
  volts() { return this.lock(async () => { const m = /(\d+\.\d+)V/i.exec(await this.raw('ATRV')); return m ? +m[1] : null; }); }

  readCodes(step) { return this.lock(async () => {
    const res = { ecus: [], ready: null, freeze: null };
    for (const [ecu, name] of this.addr ? [[0x7E0, 'Engine'], [0x7E2, 'Hybrid system']] : [[0x7E0, 'Car']]) {
      step(name);
      const e = { name, stored: codes(await this.ask(ecu, '03'), 3, this.can), pending: codes(await this.ask(ecu, '07'), 7, this.can), permanent: null };
      if (this.can) e.permanent = codes(await this.ask(ecu, '0A'), 10, true);
      res.ecus.push(e);
    }
    const r = await this.req(0x7E0, 1, 1); if (r && r.length >= 4) res.ready = readiness(r);
    const fd = reply(await this.ask(0x7E0, '020200'), 2, 2);
    if (fd && fd.length >= 3 && (fd[1] || fd[2])) {
      step('Freeze frame');
      res.freeze = { code: dtcName(fd[1], fd[2]), rows: [] };
      for (const pid of this.std) if (STD[pid] && pid !== 2) {
        const b = reply(await this.ask(0x7E0, '02' + h2(pid) + '00'), 2, pid);
        if (b && b.length - 1 >= STD[pid][0]) for (const x of STD[pid].slice(1)) res.freeze.rows.push({ name: x[0], unit: x[1], v: x[2](b.slice(1)), dp: x[3] });
      }
    }
    return res;
  }); }
  clearCodes() { return this.lock(async () => { let n = 0; for (const ecu of this.addr ? [0x7E0, 0x7E2] : [0x7E0]) if (reply(await this.ask(ecu, '04', 8000), 4)) n++; return n; }); }
  readTests(step) { return this.lock(async () => {
    if (!this.can) return null;
    let mids = [], out = [];
    for (let base = 0; base < 0xE0; base += 32) { const b = await this.req(0x7E0, 6, base); if (!b || b.length < 4) break; const s = supported(b, base); mids.push(...s.filter(x => x % 32)); if (!s.includes(base + 32)) break; }
    for (const m of mids) { step(MID[m] || 'Test ' + h2(m)); out.push(...tests(await this.ask(0x7E0, '06' + h2(m)))); }
    return out;
  }); }
  /** Read-only sweep of Toyota's own data pages. */
  sweep(step, stop) { return this.lock(async () => {
    const out = [];
    for (const ecu of [0x7E0, 0x7E2]) for (let p = 1; p < 256; p++) {
      if (stop()) return out;
      if (p % 8 === 1) step(Math.round(((ecu === 0x7E2 ? 255 : 0) + p) / 5.1));
      const b = await this.req(ecu, 0x21, p); if (b) out.push({ ecu: ecu.toString(16).toUpperCase(), page: '21' + h2(p), data: b.map(h2).join(' ') });
    }
    return out;
  }); }
}
const api = { STD, HYB, DTC, describe, parse, reply, codes, supported, readiness, tests, Car, h2 };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : this);
