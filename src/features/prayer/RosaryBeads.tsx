import { useMemo } from "react";
import { currentBead, rosaryBeads, VIEW } from "../../lib/rosaryBeads";

/** Terço em SVG: acende até a conta do passo atual; clicar numa conta leva ao seu passo. */
export function RosaryBeadsSvg({ step, onGo }: { step: number; onGo: (step: number) => void }) {
  const beads = useMemo(rosaryBeads, []);
  const cur = currentBead(beads, step);
  const medal = beads.find((b) => b.kind === "medal")!;
  const cross = beads.find((b) => b.kind === "cross")!;
  const loop = beads.filter((b) => b.y <= medal.y && b.kind !== "medal");
  const cls = (b: (typeof beads)[number]) => `bead ${b.kind} ${b.id === cur.id ? "on" : b.step < cur.step ? "lit" : ""}`;
  return (
    <svg className="rosary-svg" viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} role="group" aria-label={`Terço: ${cur.label}`}>
      {/* Fio */}
      <polyline className="chain" points={[medal, ...loop, medal].map((b) => `${b.x},${b.y}`).join(" ")} />
      <line className="chain" x1={medal.x} y1={medal.y} x2={cross.x} y2={cross.y} />
      {beads.map((b) => {
        const title = <title>{b.label}</title>;
        const common = { className: cls(b), onClick: () => onGo(b.step) };
        if (b.kind === "cross")
          return (
            <g key={b.id} {...common} transform={`translate(${b.x} ${b.y})`}>
              {title}
              <rect x={-2.2} y={-9} width={4.4} height={22} rx={1} />
              <rect x={-8} y={-4} width={16} height={4.4} rx={1} />
            </g>
          );
        if (b.kind === "medal")
          return (
            <g key={b.id} {...common}>
              {title}
              <ellipse cx={b.x} cy={b.y} rx={7} ry={9} />
            </g>
          );
        return (
          <circle key={b.id} {...common} cx={b.x} cy={b.y} r={b.kind === "large" ? 5 : 3.3}>
            {title}
          </circle>
        );
      })}
    </svg>
  );
}
