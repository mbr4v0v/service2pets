import { geocodificadorGoogle, type Geocodificador } from './geocodificador.ts';

export interface ConfigCorreo {
  host: string; puerto: number; usuario: string | null; contrasena: string; tls: boolean; remitente: string;
}

export interface Opciones {
  registro: boolean;
  /** Con clave de Google, modo google; sin ella (null), modo simulado y sin ninguna llamada a Google. */
  google: { clave: string; mapId: string } | null;
  /** null: no hay búsqueda de direcciones (la app normal sin clave de Google). */
  geocodificador: Geocodificador | null;
  /** Geocodificaciones en total al día. */
  limiteDiario: number;
  /** Nombre del servicio de Compose cuyo X-Forwarded-Proto se acepta. null: no se confía en ninguno. */
  servicioHttps: string | null;
  /** null: no se envía ningún correo y quedan en la cola (sin SMTP_HOST). */
  correo: ConfigCorreo | null;
}

function correoDeEntorno(env: NodeJS.ProcessEnv): ConfigCorreo | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const puerto = Number(env.SMTP_PUERTO);
  return {
    host,
    puerto: Number.isInteger(puerto) && puerto > 0 ? puerto : 1025,
    usuario: env.SMTP_USUARIO?.trim() || null,
    contrasena: env.SMTP_CONTRASENA ?? '',
    tls: ['1', 'true', 'si', 'sí'].includes(env.SMTP_TLS?.trim().toLowerCase() ?? ''),
    remitente: env.CORREO_REMITENTE?.trim() || 'Service2Pets <avisos@service2pets.local>',
  };
}

export function opcionesDeEntorno(env: NodeJS.ProcessEnv = process.env): Opciones {
  const clave = env.GOOGLE_MAPS_CLAVE?.trim();
  const limite = Number(env.GOOGLE_LIMITE_DIARIO);
  return {
    registro: true,
    google: clave ? { clave, mapId: env.GOOGLE_MAPS_MAP_ID?.trim() || 'DEMO_MAP_ID' } : null,
    geocodificador: clave ? geocodificadorGoogle(clave) : null,
    limiteDiario: Number.isInteger(limite) && limite > 0 ? limite : 90,
    servicioHttps: env.HTTPS_SERVICIO?.trim() || null,
    correo: correoDeEntorno(env),
  };
}
