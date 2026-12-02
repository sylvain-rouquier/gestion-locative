-- Signature électronique maison (LIFE-225) : lien personnel, code à usage unique reçu par mail, signature dessinée,
-- PDF scellé et dossier de preuve rangés dans le coffre. Rien n'est supprimé : une demande se clôt par son statut.
CREATE TABLE signatures (
  id TEXT PRIMARY KEY,
  fichier_id TEXT NOT NULL REFERENCES fichiers(id),   -- document présenté à la signature
  bail_id TEXT,
  objet TEXT NOT NULL,                                 -- « Bail de colocation, 15 Allée d'Ancely, chambre 5 »
  sha256 TEXT NOT NULL,                                -- empreinte du document présenté
  statut TEXT NOT NULL CHECK (statut IN ('en_cours', 'signe', 'annule', 'expire')),
  expire_le TEXT NOT NULL,
  resultat_id TEXT,                                    -- PDF signé et scellé (coffre)
  preuve_id TEXT,                                      -- dossier de preuve (coffre)
  cree_le TEXT NOT NULL,
  maj_le TEXT NOT NULL
);

CREATE TABLE signataires (
  id TEXT PRIMARY KEY,
  signature_id TEXT NOT NULL REFERENCES signatures(id),
  ordre INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('locataire', 'bailleur')),
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  jeton_hash TEXT UNIQUE,                              -- SHA-256 du jeton du lien (le jeton n'est jamais gardé)
  statut TEXT NOT NULL CHECK (statut IN ('en_attente', 'invite', 'signe')),
  code_hash TEXT,
  code_expire TEXT,
  code_essais INTEGER NOT NULL DEFAULT 0,
  codes_envoyes INTEGER NOT NULL DEFAULT 0,
  code_envoye_le TEXT,
  signe_le TEXT,
  ip TEXT,
  user_agent TEXT,
  image BLOB,                                          -- signature dessinée (PNG)
  UNIQUE (signature_id, ordre)
);
CREATE INDEX signataires_signature ON signataires (signature_id);

CREATE TABLE signature_evenements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  signature_id TEXT NOT NULL REFERENCES signatures(id),
  signataire_id TEXT,
  at TEXT NOT NULL,
  type TEXT NOT NULL,                                  -- cree, invite, ouvert, code_envoye, code_faux, signe, scelle, annule, relance
  ip TEXT,
  user_agent TEXT,
  details TEXT
);
CREATE INDEX signature_evenements_signature ON signature_evenements (signature_id);
