import {test,expect} from 'vitest';
import {readFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const source=readFileSync(new URL('./home.js',import.meta.url),'utf8');
const cases=[['light-phone',390,844,false],['dark-phone',390,844,true],['dark-narrow-phone',360,800,true],['light-desktop',1440,900,false],['dark-desktop',1440,900,true]];
test.skipIf(!process.env.PRESENT_AUTOMATIONS_BROWSER_MODULE)('Automations shared material in isolated scoped owner browser fixtures',async()=>{
 const {chromium}=await import(pathToFileURL(process.env.PRESENT_AUTOMATIONS_BROWSER_MODULE));
 const nativeSource=process.env.PRESENT_AUTOMATIONS_SCOPED_HOST ? readFileSync(process.env.PRESENT_AUTOMATIONS_SCOPED_HOST,'utf8'):null;
 const browser=await chromium.launch({headless:true});
 try {
  for(const [name,width,height,dark] of cases){
   const mobile=width<600, page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,colorScheme:dark?'dark':'light'});
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   try{
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%}</style>');
    await page.evaluate(async({source,nativeSource,dark})=>{
     const load=async(code)=>{const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));try{return await new Function('url','return import(url)')(url);}finally{URL.revokeObjectURL(url);}};
     await load(source);
     const inventory={schema_version:1,checked_at:'2027-01-01T16:00:00Z',complete:false,nodes:[{node_id:'host-local',hostname:'This node',self:true,status:'partial',coverage:[
      {source:'plugin-tasks',status:'ok',checked_at:'2027-01-01T16:00:00Z'},{source:'workflows',status:'unsupported'}],automations:[
      {id:'plugin-tasks:0123456789abcdef0123',source:'plugin-tasks',name:'Refresh family archive',state:'scheduled',enabled:true,runner_available:true,trigger:{kind:'cron',summary:'0 9 * * *'},last_run:{state:'success',at:'2027-01-01T15:00:00Z',exit_code:0},actions:[]},
      {id:'plugin-tasks:0123456789abcdef0124',source:'plugin-tasks',name:'Review failed media job',state:'quarantined',trigger:{kind:'manual',summary:'Manual'},last_run:{state:'failed',at:'2027-01-01T15:15:00Z',exit_code:1},actions:[]}]}]};
     const scope={status:'ready',view:{node:{id:'fixture-node',local:true,online:true},workspace:{id:'global'},account:'operator'}};
     const listeners=new Set();window.calls=[];
     const theme=()=>({darkMode:dark,surface:dark?'ink-dark':'sheer-white'});
     let host;
     if(nativeSource){
      const {createScopedHost}=await load(nativeSource);
      host=createScopedHost({pluginId:'automations',selection:{node:'fixture-node',workspace:'global'},surface:{getTheme:theme},
       request:async(url,init)=>{window.calls.push(url);if(url==='/api/present-home/scope')return init?.body?.scope?.node==='peer'?{scopeKey:'peer-key',scope:{...scope.view,node:{id:'peer',local:false,online:true}}}:{scopeKey:'fixture-key',scope:scope.view};if(url==='/api/automations/home-inventory')return inventory;throw Error('Unexpected generic read');}});
      await host.resolve();
      if(typeof host.automationsInventory!=='function')throw Error('Native typed callback not available');
     }else{
      host={get scope(){return scope},onScopeChange(fn){listeners.add(fn);return()=>listeners.delete(fn)},surface:{theme},
       run(){window.calls.push('generic');throw Error('Generic read denied')},automationsInventory(){window.calls.push('/api/automations/home-inventory');return inventory}};
     }
     const el=document.createElement('tr-automations');
     const colors=dark?{'--ph-stage-bg':'#131417','--ph-obj-bg':'rgba(42,43,47,.92)','--ph-obj-border':'#414248','--ph-raised':'#292b30','--ph-obj-ink':'#f4f4f5','--ph-muted':'#a1a1aa'}
      :{'--ph-stage-bg':'#e4e7e9','--ph-obj-bg':'rgba(249,250,250,.92)','--ph-obj-border':'#cad0d3','--ph-raised':'#e9edf0','--ph-obj-ink':'#30383c','--ph-muted':'#536269'};
     for(const [key,value] of Object.entries({...colors,'--glass-opacity':'68%','--glass-radius-card':'22px','--glass-radius-button':'14px','--glass-depth':'0 18px 40px -18px #25303a55'}))el.style.setProperty(key,value);
     el.host=host;document.body.append(el);
     window.unavailable=async()=>{if(nativeSource)await host.select({node:'peer'});else{scope.view={node:{local:false},workspace:{id:'global'}};for(const fn of listeners)fn(scope)}};
    },{source,nativeSource,dark});
    const host=page.locator('tr-automations');
    await host.getByText('Refresh family archive',{exact:true}).last().waitFor();
    const result=await page.evaluate(()=>{
     const h=document.querySelector('tr-automations'),r=h.shadowRoot,s=getComputedStyle(h),ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
     function color(v){ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].map((v,i)=>i===3?v/255:v)}
     const blend=(a,b)=>a.slice(0,3).map((v,i)=>v*a[3]+b[i]*(1-a[3])).concat(1);
     const lum=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
     const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
     const sample=e=>{const s=getComputedStyle(e);return{bg:color(s.backgroundColor),ink:color(s.color),radius:parseFloat(s.borderRadius),h:e.getBoundingClientRect().height}};
     const bg=color(s.backgroundColor), card=sample(r.querySelector('.workspace')), onCard=blend(card.bg,bg), detail=sample(r.querySelector('.detail')), primary=sample(r.querySelector('.refresh')), selected=sample(r.querySelector('[aria-selected=true]')), muted=color(getComputedStyle(r.querySelector('dt')).color);
     const controls=[...r.querySelectorAll('button,select')].filter(e=>e.getClientRects().length).map(sample);
     return {bg,card:card.radius,controls:controls.length,minHeight:Math.min(...controls.map(c=>c.h)),maxRadius:Math.max(...controls.map(c=>c.radius)),overflow:document.documentElement.scrollWidth-innerWidth,contrast:[ratio(detail.ink,blend(detail.bg,onCard)),ratio(muted,blend(detail.bg,onCard)),ratio(primary.ink,blend(primary.bg,onCard)),ratio(selected.ink,blend(selected.bg,onCard))],calls:window.calls};
    });
    expect(result.card).toBe(22);expect(result.minHeight).toBeGreaterThanOrEqual(48);expect(result.maxRadius).toBeLessThanOrEqual(14);
    expect(result.overflow).toBeLessThanOrEqual(1);expect(Math.min(...result.contrast)).toBeGreaterThanOrEqual(4.5);
    if(dark)expect(Math.min(...result.bg.slice(0,3))).toBeGreaterThanOrEqual(35);
    expect(result.calls.filter(x=>x.includes('home-inventory'))).toHaveLength(1);
    expect(result.calls.filter(x=>x==='generic'||x.includes('plugin-read'))).toHaveLength(0);
    expect(await host.getByRole('button',{name:'Scan mesh'}).count()).toBe(0);
    expect(await host.getByRole('tab',{name:'Run'}).count()).toBe(0);
    if(process.env.PRESENT_AUTOMATIONS_SCREENSHOTS){mkdirSync(process.env.PRESENT_AUTOMATIONS_SCREENSHOTS,{recursive:true,mode:0o700});await page.screenshot({path:path.join(process.env.PRESENT_AUTOMATIONS_SCREENSHOTS,name+'.png'),fullPage:true,animations:'disabled'});}
    if(mobile)await host.getByRole('tab',{name:'Nodes'}).tap();else await host.getByRole('tab',{name:'Nodes'}).click();
    expect(await host.getByText('workflows',{exact:true}).isVisible()).toBe(true);
    await host.getByRole('tab',{name:'Scheduled'}).click();
    await host.locator('[data-record]').first().click({button:'right'});
    expect(await host.getByRole('button',{name:'Review source actions'}).count()).toBe(0);
    expect(errors).toEqual([]);
    await page.evaluate(()=>window.unavailable());expect(await host.getByText('Refresh family archive',{exact:true}).count()).toBe(0);
    expect(await page.evaluate(()=>window.calls.filter(x=>x.includes('home-inventory')).length)).toBe(1);
    console.log(name,JSON.stringify(result));
   }finally{await page.close();}
  }
 }finally{await browser.close();}
},90000);
