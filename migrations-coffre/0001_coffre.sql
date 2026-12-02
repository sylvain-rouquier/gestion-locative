-- Coffre des documents des locataires (LIFE-226) : base D1 à part (« gestion-locative-coffre ») pour ne pas remplir la
-- base de gestion. Pièces d'identité, baux, EDL, assurances, Visale, quittances, avenants… Rien n'est jamais supprimé :
-- un document remplacé reste, le plus récent l'emporte à l'affichage. Fichiers découpés en morceaux de 1 Mo (une ligne
-- D1 ne dépasse pas 2 Mo).
CREATE TABLE fichiers (
  id TEXT PRIMARY KEY,              -- f_<horodatage>_<aléa>
  bail_id TEXT,                     -- bail de la base de gestion ; NULL = document d'un bien ou non rattaché
  bien_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('identite', 'justificatif', 'bail', 'bail_signe', 'avenant', 'edl_entree', 'edl_sortie',
    'assurance', 'visale', 'garant', 'quittance', 'avis', 'conge', 'preuve_signature', 'autre')),
  nom_fichier TEXT NOT NULL,
  mime TEXT NOT NULL,
  taille INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  morceaux INTEGER NOT NULL,
  date_document TEXT,               -- date du document (AAAA-MM-JJ) si connue
  source TEXT NOT NULL CHECK (source IN ('drive', 'qalimo', 'agent', 'signature', 'gestion')),
  source_ref TEXT,                  -- id Drive, nom dans l'archive Qalimo…
  note TEXT,
  ajoute_le TEXT NOT NULL,
  UNIQUE (sha256, bail_id)
);
CREATE INDEX fichiers_bail ON fichiers(bail_id, type);
CREATE INDEX fichiers_bien ON fichiers(bien_id, type);

CREATE TABLE morceaux (
  fichier_id TEXT NOT NULL REFERENCES fichiers(id),
  n INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (fichier_id, n)
);
