import { describe, expect, it } from "vitest";
import { friendlyError } from "../src/lib/util";

describe("mensagens de erro para o usuário", () => {
  it("traduz erros técnicos comuns e preserva as mensagens do próprio app", () => {
    expect(friendlyError(new Error("Erro no banco de dados: error returned from database: (code: 2067) UNIQUE constraint failed: tags.name"))).toBe("Já existe um registro igual a este.");
    expect(friendlyError("database is locked")).toMatch(/outra gravação/);
    expect(friendlyError(new Error("Arquivo não encontrado: No such file or directory (os error 2)"))).toMatch(/não foi encontrado/);
    expect(friendlyError(new Error("Título muito longo."))).toBe("Título muito longo.");
    expect(friendlyError(new Error("Erro no banco de dados: algo novo"))).toBe("algo novo");
  });
});
