import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { finishSetup, needsSetup } from "../src/db/repositories/setup";
import { createTask } from "../src/db/repositories/tasks";

beforeEach(async () => {
  await freshDb();
});

describe("configuração inicial", () => {
  it("aparece só num banco vazio e nunca configurado", async () => {
    expect(await needsSetup()).toBe(true);
    await finishSetup();
    expect(await needsSetup()).toBe(false);
  });
  it("não aparece para quem já tem dados (ex.: atualizou o app)", async () => {
    await createTask({ title: "já uso o app" });
    expect(await needsSetup()).toBe(false);
  });
});
