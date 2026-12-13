import { getDb } from "../client";
import { getSetting, setSetting } from "./settings";

const DONE_KEY = "setup.done";

/** A configuração inicial aparece só num banco sem nenhum dado do usuário e nunca configurado. */
export async function needsSetup(): Promise<boolean> {
  if (await getSetting<boolean>(DONE_KEY, false)) return false;
  const [r] = await getDb().select<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM items) + (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM deadlines)
          + (SELECT COUNT(*) FROM fin_accounts) + (SELECT COUNT(*) FROM study_subjects) + (SELECT COUNT(*) FROM prayer_routines) AS n`,
  );
  return Number(r?.n ?? 0) === 0;
}

export const finishSetup = () => setSetting(DONE_KEY, true);
