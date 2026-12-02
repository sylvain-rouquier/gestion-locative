-- Décision de Sylvain du 2026-12-02 : les liens et codes de signature partent au vrai signataire (mode « reel »).
-- Les demandes déjà créées restent en test (boîte immo). Avis, quittances et relances du cycle restent en test.
ALTER TABLE signatures ADD COLUMN mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'reel'));
