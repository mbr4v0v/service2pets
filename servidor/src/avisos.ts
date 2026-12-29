// T6: avisos por correo. Se anotan en la cola `correos` dentro de la transacción del cambio; `limpiar()` los envía.
// El texto nunca lleva dirección, coordenadas, teléfonos, notas ni fotos.
import { createTransport } from 'nodemailer';
import type pg from 'pg';
import { ZONA_HORARIA } from './agenda.ts';
import type { Consultable } from './bd.ts';
import type { ConfigCorreo } from './configuracion.ts';
import { numeroChileno } from './validar.ts';

export type TipoAviso = 'solicitud_nueva' | 'respuesta' | 'cancelacion' | 'recordatorio';
type Destino = 'dueno' | 'proveedor';

const MAX_INTENTOS = 5;
const POR_VUELTA = 20;

const SERVICIOS: Record<string, string> = {
  paseo30: 'Paseo de 30 minutos', paseo60: 'Paseo de 60 minutos', cuidado: 'Cuidado en casa del dueño (1 hora)',
};

const pesos = (n: number) => `$${numeroChileno(n)}`;
const enlace = () => `https://${process.env.HTTPS_HOST?.trim() || 'localhost'}:8443`;

/**
 * Anota un aviso para el dueño, el proveedor o ambos. Hay que llamarla dentro de la transacción del cambio.
 * Las cuentas suspendidas o eliminadas no reciben nada.
 */
export async function encolarAviso(
  bd: Consultable, solicitudId: string, tipo: TipoAviso, destinos: readonly Destino[], asunto: string, mensaje: string,
): Promise<void> {
  const { rows: [s] } = await bd.query<{
    duenoId: string; proveedorUsuarioId: string; servicio: string; perro: string; cuando: string; cobrado: number | null; devuelto: number | null;
  }>(
    // Un inmediato aún sin aceptar no tiene `inicio`: se usa la hora en que se pidió.
    `select s.dueno_id as "duenoId", p.usuario_id as "proveedorUsuarioId", s.servicio, s.perro ->> 'nombre' as perro,
       to_char(coalesce(s.inicio, s.creada_en) at time zone '${ZONA_HORARIA}', 'DD-MM-YYYY "a las" HH24:MI') as cuando,
       pa.cobrado, pa.devuelto
     from solicitudes s join proveedores p on p.id = s.proveedor_id left join pagos pa on pa.solicitud_id = s.id
     where s.id = $1`, [solicitudId]);
  if (!s) return;
  const lineas = [
    mensaje,
    '',
    `Servicio: ${SERVICIOS[s.servicio] ?? s.servicio}`,
    `Perro: ${s.perro}`,
    `Día y hora (Chile): ${s.cuando}`,
    // Sin pago (no se alcanzó a aceptar), no se cobró ni hay nada que devolver.
    ...(tipo === 'cancelacion' ? [`Se cobra: ${pesos(s.cobrado ?? 0)}`, `Se devuelve: ${pesos(s.devuelto ?? 0)}`, '(El dinero es simulado.)'] : []),
    '',
    `Ver en Service2Pets: ${enlace()}`,
  ];
  const usuarios = destinos.map((d) => (d === 'dueno' ? s.duenoId : s.proveedorUsuarioId));
  await bd.query(
    `insert into correos (usuario_id, tipo, solicitud_id, asunto, texto)
     select u.id, $2, $3, $4, $5 from usuarios u
     where u.id = any($1::uuid[]) and u.eliminado_en is null
       and not exists (select 1 from proveedores p where p.usuario_id = u.id and p.estado = 'suspendido')`,
    [usuarios, tipo, solicitudId, `Service2Pets: ${asunto}`, lineas.join('\n')]);
}

/**
 * Recordatorio de los agendados confirmados que empiezan en 3 horas o menos (según `ahora()`). Si se confirmaron con
 * menos de 3 horas, no hay recordatorio. Hay que llamarla dentro de una transacción.
 */
export async function encolarRecordatorios(c: pg.PoolClient): Promise<void> {
  const { rows } = await c.query<{ id: string }>(
    `update solicitudes set recordatorio_en = ahora()
     where id in (select s.id from solicitudes s
       where s.modalidad = 'agendado' and s.estado = 'confirmada' and s.recordatorio_en is null
         and s.inicio > ahora() and s.inicio <= ahora() + interval '3 hours'
         and exists (select 1 from solicitud_historial h
           where h.solicitud_id = s.id and h.estado = 'confirmada' and h.en <= s.inicio - interval '3 hours')
       order by s.id for update skip locked)
     returning id`);
  for (const s of rows) {
    await encolarAviso(c, s.id, 'recordatorio', ['dueno', 'proveedor'], 'recordatorio de tu servicio', 'Te recordamos que pronto tienes un servicio agendado.');
  }
}

let enviando = false;

/**
 * Envía hasta 20 correos pendientes, de a uno, y borra los cerrados hace más de 7 días. Un fallo se reintenta en la
 * siguiente vuelta, hasta 5 intentos. Sin configuración SMTP, todo queda en la cola. Nunca se superpone consigo misma.
 */
export async function enviarCorreos(pool: pg.Pool, config: ConfigCorreo | null): Promise<void> {
  await pool.query(`delete from correos where cerrado_en < now() - interval '7 days'`);
  if (!config || enviando) return;
  enviando = true;
  try {
    const { rows } = await pool.query<{ id: string; para: string; asunto: string; texto: string }>(
      // El margen de 50 s evita dos intentos dentro del mismo minuto. Primero los que nunca se intentaron.
      `select c.id, u.correo as para, c.asunto, c.texto from correos c join usuarios u on u.id = c.usuario_id
       where c.estado = 'pendiente' and u.eliminado_en is null
         and (c.intentado_en is null or c.intentado_en < now() - interval '50 seconds')
       order by c.intentado_en nulls first, c.id limit $1`, [POR_VUELTA]);
    if (!rows.length) return;
    const transporte = createTransport({
      host: config.host,
      port: config.puerto,
      secure: config.tls,
      // Con usuario y sin TLS directo se exige STARTTLS: la contraseña nunca viaja sin cifrar.
      requireTLS: !config.tls && config.usuario !== null,
      ...(config.usuario !== null && { auth: { user: config.usuario, pass: config.contrasena } }),
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
    });
    for (const correo of rows) {
      let enviado = true;
      try {
        await transporte.sendMail({ from: config.remitente, to: correo.para, subject: correo.asunto, text: correo.texto });
      } catch (e) {
        enviado = false;
        // Solo el código: el mensaje de error puede incluir la dirección del destinatario.
        console.error('No se pudo enviar un correo:', (e as { code?: string }).code ?? 'error');
      }
      await pool.query(
        `update correos set intentos = intentos + 1, intentado_en = now(),
           estado = case when $2::boolean then 'enviado' when intentos + 1 >= $3 then 'fallido' else 'pendiente' end,
           cerrado_en = case when $2::boolean or intentos + 1 >= $3 then now() end
         where id = $1`, [correo.id, enviado, MAX_INTENTOS]);
    }
    transporte.close();
  } finally {
    enviando = false;
  }
}
