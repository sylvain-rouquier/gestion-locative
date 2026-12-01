// Retrouver un bail à partir de ce que dit Sylvain : id, id Qalimo, nom, « causses 3 ».
import { MetierError } from "./calcul.js";
import type { Bail } from "./types.js";

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const EN_COURS = new Set<Bail["statut"]>(["actif", "preavis"]);

/** Plusieurs réponses : le bail en cours l'emporte s'il est seul ; sinon BAIL_AMBIGU avec la liste. */
export function trouverBail(baux: Bail[], query: string): Bail {
  const q = query.trim();
  const exact = baux.find((b) => b.id === q || String(b.qalimo_tenant_id) === q);
  if (exact) return exact;
  const mots = norm(q).split(" ").filter(Boolean);
  if (mots.length === 0) throw new MetierError("BAIL_INCONNU", "recherche vide");
  const hits = baux.filter((b) => {
    const hay = ` ${norm([b.id, b.bien_id, `ch${b.chambre}`, String(b.chambre), b.prenom, b.nom].join(" "))} `;
    return mots.every((m) => hay.includes(` ${m}`));
  });
  if (hits.length === 1) return hits[0]!;
  const enCours = hits.filter((b) => EN_COURS.has(b.statut));
  if (enCours.length === 1) return enCours[0]!;
  if (hits.length === 0) throw new MetierError("BAIL_INCONNU", `aucun bail pour « ${q} »`);
  throw new MetierError("BAIL_AMBIGU", `${hits.length} baux pour « ${q} » : ${hits.map((b) => b.id).join(", ")}`);
}
