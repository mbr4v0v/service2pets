import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ErrorApi, api, mensajeDe } from './api.ts';
import { useApp } from './contexto.tsx';
import type { Disponibilidad, Punto } from './tipos.ts';
import { ErrorUbicacion, iniciarEnvio, obtenerPosicion, type ResultadoEnvio } from './ubicacion.ts';

interface Contexto {
  /** null mientras se consulta, o si la cuenta no es de un proveedor aprobado. */
  estado: Disponibilidad | null;
  cambiando: boolean;
  /** Fallas de la API al cambiar "Disponible" o al enviar la posición. */
  error: string | null;
  /** Falta de HTTPS, permiso negado o GPS sin señal. */
  problema: ErrorUbicacion | null;
  /** Marca de tiempo (ms) del último envío correcto. */
  ultimoEnvio: number | null;
  /** Última posición enviada. Solo la conoce este navegador: la API nunca la devuelve. */
  posicion: Punto | null;
  /** Acaba de cerrarse un servicio y quedó sin aparecer en el mapa: hay que preguntarle si quiere volver. */
  preguntarVolver: boolean;
  noVolver: () => void;
  /** Vuelve a consultar la disponibilidad (por ejemplo, tras aceptar un servicio). */
  actualizar: () => Promise<void>;
  cambiar: (disponible: boolean) => Promise<void>;
  detener: () => void;
}

const ContextoCompartir = createContext<Contexto | null>(null);
export const useCompartir = () => use(ContextoCompartir)!;

/**
 * Mantiene el envío de la posición del proveedor mientras esté disponible o tenga un servicio activo, aunque cambie de pantalla.
 * Se detiene al cerrar sesión, al ocultar la página o al desactivar "Disponible" sin un servicio activo.
 */
export function ProveedorCompartir({ children }: { children: ReactNode }) {
  const { usuario } = useApp();
  // Un proveedor suspendido puede tener un servicio en curso, que sigue hasta terminar.
  const aprobado = usuario?.estadoProveedor === 'aprobado' || usuario?.estadoProveedor === 'suspendido';
  const usuarioId = usuario?.id;
  const [estado, setEstado] = useState<Disponibilidad | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problema, setProblema] = useState<ErrorUbicacion | null>(null);
  const [ultimoEnvio, setUltimoEnvio] = useState<number | null>(null);
  const [posicion, setPosicion] = useState<Punto | null>(null);
  const [preguntarVolver, setPreguntarVolver] = useState(false);
  const enServicioAntes = useRef(false);
  const parar = useRef<(() => void) | null>(null);

  // Al cerrarse un servicio el servidor apaga "Disponible": se le pregunta si quiere volver al mapa.
  useEffect(() => {
    if (!estado || estado.disponible || estado.servicioActivo) setPreguntarVolver(false);
    else if (enServicioAntes.current) setPreguntarVolver(true);
    enServicioAntes.current = estado?.servicioActivo === true;
  }, [estado]);

  // Al entrar (o cuando lo aprueban) se consulta si ya había quedado disponible.
  useEffect(() => {
    setEstado(null);
    setError(null);
    setProblema(null);
    setUltimoEnvio(null);
    setPosicion(null);
    if (!aprobado) return;
    let vigente = true;
    api<Disponibilidad>('GET', '/proveedor/disponibilidad').then(
      (d) => vigente && setEstado(d),
      (e: unknown) => vigente && setError(mensajeDe(e)),
    );
    return () => { vigente = false; };
  }, [aprobado, usuarioId]);

  // Con un servicio en curso real ("en servicio ahora", según el servidor) se sigue compartiendo la posición con ese dueño aunque "Disponible" esté apagado.
  // Un agendado confirmado para otro día no cuenta: el servidor no lo marca como `servicioActivo`.
  const compartiendo = estado?.disponible === true || estado?.servicioActivo === true;
  useEffect(() => {
    if (!aprobado || !compartiendo) return;
    const alResultado = (r: ResultadoEnvio) => {
      if (r.tipo === 'ok') {
        setEstado(r.disponibilidad);
        setProblema(null);
        setError(null);
        setUltimoEnvio(Date.now());
        setPosicion(r.posicion);
      } else if (r.tipo === 'ubicacion') {
        setProblema(r.error);
      } else if (r.error.codigo === 'no_disponible') {
        // El servidor ya no lo tiene disponible ni con servicio activo (por ejemplo, lo suspendieron).
        setEstado((e) => e && { ...e, disponible: false, visible: false, motivoNoVisible: 'no_disponible', posicionHaceSeg: null, servicioActivo: false });
        setPosicion(null);
      } else if (r.error.codigo !== 'no_autenticado') {
        setError(r.error.message);
      }
    };
    const detener = iniciarEnvio(alResultado);
    parar.current = detener;
    return () => { detener(); parar.current = null; };
  }, [aprobado, compartiendo, usuarioId]);

  const cambiar = useCallback(async (quiere: boolean) => {
    setCambiando(true);
    setError(null);
    setProblema(null);
    try {
      // Antes de activar se pide el permiso de ubicación: sin él, estar "disponible" no serviría de nada.
      if (quiere) await obtenerPosicion();
      else if (!estado?.servicioActivo) parar.current?.();
      const nuevo = await api<Disponibilidad>('PUT', '/proveedor/disponibilidad', { disponible: quiere });
      setEstado(nuevo);
      if (!quiere && !nuevo.servicioActivo) { setUltimoEnvio(null); setPosicion(null); }
    } catch (e) {
      if (e instanceof ErrorUbicacion) setProblema(e);
      else if (e instanceof ErrorApi) setError(e.message);
    } finally {
      setCambiando(false);
    }
  }, [estado?.servicioActivo]);

  const actualizar = useCallback(async () => {
    try {
      setEstado(await api<Disponibilidad>('GET', '/proveedor/disponibilidad'));
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo !== 'no_autenticado') setError(e.message);
    }
  }, []);

  const detener = useCallback(() => parar.current?.(), []);
  const noVolver = useCallback(() => setPreguntarVolver(false), []);
  const valor = useMemo(
    () => ({ estado, cambiando, error, problema, ultimoEnvio, posicion, preguntarVolver, noVolver, actualizar, cambiar, detener }),
    [estado, cambiando, error, problema, ultimoEnvio, posicion, preguntarVolver, noVolver, actualizar, cambiar, detener]);
  return <ContextoCompartir value={valor}>{children}</ContextoCompartir>;
}
