// A6: entregar o eliminar los datos de una persona. Un solo lugar para ambas cosas: si se agrega una tabla con datos personales, va aquí.
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { Consultable } from './bd.ts';
import { cifrar } from './contrasenas.ts';
import { NOMBRE_ELIMINADO, nombrePublico } from './disponibilidad.ts';
import { ErrorApi, noEncontrado } from './errores.ts';
import { SQL_ABIERTOS } from './estados.ts';
import { cargarNotas, notaDe } from './calificaciones.ts';
import { zonaPorId } from './zonas.ts';

export interface Persona {
  id: string; nombre: string; correo: string; telefono: string; esAdmin: boolean; creadoEn: Date; proveedorId: string | null;
}

const PERSONA = `select u.id, u.nombre, u.correo, u.telefono, u.es_admin as "esAdmin", u.creado_en as "creadoEn", p.id as "proveedorId"
  from usuarios u left join proveedores p on p.usuario_id = u.id where u.eliminado_en is null`;

/** Hasta 50 personas cuyo nombre o correo contiene el texto. */
export async function buscarPersonas(bd: Consultable, texto: string): Promise<Persona[]> {
  const { rows } = await bd.query<Persona>(
    `${PERSONA} and (position(lower($1) in lower(u.nombre)) > 0 or position(lower($1) in u.correo) > 0) order by lower(u.nombre), u.id limit 50`, [texto]);
  return rows;
}

export async function personaPorId(bd: Consultable, id: string): Promise<Persona> {
  const { rows } = await bd.query<Persona>(`${PERSONA} and u.id = $1`, [id]);
  if (!rows[0]) throw noEncontrado();
  return rows[0];
}

/** Lo que impide eliminar ahora. Vacío si se puede. */
export async function impedimentos(bd: Consultable, p: Persona): Promise<{ codigo: string; mensaje: string }[]> {
  if (p.esAdmin) return [{ codigo: 'es_administrador', mensaje: 'Es una cuenta de administrador: no se puede eliminar desde aquí.' }];
  const { rows: [r] } = await bd.query<{ abiertos: number; reportes: number; pendiente: number }>(
    `select
       (select count(*) from solicitudes s where (s.dueno_id = $1 or s.proveedor_id = $2) and s.estado in (${SQL_ABIERTOS}))::int as abiertos,
       (select count(*) from reportes r join solicitudes s on s.id = r.solicitud_id
         where r.estado = 'abierto' and (s.dueno_id = $1 or s.proveedor_id = $2))::int as reportes,
       (select coalesce(sum(proveedor), 0) from pagos where proveedor_id = $2 and estado = 'cerrado' and cobrado > 0
         and transferencia_id is null)::int as pendiente`, [p.id, p.proveedorId]);
  const lista: { codigo: string; mensaje: string }[] = [];
  if (r!.abiertos) lista.push({ codigo: 'servicios_abiertos', mensaje: 'Tiene servicios sin terminar. Espera a que terminen o cancélalos.' });
  if (r!.reportes) lista.push({ codigo: 'reportes_abiertos', mensaje: 'Hay reportes sin resolver en sus servicios. Resuélvelos primero.' });
  if (r!.pendiente > 0) lista.push({ codigo: 'pago_pendiente', mensaje: 'Tiene dinero pendiente de transferir. Registra la transferencia primero.' });
  return lista;
}

// ---------- Entregar ----------

type Valor = string | number | boolean | null;
export interface Entrega {
  secciones: { titulo: string; registros: Record<string, Valor>[] }[];
  fotos: { titulo: string; tipo: string; datos: string }[];
}

const FECHA = (columna: string) => `to_char(${columna} at time zone 'America/Santiago', 'DD-MM-YYYY HH24:MI')`;

