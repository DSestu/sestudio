// node build.js [folder]: writes index.html here, and with a folder each page alone there, with absolute image paths.
const fs=require('fs'),path=require('path'),here=__dirname,out=process.argv[2]
const css=['mock.css','timeline.css'].map(f=>fs.readFileSync(here+'/'+f,'utf8')).join(''),[parts,live]=['mock.js','timeline.js'].map(f=>fs.readFileSync(here+'/'+f,'utf8').split('//--- page\n')).reduce(([a,b],[c,d])=>[a+c,b+d])
const PAGES=new Function(parts+';return PAGES')()
const doc=(body,extra='')=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Casting redesign</title><style>${css}${extra}</style></head><body><div id="root">${body}</div><script>${live}</script></body></html>`
const names={a:'A. The TV itself',b:'B. One panel',c:'C. Film strip',s:'When something goes wrong (drawn in A)'}
const names2={t2:'A2. Into the TV',t1:'A1. As in Playback',t3:'A3. On the picture',ts:'What the timeline shows (drawn in A2)'}
// index.html carries its pictures, each once, so it opens anywhere.
const pics=Object.fromEntries(fs.readdirSync(here+'/img').map(f=>[f.slice(0,-4),'data:image/jpeg;base64,'+fs.readFileSync(here+'/img/'+f,'base64')]))
const carry=html=>html.replace(/url\(img\/([\w-]+)\.jpg\)/g,'var(--i-$1)').replace(/src="img\/([\w-]+)\.jpg"/g,'data-i="$1"').replace('</style>',`:root{${Object.entries(pics).map(([k,v])=>`--i-${k}:url(${v})`).join(';')}}</style>`).replace('</body>',`<script>{const c=getComputedStyle(document.documentElement);document.querySelectorAll('[data-i]').forEach(e=>e.src=c.getPropertyValue('--i-'+e.dataset.i).trim().slice(4,-1).replace(/^"|"$/g,''))}</script></body>`)
for(const [file,set] of [['index',names],['timeline',names2]])fs.writeFileSync(`${here}/${file}.html`,carry(doc(Object.keys(set).map(k=>`<h2>${set[k]}</h2>${PAGES[k]()}`).join(''),'body{background:#0b1015;padding:24px;max-width:1500px;margin:auto}h2{font-size:22px;margin:32px 0 14px;color:#e4e9ee}')))
if(out)for(const k in {...names,...names2})fs.writeFileSync(path.join(out,k+'.html'),doc(PAGES[k]()).replaceAll('img/',here+'/img/'))
