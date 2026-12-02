// Fichiers statiques de la page de signature (LIFE-232), copiés de node_modules vers public/signer-assets :
// lecteur PDF (pdf.js, Apache 2.0) et polices manuscrites (SIL OFL / Apache 2.0, paquets @fontsource).
// Lancé par wrangler avant `dev` et `deploy` ([build] de wrangler.toml). public/ n'est pas commité.
import { copyFileSync, mkdirSync } from "node:fs";

const dest = "public/signer-assets";
mkdirSync(dest, { recursive: true });
const fichiers = [
  "pdfjs-dist/build/pdf.min.mjs",
  "pdfjs-dist/build/pdf.worker.min.mjs",
  "@fontsource/dancing-script/files/dancing-script-latin-600-normal.woff2",
  "@fontsource/dancing-script/files/dancing-script-latin-ext-600-normal.woff2",
  "@fontsource/caveat/files/caveat-latin-600-normal.woff2",
  "@fontsource/caveat/files/caveat-latin-ext-600-normal.woff2",
  "@fontsource/sacramento/files/sacramento-latin-400-normal.woff2",
  "@fontsource/sacramento/files/sacramento-latin-ext-400-normal.woff2",
  "@fontsource/homemade-apple/files/homemade-apple-latin-400-normal.woff2",
];
for (const f of fichiers) copyFileSync(`node_modules/${f}`, `${dest}/${f.split("/").pop()}`);
console.log(`${fichiers.length} fichiers statiques → ${dest}`);
