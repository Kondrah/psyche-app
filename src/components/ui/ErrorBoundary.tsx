import { Component, ErrorInfo, ReactNode } from "react";
import { Loading } from "./States";

interface Props {
  children?: ReactNode;
  /** Quando muda (ex.: a rota), o erro é esquecido e a tela tenta renderizar de novo. */
  resetKey?: string;
  onHome?: () => void;
}

interface State {
  error: Error | null;
}

/**
 * Isola falhas de renderização: um erro numa tela mostra um aviso no lugar dela, e a barra
 * lateral, a busca e as demais telas continuam funcionando. Sem isso, o React desmontaria a
 * árvore inteira e o app ficaria em branco até reiniciar.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Falha ao exibir a tela:", error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const details = `${error.name}: ${error.message}\n${error.stack ?? ""}`;
    return (
      <div className="route-error" role="alert">
        <h1>Esta tela não pôde ser exibida</h1>
        <p className="muted">Seus dados não foram alterados. O resto do app continua funcionando.</p>
        <div className="toolbar" style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => this.setState({ error: null })}>
            Tentar de novo
          </button>
          {this.props.onHome && (
            <button className="btn ghost" onClick={this.props.onHome}>
              Ir para a folha do dia
            </button>
          )}
          <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(details).catch(() => undefined)}>
            Copiar detalhes
          </button>
        </div>
        <details>
          <summary>Detalhes técnicos</summary>
          <pre>{details}</pre>
        </details>
      </div>
    );
  }
}

/** Enquanto o código de uma tela carrega pela primeira vez. */
export function RouteLoading() {
  return (
    <div className="route-loading">
      <Loading text="Abrindo a tela…" lines={4} />
    </div>
  );
}
