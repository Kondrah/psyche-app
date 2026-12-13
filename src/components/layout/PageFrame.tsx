import { ReactNode, UIEvent, useState } from "react";
import { Link } from "react-router-dom";

export interface Crumb {
  label: string;
  to?: string;
  icon?: ReactNode;
}

interface Props {
  crumbs: Crumb[];
  actions?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}

/** Barra superior (trilha + ações) e área rolável de uma página. */
export function PageFrame({ crumbs, actions, status, children }: Props) {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = (e: UIEvent<HTMLDivElement>) => setScrolled(e.currentTarget.scrollTop > 4);

  return (
    <>
      <header className={`topbar ${scrolled ? "scrolled" : ""}`}>
        <nav className="crumbs" aria-label="Trilha">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            const inner = (
              <>
                {c.icon}
                <span>{c.label}</span>
              </>
            );
            return (
              <span key={i} style={{ display: "contents" }}>
                {i > 0 && <span className="crumb-sep">/</span>}
                {c.to && !last ? (
                  <Link className="crumb" to={c.to}>
                    {inner}
                  </Link>
                ) : (
                  <span className={`crumb ${last ? "current" : ""}`}>{inner}</span>
                )}
              </span>
            );
          })}
        </nav>
        {status}
        <div className="topbar-actions">{actions}</div>
      </header>
      <div className="scroll" onScroll={onScroll} id="page-scroll">
        {children}
      </div>
    </>
  );
}
