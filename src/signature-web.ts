// Pages de signature (LIFE-225, parcours refait en LIFE-232) : /signer/<jeton>.
// Parcours : accueil (accord pour signer électroniquement) → document affiché page par page avec la balise « Signer »
// posée dans la zone de signature → « Adopte ta signature » (nom en écriture manuscrite ou dessin) → « Terminer ».
// Le lecteur PDF (pdf.js) et les polices manuscrites sont servis par le Worker lui-même (/signer-assets/, wrangler.toml).
import { CONSENTEMENT, idSignature } from "./domain/signature.js";
import type { ZoneSignature } from "./domain/bail-pdf.js";
import { type Client, type Demande, type Signataire, SignatureError, Signatures } from "./signature.js";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ENTETES = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; font-src 'self' data: blob:; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'",
};
const ASSETS = "/signer-assets";

export const client = (r: Request): Client => ({ ip: r.headers.get("cf-connecting-ip"), ua: r.headers.get("user-agent")?.slice(0, 300) ?? null });

/** Styles d'écriture proposés pour la signature adoptée. */
const STYLES = [
  { id: "dancing", famille: "GL Dancing", fichiers: ["dancing-script-latin-600-normal", "dancing-script-latin-ext-600-normal"], poids: 600, taille: 1 },
  { id: "sacramento", famille: "GL Sacramento", fichiers: ["sacramento-latin-400-normal", "sacramento-latin-ext-400-normal"], poids: 400, taille: 1.12 },
  { id: "caveat", famille: "GL Caveat", fichiers: ["caveat-latin-600-normal", "caveat-latin-ext-600-normal"], poids: 600, taille: 1.05 },
  { id: "apple", famille: "GL Apple", fichiers: ["homemade-apple-latin-400-normal"], poids: 400, taille: 0.7 },
];
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";
const POLICES_CSS = STYLES.flatMap((s) =>
  s.fichiers.map((f) => `@font-face{font-family:"${s.famille}";font-weight:${s.poids};font-display:swap;src:url(${ASSETS}/${f}.woff2) format("woff2");unicode-range:${f.includes("-ext-") ? LATIN_EXT : LATIN}}`),
).join("");

