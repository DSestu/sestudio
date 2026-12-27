// The next 30 seconds: data-ai holds what the server knows, in seconds from now.
const cv=(h,o)=>`<canvas class="ai" style="height:${h}px" data-ai='${JSON.stringify(o)}' role="img" aria-label="The next 30 seconds: what is ready"></canvas>`
const ax=(now='Now')=>`<div class="ax at n"><span style="color:var(--w)">${now}</span><span>10 s</span><span>20 s</span><span>30 s</span></div>`
const key=(...k)=>`<div class="key">${k.map(([c,t])=>`<span><i class="${c}"></i>${t}</span>`).join('')}</div>`
const LG={sent:18,made:83,subs:1}
const lgKey=key(['kf','Frames <b>18 s</b> on the TV'],['km','Voices <b>83 s</b> made'])
const head=(w='')=>`<div class="row head" style="${w||'margin-bottom:8px'}"><button class="sp"><b style="display:block;font-size:17px;line-height:22px;font-weight:600">LG webOS TV</b><span class="q">Bleach, season 1, episode 1</span></button>${ib('down','Close')}</div>`
const time=`<div class="times"><span data-t="868">14:28</span><span data-left="572">9:32 left</span></div>`
const seek=trk(60)+time
const good=ver('ok','Playing well','Frames and voices are made faster than they play')
const tall=b=>`<div class="sheet" style="height:800px;display:flex;flex-direction:column">${b}</div>`
const T={
T1_phone:(on)=>tall(`${head()}${tv('104','214px')}<div class="tl" style="margin-top:12px">${cv(72,{...LG,hill:44,pill:13,now:1})}${ax()}${lgKey}</div>
 <div style="margin-top:8px">${seek}</div>${go()}${vol()}<div class="roll">${faces(on)}</div><div style="padding-top:10px">${end()}</div>`),
T1_desk:()=>`<div class="pop" style="left:320px;bottom:16px;width:800px">${head('padding:12px 12px 10px 20px;min-height:0')}<div style="display:grid;grid-template-columns:352px 1fr;gap:28px;padding:0 20px 20px"><div style="display:flex;flex-direction:column">${tv('104','352px',{floor:1})}<div style="position:relative;margin-top:22px">${seek}${go()}<div style="margin:8px 0 16px">${vol()}</div></div><div style="margin-top:auto">${end()}</div></div>
 <div>${good}<div class="tl" style="margin-top:12px">${cv(78,{...LG,hill:50,pill:13,now:1})}${ax()}${lgKey}</div><div style="margin-top:6px">${faces()}</div></div></div></div>`,
T2_phone:()=>tall(`${head()}<div class="into" style="grid-template-columns:172px 1fr;margin-right:-16px">${tv('104','172px')}<div class="tl" style="padding-top:6px">${cv(96,{...LG,hill:62,pill:15,fade:1})}${ax('')}</div></div>
 <div style="margin-top:8px">${lgKey}</div><div style="margin:10px 0 6px">${good}</div>${seek}<div style="margin:0 0 2px">${go()}</div>${vol()}<div class="roll">${faces()}</div><div style="padding-top:4px">${end()}</div>`).replace("height:800px","height:822px"),
T2_desk:()=>`<div class="pop" style="left:320px;bottom:16px;width:800px">${head('padding:12px 12px 10px 20px;min-height:0')}
 <div class="into" style="grid-template-columns:300px 1fr;padding-left:20px">${tv('104','300px',{floor:1})}<div class="tl" style="padding-top:8px">${cv(150,{...LG,hill:104,pill:20,fade:1})}${ax('')}</div></div>
 <div style="display:grid;grid-template-columns:300px 1fr;gap:32px;padding:2px 20px 20px"><div style="position:relative;padding-top:26px;display:flex;flex-direction:column">${seek}${go()}<div style="margin:8px 0 14px">${vol()}</div><div style="margin-top:auto">${end()}</div></div><div><div class="row" style="margin-bottom:10px;align-items:flex-start"><div class="sp">${good}</div></div>${lgKey}<div style="margin-top:6px">${faces()}</div></div></div></div>`,
T2_send:()=>`<div class="sheet"><div class="row head"><h3 class="sp">Send to TV</h3>${ib('again','Look for TVs again')}${X}</div>
 <div class="into" style="grid-template-columns:172px 1fr;margin:8px -16px 0 0">${tv('068','172px')}<div class="tl" style="padding-top:6px">${cv(96,{sent:0,made:19,subs:1,hill:62,pill:15,fade:1,still:1,empty:'Frames start when you play'})}${ax('')}</div></div>
 <div class="row" style="margin:14px 0 4px"><div class="sp"><b style="display:block;font-size:19px;line-height:24px;font-weight:600">LG webOS TV</b><span class="q">Used last time</span></div></div>
 <div class="shelf" style="margin:10px -8px 14px">${mini('','Freebox Player POP')}${mini('cast','Chromecast','or AirPlay')}</div>${shut()}<div style="margin:14px 0">${ver('ok','Ready to play','French voices are made for the first 19 s')}</div><button class="btn p" style="width:100%;height:54px">${i('play')}Play on LG webOS TV</button></div>`,
T3_phone:(on)=>tall(`${head()}<div class="over" style="width:352px;margin:0 auto">${tvOver('352px',cv(62,{...LG,hill:36,pill:12,on:1,now:1}))}</div><div style="margin-top:10px">${lgKey}</div>
 <div style="margin-top:8px">${seek}</div><div style="margin-bottom:2px">${go()}</div>${vol()}<div class="roll">${faces(on)}</div><div style="padding-top:10px">${end()}</div>`),
T3_desk:()=>`<div class="pop" style="left:320px;bottom:16px;width:800px">${head('padding:12px 12px 10px 20px;min-height:0')}<div style="display:grid;grid-template-columns:420px 1fr;gap:26px;padding:0 20px 20px"><div><div class="over">${tvOver('420px',cv(76,{...LG,hill:46,pill:14,on:1,now:1}))}</div><div style="margin-top:14px">${seek}${go()}<div style="margin-top:6px">${vol()}</div></div></div>
 <div style="display:flex;flex-direction:column">${good}<div style="margin:8px 0 4px">${lgKey}</div>${faces()}<div style="margin-top:auto;padding-top:14px">${end()}</div></div></div></div>`,
}
function tvOver(w,c){return`<div class="tv" style="width:${w}"><div class="scr">${img('104')}<div class="shade"></div><div class="hud" style="bottom:7px">${c}${ax()}</div></div><div class="neck"></div><div class="base"></div></div>`}
Object.assign(S,T,{T1_sound:()=>T.T1_phone('s'),T3_sound:()=>T.T3_phone('s')})
const tcard=(n,c,o,k,v,acts,cap)=>`<figure><div class="card t"><div class="into" style="margin-right:-16px">${tv(n,'150px',{c})}<div class="tl" style="padding-top:5px">${cv(84,{hill:54,pill:13,fade:1,...o})}${ax('')}</div></div>${k}${v}<div class="acts" style="margin-top:auto">${acts}</div></div><figcaption>${cap}</figcaption></figure>`
Object.assign(PAGES,{
t1:()=>`<section class="case"><div class="pair">${phone('T1_phone','cast','Phone. The Playback graph under the TV, unchanged.')}${phone('T1_sound','cast','On Sound. Subtitles and Balance need a scroll here.')}</div></section><section class="case">${desk('T1_desk','cast','Desktop. The right half is your Playback panel, graph included.',[290,250,860,650])}</section>`,
t2:()=>`<section class="case"><div class="pair">${phone('T2_send','send','Send. Voices already made wait outside the TV.')}${phone('T2_phone','cast','On the TV. The next 30 seconds run into the screen, so its edge is Now. Tap Sound: all of it fits.')}</div></section><section class="case">${desk('T2_desk','cast','Desktop.',[290,240,860,660])}</section>`,
t3:()=>`<section class="case"><div class="pair">${phone('T3_phone','cast','Phone. The graph sits over the picture, so the TV can be larger.')}${phone('T3_sound','cast','On Sound. Balance needs a scroll.')}</div></section><section class="case">${desk('T3_desk','cast','Desktop.',[290,290,860,610])}</section>`,
ts:()=>`<section class="case"><div class="states">
${tcard('068','off',{sent:0,made:6,subs:1,still:1,empty:'Drawing the first frames'},key(['km','Voices <b>6 s</b> made']),ver('cast','Waiting for the TV to start','French voices are ready for the first lines.'),`<button class="btn">Cancel</button>`,'Starting. The TV stays dark until it plays.')}
${tcard('104','',{sent:5,made:60,subs:1,low:1},key(['kf','Frames <b>5 s</b> on the TV'],['km','Voices <b>60 s</b> made']),ver('warn','48 fps is falling behind','Drawn 0.8× as fast as it plays. It will pause soon.'),`<button class="btn y">Use 24 fps</button>`,'Frames run out. The hill shrinks towards the TV, and one button fixes it.')}
${tcard('104','',{sent:18,made:3,subs:1},key(['kf','Frames <b>18 s</b> on the TV'],['km','Voices <b>3 s</b> made']),ver('warn','French voices are late','You hear Japanese where a phrase is grey.'),`<button class="btn">Keep Japanese, with French subtitles</button>`,'Voices run out. Grey phrases are the ones not made yet.')}
${tcard('104','',{sent:22,made:0,plain:1,empty:'Original frames'},key(['kw','Video <b>22 s</b> on the TV']),ver('ok','Playing well','Original picture and sound'),'','No AI. The same place, quiet.')}
${tcard('104','',{sent:12,drawn:24,made:83,subs:1},key(['kf','Frames <b>12 s</b> sent, <b>24 s</b> drawn'],['km','Voices <b>83 s</b> made']),ver('ok','Playing well','Frames and voices are made faster than they play'),'','On a Chromecast. It also shows what is drawn and not sent yet.')}
${tcard('104','off',{sent:18,made:83,subs:1,still:1,dim:1},key(['kf','Frames <b>18 s</b> on the TV'],['km','Voices <b>83 s</b> made']),ver('cast','The TV stopped answering','It holds 18 s, so it may still be playing.'),`<button class="btn">${i('back')}Watch here</button><button class="btn stop">${i('stop')}Stop</button>`,'Lost for a moment. The graph stops where it was.')}
</div></section>`})
//--- page
{const still=matchMedia('(prefers-reduced-motion: reduce)').matches,WIN=30
// Phrases as people say them, repeated every 43 s.
const said=[[0,3.2],[4,.8],[5.6,2.6],[9.2,1],[11.4,3.6],[16.4,.9],[18.300,3],[22.600,1.700],[25.500,4],[31,1.200],[33.400,2.900],[37.600,3.600]]
const ease=x=>x*x*(3-2*x),step=(d,r)=>ease(Math.max(0,Math.min(1,(d+r)/(2*r))))
const all=[...document.querySelectorAll('canvas.ai')].map(c=>({c,o:JSON.parse(c.dataset.ai),seen:true}))
const io=new IntersectionObserver(es=>es.forEach(e=>{const a=all.find(a=>a.c===e.target);if(a)a.seen=e.isIntersecting}));all.forEach(a=>io.observe(a.c))
function paint({c,o},t){const w=c.offsetWidth,h=c.offsetHeight,d=Math.min(3,devicePixelRatio*1.5);if(!w)return
 if(c.width!==Math.round(w*d)){c.width=Math.round(w*d);c.height=Math.round(h*d)}
 const g=c.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);if(o.dim)g.globalAlpha=.45
 const now=o.still?0:t,k=(now%4)/4,inch=o.sent?2-4*k+4*ease(Math.max(0,Math.min(1,(k-.88)/.12))):0
 const x=s=>s/WIN*w,sent=o.sent?Math.max(1.5,o.sent+inch*(o.low?.3:.6)):0,H=o.hill,r=w*.048
 const ai=g.createLinearGradient(0,0,w,0);ai.addColorStop(0,'#7c3aed');ai.addColorStop(1,'#db2777')
 const hill=(to,paintIt)=>{g.beginPath();g.moveTo(-2,H);for(let p=-2;p<=w;p+=1.5){g.lineTo(p,H-(H-2)*(1-step(p-x(to),r)))}g.lineTo(w,H);paintIt()}
 if(!o.plain&&o.drawn)hill(o.drawn+inch*.6,()=>{g.fillStyle='rgb(217 70 239/.13)';g.fill();g.strokeStyle='#d946ef';g.lineWidth=1.4;g.stroke()})
 if(!o.plain&&sent)hill(sent,()=>{g.fillStyle=ai;if(o.on)g.globalAlpha=.88;g.fill();g.globalAlpha=o.dim?.45:1})
 g.fillStyle=o.on?'rgb(230 234 238/.34)':'rgb(230 234 238/.2)';g.fillRect(0,H,w,3);g.fillStyle='rgb(230 234 238/.78)';g.fillRect(0,H,x(sent),3)
 const lane=(y,ph,dub)=>{for(let n=Math.floor(now/43)-1;n<=Math.floor((now+WIN)/43);n++)for(const[a,l]of said){const s=n*43+a-now,e=s+l;if(e<0||s>WIN)continue
  const X=x(s),W=Math.max(5,x(l)-2),pill=q=>{g.beginPath();g.roundRect(X+q,y+q,W-2*q,ph-2*q,Math.min(ph,W)/2-q)}
  const part=(f,to,fn)=>{const A=Math.max(X,x(f)),B=Math.min(X+W,x(to));if(B<=A)return;g.save();g.beginPath();g.rect(A,y,B-A,ph);g.clip();fn();g.restore()}
  const made=o.plain?0:o.made,held=Math.min(sent,made)
  part(made,99,()=>{pill(0);g.fillStyle='rgb(227 232 237/.26)';g.fill()})
  part(held,made,()=>{pill(.7);g.fillStyle='rgb(217 70 239/.13)';g.fill();g.strokeStyle='#d946ef';g.lineWidth=1.4;g.stroke()})
  part(-9,held,()=>{pill(0);g.fillStyle=ai;g.fill()})}}
 lane(H+8,o.pill);if(o.subs)lane(H+8+o.pill+4,3)
 if(o.empty){g.fillStyle='oklch(80% .012 240)';g.font=`12px ${getComputedStyle(document.body).fontFamily}`;g.textAlign='center';g.fillText(o.empty,w/2,H/2+4)}
 if(o.fade){g.globalCompositeOperation='destination-in';const f=g.createLinearGradient(0,0,w,0);f.addColorStop(0,'#000');f.addColorStop(.86,'#000');f.addColorStop(1,'rgb(0 0 0/.0)');g.fillStyle=f;g.fillRect(0,0,w,h);g.globalCompositeOperation='source-over'}
 if(o.now){g.globalAlpha=1;g.fillStyle='#fff';g.fillRect(0,0,2,h)}}
const two=n=>String(n).padStart(2,'0'),clock=s=>`${Math.floor(s/60)}:${two(Math.floor(s%60))}`
let t0=performance.now(),sec=-1
const frame=()=>{const t=(performance.now()-t0)/1000;all.forEach(a=>{if(a.seen&&!(a.o.still&&a.done)){paint(a,t);a.done=1}})
 if(Math.floor(t)!==sec){sec=Math.floor(t);document.querySelectorAll('[data-t]').forEach(e=>e.textContent=clock(+e.dataset.t+sec));document.querySelectorAll('[data-left]').forEach(e=>e.textContent=clock(+e.dataset.left-sec)+' left')}
 if(!still)requestAnimationFrame(frame)}
frame();addEventListener('resize',()=>all.forEach(a=>{a.done=0;if(still)paint(a,0)}))}
