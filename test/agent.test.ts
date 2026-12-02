import { describe, expect, it } from "vitest";
import { agentAutorise, outilsAgent, sameSecret } from "../src/agent.js";
import { TOOLS } from "../src/mcp/tools.js";

const req = (auth?: string) => new Request("https://x.dev/agent/mcp", { method: "POST", headers: auth ? { authorization: auth } : {} });

describe("accès des agents telos-os", () => {
  it("jeton porteur : bon jeton accepté, le reste refusé", async () => {
    expect(await agentAutorise(req("Bearer s3cret"), "s3cret")).toBe(true);
    expect(await agentAutorise(req("bearer s3cret "), "s3cret")).toBe(true);
    expect(await agentAutorise(req("Bearer autre"), "s3cret")).toBe(false);
    expect(await agentAutorise(req(), "s3cret")).toBe(false);
    expect(await agentAutorise(req("s3cret"), "s3cret")).toBe(false);
    expect(await agentAutorise(req("Bearer x"), undefined)).toBe(false);
    expect(await agentAutorise(req("Bearer "), "")).toBe(false);
  });
  it("secret vide jamais valide", async () => {
    expect(await sameSecret("", "")).toBe(false);
    expect(await sameSecret("a", "a")).toBe(true);
  });
  it("/agent/mcp sert tout, /agent/mcp/lecture seulement la lecture, rien ailleurs", () => {
    expect(outilsAgent("/agent/mcp", TOOLS)).toHaveLength(TOOLS.length);
    const lecture = outilsAgent("/agent/mcp/lecture", TOOLS)!.map((t) => t.name);
    expect(lecture).toEqual(["baux_list", "bail_get", "compte", "document_lien", "signature_etat", "bien_fiche", "fichiers_list", "fichier_lien", "gestion_resume", "banque_etat"]);
    expect(outilsAgent("/agent/mcp", TOOLS)!.map((t) => t.name)).toContain("bail_creer");
    expect(outilsAgent("/mcp", TOOLS)).toBeNull();
    expect(outilsAgent("/agent/mcp/autre", TOOLS)).toBeNull();
  });
});

it("les schémas des outils n'utilisent que des types simples, que checkArgs sait vérifier", () => {
  for (const t of TOOLS)
    for (const [k, p] of Object.entries((t.inputSchema.properties ?? {}) as Record<string, { type?: unknown }>))
      expect(p.type === undefined || typeof p.type === "string", `${t.name}.${k}`).toBe(true);
});