const STYLE = `:root{color-scheme:light;--encre:#294078;--encre-f:#1d2f5c;--fond:#eceef3;--carte:#fff;--texte:#1c2333;--doux:#5d667a;--trait:#d9dde6;--or:#ffc93c;--or-f:#f2b705;--ok:#1a6b3d;--err:#b3261e}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--fond);color:var(--texte);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
button{font:inherit;cursor:pointer}button:disabled{cursor:default}[hidden]{display:none!important}
.bar{position:sticky;top:0;z-index:20;background:var(--encre);color:#fff;display:flex;align-items:center;gap:12px;padding:10px 16px;min-height:60px;box-shadow:0 1px 0 rgba(0,0,0,.18)}
.marque{display:flex;align-items:center;gap:10px;font-weight:600;font-size:15px;white-space:nowrap}.marque svg{flex:none}
.bar .mid{flex:1;min-width:0;font-size:14px;color:#dfe5f6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn{border:0;border-radius:8px;padding:11px 20px;font-weight:700;min-height:44px;background:var(--or);color:#1c2333;transition:background .15s,transform .15s,box-shadow .15s}
.btn:hover:not(:disabled){background:var(--or-f)}.btn:disabled{background:#8d99b8;color:#e4e8f3}
.btn.bleu{background:var(--encre);color:#fff}.btn.bleu:hover:not(:disabled){background:var(--encre-f)}.btn.bleu:disabled{background:#aab3c9;color:#fff}
.btn.plat{background:transparent;color:var(--encre);font-weight:600;border:1px solid var(--trait)}.btn.plat:hover{background:#f3f5f9}
.btn.pret{animation:pouls 1.6s ease-in-out infinite}@keyframes pouls{50%{box-shadow:0 0 0 7px rgba(255,201,60,.35)}}
:focus-visible{outline:3px solid #7fa2ff;outline-offset:2px}
.menu{position:relative}.menu>summary{list-style:none;color:#fff;font-size:14px;font-weight:600;padding:11px 12px;border-radius:8px;cursor:pointer;white-space:nowrap}.menu>summary::-webkit-details-marker{display:none}
.menu>summary:hover{background:rgba(255,255,255,.12)}.menu>div{position:absolute;right:0;top:calc(100% + 6px);background:#fff;color:var(--texte);border-radius:10px;box-shadow:0 10px 30px rgba(20,30,60,.25);min-width:250px;padding:6px;font-size:15px}
.menu a,.menu button{display:block;width:100%;text-align:left;background:none;border:0;padding:11px 12px;border-radius:7px;color:inherit;text-decoration:none}.menu a:hover,.menu button:hover{background:#f1f3f8}
.guide{position:sticky;top:60px;z-index:15;background:#fff;border-bottom:1px solid var(--trait);padding:10px 16px;font-size:15px;display:flex;align-items:center;justify-content:center;gap:10px;text-align:center}
.guide.ok{background:#e8f5ec;color:var(--ok);font-weight:600}
.centre{max-width:560px;margin:0 auto;padding:28px 16px 60px}
.carte{background:var(--carte);border-radius:14px;box-shadow:0 1px 2px rgba(20,30,60,.08),0 8px 24px rgba(20,30,60,.06);padding:28px}
.carte h1{font-size:22px;line-height:1.3;margin:0 0 6px}.carte p{margin:10px 0}.doux{color:var(--doux)}.petit{font-size:13px}
.fiche{display:flex;gap:14px;align-items:center;border:1px solid var(--trait);border-radius:10px;padding:14px;margin:18px 0}.fiche b{display:block}
.coche{display:flex;gap:12px;align-items:flex-start;margin:20px 0;cursor:pointer}.coche input{width:22px;height:22px;flex:none;margin:1px 0 0;accent-color:var(--encre)}
.large{width:100%}
#pages{max-width:900px;margin:0 auto;padding:20px 12px 120px}
.page{position:relative;background:#fff;box-shadow:0 1px 3px rgba(20,30,60,.18),0 6px 18px rgba(20,30,60,.08);margin:0 auto 16px}
.page canvas{display:block;width:100%;height:auto}.page .num{position:absolute;right:8px;bottom:-14px;font-size:11px;color:var(--doux)}
.balise{position:absolute;border:0;padding:0;background:rgba(255,201,60,.22);outline:2px dashed var(--or-f);border-radius:6px;display:flex;align-items:center;justify-content:center}
.balise span{background:var(--or);color:#1c2333;font-weight:800;border-radius:6px;padding:8px 16px;display:flex;align-items:center;gap:8px;box-shadow:0 2px 6px rgba(0,0,0,.2);font-size:clamp(11px,2.4vw,16px)}
.balise:hover span{background:var(--or-f)}.balise.flash{animation:flash 1s ease-in-out 2}@keyframes flash{50%{background:rgba(255,201,60,.6)}}
.cachet{position:absolute;container-type:size;border:1.5px solid var(--encre);border-radius:7px;background:#fff;padding:0;text-align:left;font-family:Georgia,"Times New Roman",serif;color:var(--texte);display:block}
button.cachet{cursor:pointer}button.cachet:hover{box-shadow:0 0 0 3px rgba(41,64,120,.18)}
.cachet .t{position:absolute;left:6%;top:5%;font-weight:700;color:var(--encre);font-size:7cqh;line-height:1;white-space:nowrap}
.cachet img{position:absolute;left:7%;top:17%;width:86%;height:53%;object-fit:contain;object-position:left center}
.cachet .n{position:absolute;left:6%;right:6%;bottom:16%;border-top:1px solid var(--trait);padding-top:1.5cqh;font-size:7.6cqh;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cachet .d{position:absolute;left:6%;right:4%;bottom:5%;font-size:6cqh;color:var(--doux);white-space:nowrap;overflow:hidden}
.flot{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:18;box-shadow:0 6px 20px rgba(20,30,60,.35);border-radius:999px;padding:13px 26px}
.charge{text-align:center;color:var(--doux);padding:60px 0}
dialog{border:0;border-radius:14px;padding:0;width:min(640px,calc(100vw - 20px));max-height:calc(100dvh - 20px);box-shadow:0 20px 60px rgba(10,20,50,.4);color:var(--texte)}dialog::backdrop{background:rgba(18,26,48,.55)}
.dlg{padding:24px;display:flex;flex-direction:column;gap:14px}.dlg h2{margin:0;font-size:21px}.dlg label.l{font-size:13px;color:var(--doux);display:block;margin-bottom:4px}
.nom{border:1px solid var(--trait);border-radius:8px;padding:10px 12px;background:#f6f7fa;font-weight:600}
.onglets{display:flex;gap:4px;border-bottom:1px solid var(--trait)}.onglets button{background:none;border:0;padding:10px 14px;font-weight:600;color:var(--doux);border-bottom:3px solid transparent;margin-bottom:-1px}
.onglets button[aria-selected=true]{color:var(--encre);border-color:var(--encre)}
.styles{display:grid;gap:8px;max-height:min(46dvh,330px);overflow:auto;padding:2px}
.styles label{min-width:0;overflow:hidden;display:flex;align-items:center;gap:14px;border:1.5px solid var(--trait);border-radius:10px;padding:6px 16px;min-height:70px;cursor:pointer}
.styles label:has(input:checked){border-color:var(--encre);background:#f2f5fc;box-shadow:0 0 0 1px var(--encre)}.styles input{accent-color:var(--encre);width:18px;height:18px;flex:none}
.styles label>span{flex:1;min-width:0;font-size:34px;line-height:1.25;color:#14213d;white-space:nowrap;overflow:hidden}.styles label>span>span{display:inline-block;transform-origin:left center}
#pad{width:100%;height:190px;border:1.5px solid var(--trait);border-radius:10px;background:#fff linear-gradient(#c9cfdc,#c9cfdc) no-repeat 5% 76%/90% 1px;touch-action:none;display:block}
.legal{font-size:12.5px;line-height:1.5;color:var(--doux);margin:0}.actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.msg{font-weight:600;color:var(--err);font-size:14px;min-height:1.4em}
.fin{text-align:center}.fin svg{margin:6px auto 10px;display:block}
@media (max-width:640px){.bar{padding:8px 10px;gap:6px}.marque b{display:none}.bar .mid{font-size:13px}.btn{padding:11px 16px}.carte{padding:22px 18px}#pages{padding:12px 6px 120px}.styles label>span{font-size:28px}.dlg{padding:18px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;

const LOGO = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="7" fill="#ffc93c"/><path d="M7 20.5c2.6-1 4.3-3.6 5.3-6.4.7-2 .4-4.3-.8-4.3-1.4 0-2 2.6-1.6 5.2.4 2.700 1.500 5 3.100 5 1.500 0 2.200-2.200 3-3.600.5 1.400 1.100 2.600 2.300 2.600 1.300 0 2.100-1 4.200-1.700" fill="none" stroke="#1d2f5c" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const COCHE = `<svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="36" fill="#e3f3e8"/><path d="M21 37.500 31.500 48 52 26" fill="none" stroke="#1a6b3d" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const coquille = (titre: string, corps: string, extra = "") =>
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title><style>${STYLE}${extra}</style></head><body>${corps}</body></html>`;
const barre = (milieu = "", droite = "") => `<header class="bar"><div class="marque">${LOGO}<b>Signature électronique</b></div><div class="mid">${milieu}</div>${droite}</header>`;

/** Page simple (lien inconnu, déjà signé, demande fermée), dans la même coquille que le parcours. */
function fin(titre: string, texte: string, status = 200, ok = false): Response {
  return new Response(coquille(titre, `${barre()}<main class="centre"><div class="carte fin">${ok ? COCHE : ""}<h1>${esc(titre)}</h1><p class="doux">${esc(texte)}</p></div></main>`), { status, headers: ENTETES });
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enB64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const dateCourte = (iso: string) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

export interface DonneesPage {
  base: string;
  nom: string;
  /** Le nom tel qu'on l'écrit à la main : « Loïc Dinguem-Nayal » plutôt que « Loïc DINGUEM-NAYAL ». */
  manuscrit: string;
  role: string;
  objet: string;
  consentement: string;
  /** Zone de signature du signataire dans le document (points PDF) ; absente : bouton « Signer » sous le document. */
  zone: ZoneSignature | null;
  /** Signatures déjà posées par les autres, montrées dans le document. */
  autres: { zone: ZoneSignature; nom: string; date: string; id: string; image: string }[];
  styles: { id: string; famille: string; poids: number; taille: number }[];
}

function pageSignature(p: DonneesPage): string {
  const corps = `${barre(
    esc(p.objet),
    `<details class="menu" id="menu"><summary>Autres actions ▾</summary><div><a href="${p.base}/document" target="_blank" rel="noopener">Ouvrir le PDF dans un onglet</a><a href="${p.base}/document?telecharger=1">Télécharger le PDF</a><button type="button" id="plustard">Terminer plus tard</button></div></details><button class="btn" id="terminer" type="button" hidden disabled>Terminer</button>`,
  )}
