-- Bail généré comme Qalimo (LIFE-224) : ce que le bail affiche en plus de ce que la gestion connaissait déjà.
ALTER TABLE bailleur ADD COLUMN naissance TEXT;        -- AAAA-MM-JJ
ALTER TABLE bailleur ADD COLUMN naissance_lieu TEXT;
ALTER TABLE biens ADD COLUMN fiche TEXT;               -- JSON FicheBien (src/domain/bail-texte.ts)
ALTER TABLE chambres ADD COLUMN surface REAL;          -- m² de la chambre (parties privatives)
ALTER TABLE baux ADD COLUMN naissance_lieu TEXT;
ALTER TABLE baux ADD COLUMN adresse_precedente TEXT;   -- domicile avant l'entrée, tel qu'il figure au bail
ALTER TABLE baux ADD COLUMN dernier_loyer INTEGER;     -- loyer HC du précédent locataire (centimes), mention art. 3-8°
ALTER TABLE baux ADD COLUMN dernier_loyer_le TEXT;     -- date de son dernier versement
