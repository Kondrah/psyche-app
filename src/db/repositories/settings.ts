import { getDb } from "../client";
import { emitChange } from "../../lib/events";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const rows = await getDb().select<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
  if (!rows[0]) return fallback;
  try {
    return JSON.parse(rows[0].value) as T;
  } catch {
    return fallback;
  }
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await getDb().execute(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, JSON.stringify(value)],
  );
  emitChange("settings");
}

export async function getDailyFocus(date: string): Promise<string> {
  const rows = await getDb().select<{ focus: string }>("SELECT focus FROM daily WHERE date = ?", [date]);
  return rows[0]?.focus ?? "";
}

export async function setDailyFocus(date: string, focus: string): Promise<void> {
  await getDb().execute(
    "INSERT INTO daily (date, focus) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET focus = excluded.focus",
    [date, focus.slice(0, 500)],
  );
  emitChange("daily");
}