<main id="accueil" class="centre"><div class="carte">
<p class="doux petit" style="margin:0 0 6px">Sylvain Rouquier t'a envoyé un document</p>
<h1>Relis et signe ton document</h1>
<div class="fiche"><svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true"><path d="M3 1h19l9 9v29a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z" fill="#f2f5fc" stroke="#294078" stroke-width="1.500"/><path d="M22 1v9h9M8 19h18M8 25h18M8 31h11" fill="none" stroke="#294078" stroke-width="1.500"/></svg><div><b>${esc(p.objet)}</b><span class="doux petit">À signer par ${esc(p.nom)} · ${esc(p.role)}</span></div></div>
<label class="coche"><input type="checkbox" id="accord"><span>J'accepte d'utiliser des documents et des signatures électroniques.</span></label>
<button class="btn bleu large" id="continuer" type="button" disabled>Continuer</button>
<p class="doux petit" style="margin:16px 0 0">Tu vas relire le document en entier, puis signer d'un clic. Ton exemplaire signé arrive par mail.</p>
</div></main>
<div id="doc" hidden>
<div class="guide" id="guide" role="status">Relis le document, puis clique sur « Signer ».</div>
<div id="pages"><p class="charge" id="charge">Ouverture du document…</p></div>
<button class="btn flot" id="suivant" type="button" hidden>Commencer ↓</button>
</div>
<dialog id="adopter" aria-labelledby="adt"><div class="dlg">
<h2 id="adt">Adopte ta signature</h2>
<div><label class="l">Nom complet</label><div class="nom">${esc(p.nom)}</div></div>
<div class="onglets" role="tablist"><button type="button" role="tab" id="o-style" aria-selected="true">Choisir un style</button><button type="button" role="tab" id="o-dessin" aria-selected="false">Dessiner</button></div>
<div id="p-style" class="styles" role="radiogroup" aria-label="Style de signature">${p.styles.map((s, i) => `<label><input type="radio" name="style" value="${s.id}"${i === 0 ? " checked" : ""}><span style="font-family:'${s.famille}',cursive;font-weight:${s.poids}"><span style="font-size:${s.taille}em">${esc(p.manuscrit)}</span></span></label>`).join("")}</div>
<div id="p-dessin" hidden><canvas id="pad" aria-label="Zone de dessin de la signature"></canvas><div class="actions" style="margin-top:8px"><button class="btn plat" id="effacer" type="button">Effacer</button><span class="doux petit">Au doigt ou à la souris.</span></div></div>
<p class="legal">En cliquant sur « Adopter et signer », j'accepte que cette signature soit la représentation électronique de ma signature. ${esc(p.consentement)}</p>
<div class="actions"><button class="btn bleu" id="adopte" type="button">Adopter et signer</button><button class="btn plat" id="annuler" type="button">Annuler</button><span class="msg" id="m-adopt" role="alert"></span></div>
</div></dialog>
<dialog id="plus" aria-labelledby="plt"><div class="dlg"><h2 id="plt">Terminer plus tard</h2><p style="margin:0">Tu peux fermer cette page : rien n'est signé tant que tu n'as pas cliqué sur « Terminer ». Le lien reçu par mail te ramène ici quand tu veux.</p><div class="actions"><button class="btn bleu" type="button" id="plusok">Compris</button></div></div></dialog>
<main id="fin" class="centre" hidden><div class="carte fin">${COCHE}<h1>C'est signé</h1><p id="fintexte" class="doux"></p><p class="doux petit">Tu peux fermer cette page.</p></div></main>
<script type="module">
const P=${JSON.stringify(p).replace(/</g, "\\u003c")};
const $=id=>document.getElementById(id);
const ENCRE='#14213d';
let signature=null,baliseEl=null,envoi=false;

