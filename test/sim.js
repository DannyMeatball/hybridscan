// Simulated ELM327 + 2010-15 Prius. Hybrid replies start with the raw samples from the 2010 Prius capture.
function Sim(o){o=o||{};let hdr='7E0',t=0;const h=n=>(n&255).toString(16).toUpperCase().padStart(2,'0'),h4=n=>h(n>>8)+h(n);
 const blocks=()=>{let s='';for(let i=0;i<14;i++){let v=i===0&&!o.wave?0x336C:Math.round((16.05+0.5*Math.sin(t/9)-(i===5?0.45:0)+i*0.004)*65535/79.99);s+=h4(v);}return s;};
 const E={ '0100':'4100BE3EA813','0120':'41208005B015','0140':'4140FADC2000','0104':'410440','0105':'41057F','0106':'410680','0107':'41077B','010B':'410B28','010C':()=>'410C'+h4((1300+t%50)*4),'010D':()=>'410D00','010E':'410E90','010F':'410F42','0110':'411001F4','0111':'411128','0115':'41155AFF','0121':'41210000','0131':'413101F4','0133':'413365','0142':'41423764','0146':'41462D','015B':'415B99','0101':'4101000760E5'.slice(0,12),
 '0902':'4902014A54444B4E334455384330303030303031','03':o.code?'43010301':'4300','07':'4700','0A':'4A00','020200':o.code?'4202000301':'4202000000','020500':'4205007D','020C00':'420C001388',
 '0600':'460000000001','0620':'462080000001','0640':'464000000001','0660':'466000000001','0680':'468000000001','06A0':'46A07C000000','0621':'4621A9A40100000200FF','06A2':'46A20B24000000000FFFA20C24000300000FFF'.replace(/^(.{4})/,'$1'),'06A3':'46A30B2400000000FFFFA30C2400000000FFFF','06A4':'46A40B2400000000FFFFA40C2400000000FFFF','06A5':'46A50B2400000000FFFFA50C2400000000FFFF','06A6':null,'06A1':null};
 E['06A2']='46A20B2400020000FFFFA20C2400050000FFFF';
 const H={'015B':'415B99','03':'4300','07':'4700','0A':'4A00','2181':()=>'6181'+blocks()+'0D6A00','2187':'61874C174EA64F0049580000','2198':'619881E54EA80000','2195':'61951A1E1A1A1B1A1C1A1A191A1A1A1A','2192':'619232E106330000','2161':'61616B3B738000','2162':'6162643A6D8000','2170':'61704B3D5D00','2171':'61714B3E5300','2174':'6174494A3D66000000','2175':'6175200DAC47','217D':'617D00000B','218E':'618E0080','219B':'619B000000FF'};
 const wrap=s=>{const n=s.length/2;if(n<=7)return s;let out=n.toString(16).toUpperCase().padStart(3,'0')+'\r',i=0,p=0;s=s.padEnd(s.length+20,'0');while(p<n*2){const l=i?14:12;out+=(i%16).toString(16).toUpperCase()+':'+s.substr(p,l)+'\r';p+=l;i++;}return out;};
 this.cmds=[];this.cmd=function(c){t++;this.cmds.push(c);
  if(c==='ATZ')return '\r\rELM327 v2.1\r\r';if(c==='ATRV')return '14.2V\r';if(c==='ATDPN')return 'A6\r';if(/^ATSH/.test(c))hdr=c.slice(4);if(/^AT/.test(c))return 'OK\r';
  const T=hdr==='7E2'?H:E;let v=T[c];if(typeof v==='function')v=v();if(v)return wrap(v)+'\r';
  if(hdr==='7E2'&&c==='0100')return '41000000000100\r';return c.startsWith('21')?'7F2112\r':'NO DATA\r';};}
if(typeof module!=='undefined')module.exports=Sim;
