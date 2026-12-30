import asyncio,os
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':384,'height':800},device_scale_factor=1.5)
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    sim=open('test/sim.js').read().split("if(typeof module")[0]
    await pg.add_init_script(sim+"""
    window.saved=null;window.kill=false;const sim=new Sim({wave:1,code:1});
    window.Native={paired:()=>JSON.stringify({state:'ok',devices:[{name:'Car stereo',addr:'1'},{name:'OBDII',addr:'2'}]}),connect:a=>setTimeout(()=>App.onLink(true,''),50),disconnect(){},askPermission(){},
     send:(id,c,t)=>setTimeout(()=>App.onReply(id,window.kill?'':sim.cmd(c),window.kill?'lost':'ok'),1),save:(n,m,t)=>{window.saved=t;App.onSaved(true)},copy:t=>{window.copied=t}};""")
    await pg.goto('file://'+os.path.abspath('assets/index.html')+'')
    shot=lambda n:pg.screenshot(path=f'test/{n}.png')
    await shot('0'); await pg.click('text=Connect >> nth=-1'); await shot('1'); await pg.click('button:has-text("OBDII")')
    await pg.wait_for_selector('.tiles'); await pg.wait_for_timeout(1500); await shot('2')
    for i,t in enumerate(['Sensors','Battery']):
      await pg.click(f'nav >> text={t}'); await pg.wait_for_timeout(1200); await shot(str(3+i))
    await pg.click('nav >> text=Codes'); await pg.click('button:has-text("Read codes")'); await pg.wait_for_selector('.code'); await pg.click('button:has-text("self-test")'); await pg.wait_for_selector('text=Misfire cylinder 1'); await shot('5')
    await pg.click('text=Clear engine and hybrid'); await pg.wait_for_timeout(100); print('clear:',await pg.inner_text('#dlgIn')); await pg.click('text=Cancel')
    await pg.click('nav >> text=More'); await pg.click('text=Start recording'); await pg.wait_for_timeout(3500); await pg.click('text=Stop and save'); s=await pg.evaluate('saved'); r=s.strip().split('\n'); print('csv rows',len(r),'cols',r[0].count('","')+2,r[1].count(',')+1, r[1][:90]); await pg.click('text=It saved')
    await pg.click('text=Find extra'); await pg.wait_for_selector('text=pages answered',timeout=30000); await shot('6')
    print('overflow',await pg.evaluate('document.documentElement.scrollWidth')); await pg.evaluate('kill=true'); await pg.wait_for_selector('text=Connection lost'); print('drop ok; errors',errs); await b.close()
asyncio.run(main())
