import type pg from 'pg';
import { transaccion } from './bd.ts';
import type { Consultable } from './bd.ts';
import { ErrorApi } from './errores.ts';

// Intentos de entrar cada 15 minutos.
const MAX_CORREO_E_IP = 10;
const MAX_IP = 50;
/** De todas las direcciones juntas. No frena a quien ya usó la cuenta desde la suya: así nadie puede dejarlo afuera. */
const MAX_CORREO = 100;
// Cuentas nuevas por dirección.
const MAX_REGISTROS_HORA = 10;
const MAX_REGISTROS_DIA = 30;

/** Red que se cuenta: la dirección completa en IPv4 y la red /64 en IPv6. */
const RED = (n: number) => `network(set_masklen($${n}::inet, case family($${n}::inet) when 4 then 32 else 64 end))::inet`;
/** Dentro del propio equipo no se distingue a las personas por su dirección. */
const esLocal = (ip: string) => ip === '::1' || ip.startsWith('127.');
const demasiados = (mensaje: string) => new ErrorApi(429, 'demasiados_intentos', mensaje);

/**
 * Anota un intento de comprobar una contraseña, o responde 429 si ya hubo demasiados en 15 minutos. Se anota antes de
 * comprobarla, para que los envíos simultáneos no eludan el límite. Lo comparten el inicio de sesión y el cambio de contraseña.
 */
export async function anotarIntento(pool: pg.Pool, correo: string, ip: string): Promise<void> {
  await transaccion(pool, async (c) => {
    // Siempre primero la dirección y después el correo: así dos peticiones no se esperan entre sí.
    await c.query(`select pg_advisory_xact_lock(1, hashtext(${RED(1)}::text))`, [ip]);
    await c.query('select pg_advisory_xact_lock(2, hashtext($1))', [correo]);
    const { rows: [n] } = await c.query<{ ambos: number; correo: number; ip: number }>(
      `select count(*) filter (where correo = $1 and ip = ${RED(2)})::int as ambos,
              count(*) filter (where correo = $1)::int as correo,
              count(*) filter (where ip = ${RED(2)})::int as ip
       from intentos_acceso where (correo = $1 or ip = ${RED(2)}) and momento >= now() - interval '15 minutes'`, [correo, ip]);
    const excedido = n!.ambos >= MAX_CORREO_E_IP
      || (n!.ip >= MAX_IP && !esLocal(ip))
      || (n!.correo >= MAX_CORREO && !(await c.query(
        `select 1 from conexiones x join usuarios u on u.id = x.usuario_id where u.correo = $1 and x.ip <<= ${RED(2)} limit 1`, [correo, ip])).rowCount);
    if (excedido) throw demasiados('Hubo demasiados intentos. Espera 15 minutos y vuelve a probar.');
    await c.query(`insert into intentos_acceso (correo, ip) values ($1, ${RED(2)})`, [correo, ip]);
  });
}

/** Un acierto limpia los intentos de ese correo desde esa dirección. Sin dirección (contraseña recuperada), todos los de ese correo. */
export async function limpiarIntentos(bd: Consultable, correo: string, ip: string | null = null): Promise<void> {
  await bd.query(`delete from intentos_acceso where correo = $1 and ($2::inet is null or ip = ${RED(2)})`, [correo, ip]);
}

/** Anota un intento de crear una cuenta, o responde 429. Va antes de cifrar la contraseña, que es costoso. */
export async function anotarRegistro(pool: pg.Pool, ip: string): Promise<void> {
  if (esLocal(ip)) return;
  await transaccion(pool, async (c) => {
    await c.query(`select pg_advisory_xact_lock(3, hashtext(${RED(1)}::text))`, [ip]);
    const { rows: [n] } = await c.query<{ hora: number; dia: number }>(
      `select count(*) filter (where momento >= now() - interval '1 hour')::int as hora, count(*)::int as dia
       from intentos_registro where ip = ${RED(1)} and momento >= now() - interval '1 day'`, [ip]);
    if (n!.hora >= MAX_REGISTROS_HORA || n!.dia >= MAX_REGISTROS_DIA) {
      throw demasiados('Se crearon demasiadas cuentas desde tu conexión. Vuelve a probar más tarde.');
    }
    await c.query(`insert into intentos_registro (ip) values (${RED(1)})`, [ip]);
  });
}