/** Todos los datos de una persona, con nombres legibles. Nunca incluye datos de contacto de otra persona ni la nota de un servicio en particular. */
export async function datosDePersona(c: pg.PoolClient, p: Persona): Promise<Entrega> {
  const secciones: Entrega['secciones'] = [];
  const agregar = async (titulo: string, sql: string, valores: unknown[]) => {
    const { rows } = await c.query<Record<string, Valor>>(sql, valores);
    if (rows.length) secciones.push({ titulo, registros: rows });
    return rows;
  };
  await agregar('Cuenta',
    `select nombre as "Nombre", correo as "Correo", telefono as "Celular", ${FECHA('creado_en')} as "Cuenta creada",
       terminos_version as "Versión de los términos aceptados", ${FECHA('terminos_aceptados_en')} as "Términos aceptados"
     from usuarios where id = $1`, [p.id]);
  await agregar('Perros',
    `select nombre as "Nombre", raza as "Raza", edad_anios as "Edad en años", peso_kg as "Peso en kg", microchip as "Microchip",
       vacunas_al_dia as "Vacunas al día", vacunas_detalle as "Detalle de vacunas", alergias_medicamentos as "Alergias o medicamentos",
       conducta_personas as "Con las personas", conducta_perros as "Con otros perros", mordeduras as "Ha mordido",
       mordeduras_detalle as "Detalle de mordeduras", veterinario_nombre as "Veterinario", veterinario_telefono as "Teléfono del veterinario",
       emergencia_nombre as "Contacto de emergencia", emergencia_telefono as "Teléfono de emergencia"
     from perros where usuario_id = $1 order by creado_en, id`, [p.id]);
  await agregar('Direcciones',
    `select nombre as "Nombre", texto as "Dirección", detalle as "Detalle", lat as "Latitud", lng as "Longitud", ${FECHA('creado_en')} as "Guardada"
     from direcciones where usuario_id = $1 order by creado_en, id`, [p.id]);
  await agregar('Autorización veterinaria',
    `select monto_maximo as "Monto máximo", ${FECHA('autorizada_en')} as "Autorizada" from autorizaciones_veterinarias where usuario_id = $1`, [p.id]);

  const comoDueno = await agregar('Servicios que pidió',
    `select ${FECHA('s.creada_en')} as "Pedido", ${FECHA('s.inicio')} as "Día y hora", s.servicio as "Servicio", s.estado as "Estado", s.precio as "Precio",
       pu.nombre as "Proveedor", s.perro ->> 'nombre' as "Perro", s.perro ->> 'raza' as "Raza", s.perro ->> 'mordedurasDetalle' as "Detalle de mordeduras",
       s.direccion_texto as "Dirección", s.direccion_detalle as "Detalle de la dirección",
       s.nota as "Nota", s.nota_final as "Nota del proveedor", s.motivo as "Motivo", s.autorizacion_monto as "Autorización veterinaria",
       pa.cobrado as "Cobrado (simulado)", pa.devuelto as "Devuelto (simulado)", ca.estrellas as "Estrellas que puso"
     from solicitudes s join proveedores p on p.id = s.proveedor_id join usuarios pu on pu.id = p.usuario_id
       left join pagos pa on pa.solicitud_id = s.id left join calificaciones ca on ca.solicitud_id = s.id
     where s.dueno_id = $1 order by s.creada_en, s.id`, [p.id]);
  for (const s of comoDueno) s.Proveedor = nombrePublico(String(s.Proveedor));

  if (p.proveedorId) {
    const [postulacion] = await agregar('Postulación y perfil de proveedor',
      `select estado as "Estado", motivo as "Motivo", presentacion as "Presentación", experiencia as "Experiencia",
         array_to_string(tamanos, ', ') as "Tamaños que recibe", zona_base_id as "Zona base", distancia_maxima_km as "Distancia máxima en km",
         (select string_agg(tipo || ': $' || precio, ', ' order by tipo) from proveedor_servicios where proveedor_id = p.id) as "Servicios y precios",
         ${FECHA('creado_en')} as "Postulación creada"
       from proveedores p where id = $1`, [p.proveedorId]);
    if (postulacion) {
      const zona = postulacion['Zona base'];
      postulacion['Zona base'] = (zona && zonaPorId(String(zona))?.nombre) || zona!;
      const nota = notaDe(await cargarNotas(c, [p.proveedorId]), p.proveedorId);
      postulacion['Calificación promedio'] = nota.calificacion;
      postulacion['Cantidad de calificaciones'] = nota.cantidadCalificaciones;
    }
    await agregar('Referencias',
      `select r ->> 'nombre' as "Nombre", r ->> 'relacion' as "Relación", r ->> 'telefono' as "Teléfono"
       from proveedores p, jsonb_array_elements(p.referencias) r where p.id = $1`, [p.proveedorId]);
    await agregar('Historial como proveedor',
      `select ${FECHA('creado_en')} as "Fecha", accion as "Acción", estado as "Estado", motivo as "Motivo"
       from proveedor_historial where proveedor_id = $1 order by creado_en, id`, [p.proveedorId]);
    await agregar('Horario semanal',
      `select dia as "Día (1 es lunes)", desde::text as "Desde", hasta::text as "Hasta" from proveedor_horario where proveedor_id = $1 order by dia, desde`, [p.proveedorId]);
    await agregar('Bloqueos',
      `select ${FECHA('desde')} as "Desde", ${FECHA('hasta')} as "Hasta", motivo as "Motivo" from proveedor_bloqueos where proveedor_id = $1 order by desde, id`, [p.proveedorId]);
    await agregar('Última posición compartida',
      `select lat as "Latitud", lng as "Longitud", ${FECHA('actualizado_en')} as "Fecha" from proveedor_posiciones where proveedor_id = $1`, [p.proveedorId]);
    await agregar('Servicios que atendió',
      `select ${FECHA('s.creada_en')} as "Pedido", ${FECHA('s.inicio')} as "Día y hora", s.servicio as "Servicio", s.estado as "Estado", s.precio as "Precio",
         s.nota_final as "Nota que dejó", pa.cobrado as "Cobrado (simulado)", pa.comision as "Comisión (simulada)", pa.proveedor as "Recibe (simulado)"
       from solicitudes s left join pagos pa on pa.solicitud_id = s.id where s.proveedor_id = $1 order by s.creada_en, s.id`, [p.proveedorId]);
    await agregar('Transferencias recibidas (simuladas)',
      `select ${FECHA('en')} as "Fecha", monto as "Monto", referencia as "Referencia" from transferencias where proveedor_id = $1 order by en, id`, [p.proveedorId]);
  }
  await agregar('Reportes que envió',
    `select ${FECHA('creado_en')} as "Fecha", tipo as "Tipo", descripcion as "Descripción", estado as "Estado" from reportes where autor_id = $1 order by creado_en, id`, [p.id]);

  await agregar('Conexiones',
    `select ${FECHA('creada_en')} as "Fecha", host(ip) as "Dirección IP", metodo as "Método", ruta as "Ruta", estado as "Estado"
     from conexiones where usuario_id = $1 and creada_en >= now() - interval '30 days' order by creada_en, id`, [p.id]);

  // Las que subió y las de los servicios de sus perros.
  const { rows: fotos } = await c.query<{ titulo: string; tipo: string; datos: string }>(
    `select 'Foto del ' || ${FECHA('f.creado_en')} as titulo, f.tipo, translate(encode(f.datos, 'base64'), E'\\n', '') as datos from fotos f
     where f.usuario_id = $1 or f.id in (select foto_final_id from solicitudes where dueno_id = $1) order by f.creado_en, f.id`, [p.id]);
  return { secciones, fotos };
}

