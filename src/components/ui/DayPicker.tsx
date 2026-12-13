const LETTERS = ["D", "S", "T", "Q", "Q", "S", "S"];
const NAMES = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

/** Letras dos dias marcados numa máscara "0101010" (domingo primeiro), para resumos em texto. */
export const dayLetters = (days: string): string =>
  days
    .split("")
    .map((c, i) => (c === "1" ? LETTERS[i] : "·"))
    .join(" ");

/**
 * Dias da semana como botões de alternância. `value` é a máscara de sete caracteres ("1" = marcado),
 * começando no domingo. Cada botão mostra a inicial, mas é anunciado pelo nome completo: "Q" sozinho
 * não distingue quarta de quinta.
 */
export function DayPicker({ value, onChange, label = "Dias da semana" }: { value: string; onChange: (next: string) => void; label?: string }) {
  return (
    <div className="day-picks" role="group" aria-label={label}>
      {LETTERS.map((l, i) => {
        const on = value[i] === "1";
        return (
          <button
            key={i}
            type="button"
            className={`day-pick ${on ? "on" : ""}`}
            aria-pressed={on}
            aria-label={NAMES[i]}
            title={NAMES[i]}
            onClick={() => onChange(value.slice(0, i) + (on ? "0" : "1") + value.slice(i + 1))}
          >
            <span aria-hidden>{l}</span>
          </button>
        );
      })}
    </div>
  );
}
