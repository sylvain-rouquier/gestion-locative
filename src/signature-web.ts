// Pages de signature (LIFE-225) : /signer/<jeton> (lecture, code, signature), sans compte ni ressource externe.
import { CONSENTEMENT } from "./domain/signature.js";
import { POLICES } from "./polices.js";
import { type Client, type Demande, type Signataire, SignatureError, Signatures } from "./signature.js";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ENTETES = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'self'; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

export const client = (r: Request): Client => ({ ip: r.headers.get("cf-connecting-ip"), ua: r.headers.get("user-agent")?.slice(0, 300) ?? null });

const STYLE = `@font-face{font-family:Manuscrite;src:url(/signer/police.ttf) format("truetype");font-display:block}
:root{color-scheme:light dark;--bg:#f3f4f6;--fg:#111827;--muted:#6b7280;--card:#fff;--line:#e5e7eb;--accent:#1e3a8a;--accent-fg:#fff;--soft:#eef2ff;--err:#b91c1c;--ok:#047857;--shadow:0 1px 2px rgba(16,24,40,.06),0 4px 16px rgba(16,24,40,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--fg:#e5e7eb;--muted:#9ca3af;--card:#171a21;--line:#2a2f3a;--accent:#93b4ff;--accent-fg:#0f1115;--soft:#1c2333;--err:#fca5a5;--ok:#6ee7b7;--shadow:none}}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--bg);color:var(--fg);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
header{background:var(--card);border-bottom:1px solid var(--line)}header .in{max-width:780px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px}
header svg{flex:none}header .sub{margin-left:auto;color:var(--muted);font-weight:500;font-size:13px}
main{max-width:780px;margin:0 auto;padding:20px 16px 48px}
.titre{margin:4px 0 18px}.titre h1{font-size:24px;line-height:1.25;margin:0 0 8px;letter-spacing:-.01em}
.chip{display:inline-flex;align-items:center;gap:6px;background:var(--soft);color:var(--accent);border-radius:999px;padding:4px 12px;font-size:13px;font-weight:600}
section{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;margin:14px 0;box-shadow:var(--shadow)}
h2{font-size:17px;margin:0 0 4px;display:flex;align-items:center;gap:10px}
.n{width:26px;height:26px;border-radius:50%;background:var(--accent);color:var(--accent-fg);display:inline-grid;place-items:center;font-size:13px;flex:none}
p{margin:8px 0}.muted{color:var(--muted);font-size:14px}
iframe{width:100%;height:68vh;border:1px solid var(--line);border-radius:12px;background:#fff;margin-top:12px}
button,a.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 18px;border-radius:12px;border:1px solid var(--accent);font:inherit;font-weight:600;cursor:pointer;background:var(--accent);color:var(--accent-fg);min-height:46px;text-decoration:none}
button.sec,a.btn.sec{background:transparent;color:var(--accent);border-color:var(--line)}button:disabled{opacity:.5;cursor:default}
button.large{width:100%;font-size:17px;min-height:52px}
input[type=text]{font:inherit;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--fg);width:100%}
input:focus,button:focus-visible,a:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 35%,transparent);outline-offset:1px}
input.otp{font-size:26px;letter-spacing:.45em;text-align:center;max-width:240px;font-variant-numeric:tabular-nums}
.tabs{display:inline-flex;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:4px;gap:4px;margin:10px 0 12px}
.tabs button{min-height:38px;padding:6px 16px;border:0;background:transparent;color:var(--muted);font-weight:600}
.tabs button[aria-selected=true]{background:var(--card);color:var(--fg);box-shadow:var(--shadow)}
.cadre{position:relative;border:1px solid var(--line);border-radius:14px;background:#fff;overflow:hidden}
.cadre .lbl{position:absolute;left:14px;top:10px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#1e3a8a}
.cadre .ligne{position:absolute;left:24px;right:24px;bottom:42px;border-top:1px solid #d1d5db}
.cadre .x{position:absolute;left:12px;bottom:46px;color:#9ca3af;font-size:18px}
canvas{width:100%;height:190px;display:block;touch-action:none}
label.f{display:block;font-size:14px;font-weight:600;margin:0 0 6px}
label.c{display:flex;gap:12px;align-items:flex-start;margin:16px 0;font-size:14px;color:var(--muted)}label.c input{width:22px;height:22px;flex:none;margin-top:1px;accent-color:var(--accent)}
.msg{min-height:1.4em;font-weight:600;font-size:14px}.err{color:var(--err)}.ok{color:var(--ok)}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.pied{color:var(--muted);font-size:12px;text-align:center;margin-top:24px}
.fini{text-align:center;padding:36px 20px}.fini .rond{width:56px;height:56px;border-radius:50%;background:var(--soft);display:grid;place-items:center;margin:0 auto 12px}
@media (max-width:640px){iframe{display:none}.titre h1{font-size:21px}section{padding:16px}}`;