// ---------- Eliminar ----------

/** Motivos que pone el sistema; los demás son texto libre y pueden nombrar a la persona. */
const MOTIVOS_SISTEMA = ['cliente_no_respondio', 'no_realizado', 'proveedor_ocupado', 'proveedor_suspendido'];

/**
 * Borra los datos personales y deja la cuenta vacía, sin acceso. Los servicios, montos y estrellas quedan sin identificarla.
 * Hay que llamarla dentro de una transacción.
 */
export async function eliminarPersona(c: pg.PoolClient, id: string, correoEscrito: string): Promise<void> {
  // Mismo orden de bloqueos que al solicitar: perro, proveedor y al final la cuenta.
  await c.query('select 1 from perros where usuario_id = $1 order by id for update', [id]);
  await c.query('select 1 from proveedores where usuario_id = $1 for update', [id]);
  await c.query('select 1 from usuarios where id = $1 for update', [id]);
  const p = await personaPorId(c, id);
  if (correoEscrito !== p.correo) throw new ErrorApi(409, 'correo_distinto', 'El correo no coincide con el de esta persona.');
  const [impide] = await impedimentos(c, p);
  if (impide) throw new ErrorApi(409, impide.codigo, impide.mensaje);

  // Sus correos en cola y todos los de los servicios en que participó, para que no quede el nombre de su perro.
  await c.query(
    `delete from correos where usuario_id = $1 or solicitud_id in (select id from solicitudes where dueno_id = $1 or proveedor_id = $2)`, [id, p.proveedorId]);
  await c.query(
    `update reportes set descripcion = 'Texto eliminado', nota_resolucion = null
     where autor_id = $1 or solicitud_id in (select id from solicitudes where dueno_id = $1 or proveedor_id = $2)`, [id, p.proveedorId]);
  // Fotos de los servicios de sus perros, que subió el proveedor; las que subió la persona se borran más abajo.
  await c.query(
    `delete from fotos f where f.id in (select foto_final_id from solicitudes where dueno_id = $1)
       and not exists (select 1 from perros where foto_id = f.id) and not exists (select 1 from proveedores where foto_id = f.id)`, [id]);
  await c.query(
    `update solicitudes set nota = null, nota_final = null, foto_final_id = null, direccion_texto = 'Dirección eliminada', direccion_detalle = null, lat = null, lng = null,
       motivo = case when motivo = any($2::text[]) then motivo end,
       perro = jsonb_build_object('nombre', 'Perro eliminado', 'raza', 'Sin datos', 'edadAnios', perro -> 'edadAnios', 'tamano', perro -> 'tamano',
         'conductaPersonas', perro -> 'conductaPersonas', 'conductaPerros', perro -> 'conductaPerros', 'mordeduras', perro -> 'mordeduras', 'mordedurasDetalle', null)
     where dueno_id = $1`, [id, MOTIVOS_SISTEMA]);
  for (const tabla of ['sesiones', 'recuperaciones', 'conexiones', 'direcciones', 'autorizaciones_veterinarias', 'perros']) {
    await c.query(`delete from ${tabla} where usuario_id = $1`, [id]);
  }
  if (p.proveedorId) {
    await c.query('update solicitudes set nota_final = null, motivo = case when motivo = any($2::text[]) then motivo end where proveedor_id = $1', [p.proveedorId, MOTIVOS_SISTEMA]);
    for (const tabla of ['proveedor_posiciones', 'proveedor_horario', 'proveedor_bloqueos', 'proveedor_servicios', 'proveedor_historial']) {
      await c.query(`delete from ${tabla} where proveedor_id = $1`, [p.proveedorId]);
    }
    await c.query('update transferencias set referencia = null where proveedor_id = $1', [p.proveedorId]);
    await c.query(
      `update proveedores set estado = 'suspendido', disponible = false, motivo = null, foto_id = null, presentacion = '', experiencia = '',
         referencias = '[]', tamanos = null, zona_base_id = null, distancia_maxima_km = null where id = $1`, [p.proveedorId]);
  }
  await c.query('delete from fotos where usuario_id = $1', [id]);
  await c.query('delete from intentos_acceso where correo = $1', [p.correo]);
  // Contraseña al azar que nadie conoce: no se puede entrar. El correo queda libre para una cuenta nueva.
  await c.query(
    `update usuarios set nombre = $2, correo = 'eliminada-' || id || '@eliminada.invalid', telefono = '', contrasena_hash = $3,
       terminos_version = null, terminos_aceptados_en = null, eliminado_en = now() where id = $1`,
    [id, NOMBRE_ELIMINADO, await cifrar(randomBytes(32).toString('hex'))]);
}
