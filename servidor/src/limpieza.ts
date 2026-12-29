import type pg from 'pg';
import { encolarRecordatorios, enviarCorreos } from './avisos.ts';
import { transaccion } from './bd.ts';
import type { ConfigCorreo } from './configuracion.ts';
import { SEG_VIGENTE } from './disponibilidad.ts';
import { vencerSolicitudes } from './solicitudes.ts';

const CADA_MS = 60_000;

/**
 * Limpieza periódica: posiciones de más de 5 minutos, coordenadas de Google de más de 30 días
 * fotos sin uso subidas hace más de 24 horas, solicitudes que ya vencieron y agendados no realizados (con `ahora()`). No cambia "disponible".
 * Las fotos finales de un servicio cuentan como usadas: nunca se borran aquí.
 * También anota los recordatorios y envía los correos pendientes (solo si recibe la configuración de correo).
 */
export async function limpiar(pool: pg.Pool, correo: ConfigCorreo | null = null): Promise<void> {
  await vencerSolicitudes(pool);
  await transaccion(pool, encolarRecordatorios);
  await pool.query('delete from proveedor_posiciones where actualizado_en < now() - make_interval(secs => $1)', [SEG_VIGENTE]);
  await pool.query(
    `update direcciones set lat = null, lng = null
     where origen = 'google' and lat is not null and coordenadas_en < now() - interval '30 days'`);
  await pool.query(
    `delete from fotos f where f.creado_en < now() - interval '24 hours'
       and not exists (select 1 from perros where foto_id = f.id)
       and not exists (select 1 from proveedores where foto_id = f.id)
       and not exists (select 1 from solicitudes where foto_final_id = f.id)`);
  // Red de seguridad: ninguna solicitud terminada conserva coordenadas.
  await pool.query(
    `update solicitudes set lat = null, lng = null where lat is not null and estado in ('terminada', 'rechazada', 'vencida', 'cancelada')`);
  await pool.query(`delete from intentos_acceso where momento < now() - interval '15 minutes'`);
  await pool.query(`delete from intentos_registro where momento < now() - interval '1 day'`);
  await pool.query(`delete from conexiones where creada_en < now() - interval '30 days'`);
  // Al final: un servidor de correo lento no atrasa lo demás.
  await enviarCorreos(pool, correo);
}

/** Repite la limpieza cada minuto hasta que se llame a la función devuelta. Una falla no detiene al servidor. */
export function programarLimpieza(pool: pg.Pool, correo: ConfigCorreo | null, avisar: (e: Error) => void): () => void {
  let corriendo = false;
  const reloj = setInterval(() => {
    if (corriendo) return;
    corriendo = true;
    limpiar(pool, correo).catch((e: Error) => avisar(e)).finally(() => { corriendo = false; });
  }, CADA_MS);
  reloj.unref();
  return () => clearInterval(reloj);
}
