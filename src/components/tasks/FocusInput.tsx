import { useEffect, useRef, useState } from "react";
import { getDailyFocus, setDailyFocus } from "../../db/repositories/settings";
import { useFeedback } from "../../state/feedback";

/** Foco principal do dia, salvo por data. */
export function FocusInput({ date }: { date: string }) {
  const { fail } = useFeedback();
  const [value, setValue] = useState("");
  const saved = useRef("");
  const timer = useRef<number>(undefined);

  useEffect(() => {
    getDailyFocus(date)
      .then((f) => {
        saved.current = f;
        setValue(f);
      })
      .catch(fail);
  }, [date, fail]);

  const persist = (v: string) => {
    window.clearTimeout(timer.current);
    if (v === saved.current) return;
    saved.current = v;
    setDailyFocus(date, v).catch(fail);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <div className="focus-box">
      <span className="mark" />
      <input
        className="input bare"
        placeholder="Qual é a coisa mais importante de hoje?"
        value={value}
        maxLength={500}
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => persist(v), 600);
        }}
        onBlur={() => persist(value)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        aria-label="Foco principal do dia"
      />
    </div>
  );
}
