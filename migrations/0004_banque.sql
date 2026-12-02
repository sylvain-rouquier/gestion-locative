-- LIFE-227 : lecture directe des comptes des colocations par Enable Banking (PSD2, gratuit, lecture seule).
-- Un compte par bien. Tant que cycle_depuis est vide, le cycle lit le compte par Qonto comme avant ; dès qu'il est
-- renseigné, le cycle lit Enable Banking à partir de cette date et ne lit plus Qonto pour ce bien (pas de doublon).
CREATE TABLE comptes_bancaires (
  bien_id TEXT PRIMARY KEY REFERENCES biens(id),
  banque TEXT NOT NULL,
  account_uid TEXT NOT NULL,   -- identifiant opaque Enable Banking, inutilisable sans la clé de l'application
  iban_fin TEXT,               -- 4 derniers chiffres seulement
  valide_jusqu_au TEXT,        -- fin de l'accord PSD2 (à renouveler par Sylvain dans sa banque)
  cycle_depuis TEXT,           -- AAAA-MM-JJ : date à partir de laquelle le cycle lit ce compte ; NULL = Qonto
  derniere_lecture TEXT,
  derniere_erreur TEXT,
  maj_le TEXT NOT NULL
);

-- Les écritures peuvent venir de la banque lue en direct : source 'banque' ajoutée au CHECK (SQLite oblige à refaire
-- la table ; aucune table ne la référence). Les lignes sont recopiées telles quelles, ids compris.
CREATE TABLE ecritures_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bail_id TEXT NOT NULL REFERENCES baux(id),
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('appel_loyer', 'appel_charge', 'appel_divers', 'regul_charges', 'paiement', 'remboursement', 'appel_dg', 'paiement_dg', 'remboursement_dg')),
  montant INTEGER NOT NULL,
  libelle TEXT,
  periode TEXT,
  source TEXT NOT NULL CHECK (source IN ('qalimo', 'agent', 'qonto', 'banque')),
  source_id TEXT,
  cree_le TEXT NOT NULL,
  UNIQUE (source, source_id)
);
INSERT INTO ecritures_v2 (id, bail_id, date, type, montant, libelle, periode, source, source_id, cree_le)
  SELECT id, bail_id, date, type, montant, libelle, periode, source, source_id, cree_le FROM ecritures;
DROP TABLE ecritures;
ALTER TABLE ecritures_v2 RENAME TO ecritures;
CREATE INDEX ecritures_bail ON ecritures(bail_id, date);
