import { resolveTheme } from "../../lib/theme";
import { constancy, ConstancyDay } from "../../db/repositories/seasons";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, formatWeekday, startOfWeek, today } from "../../lib/dates";
import { LITURGICAL_ACCENT, LITURGICAL_ACCENT_LIGHT } from "../../lib/accent";
import { liturgicalDay, Region } from "../../lib/liturgy";
import { diffDays } from "../../lib/dates";
import { usePrefs } from "../../state/prefs";

const CELL = 13;
const GAP = 3;
const ROWS = ["seg", "", "qua", "", "sex", "", "dom"];

/**
 * Mapa de constância: um quadradinho por dia do ano litúrgico, na cor litúrgica do dia, mais
 * cheio quanto mais coisas foram feitas (oração, estudo, escrita). Dias futuros ficam só no traço.
 */
export function ConstancyMap({ from, to, region }: { from: string; to: string; region: Region }) {
  const { prefs } = usePrefs();
  const palette = resolveTheme(prefs.theme, prefs.colors).base === "parchment" ? LITURGICAL_ACCENT_LIGHT : LITURGICAL_ACCENT;
  const { data: days = [] } = useQuery(() => constancy(from, to), [from, to], ["study", "prayer", "items"]);
  const t = today();
  const start = startOfWeek(from);
  const weeks = Math.floor(diffDays(start, to) / 7) + 1;
  const done = (d: ConstancyDay) => Number(d.prayer) + Number(d.study) + Number(d.writing);
  const past = days.filter((d) => d.date <= t);
  const counts = { prayer: past.filter((d) => d.prayer).length, study: past.filter((d) => d.study).length, writing: past.filter((d) => d.writing).length };

  return (
    <section className="constancy">
      <h2 className="section-sub">Mapa de constância</h2>
      <svg
        className="constancy-svg"
        viewBox={`0 0 ${30 + weeks * (CELL + GAP)} ${7 * (CELL + GAP)}`}
        role="img"
        aria-label={`Constância do ano: oração em ${counts.prayer} dias, estudo em ${counts.study}, escrita em ${counts.writing}, de ${past.length} dias até hoje.`}
      >
        {ROWS.map((r, i) => (
          <text key={i} x={0} y={i * (CELL + GAP) + CELL - 2} className="constancy-label">
            {r}
          </text>
        ))}
        {days.map((d) => {
          const offset = diffDays(start, d.date);
          const col = Math.floor(offset / 7);
          const row = offset % 7;
          const color = palette[liturgicalDay(d.date, region).color];
          const n = done(d);
          const future = d.date > t;
          return (
            <rect
              key={d.date}
              x={30 + col * (CELL + GAP)}
              y={row * (CELL + GAP)}
              width={CELL}
              height={CELL}
              rx={2}
              fill={future || n === 0 ? "none" : color}
              fillOpacity={n === 0 ? 0 : [0, 0.35, 0.65, 1][n]}
              stroke={color}
              strokeOpacity={future ? 0.15 : 0.45}
              className={d.date === t ? "constancy-today" : undefined}
            >
              <title>
                {`${formatWeekday(d.date, "short")}, ${formatShortDate(d.date)}: ${[d.prayer && "oração", d.study && "estudo", d.writing && "escrita"].filter(Boolean).join(", ") || (future ? "ainda não chegou" : "sem registro")}`}
              </title>
            </rect>
          );
        })}
      </svg>
      <p className="muted small">
        Cor: a do dia litúrgico. Preenchimento: oração, estudo e escrita (um terço para cada). Até hoje: oração em {counts.prayer} dias, estudo em {counts.study}, escrita em{" "}
        {counts.writing}.
      </p>
    </section>
  );
}
