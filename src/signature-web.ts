// Pages de signature (LIFE-225) : /signer/<jeton> (lecture, code, signature), sans compte ni ressource externe.
import { CONSENTEMENT } from "./domain/signature.js";
import { type Client, type Demande, type Signataire, SignatureError, Signatures } from "./signature.js";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ENTETES = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

export const client = (r: Request): Client => ({ ip: r.headers.get("cf-connecting-ip"), ua: r.headers.get("user-agent")?.slice(0, 300) ?? null });

const STYLE = `:root{color-scheme:light dark;--bg:#f6f5f2;--fg:#1d1c1a;--muted:#6b6862;--card:#fff;--line:#dedbd4;--accent:#1f5f4a;--err:#a3261c;--ok:#1f5f4a}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#eceae5;--muted:#a19d95;--card:#201f1d;--line:#34322e;--accent:#6cc4a1;--err:#f08a80;--ok:#6cc4a1}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,sans-serif;padding:16px}
main{max-width:760px;margin:0 auto}h1{font-size:22px;margin:8px 0 4px}p{margin:8px 0}.muted{color:var(--muted)}
section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px;margin:14px 0}
h2{font-size:17px;margin:0 0 8px}iframe{width:100%;height:70vh;border:1px solid var(--line);border-radius:10px;background:#fff}
button{padding:12px 16px;border-radius:10px;border:1px solid var(--accent);font:inherit;font-weight:600;cursor:pointer;background:var(--accent);color:var(--bg);min-height:44px}
button.sec{background:transparent;color:var(--fg);border-color:var(--line);font-weight:500}button:disabled{opacity:.5;cursor:default}
input[type=text]{font:inherit;font-size:22px;letter-spacing:6px;padding:10px;width:9em;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg)}
canvas{width:100%;height:180px;border:1px dashed var(--muted);border-radius:10px;background:#fff;touch-action:none;display:block}
label.c{display:flex;gap:10px;align-items:flex-start;margin:14px 0}label.c input{width:22px;height:22px;flex:none;margin-top:2px}
.msg{min-height:1.5em;font-weight:600}.err{color:var(--err)}.ok{color:var(--ok)}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
a{color:var(--accent)}a.doc{display:inline-block;padding:12px 16px;border:1px solid var(--accent);border-radius:10px;font-weight:600;text-decoration:none}
@media (max-width:640px){iframe{display:none}}`;

function fin(titre: string, texte: string, status = 200): Response {
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title><style>${STYLE}</style><main><section><h1>${esc(titre)}</h1><p>${esc(texte)}</p></section></main>`, { status, headers: ENTETES });
}

function pageSignature(jeton: string, d: Demande, s: Signataire): string {
  const base = `/signer/${jeton}`;
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signature — ${esc(d.objet)}</title><style>${STYLE}</style>
<main>
<p class="muted">Signature électronique</p>
<h1>${esc(d.objet)}</h1>
<p class="muted">${esc(s.nom)} · ${s.role === "bailleur" ? "bailleur" : "locataire"}</p>
<section><h2>1. Lis le document</h2>
<p><a class="doc" href="${base}/document" target="_blank" rel="noopener">Ouvrir le document (PDF)</a></p>
<iframe src="${base}/document" title="Document à signer"></iframe></section>
<section><h2>2. Reçois ton code</h2>
<p class="muted">Un code à 6 chiffres part à ton adresse e-mail. Il marche 10 minutes.</p>
<div class="row"><button id="code" class="sec" type="button">Recevoir mon code</button><span id="m1" class="msg" role="status"></span></div></section>
<section><h2>3. Signe</h2>
<p><label for="c">Code reçu par mail</label><br><input id="c" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></p>
<p class="muted">Dessine ta signature dans le cadre, au doigt ou à la souris.</p>
<canvas id="pad" aria-label="Zone de signature"></canvas>
<div class="row" style="margin-top:8px"><button id="eff" class="sec" type="button">Effacer</button></div>
<label class="c"><input id="ok" type="checkbox"><span>${esc(CONSENTEMENT)}</span></label>
<div class="row"><button id="go" type="button">Signer le document</button><span id="m2" class="msg" role="status"></span></div></section>
</main>
<script>
const base=${JSON.stringify(base)};
const $=id=>document.getElementById(id);
const dire=(el,t,ok)=>{el.textContent=t;el.className='msg '+(ok?'ok':'err')};
async function post(url,body){const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'Erreur, réessaie.');return j}
$('code').onclick=async()=>{$('code').disabled=true;try{const j=await post(base+'/code');dire($('m1'),'Code envoyé à '+j.email+'.',true)}catch(e){dire($('m1'),e.message)}setTimeout(()=>$('code').disabled=false,60000)};
const cv=$('pad'),ctx=cv.getContext('2d');let trace=false,vide=true;
function taille(){const r=cv.getBoundingClientRect(),k=window.devicePixelRatio||1;cv.width=r.width*k;cv.height=r.height*k;ctx.scale(k,k);ctx.lineWidth=2.2;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#111';vide=true}
taille();window.addEventListener('resize',taille);
const pt=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
cv.addEventListener('pointerdown',e=>{trace=true;cv.setPointerCapture(e.pointerId);const[x,y]=pt(e);ctx.beginPath();ctx.moveTo(x,y)});
cv.addEventListener('pointermove',e=>{if(!trace)return;const[x,y]=pt(e);ctx.lineTo(x,y);ctx.stroke();vide=false});
['pointerup','pointercancel'].forEach(t=>cv.addEventListener(t,()=>trace=false));
$('eff').onclick=taille;
$('go').onclick=async()=>{const code=$('c').value.trim();if(!/^\\d{6}$/.test(code))return dire($('m2'),'Saisis le code à 6 chiffres reçu par mail.');if(vide)return dire($('m2'),'Dessine ta signature.');if(!$('ok').checked)return dire($('m2'),'Coche la case pour confirmer.');
$('go').disabled=true;dire($('m2'),'Signature en cours…',true);
try{const j=await post(base+'/signer',{code,image:cv.toDataURL('image/png'),consentement:true});document.querySelector('main').innerHTML='<section><h1>C\\u2019est signé.</h1><p>'+(j.termine?'Tout le monde a signé : ton exemplaire part par mail, avec le dossier de preuve.':'Merci. Le document part maintenant à l\\u2019autre signataire ; tu recevras ton exemplaire signé par mail.')+'</p></section>'}catch(e){dire($('m2'),e.message);$('go').disabled=false}};
</script>`;
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Routes /signer/<jeton>[/document|/code|/signer]. */
export async function signatureRoute(request: Request, url: URL, sig: Signatures): Promise<Response> {
  const [, , jeton, action] = url.pathname.split("/");
  const now = new Date();
  const cl = client(request);
  const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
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
