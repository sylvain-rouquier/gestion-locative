// Serveur d'aperçu local du parcours de signature (LIFE-232), sans Cloudflare : D1 simulé, mails affichés.
//   npx tsx scripts/apercu-signature.ts   → affiche le lien du premier signataire (port 8788), puis celui du suivant.
// Lancer d'abord `node scripts/assets.mjs` (lecteur PDF et polices dans public/).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Coffre } from "../src/coffre.js";
import { bailPdf } from "../src/domain/bail-pdf.js";
import { texteBail } from "../src/domain/bail-texte.js";
import { Signatures } from "../src/signature.js";
import { signatureRoute } from "../src/signature-web.js";
import { FICHE_ANCELY } from "../test/fiche-ancely.js";
import { fauxD1 } from "../test/faux-d1.js";
import { bail } from "../test/fixtures.js";

const lire = (s: string) => new Uint8Array(readFileSync(`assets/fonts/LiberationSerif-${s}.ttf`));
const POLICES = { regular: lire("Regular"), bold: lire("Bold"), italic: lire("Italic") };
const PORT = Number(process.env.PORT ?? 8788);
const origin = `http://localhost:${PORT}`;
const db = fauxD1();
const sig = new Signatures({
  coffre: db,
  secret: "apercu",
  origin,
  polices: POLICES,
  envoyer: async (m) => {
    console.log(`MAIL → ${m.pour} : ${m.sujet}${m.pjs ? ` (${m.pjs.map((p) => p.nom).join(", ")})` : ""}`);
    const lien = /http\S+\/signer\/\S+/.exec(m.texte)?.[0];
    if (lien) console.log(`LIEN ${lien}`);
    return "id";
  },
});
const b = bail({ id: "ancely-ch5-2026-12-testeur", bien_id: "ancely", chambre: 5, prenom: "Loïc", nom: "DINGUEM-NAYAL", naissance: "2000-02-01", debut: "2026-12-04", fin: "2027-12-03", loyer_hc: 51000, charges: 6000, depot: 51000 });
const r = await bailPdf(
  texteBail(b, { nom: "Sylvain ROUQUIER", adresse: "25 Rue de l'Aqueduc", code_postal: "31500", ville: "Toulouse", email: null, naissance: "1990-01-01", naissance_lieu: "Toulouse" }, { id: "ancely", nom: "", adresse: "15 Allée d'Ancely", code_postal: "31300", ville: "Toulouse", iban: "FR7600000000000000000000000", beneficiaire: "Sylvain ROUQUIER" }, FICHE_ANCELY, { naissance_lieu: "Lyon", adresse: "1 rue de l'Exemple 69000 Lyon", surface_privative: 14, irl: { trimestre: 3, annee: 2026, valeur: 148.06 }, dernier_loyer: null }),
  { titre: "Bail", auteur: "Sylvain ROUQUIER" },
  POLICES,
);
const coffre = new Coffre(db);
const { fichier } = await coffre.ajouter({ bail_id: b.id, bien_id: "ancely", type: "bail", nom_fichier: "Bail_apercu_v1.pdf", mime: "application/pdf", data: r.pdf, source: "gestion", meta: { signatures: r.signatures } }, new Date());
const { demande } = await sig.creer({ fichier, objet: "Bail de colocation, 15 Allée d'Ancely, chambre 5", signataires: [{ role: "bailleur", nom: "Sylvain ROUQUIER", email: "bailleur@test.fr" }, { role: "locataire", nom: "Loïc DINGUEM-NAYAL", email: "loic@test.fr" }] }, new Date());

const TYPES: Record<string, string> = { mjs: "text/javascript", woff2: "font/woff2", pdf: "application/pdf" };
createServer(async (req, res) => {
  const url = new URL(req.url!, origin);
  let rep: Response;
  if (url.pathname.startsWith("/signer-assets/") && !url.pathname.includes("..")) {
    rep = new Response(readFileSync(`public${url.pathname}`), { headers: { "content-type": TYPES[url.pathname.split(".").pop()!] ?? "application/octet-stream" } });
  } else if (url.pathname.startsWith("/apercu/")) {
    const d = (await sig.demande(demande.id))!;
    const f = await coffre.lire(url.pathname.endsWith("certificat") ? d.preuve_id! : d.resultat_id!);
    rep = new Response(f!.data, { headers: { "content-type": "application/pdf" } });
  } else {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    rep = await signatureRoute(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }), url, sig);
  }
  res.writeHead(rep.status, Object.fromEntries(rep.headers));
  res.end(Buffer.from(await rep.arrayBuffer()));
}).listen(PORT, () => console.log(`aperçu sur ${origin} (PDF signé : /apercu/signe, certificat : /apercu/certificat)`));