// ── Accueil ──
$('accord').onchange=()=>$('continuer').disabled=!$('accord').checked;
$('continuer').onclick=()=>{$('accueil').hidden=true;$('doc').hidden=false;$('terminer').hidden=false;window.scrollTo(0,0);ouvrir()};
$('plustard').onclick=()=>{$('menu').open=false;$('plus').showModal()};$('plusok').onclick=()=>$('plus').close();
document.addEventListener('click',e=>{if(!$('menu').contains(e.target))$('menu').open=false});

// ── Document ──
const place=(el,z,vp)=>{el.style.left=z.x/vp.w*100+'%';el.style.top=(vp.h-z.y-z.hauteur)/vp.h*100+'%';el.style.width=z.largeur/vp.w*100+'%';el.style.height=z.hauteur/vp.h*100+'%'};
function cachet(tag,o){const c=document.createElement(tag);c.className='cachet';if(tag==='button')c.type='button';
  const t=document.createElement('span');t.className='t';t.textContent='Signé électroniquement par :';const i=new Image();i.alt='Signature de '+o.nom;i.src=o.image;
  const n=document.createElement('span');n.className='n';n.textContent=o.nom;const d=document.createElement('span');d.className='d';d.textContent=o.date;c.append(t,i,n,d);return c}
function poserBalise(){if(!baliseEl)return;const h=baliseEl.parentNode,vp=baliseEl._vp;let n;
  if(signature){n=cachet('button',{nom:P.nom,image:signature.image,date:'Clique sur « Terminer » pour valider'});n.title='Changer de signature';n.setAttribute('aria-label','Ta signature. Cliquer pour la changer.')}
  else{n=document.createElement('button');n.type='button';n.className='balise';n.innerHTML='<span>Signer <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v10M3.500 8 8 12.500 12.500 8" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'}
  n._vp=vp;n.onclick=()=>adopter();if(P.zone)place(n,P.zone,vp);else{n.style.position='static';n.style.margin='0 auto 16px';n.style.width='min(340px,90%)';n.style.height='170px';n.style.display=signature?'block':'flex'}
  h.replaceChild(n,baliseEl);baliseEl=n;observer()}
