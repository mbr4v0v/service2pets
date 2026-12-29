import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ErrorApi, api, avisarSesionPerdida, mensajeDe } from './api.ts';
import type { Usuario } from './tipos.ts';

interface Contexto {
  usuario: Usuario | null;
  /** false mientras se consulta la sesión por primera vez. */
  listo: boolean;
  errorInicial: string | null;
  setUsuario: (u: Usuario | null) => void;
  recargar: () => Promise<void>;
  avisar: (mensaje: string) => void;
}

const ContextoApp = createContext<Contexto | null>(null);
export const useApp = () => use(ContextoApp)!;

export function ProveedorApp({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [listo, setListo] = useState(false);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const reloj = useRef(0);

  const avisar = useCallback((mensaje: string) => {
    window.clearTimeout(reloj.current);
    setAviso(mensaje);
    reloj.current = window.setTimeout(() => setAviso(''), 6000);
  }, []);

  const recargar = useCallback(async () => {
    setErrorInicial(null);
    try {
      setUsuario((await api<{ usuario: Usuario }>('GET', '/yo')).usuario);
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'no_autenticado') setUsuario(null);
      else setErrorInicial(mensajeDe(e));
    }
    setListo(true);
  }, []);

  useEffect(() => {
    avisarSesionPerdida(() => setUsuario(null));
    void recargar();
  }, [recargar]);

  const valor = useMemo(
    () => ({ usuario, listo, errorInicial, setUsuario, recargar, avisar }),
    [usuario, listo, errorInicial, recargar, avisar]);

  return (
    <ContextoApp value={valor}>
      {children}
      <div className="aviso-flotante" role="status">{aviso && <p>{aviso}</p>}</div>
    </ContextoApp>
  );
}
