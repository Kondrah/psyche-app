/**
 * Marca do Psyché: a lâmpada de óleo de Psiquê (e a *lucubratio*, o estudo à luz da lâmpada).
 * Traço de 1,5px em dourado, monocromática, para conviver com as gravuras em preto e branco.
 */
export const LOGO_ICON = "logo:lamp";

export function Logo({ size = 18, title = "Psyché" }: { size?: number; title?: string }) {
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={title}
    >
      {/* chama */}
      <path d="M19.6 10.2c-1-.9-1-2.4 0-4 .4 1.1 1.2 1.5 1.3 2.6.1.9-.5 1.5-1.3 1.4z" />
      {/* corpo, com o bico à direita */}
      <path d="M3.6 14.2c0-1.9 3-3.4 7-3.4 2.7 0 5 .7 6.2 1.8l2.6.1c.6 0 .7.8.1 1l-2.7.9c-1.2 1.1-3.5 1.9-6.2 1.9-4 0-7-1.3-7-2.3z" />
      {/* orifício do óleo */}
      <circle cx="10.3" cy="12.9" r="0.9" />
      {/* alça */}
      <path d="M3.8 13.1c-1.4-.4-2-1.4-1.5-2.3.4-.8 1.5-.9 2.4-.3" />
      {/* base */}
      <path d="M8 16.4l-.6 2.1h6.6l-.6-2.1" />
    </svg>
  );
}

/** Ícone do espaço: a marca (padrão) ou o emoji escolhido pelo usuário. */
export function WorkspaceMark({ icon, size }: { icon: string; size?: number }) {
  return icon === LOGO_ICON || !icon ? <Logo size={size} /> : <span className="emoji">{icon}</span>;
}