let obs;function observer(){obs?.disconnect();if(signature){$('suivant').hidden=true;return}
  obs=new IntersectionObserver(es=>{$('suivant').hidden=es[0].isIntersecting;if(es[0].isIntersecting)$('suivant').textContent='Signer ↓'},{threshold:.6});obs.observe(baliseEl)}
$('suivant').onclick=()=>{baliseEl.scrollIntoView({behavior:'smooth',block:'center'});baliseEl.classList.add('flash');setTimeout(()=>baliseEl.classList.remove('flash'),2100)};
let ouvert=false;
async function ouvrir(){if(ouvert)return;ouvert=true;const boite=$('pages');
  try{const pdfjs=await import('${ASSETS}/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='${ASSETS}/pdf.worker.min.mjs';
    const pdf=await pdfjs.getDocument({url:P.base+'/document',isEvalSupported:false}).promise;const dpr=Math.min(window.devicePixelRatio||1,2.500);
    const larg=Math.min(boite.clientWidth-(innerWidth<=640?12:24),876);$('charge').remove();
    for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i),v1=page.getViewport({scale:1}),vp={w:v1.width,h:v1.height};
      const div=document.createElement('div');div.className='page';div.style.maxWidth=larg+'px';div.style.aspectRatio=vp.w+'/'+vp.h;
      const cv=document.createElement('canvas'),v=page.getViewport({scale:larg/v1.width*dpr});cv.width=Math.floor(v.width);cv.height=Math.floor(v.height);
      const num=document.createElement('span');num.className='num';num.textContent=i+' / '+pdf.numPages;div.append(cv,num);boite.append(div);
      for(const a of P.autres)if(a.zone.page===i-1){const c=cachet('div',{nom:a.nom,image:a.image,date:a.date+' · ID '+a.id});place(c,a.zone,vp);div.append(c)}
      if(P.zone&&P.zone.page===i-1){baliseEl=document.createElement('span');baliseEl._vp=vp;div.append(baliseEl)}
      await page.render({canvasContext:cv.getContext('2d'),viewport:v}).promise}
    if(!baliseEl){const d=document.createElement('div');baliseEl=document.createElement('span');baliseEl._vp={w:1,h:1};d.append(baliseEl);boite.append(d);P.zone=null}
  }catch(e){console.error(e);boite.innerHTML='';const d=document.createElement('div');d.className='carte';d.style.cssText='max-width:560px;margin:20px auto;text-align:center';
    d.innerHTML='<p>Le document ne s\\u2019affiche pas dans cette page.</p><p><a class="btn bleu" style="display:inline-block;text-decoration:none" target="_blank" rel="noopener" href="'+P.base+'/document">Ouvrir le document (PDF)</a></p><p class="doux petit">Relis-le, puis reviens signer ici.</p>';
    baliseEl=document.createElement('span');baliseEl._vp={w:1,h:1};P.zone=null;const h=document.createElement('div');h.append(baliseEl);boite.append(d,h)}
  poserBalise();$('suivant').hidden=false}

