-- Gros fichiers (LIFE-226) : un batch D1 distant refuse plus de quelques Mo de données liées (EDL de 25 Mo refusé en
-- prod). Les morceaux d'un gros fichier sont d'abord écrits ici par petits batchs, puis recopiés dans `morceaux` par
-- un seul batch avec la fiche (INSERT … SELECT côté base) : la fiche n'existe jamais sans tous ses morceaux.
-- Ce ne sont que des copies de transit : vidées dans le même batch que la recopie.
CREATE TABLE morceaux_attente (
  depot_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  data BLOB NOT NULL,
  ajoute_le TEXT NOT NULL,
  PRIMARY KEY (depot_id, n)
);
