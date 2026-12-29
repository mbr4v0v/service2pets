import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { api, mensajeDe } from './api.ts';
import { fijarPendientes } from './componentes.tsx';
import { useCompartir } from './compartir.tsx';
import { useApp } from './contexto.tsx';
import { cuandoTexto } from './textos.ts';
import type { EstadoSolicitud, SolicitudDueno, SolicitudProveedor } from './tipos.ts';

const RAPIDO_MS = 5_000;
const LENTO_MS = 30_000;

export const esAbierta = (e: EstadoSolicitud) => e === 'solicitada' || esActiva(e);
export const esActiva = (e: EstadoSolicitud) => e === 'confirmada' || e === 'en_camino' || e === 'en_puerta' || e === 'en_curso';

/**
 * "En servicio ahora": en camino, en la puerta, en curso, o confirmada e inmediata. Un agendado confirmado para otro día NO cuenta:
 * no activa el envío de la posición ni las consultas cada 5 segundos.
 */
export const enServicioAhora = (s: { estado: EstadoSolicitud; modalidad: 'inmediato' | 'agendado' }) =>
  s.estado === 'en_camino' || s.estado === 'en_puerta' || s.estado === 'en_curso' || (s.estado === 'confirmada' && s.modalidad === 'inmediato');
/** Algo que justifica consultar cada 5 segundos: una solicitud por responder o un servicio en marcha. */
const urgente = (s: { estado: EstadoSolicitud; modalidad: 'inmediato' | 'agendado' }) => s.estado === 'solicitada' || enServicioAhora(s);

interface Contexto {
  /** null hasta la primera respuesta. */
  dueno: SolicitudDueno[] | null;
  proveedor: SolicitudProveedor[] | null;
  /** Marca de tiempo (ms) de la última respuesta: sirve para que las cuentas regresivas no se salten ni se atrasen. */
  recibidoEn: number;
  error: string | null;
  refrescar: () => Promise<void>;
  /** Lo que la franja de avisos muestra en toda la app. */
  avisos: Aviso[];
}

const ContextoSolicitudes = createContext<Contexto | null>(null);
export const useSolicitudes = () => use(ContextoSolicitudes)!;

export interface Aviso { clave: string; texto: string; a: string }

function textoDeCambio(s: SolicitudDueno): string {
  const quien = s.proveedor.nombre;
  switch (s.estado) {
    case 'confirmada': return s.inicio ? `${quien} aceptó tu solicitud para ${s.perro.nombre}: ${cuandoTexto(s.inicio)}.` : `${quien} aceptó tu solicitud para ${s.perro.nombre}.`;
    case 'en_camino': return `${quien} va en camino a buscar a ${s.perro.nombre}.`;
    case 'en_puerta': return `${quien} está en la puerta.`;
    case 'en_curso': return `Comenzó el servicio de ${s.perro.nombre}.`;
    case 'terminada': return `Terminó el servicio de ${s.perro.nombre}.`;
    case 'rechazada': return `${quien} no pudo aceptar tu solicitud.`;
    case 'vencida': return `Tu solicitud para ${s.perro.nombre} venció sin respuesta.`;
    case 'cancelada': return `Se canceló el servicio de ${s.perro.nombre}.`;
    default: return `Cambió el estado del servicio de ${s.perro.nombre}.`;
  }
}

/**
 * Consulta las solicitudes del dueño y del proveedor para toda la app: cada 5 segundos si hay algo abierto o se está
 * disponible, y cada 30 si no. Se detiene con la página oculta y nunca superpone peticiones.
 */
