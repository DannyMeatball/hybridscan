const C=require('../assets/core.js'),Sim=require('./sim.js'),A=require('assert');
const near=(a,b,m,e=0.011)=>A(Math.abs(a-b)<e,m+': '+a+' vs '+b);
(async()=>{
 const s=new Sim(),car=new C.Car(async c=>({text:s.cmd(c),state:'ok'}));await car.start(()=>{});
 A(car.gen3&&car.addr);A.equal(car.vin,'JTDKN3DU8C0000001');A.equal(car.hyb.length,14);
 const v={};for(const j of car.jobs())Object.assign(v,await car.poll(j));
 near(v.blk1,16.06757,'block1',0.0001);near(v.tIn,26.06,'intake');near(v.tb1,28.62,'tb1',0.2);near(v.hvA,4.85,'amps');near(v.limC,-25,'C');near(v.limD,20,'D');
 A.equal(v.res2,30);A.equal(v.weak,6);A.equal(v.mg1,67);A.equal(v.mg2,60);A.equal(v.inv1,35);A.equal(v.inv2,35);A.equal(v.boL,34);A.equal(v.boU,33);A.equal(v.invC,31);A.equal(v.pump,3500);A.equal(v.acW,550);A.equal(v.fan,0);
 A.equal(v.e05,87);near(v.soc,60,'soc');near(v.e42,14.18,'v',0.01);
 let c=await car.readCodes(()=>{});A.deepEqual(c.ecus.map(e=>e.stored),[[],[]]);A.equal(c.freeze,null);A.equal(c.ready.mil,false);
 const s2=new Sim({code:1}),k=new C.Car(async c=>({text:s2.cmd(c),state:'ok'}));await k.start(()=>{});c=await k.readCodes(()=>{});A.deepEqual(c.ecus[0].stored,['P0301']);A.equal(c.freeze.code,'P0301');A(c.freeze.rows.some(r=>r.name==='Engine RPM'&&r.v===1250));
 const t=await car.readTests(()=>{});A.equal(t.find(x=>x.mid===0xA2&&x.tid===12).v,5);A(t.every(x=>x.mid));
 const sw=await car.sweep(()=>{},()=>false);A.equal(sw.length,14);
 // odd replies
 A.deepEqual(C.codes(C.parse('43 01 33 00 00 00 00\r'),3,false),['P0133']);A.equal(C.codes(C.parse('NO DATA\r'),3,true),null);
 A(C.parse('024\r0:6181336C330A\r').short);A(C.parse('024\r0:6181336C330A\r2:00000000000000\r').short);A.deepEqual(C.parse('SEARCHING...\r4100BE3EA813\r').msgs[0].slice(0,2),[0x41,0]);
 A.equal(C.parse('7F2112\r').msgs[0][0],0x7F);
 // chopped long replies trigger manual flow control once
 let fixed=false;const s3=new Sim(),f=new C.Car(async c=>{if(c==='ATFCSM1')fixed=true;let r=s3.cmd(c);if(!fixed&&/^[0-9A-F]{3}\r/.test(r))r=r.split('\r').slice(0,2).join('\r')+'\r';return{text:r,state:'ok'};});await f.start(()=>{});A(fixed&&f.gen3);
 // only read commands are ever sent, except an explicit clear
 const bad=[...s.cmds,...s2.cmds,...s3.cmds].filter(c=>!/^(AT|01|02|03|06|07|09|0A|21)/.test(c));A.deepEqual(bad,[]);
 // dead adapter
 const d=new C.Car(async()=>({text:'',state:'timeout'}));await A.rejects(d.start(()=>{}),/lost/);
 const n=new C.Car(async c=>({text:c.startsWith('AT')?'OK':'UNABLE TO CONNECT',state:'ok'}));await A.rejects(n.start(()=>{}),/nocar/);
 // non-Prius CAN car
 const s4=new Sim(),q=new C.Car(async c=>({text:c.startsWith('21')?'NO DATA\r':s4.cmd(c),state:'ok'}));await q.start(()=>{});A(!q.gen3);
 console.log('ALL PASS, sensors:',car.jobs().reduce((a,j)=>a+j.items.length,0));
})().catch(e=>{console.error(e);process.exit(1)});
