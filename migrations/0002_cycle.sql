-- Phase 3 : cycle automatique (LIFE-211). Envois faits ou prévus, et virements Qonto déjà examinés.

-- Chaque envoi du cycle (avis, quittance, relance), une seule fois par bail, type, mois et palier.
-- Tant que la mise en service n'est pas décidée, tout part à la boîte immo de Sylvain (destinataire = immo) :
-- `pour` garde l'adresse du locataire à qui le mail serait allé.
CREATE TABLE envois (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bail_id TEXT NOT NULL REFERENCES baux(id),
  type TEXT NOT NULL CHECK (type IN ('avis', 'quittance', 'relance_loyer', 'relance_assurance', 'alerte_loyer')),
  mois TEXT NOT NULL,       -- mois concerné (AAAA-MM) ; pour l'assurance, le mois de l'envoi
  palier INTEGER NOT NULL DEFAULT 1,
  destinataire TEXT NOT NULL,
  pour TEXT,
  sujet TEXT NOT NULL,
  document_id TEXT,
  gmail_id TEXT,
  statut TEXT NOT NULL CHECK (statut IN ('envoye', 'echec', 'signale')),
  erreur TEXT,
  cree_le TEXT NOT NULL,
  UNIQUE (bail_id, type, mois, palier)
);
CREATE INDEX envois_date ON envois(cree_le);

-- Virements entrants lus dans Qonto : chacun n'est examiné qu'une fois.
CREATE TABLE qonto_vus (
  id TEXT PRIMARY KEY,      -- id de la transaction Qonto
  bien_id TEXT NOT NULL,
  date TEXT NOT NULL,
  montant INTEGER NOT NULL,
  libelle TEXT NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('affecte', 'deja_au_compte', 'a_affecter', 'ignore')),
  bail_id TEXT,
  ecriture_id INTEGER,
  motif TEXT,
  vu_le TEXT NOT NULL
);
CREATE INDEX qonto_vus_statut ON qonto_vus(statut);