export function ProveedorSolicitudes({ children }: { children: ReactNode }) {
  const { usuario } = useApp();
  const { estado: disponibilidad, actualizar } = useCompartir();
  const { pathname } = useLocation();
  const usuarioId = usuario?.id;
  const comoProveedor = usuario?.estadoProveedor === 'aprobado' || usuario?.estadoProveedor === 'suspendido';
  const [datos, setDatos] = useState<{ dueno: SolicitudDueno[] | null; proveedor: SolicitudProveedor[] | null; recibidoEn: number }>(
    { dueno: null, proveedor: null, recibidoEn: 0 });
  const [error, setError] = useState<string | null>(null);
  const [vistas, setVistas] = useState<Record<string, EstadoSolicitud> | null>(null);
  const enCurso = useRef<Promise<void> | null>(null);

  const traer = useCallback((): Promise<void> => {
    if (enCurso.current) return enCurso.current;
    const peticion = (async () => {
      try {
        const [dueno, proveedor] = await Promise.all([
          api<{ solicitudes: SolicitudDueno[] }>('GET', '/solicitudes'),
          comoProveedor ? api<{ solicitudes: SolicitudProveedor[] }>('GET', '/proveedor/solicitudes') : Promise.resolve(null),
        ]);
        setDatos({ dueno: dueno.solicitudes, proveedor: proveedor ? proveedor.solicitudes : [], recibidoEn: Date.now() });
        setError(null);
      } catch (e) {
        setError(mensajeDe(e));
      }
    })().finally(() => { enCurso.current = null; });
    enCurso.current = peticion;
    return peticion;
  }, [comoProveedor]);

  const refrescar = useCallback(async () => {
    await (enCurso.current ?? Promise.resolve()); // Nunca dos peticiones a la vez.
    await traer();
  }, [traer]);

  // Al cambiar de cuenta se parte de cero.
  useEffect(() => {
    setDatos({ dueno: null, proveedor: null, recibidoEn: 0 });
    setVistas(null);
    setError(null);
  }, [usuarioId]);

  const hayAbiertas = Boolean(datos.dueno?.some(urgente) || datos.proveedor?.some(urgente));
  const intervalo = hayAbiertas || disponibilidad?.disponible ? RAPIDO_MS : LENTO_MS;
  useEffect(() => {
    if (!usuarioId) return;
    let vigente = true;
    let reloj = 0;
    const programar = () => {
      window.clearTimeout(reloj);
      if (vigente && !document.hidden) reloj = window.setTimeout(() => { void ciclo(); }, intervalo);
    };
    async function ciclo(): Promise<void> {
      window.clearTimeout(reloj);
      if (!vigente || document.hidden) return;
      await traer();
      programar();
    }
    const alCambiarVisibilidad = () => { if (document.hidden) window.clearTimeout(reloj); else void ciclo(); };
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    void ciclo();
    return () => {
      vigente = false;
      window.clearTimeout(reloj);
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
    };
  }, [usuarioId, intervalo, traer]);

  // Si cambia el servicio activo, la disponibilidad (y con ella el envío de la posición) se vuelve a consultar.
  const hayActivo = Boolean(datos.proveedor?.some(enServicioAhora));
  const activoAntes = useRef(false);
  useEffect(() => {
    if (activoAntes.current !== hayActivo) {
      activoAntes.current = hayActivo;
      if (comoProveedor && datos.recibidoEn) void actualizar();
    }
  }, [hayActivo, comoProveedor, datos.recibidoEn, actualizar]);

  // Qué estados ya vio la persona: al entrar a "Servicios" se dan por vistos.
  const enServicios = pathname.startsWith('/servicios');
  useEffect(() => {
    if (!datos.dueno) return;
    if (vistas === null || enServicios) {
      setVistas(Object.fromEntries(datos.dueno.map((s) => [s.id, s.estado])));
    }
  }, [datos.dueno, vistas, enServicios]);

  const avisos = useMemo<Aviso[]>(() => {
    const lista: Aviso[] = [];
    const porResponder = datos.proveedor?.filter((s) => s.estado === 'solicitada') ?? [];
    if (porResponder.length) {
      lista.push({
        clave: 'por-responder',
        texto: porResponder.length === 1 ? 'Tienes 1 solicitud por responder.' : `Tienes ${porResponder.length} solicitudes por responder.`,
        a: '/proveedor',
      });
    }
    const canceladas = datos.proveedor?.filter((s) => s.estado === 'cancelada' && s.canceladaPor !== 'proveedor' && esReciente(s.historial.at(-1)?.en)) ?? [];
    for (const s of canceladas) lista.push({ clave: `c-${s.id}`, texto: `Se canceló el servicio de ${s.perro.nombre}.`, a: '/proveedor' });
    if (vistas) {
      for (const s of datos.dueno ?? []) {
        if (vistas[s.id] !== s.estado && s.estado !== 'solicitada') lista.push({ clave: `d-${s.id}-${s.estado}`, texto: textoDeCambio(s), a: '/servicios' });
      }
    }
    return lista;
  }, [datos, vistas]);

  const visibles = useMemo(
    () => (!usuarioId ? [] : avisos.filter((a) => (pathname === '/proveedor' ? a.a !== '/proveedor'
      // Fuera del modo proveedor, la llegada tiene su propia franja.
      : pathname.startsWith('/proveedor/') || !/-en_(camino|puerta)$/.test(a.clave)))),
    [avisos, pathname, usuarioId]);
  const enPuerta = datos.dueno?.filter((s) => s.estado === 'en_puerta').length ?? 0;
  useEffect(() => {
    fijarPendientes(visibles.length + enPuerta);
    return () => fijarPendientes(0);
  }, [visibles.length, enPuerta]);

  const valor = useMemo(() => ({ ...datos, error, refrescar, avisos: visibles }), [datos, error, refrescar, visibles]);
  return <ContextoSolicitudes value={valor}>{children}</ContextoSolicitudes>;
}

/** Una cancelación del dueño solo se avisa si es de los últimos 10 minutos: no se repite para siempre. */
function esReciente(iso: string | undefined): boolean {
  return iso !== undefined && Date.now() - new Date(iso).getTime() < 10 * 60_000;
}

/** Franja con enlace para quien tenga una solicitud por responder o un cambio de estado. */
export function FranjaAvisos() {
  const { avisos } = useSolicitudes();
  if (!avisos.length) return null;
  return (
    <div className="franja" role="status" aria-live="polite">
      {avisos.slice(0, 3).map((a) => <Link key={a.clave} to={a.a}>{a.texto} <span>Ver</span></Link>)}
      {avisos.length > 3 && <p>Y {avisos.length - 3} más.</p>}
    </div>
  );
}
