// Prépare le SQL de chargement initial de D1 depuis telos-os : le registre des baux (immo/locataires.yaml) et le compte
// de chaque locataire exporté de Qalimo (state/qalimo-export/<date>/ecritures.json).
// Les IBAN des biens ne sont pas dans telos-os : ils viennent de seed/ibans.json ({"ancely": "FR76…", …}), jamais commité.
// Idempotent : INSERT OR IGNORE partout, un second passage ne touche pas à ce que le MCP a modifié depuis.
//
//   node scripts/seed.mjs <chemin telos-os> [date d'export] > seed/seed.sql
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const telos = process.argv[2] ?? "../telos-os";
const exports = join(telos, "state/qalimo-export");
const date = process.argv[3] ?? readdirSync(exports).sort().at(-1);
const reg = parse(readFileSync(join(telos, "immo/locataires.yaml"), "utf8"));
const { balances } = JSON.parse(readFileSync(join(exports, date, "ecritures.json"), "utf8"));
const ibans = existsSync("seed/ibans.json") ? JSON.parse(readFileSync("seed/ibans.json", "utf8")) : {};
const now = new Date().toISOString();

const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const c = (euros) => Math.round(Number(euros) * 100);
const ins = (table, row) => `INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(q).join(", ")});`;
/** « 15 Allée d'Ancely, 31300 Toulouse » → adresse, code postal, ville. */
function adresse(s) {
  const m = /^(.*),\s*(\d{5})\s+(.+)$/.exec(s);
  if (!m) throw new Error(`adresse illisible : ${s}`);
  return { adresse: m[1].replace(/\b(rue|allée|chemin)\b/, (w) => w[0].toUpperCase() + w.slice(1)), code_postal: m[2], ville: m[3] };
}

const out = [];
const b = reg.bailleur;
out.push(ins("bailleur", { id: 1, nom: b.nom, ...adresse(b.adresse), email: b.email ?? null }));
for (const [id, bien] of Object.entries(reg.biens)) {
  out.push(ins("biens", { id, nom: bien.nom, ...adresse(bien.adresse), iban: ibans[id] ?? null, beneficiaire: "Sylvain ROUQUIER" }));
  for (const [n, pid] of Object.entries(bien.chambres)) out.push(ins("chambres", { bien_id: id, numero: Number(n), qalimo_property_id: pid }));
}

const parTenant = new Map();
for (const x of reg.baux) {
  const l = x.locataire;
  out.push(
    ins("baux", {
      id: x.id,
      bien_id: x.bien,
      chambre: x.chambre,
      statut: x.statut,
      prenom: l.prenom,
      nom: l.nom,
      naissance: l.naissance ?? null,
      email: l.email ?? null,
      telephone: l.telephone ?? null,
      debut: x.debut,
      fin: x.fin,
      duree_mois: x.duree_mois,
      signature: x.signature ?? null,
      type: x.type,
      loyer_hc: c(x.loyer_hc),
      charges: c(x.charges),
      type_charges: x.type_charges,
      depot: c(x.depot),
      jour_echeance: x.jour_echeance,
      irl_trimestre: x.irl?.trimestre ?? null,
      irl_valeur: x.irl?.valeur ?? null,
      garant: x.garant ? JSON.stringify(x.garant) : null,
      assurance: x.assurance ? JSON.stringify(x.assurance) : null,
      preavis: x.preavis ? 1 : 0,
      qalimo_tenant_id: x.qalimo?.tenant_id ?? null,
      notes: JSON.stringify(x.notes ?? []),
      maj_le: now,
    }),
  );
  if (x.qalimo?.tenant_id) parTenant.set(x.qalimo.tenant_id, x.id);
}

// Types Qalimo → types du compte. Les écritures de dossier (travaux, domain=folder) ne sont pas au compte du locataire.
const TYPES = { regul_charges_locataire: "regul_charges" };
const APPELS = new Set(["appel_loyer", "appel_charge", "appel_divers"]);
let n = 0;
const ignorees = [];
for (const e of balances) {
  const bail = parTenant.get(e.parent_id);
  if (e.domain !== "tenant" || !bail) {
    ignorees.push(`${e.id} ${e.type} ${e.amount} (${e.domain} ${e.parent_id})`);
    continue;
  }
  const type = TYPES[e.type] ?? e.type;
  out.push(
    ins("ecritures", {
      bail_id: bail,
      date: e.date,
      type,
      montant: c(e.amount),
      libelle: e.comment ?? null,
      periode: APPELS.has(type) ? e.date.slice(0, 7) : null,
      source: "qalimo",
      source_id: String(e.id),
      cree_le: now,
    }),
  );
  n++;
}
out.push(ins("journal", { at: now, action: "seed", cible: null, details: JSON.stringify({ export: date, baux: reg.baux.length, ecritures: n, ignorees }) }));
process.stdout.write(out.join("\n") + "\n");
process.stderr.write(`seed : ${reg.baux.length} baux, ${n} écritures (export ${date}), ${ignorees.length} ignorée(s), IBAN : ${Object.keys(ibans).join(", ") || "aucun"}\n`);