// ── Adopter sa signature ──
const dlg=$('adopter'),pad=$('pad'),ctx=pad.getContext('2d');let trace=false,vide=true,onglet='style';
function taillePad(){const r=pad.getBoundingClientRect(),k=window.devicePixelRatio||1;if(!r.width)return;pad.width=r.width*k;pad.height=r.height*k;ctx.scale(k,k);ctx.lineWidth=2.600;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=ENCRE;vide=true}
function choisir(o){onglet=o;$('o-style').setAttribute('aria-selected',o==='style');$('o-dessin').setAttribute('aria-selected',o==='dessin');$('p-style').hidden=o!=='style';$('p-dessin').hidden=o!=='dessin';$('m-adopt').textContent='';if(o==='dessin'&&vide)taillePad()}
$('o-style').onclick=()=>choisir('style');$('o-dessin').onclick=()=>choisir('dessin');
const pt=e=>{const r=pad.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
pad.addEventListener('pointerdown',e=>{trace=true;pad.setPointerCapture(e.pointerId);const[x,y]=pt(e);ctx.beginPath();ctx.moveTo(x,y);e.preventDefault()});
pad.addEventListener('pointermove',e=>{if(!trace)return;const[x,y]=pt(e);ctx.lineTo(x,y);ctx.stroke();vide=false});
['pointerup','pointercancel'].forEach(t=>pad.addEventListener(t,()=>trace=false));
$('effacer').onclick=taillePad;
function ajuster(){for(const e of document.querySelectorAll('#p-style label>span')){const i=e.firstElementChild;i.style.transform='';const k=e.clientWidth/i.offsetWidth;if(k<1)i.style.transform='scale('+k+')'}}
function adopter(){if(envoi)return;$('m-adopt').textContent='';dlg.showModal();if(onglet==='dessin'&&vide)taillePad();ajuster();document.fonts.ready.then(ajuster)}
$('annuler').onclick=()=>dlg.close();
/** Rogne les marges transparentes et renvoie un PNG. */
function rogner(cv){const c=cv.getContext('2d'),{width:w,height:h}=cv,d=c.getImageData(0,0,w,h).data;let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[(y*w+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(x1<0)return null;const m=6;x0=Math.max(0,x0-m);y0=Math.max(0,y0-m);x1=Math.min(w-1,x1+m);y1=Math.min(h-1,y1+m);
  let k=Math.min(1,1400/(x1-x0+1),500/(y1-y0+1));const o=document.createElement('canvas');o.width=Math.round((x1-x0+1)*k);o.height=Math.round((y1-y0+1)*k);
  o.getContext('2d').drawImage(cv,x0,y0,x1-x0+1,y1-y0+1,0,0,o.width,o.height);return o.toDataURL('image/png')}
async function ecrite(){const s=P.styles.find(x=>x.id===document.querySelector('input[name=style]:checked').value),px=Math.round(150*s.taille),f=s.poids+' '+px+'px "'+s.famille+'"';
  await document.fonts.load(f,P.manuscrit);const cv=document.createElement('canvas'),c=cv.getContext('2d');c.font=f;cv.width=Math.ceil(c.measureText(P.manuscrit).width+px*1.200);cv.height=Math.ceil(px*2.400);
  c.font=f;c.fillStyle=ENCRE;c.textBaseline='middle';c.fillText(P.manuscrit,px*.6,cv.height/2);return rogner(cv)}
$('adopte').onclick=async()=>{let image;
  if(onglet==='dessin'){if(vide)return $('m-adopt').textContent='Dessine ta signature dans le cadre.';image=rogner(pad)}else image=await ecrite();
  if(!image)return $('m-adopt').textContent='Signature vide, réessaie.';
  signature={image,mode:onglet};dlg.close();poserBalise();
  const t=$('terminer');t.disabled=false;t.classList.add('pret');const g=$('guide');g.className='guide ok';g.textContent='C\\u2019est prêt. Clique sur « Terminer » pour envoyer ta signature.'};

// ── Terminer ──
$('terminer').onclick=async()=>{if(!signature||envoi)return;envoi=true;const t=$('terminer'),g=$('guide');t.disabled=true;t.classList.remove('pret');t.textContent='Envoi…';
  try{const r=await fetch(P.base+'/signer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({image:signature.image,mode:signature.mode,consentement:$('accord').checked})});
    const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'Erreur, réessaie.');
    $('doc').hidden=true;t.hidden=true;$('menu').hidden=true;$('fin').hidden=false;window.scrollTo(0,0);
    $('fintexte').textContent=j.termine?'Tout le monde a signé. Ton exemplaire signé et son certificat de signature arrivent par mail.':'Merci. Le document part maintenant à l\\u2019autre signataire. Tu recevras ton exemplaire signé par mail dès que tout le monde aura signé.'}
  catch(e){envoi=false;t.disabled=false;t.textContent='Terminer';g.className='guide';g.style.color='var(--err)';g.textContent=e.message}};
</script>`;
  return coquille(`Signature — ${p.objet}`, corps, POLICES_CSS);
}

/** Routes /signer/<jeton>[/document|/signer]. */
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
      if (s.statut === "signe") return fin("Déjà signé", "Tu as déjà signé ce document. Ton exemplaire arrive par mail quand tout le monde a signé.", 200, true);
      if (d.statut !== "en_cours") return fin("Demande fermée", d.statut === "signe" ? "Ce document est signé." : "Cette demande de signature n'est plus ouverte.");
      await sig.ouvert(d, s, now, cl);
      return new Response(pageSignature(await donneesPage(jeton!, d, s, sig)), { headers: ENTETES });
    }
    if (request.method === "GET" && action === "document") {
      const r = await sig.parJeton(jeton ?? "", now);
      if (!r || r.demande.statut !== "en_cours" || r.signataire.statut !== "invite") return new Response("Lien inconnu ou fermé.", { status: 404 });
      const { fichier, data } = await sig.document(r.demande);
      const nom = fichier.nom_fichier.replace(/[^\w.\- ]/g, "_");
      return new Response(data, { headers: { "content-type": "application/pdf", "content-disposition": url.searchParams.has("telecharger") ? `attachment; filename="${nom}"` : "inline", "cache-control": "no-store", "x-robots-tag": "noindex", "x-frame-options": "SAMEORIGIN" } });
    }
    if (request.method === "POST" && action === "signer") {
      const body = (await request.json().catch(() => ({}))) as { image?: unknown; consentement?: unknown; mode?: unknown };
      const img = typeof body.image === "string" && body.image.startsWith("data:image/png;base64,") ? b64(body.image.slice(22)) : new Uint8Array();
      return json(await sig.signer(jeton ?? "", { image: img, consentement: body.consentement === true, mode: body.mode === "dessin" ? "dessin" : "style" }, now, cl));
    }
    return new Response("not found", { status: 404 });
  } catch (e) {
    if (e instanceof SignatureError) return json({ code: e.code, message: e.message }, 400);
    console.error("signature", (e as Error).message);
    return json({ code: "INTERNE", message: "Erreur interne, réessaie dans un instant." }, 500);
  }
}

/** « Loïc DINGUEM-NAYAL » → « Loïc Dinguem-Nayal » : les écritures manuscrites sont illisibles tout en capitales. */
export const nomManuscrit = (nom: string) => nom.replace(/\p{L}+/gu, (m) => (m.length > 1 && m === m.toUpperCase() ? m[0] + m.slice(1).toLowerCase() : m));

/** Ce que la page reçoit : le signataire, sa zone dans le document et les signatures déjà posées. */
export async function donneesPage(jeton: string, d: Demande, s: Signataire, sig: Signatures): Promise<DonneesPage> {
  const zones = (((await sig.document(d)).fichier.meta?.signatures ?? {}) as Partial<Record<string, ZoneSignature>>);
  const autres = [];
  for (const a of await sig.dejaSignes(d.id)) {
    const zone = zones[a.role];
    if (zone) autres.push({ zone, nom: a.nom, date: dateCourte(a.signe_le), id: await idSignature(d.id, { email: a.email, signe_le: a.signe_le }, d.sha256), image: `data:image/png;base64,${enB64(a.image)}` });
  }
  return {
    base: `/signer/${jeton}`,
    nom: s.nom,
    manuscrit: nomManuscrit(s.nom),
    role: s.role === "bailleur" ? "bailleur" : "locataire",
    objet: d.objet,
    consentement: CONSENTEMENT,
    zone: zones[s.role] ?? null,
    autres,
    styles: STYLES.map(({ id, famille, poids, taille }) => ({ id, famille, poids, taille })),
  };
}
