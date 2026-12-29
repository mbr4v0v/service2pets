import { ErrorApi, api } from './api.ts';
import type { Disponibilidad, Punto } from './tipos.ts';

export type CodigoUbicacion = 'sin_https' | 'sin_soporte' | 'denegado' | 'no_disponible' | 'tiempo';

export class ErrorUbicacion extends Error {
  readonly codigo: CodigoUbicacion;

  constructor(codigo: CodigoUbicacion, mensaje: string) {
    super(mensaje);
    this.codigo = codigo;
  }
}

/** Dirección de esta misma máquina por HTTPS (puerto 8443), para compartir la ubicación desde el celular. */
export const direccionHttps = () => `https://${location.hostname}:8443/`;

/** Sin HTTPS (ni localhost), el navegador no entrega la ubicación. */
export const sinHttps = () => !window.isSecureContext;

const MENSAJES: Record<CodigoUbicacion, string> = {
  sin_https: 'Este navegador solo comparte la ubicación en una conexión segura (HTTPS). Entra por la dirección HTTPS de esta app.',
  sin_soporte: 'Este dispositivo o navegador no permite obtener la ubicación.',
  denegado: 'No tenemos permiso para usar tu ubicación. Actívalo en los ajustes del navegador o del sitio y vuelve a intentarlo.',
  no_disponible: 'No pudimos determinar tu ubicación. Revisa que el GPS esté activado e inténtalo de nuevo.',
  tiempo: 'Tu ubicación tardó demasiado en llegar. Inténtalo de nuevo, de preferencia al aire libre.',
};

export function obtenerPosicion(): Promise<Punto & { precisionM: number }> {
  return new Promise((listo, falla) => {
    if (sinHttps()) return falla(new ErrorUbicacion('sin_https', MENSAJES.sin_https));
    if (!navigator.geolocation) return falla(new ErrorUbicacion('sin_soporte', MENSAJES.sin_soporte));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => listo({ lat: coords.latitude, lng: coords.longitude, precisionM: Math.min(10000, Math.round(coords.accuracy)) }),
      ({ code }) => {
        const c: CodigoUbicacion = code === 1 ? 'denegado' : code === 3 ? 'tiempo' : 'no_disponible';
        falla(new ErrorUbicacion(c, MENSAJES[c]));
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 },
    );
  });
}

/** Envía la posición actual antes de "Llegué". Si el celular no la da, falla como el servidor, con `sin_ubicacion`. */
export async function enviarPosicionActual(): Promise<void> {
  const posicion = await obtenerPosicion().catch(() => {
    throw new ErrorApi(409, 'sin_ubicacion', 'No tenemos tu ubicación actual. Activa la ubicación del celular e inténtalo de nuevo.');
  });
  await api('PUT', '/proveedor/posicion', posicion);
}

export type ResultadoEnvio =
  | { tipo: 'ok'; disponibilidad: Disponibilidad; posicion: Punto }
  | { tipo: 'ubicacion'; error: ErrorUbicacion }
  | { tipo: 'api'; error: ErrorApi };

const ENVIAR_CADA_MS = 30_000;

/**
 * Envía la posición ahora y cada 30 segundos, sin dejar peticiones superpuestas: el siguiente envío se programa
 * cuando termina el anterior. Se pausa mientras la página está oculta y sigue al volver. Devuelve la función que lo detiene.
 */
export function iniciarEnvio(alResultado: (r: ResultadoEnvio) => void): () => void {
  let activo = true;
  let reloj = 0;
  let actual: AbortController | null = null;
  let bloqueo: WakeLockSentinel | null = null;

  const pausar = () => {
    window.clearTimeout(reloj);
    actual?.abort();
    actual = null;
  };

  async function ciclo(): Promise<void> {
    pausar();
    if (!activo || document.hidden) return;
    const control = new AbortController();
    actual = control;
    let seguir = true;
    try {
      const { lat, lng, precisionM } = await obtenerPosicion();
      if (control.signal.aborted) return;
      await api('PUT', '/proveedor/posicion', { lat, lng, precisionM }, control.signal);
      const disponibilidad = await api<Disponibilidad>('GET', '/proveedor/disponibilidad', undefined, control.signal);
      if (!control.signal.aborted) alResultado({ tipo: 'ok', disponibilidad, posicion: { lat, lng } });
    } catch (e) {
      if (control.signal.aborted) return;
      if (e instanceof ErrorUbicacion) {
        alResultado({ tipo: 'ubicacion', error: e });
        seguir = e.codigo !== 'denegado' && e.codigo !== 'sin_https' && e.codigo !== 'sin_soporte';
      } else if (e instanceof ErrorApi) {
        alResultado({ tipo: 'api', error: e });
        seguir = e.codigo !== 'no_disponible' && e.codigo !== 'no_autenticado';
      }
    }
    if (seguir && activo && !control.signal.aborted && !document.hidden) reloj = window.setTimeout(() => void ciclo(), ENVIAR_CADA_MS);
  }

  // La pantalla encendida no se apaga mientras se comparte, si el navegador lo permite.
  async function mantenerPantalla(): Promise<void> {
    try {
      bloqueo = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      bloqueo = null; // Sin permiso o con poca batería: se sigue sin él.
    }
  }

  function alCambiarVisibilidad() {
    if (document.hidden) {
      pausar();
    } else if (activo) {
      void mantenerPantalla();
      void ciclo();
    }
  }

  document.addEventListener('visibilitychange', alCambiarVisibilidad);
  window.addEventListener('pagehide', pausar);
  void mantenerPantalla();
  void ciclo();

  return () => {
    activo = false;
    pausar();
    document.removeEventListener('visibilitychange', alCambiarVisibilidad);
    window.removeEventListener('pagehide', pausar);
    void bloqueo?.release().catch(() => {});
    bloqueo = null;
  };
}