const CADENAS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const entete = `<header><div class="in">${CADENAS}<span>Signature électronique</span><span class="sub">Sylvain Rouquier · Toulouse</span></div></header>`;
const tete = (titre: string) =>
  `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title><style>${STYLE}</style>${entete}`;

function fin(titre: string, texte: string, status = 200): Response {
  return new Response(`${tete(titre)}<main><section class="fini"><h1>${esc(titre)}</h1><p class="muted">${esc(texte)}</p></section></main>`, { status, headers: ENTETES });
}

export function pageSignature(jeton: string, d: Demande, s: Signataire): string {
  const base = `/signer/${jeton}`;
  return `${tete(`Signature — ${d.objet}`)}
<main>
<div class="titre"><h1>${esc(d.objet)}</h1><span class="chip">${esc(s.nom)} · ${s.role === "bailleur" ? "bailleur" : "locataire"}</span></div>
<section><h2><span class="n">1</span>Lis le document</h2>
<p class="muted">Prends le temps de tout lire avant de signer.</p>
<a class="btn sec" href="${base}/document" target="_blank" rel="noopener">Ouvrir le document (PDF)</a>
<iframe src="${base}/document" title="Document à signer"></iframe></section>
<section><h2><span class="n">2</span>Reçois ton code</h2>
<p class="muted">Un code à 6 chiffres part à ton adresse e-mail. Il reste valable 10 minutes.</p>
<div class="row"><button id="code" class="sec" type="button">Recevoir mon code</button><span id="m1" class="msg" role="status"></span></div>
<p style="margin-top:14px"><label class="f" for="c">Code reçu par mail</label><input id="c" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="••••••"></p></section>
<section><h2><span class="n">3</span>Adopte ta signature</h2>
<div class="tabs" role="tablist"><button id="t-ecr" role="tab" aria-selected="true" type="button">Écrire</button><button id="t-des" role="tab" aria-selected="false" type="button">Dessiner</button></div>
<div id="p-ecr"><label class="f" for="nom">Ton nom</label><input id="nom" type="text" value="${esc(s.nom)}" autocomplete="name" maxlength="60"></div>
<p id="p-des" class="muted" hidden>Dessine ta signature dans le cadre, au doigt ou à la souris.</p>
<div class="cadre" style="margin-top:12px"><span class="lbl">Signé électroniquement par</span><span class="x">×</span><span class="ligne"></span><canvas id="pad" aria-label="Aperçu de la signature"></canvas></div>
<div class="row" style="margin-top:10px"><button id="eff" class="sec" type="button" hidden>Effacer</button></div>
<label class="c"><input id="ok" type="checkbox"><span>${esc(CONSENTEMENT)}</span></label>
<button id="go" class="large" type="button">${CADENAS} Signer le document</button>
<p id="m2" class="msg" role="status" style="text-align:center"></p></section>
<p class="pied">Signature électronique simple (art. 1367 du code civil). Le document signé et son dossier de preuve te sont envoyés par mail.</p>
</main>
<script>
const base=${JSON.stringify(base)};
const $=id=>document.getElementById(id);
const dire=(el,t,ok)=>{el.textContent=t;el.className='msg '+(ok?'ok':'err')};
async function post(url,body){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'Erreur, réessaie.');return j}
$('code').onclick=async()=>{$('code').disabled=true;try{const j=await post(base+'/code');dire($('m1'),'Code envoyé à '+j.email+'.',true);$('c').focus()}catch(e){dire($('m1'),e.message)}setTimeout(()=>$('code').disabled=false,60000)};
const cv=$('pad'),ctx=cv.getContext('2d');let trace=false,vide=true,mode='ecr',W=0,H=0;
function prep(){const r=cv.getBoundingClientRect(),k=window.devicePixelRatio||1;W=r.width;H=r.height;cv.width=W*k;cv.height=H*k;ctx.setTransform(k,0,0,k,0,0);ctx.clearRect(0,0,W,H);ctx.lineWidth=2.4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#0b1b4d';ctx.fillStyle='#0b1b4d'}
function ecrire(){prep();const t=$('nom').value.trim();vide=!t;if(!t)return;let sz=Math.min(64,H*0.42);ctx.textBaseline='alphabetic';do{ctx.font=sz+'px Manuscrite';sz-=2}while(ctx.measureText(t).width>W-60&&sz>18);ctx.fillText(t,34,H-52)}
function choisir(m){mode=m;$('t-ecr').setAttribute('aria-selected',m==='ecr');$('t-des').setAttribute('aria-selected',m==='des');$('p-ecr').hidden=m!=='ecr';$('p-des').hidden=m!=='des';$('eff').hidden=m!=='des';m==='ecr'?ecrire():(prep(),vide=true)}
$('t-ecr').onclick=()=>choisir('ecr');$('t-des').onclick=()=>choisir('des');$('nom').oninput=()=>mode==='ecr'&&ecrire();
document.fonts.load('48px Manuscrite').then(()=>mode==='ecr'&&ecrire(),()=>mode==='ecr'&&ecrire());
window.addEventListener('resize',()=>mode==='ecr'?ecrire():prep());
const pt=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
cv.addEventListener('pointerdown',e=>{if(mode!=='des')return;trace=true;cv.setPointerCapture(e.pointerId);const[x,y]=pt(e);ctx.beginPath();ctx.moveTo(x,y)});
cv.addEventListener('pointermove',e=>{if(!trace)return;const[x,y]=pt(e);ctx.lineTo(x,y);ctx.stroke();vide=false});
['pointerup','pointercancel'].forEach(t=>cv.addEventListener(t,()=>trace=false));
$('eff').onclick=()=>{prep();vide=true};
choisir('ecr');
$('go').onclick=async()=>{const code=$('c').value.trim();if(!/^\\d{6}$/.test(code))return dire($('m2'),'Saisis le code à 6 chiffres reçu par mail.');if(vide)return dire($('m2'),mode==='ecr'?'Écris ton nom.':'Dessine ta signature.');if(!$('ok').checked)return dire($('m2'),'Coche la case pour confirmer.');
$('go').disabled=true;dire($('m2'),'Signature en cours…',true);
try{const j=await post(base+'/signer',{code,image:cv.toDataURL('image/png'),consentement:true});document.querySelector('main').innerHTML='<section class="fini"><div class="rond"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12l5 5L20 7"/></svg></div><h1>C\\u2019est signé.</h1><p class="muted">'+(j.termine?'Tout le monde a signé : ton exemplaire part par mail, avec le dossier de preuve.':'Merci. Le document part maintenant à l\\u2019autre signataire ; tu recevras ton exemplaire signé par mail.')+'</p></section>';scrollTo(0,0)}catch(e){dire($('m2'),e.message);$('go').disabled=false}};
</script>`;
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Routes /signer/<jeton>[/document|/code|/signer]. */
export async function signatureRoute(request: Request, url: URL, sig: Signatures): Promise<Response> {
  const [, , jeton, action] = url.pathname.split("/");
  const now = new Date();
  const cl = client(request);
  const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
  if (jeton === "police.ttf")
    return new Response(POLICES.script ?? null, { status: POLICES.script ? 200 : 404, headers: { "content-type": "font/ttf", "cache-control": "public, max-age=604800, immutable" } });
  try {
    if (request.method === "GET" && !action) {
      const r = await sig.parJeton(jeton ?? "", now);
      if (!r) return fin("Lien inconnu", "Ce lien n'existe pas ou a été remplacé par un plus récent. Regarde le dernier mail reçu.", 404);
      const { demande: d, signataire: s } = r;
      if (s.statut === "signe") return fin("Déjà signé", "Tu as déjà signé ce document. Ton exemplaire arrive par mail quand tout le monde a signé.");
      if (d.statut !== "en_cours") return fin("Demande fermée", d.statut === "signe" ? "Ce document est signé." : "Cette demande de signature n'est plus ouverte.");
      await sig.ouvert(d, s, now, cl);
      return new Response(pageSignature(jeton!, d, s), { headers: ENTETES });
    }
    if (request.method === "GET" && action === "document") {
      const r = await sig.parJeton(jeton ?? "", now);
      if (!r || r.demande.statut !== "en_cours" || r.signataire.statut !== "invite") return new Response("Lien inconnu ou fermé.", { status: 404 });
      const { data } = await sig.document(r.demande);
      return new Response(data, { headers: { "content-type": "application/pdf", "content-disposition": "inline", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "SAMEORIGIN" } });
    }
    if (request.method === "POST" && action === "code") return json(await sig.envoyerCode(jeton ?? "", now, cl));
    if (request.method === "POST" && action === "signer") {
      const body = (await request.json().catch(() => ({}))) as { code?: unknown; image?: unknown; consentement?: unknown };
      const img = typeof body.image === "string" && body.image.startsWith("data:image/png;base64,") ? b64(body.image.slice(22)) : new Uint8Array();
      return json(await sig.signer(jeton ?? "", { code: String(body.code ?? ""), image: img, consentement: body.consentement === true }, now, cl));
    }
    return new Response("not found", { status: 404 });
  } catch (e) {
    if (e instanceof SignatureError) return json({ code: e.code, message: e.message }, 400);
    console.error("signature", (e as Error).message);
    return json({ code: "INTERNE", message: "Erreur interne, réessaie dans un instant." }, 500);
  }
}
