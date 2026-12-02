// Polices des baux, incorporées au Worker (règle « Data » de wrangler.toml) — LIFE-224.
import bold from "../assets/fonts/LiberationSerif-Bold.ttf";
import italic from "../assets/fonts/LiberationSerif-Italic.ttf";
import regular from "../assets/fonts/LiberationSerif-Regular.ttf";
import script from "../assets/fonts/DancingScript-SemiBold.ttf";
import type { PolicesTtf } from "./domain/bail-pdf.js";

export const POLICES: PolicesTtf = { regular, bold, italic, script };
