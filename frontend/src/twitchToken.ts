/**
 * Pasted in the address bar on twitch.tv: opens a dialog there whose button copies
 * the signed-in session's `auth-token` cookie.
 *
 * It lacks its leading "j" on purpose: browsers strip "javascript:" from pasted
 * text, so the user types the j. Without it the line also runs in the console,
 * where "avascript:" is just a label. Avoid % and #, which mean something in a URL.
 */
export const TWITCH_TOKEN_SNIPPET = 'avascript:' + [
  '(()=>{',
  'const t=(document.cookie.match(/(?:^|; )auth-token=([^;]+)/)||[])[1];',
  "const d=document.createElement('dialog'),p=document.createElement('p'),b=document.createElement('button');",
  "d.style.cssText='margin:auto;padding:24px;border:0;border-radius:12px;background:rgb(24,24,27);color:white;font:16px sans-serif;text-align:center';",
  "p.style.cssText='margin:0 0 16px';",
  "b.style.cssText='padding:10px 20px;border:0;border-radius:8px;background:rgb(145,71,255);color:white;font:600 16px sans-serif;cursor:pointer';",
  "p.textContent=t?'Your Twitch token is ready. Paste it into sestudio.':'No token here. Sign in on twitch.tv, then paste this again.';",
  "b.textContent=t?'Copy token':'Close';",
  "b.onclick=()=>t?navigator.clipboard.writeText(t).then(()=>{b.textContent='Copied';setTimeout(()=>d.close(),900)},()=>prompt('Copy your token',t)):d.close();",
  'd.onclose=()=>d.remove();',
  'd.append(p,b);document.body.append(d);d.showModal()',
  '})()',
].join('')
