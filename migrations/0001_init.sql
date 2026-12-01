-- Gestion locative (LIFE-211) : bailleur, biens, baux, compte de chaque locataire, documents produits.
-- Montants en centimes, dates AAAA-MM-JJ, mois AAAA-MM.

CREATE TABLE bailleur (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nom TEXT NOT NULL,
  adresse TEXT NOT NULL,
  code_postal TEXT NOT NULL,
  ville TEXT NOT NULL,
  email TEXT
);

CREATE TABLE biens (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  adresse TEXT NOT NULL,
  code_postal TEXT NOT NULL,
  ville TEXT NOT NULL,
  iban TEXT,
  beneficiaire TEXT NOT NULL
);

CREATE TABLE chambres (
  bien_id TEXT NOT NULL REFERENCES biens(id),
  numero INTEGER NOT NULL,
  qalimo_property_id INTEGER,
  PRIMARY KEY (bien_id, numero)
);

CREATE TABLE baux (
  id TEXT PRIMARY KEY,
  bien_id TEXT NOT NULL,
  chambre INTEGER NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('actif', 'preavis', 'termine', 'archive')),
  prenom TEXT NOT NULL,
  nom TEXT NOT NULL,
  naissance TEXT,
  email TEXT,
  telephone TEXT,
  debut TEXT NOT NULL,
  fin TEXT NOT NULL,
  duree_mois INTEGER NOT NULL,
  signature TEXT,
  type TEXT NOT NULL CHECK (type IN ('meuble', 'nu')),
  loyer_hc INTEGER NOT NULL CHECK (loyer_hc >= 0),
  charges INTEGER NOT NULL CHECK (charges >= 0),
  type_charges TEXT NOT NULL CHECK (type_charges IN ('provision', 'forfait')),
  depot INTEGER NOT NULL CHECK (depot >= 0),
  jour_echeance INTEGER NOT NULL CHECK (jour_echeance BETWEEN 1 AND 28),
  irl_trimestre TEXT,
  irl_valeur REAL,
  garant TEXT,      -- JSON
  assurance TEXT,   -- JSON
  preavis INTEGER NOT NULL DEFAULT 0,
  qalimo_tenant_id INTEGER UNIQUE,
  notes TEXT NOT NULL DEFAULT '[]', -- JSON
  maj_le TEXT NOT NULL,
  FOREIGN KEY (bien_id, chambre) REFERENCES chambres(bien_id, numero),
  CHECK (fin >= debut)
);
CREATE INDEX baux_statut ON baux(statut);

-- Compte du locataire. Convention Qalimo : appel négatif, paiement positif, remboursement négatif.
CREATE TABLE ecritures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bail_id TEXT NOT NULL REFERENCES baux(id),
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('appel_loyer', 'appel_charge', 'appel_divers', 'regul_charges', 'paiement', 'remboursement', 'appel_dg', 'paiement_dg', 'remboursement_dg')),
  montant INTEGER NOT NULL,
  libelle TEXT,
  periode TEXT,     -- mois couvert par un appel de loyer ou de charges
  source TEXT NOT NULL CHECK (source IN ('qalimo', 'agent', 'qonto')),
  source_id TEXT,
  cree_le TEXT NOT NULL,
  UNIQUE (source, source_id)
);
CREATE INDEX ecritures_bail ON ecritures(bail_id, date);

-- Avis et quittances produits. Le PDF (quelques Ko) est gardé dans la ligne : pas de R2, qui demande un moyen de paiement.
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  bail_id TEXT NOT NULL REFERENCES baux(id),
  type TEXT NOT NULL CHECK (type IN ('avis', 'quittance')),
  mois TEXT NOT NULL,
  nom_fichier TEXT NOT NULL,
  montant INTEGER NOT NULL,
  contenu TEXT NOT NULL, -- JSON du calcul
  pdf BLOB NOT NULL,
  cree_le TEXT NOT NULL
);
CREATE INDEX documents_bail ON documents(bail_id, type, mois);

-- Journal de toutes les écritures faites par le MCP (qui, quoi, avant/après).
CREATE TABLE journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  cible TEXT,
  details TEXT
);
