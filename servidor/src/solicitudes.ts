import type pg from 'pg';
import { encolarAviso } from './avisos.ts';
import { transaccion, type Consultable } from './bd.ts';
import { SEG_ANTIGUA, SEG_VIGENTE, borrarPosicionSiLibre, nombrePublico } from './disponibilidad.ts';
import {
  SQL_ABIERTOS, SQL_FINALES, SEG_ESPERA_PUERTA, SQL_PERRO_PUBLICO, esActivo, esFinal, type EstadoSolicitud,
} from './estados.ts';
import { ErrorApi, noEncontrado } from './errores.ts';
import { cobroCancelacion, cerrarPagoCancelado, cerrarPagoTerminado, crearPago } from './pagos.ts';
import { aproximar, distanciaKm, minutosAPie, redondearKm } from './geo.ts';
import { zonaPorId } from './zonas.ts';

export type Autor = 'dueno' | 'proveedor' | 'administrador' | 'sistema';
export type TipoReporte = 'emergencia' | 'problema';

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** Todo lo necesario para armar cualquier vista de una solicitud. La posición exacta del proveedor solo la usa `vistaDueno`. */
const SELECCION = `s.id, s.dueno_id as "duenoId", s.proveedor_id as "proveedorId", p.usuario_id as "proveedorUsuarioId", s.perro_id as "perroId",
  s.servicio, s.modalidad, s.inicio, s.fin, s.estado, s.precio, s.comision, s.pago_proveedor as "pagoProveedor", s.comision_porcentaje as "comisionPorcentaje",
  s.nota, s.primer_encuentro as "primerEncuentro",
  s.creada_en as "creadaEn", s.vence_en as "venceEn",
  greatest(0, ceil(extract(epoch from s.vence_en - ahora())))::int as "venceEnSeg",
  extract(epoch from s.inicio - ahora())::float8 as "segHastaInicio",
  (s.modalidad = 'agendado' and s.estado = 'confirmada' and s.fin <= ahora()) as "noRealizado",
  p.zona_base_id as "zonaBaseId",
  s.motivo, s.cancelada_por as "canceladaPor", s.con_costo as "conCosto", s.sin_perjuicio as "sinPerjuicio",
  case when s.estado = 'en_puerta' then greatest(0, ceil(${SEG_ESPERA_PUERTA} - extract(epoch from ahora() - s.llegada_en)))::int end as "esperaPuertaSeg", s.nota_final as "notaFinal",
  s.foto_final_id is not null as "tieneFotoFinal", s.perro as "copiaPerro", s.direccion_texto as "direccionTexto",
  s.direccion_detalle as "direccionDetalle", s.lat, s.lng, s.autorizacion_monto as "autorizacionMonto",
  (select coalesce(jsonb_agg(jsonb_build_object('estado', h.estado, 'por', h.por, 'en', to_char(h.en at time zone 'UTC', ${ISO})) order by h.id), '[]')
     from solicitud_historial h where h.solicitud_id = s.id) as historial,
  exists (select 1 from reportes r where r.solicitud_id = s.id and r.tipo = 'emergencia' and r.estado = 'abierto') as emergencia,
  du.nombre as "duenoNombre", du.telefono as "duenoTelefono", pu.nombre as "proveedorNombre", pu.telefono as "proveedorTelefono",
  pos.lat as "posLat", pos.lng as "posLng",
  greatest(0, floor(extract(epoch from now() - pos.actualizado_en)))::int as "posHaceSeg",
  pa.estado as "pagoEstado", pa.total as "pagoTotal", pa.cobrado as "pagoCobrado", pa.devuelto as "pagoDevuelto",
  pa.comision as "pagoComision", pa.proveedor as "pagoRecibe", ca.estrellas as "estrellas"`;

const DESDE = `from solicitudes s join usuarios du on du.id = s.dueno_id join proveedores p on p.id = s.proveedor_id
  join usuarios pu on pu.id = p.usuario_id left join proveedor_posiciones pos on pos.proveedor_id = p.id
  left join pagos pa on pa.solicitud_id = s.id left join calificaciones ca on ca.solicitud_id = s.id`;

interface CopiaPerro {
  nombre: string; raza: string; edadAnios: number; tamano: string; conductaPersonas: string; conductaPerros: string;
  mordeduras: boolean; mordedurasDetalle: string | null;
  pesoKg?: number; vacunasAlDia?: boolean; alergiasMedicamentos?: string | null; tieneFoto?: boolean;
  veterinario?: { nombre: string | null; telefono: string | null }; emergencia?: { nombre: string; telefono: string };
}

export interface FilaSolicitud {
  id: string; duenoId: string; proveedorId: string; proveedorUsuarioId: string; perroId: string | null;
  servicio: string; modalidad: 'inmediato' | 'agendado'; inicio: Date | null; fin: Date | null; estado: EstadoSolicitud; precio: number; comision: number; pagoProveedor: number; comisionPorcentaje: number; nota: string | null;
  primerEncuentro: boolean; creadaEn: Date; venceEn: Date; venceEnSeg: number; motivo: string | null; canceladaPor: string | null;
  conCosto: boolean; sinPerjuicio: boolean; esperaPuertaSeg: number | null; notaFinal: string | null; tieneFotoFinal: boolean; copiaPerro: CopiaPerro; direccionTexto: string;
  direccionDetalle: string | null; lat: number | null; lng: number | null; autorizacionMonto: number;
  historial: { estado: string; por: string; en: string }[]; emergencia: boolean;
  duenoNombre: string; duenoTelefono: string; proveedorNombre: string; proveedorTelefono: string;
  posLat: number | null; posLng: number | null; posHaceSeg: number | null;
  /** Segundos hasta `inicio` (negativo si ya pasó); null en los inmediatos sin intervalo. */
  segHastaInicio: number | null;
  /** Agendado confirmado cuyo `fin` ya pasó: nadie salió. */
  noRealizado: boolean;
  zonaBaseId: string | null;
  /** Pago simulado: todo null si la solicitud no tiene pago. Los montos son null mientras está `retenido`. */
  pagoEstado: 'retenido' | 'cerrado' | null; pagoTotal: number | null; pagoCobrado: number | null; pagoDevuelto: number | null;
  pagoComision: number | null; pagoRecibe: number | null;
  /** Nota que puso el dueño. Nunca se entrega al proveedor ni al administrador. */
  estrellas: number | null;
}

/**
 * Pasa a `vencida` las solicitudes cuyo plazo terminó y a `cancelada` por el sistema (motivo `no_realizado`) los agendados
 * confirmados cuyo `fin` ya pasó. Se llama en cada lectura y acción, no solo en la limpieza. Las filas que otra operación
 * tiene bloqueada se saltan: esa operación las resuelve (y evita abrazos mortales).
 */
export async function vencerSolicitudes(bd: Consultable): Promise<void> {
  const vencer = async (c: Consultable) => {
    const vencidas = await c.query<{ id: string }>(
      `select id from solicitudes where estado = 'solicitada' and vence_en <= ahora() order by id for update skip locked`);
    for (const r of vencidas.rows) await cambiarEstado(c, r.id, 'vencida', 'sistema');
    const { rows } = await c.query<{ id: string }>(
      `select id from solicitudes where estado = 'confirmada' and modalidad = 'agendado' and fin <= ahora() order by id for update skip locked`);
    for (const r of rows) await cambiarEstado(c, r.id, 'cancelada', 'sistema', { motivo: 'no_realizado', canceladaPor: 'sistema' });
  };
  if ('totalCount' in bd) await transaccion(bd as pg.Pool, vencer);
  else await vencer(bd);
}

export async function cargarSolicitud(bd: Consultable, id: string, bloquear = false): Promise<FilaSolicitud | undefined> {
  // `for update of s` bloquea solo la solicitud, no al proveedor ni a las cuentas.
  const { rows } = await bd.query<FilaSolicitud>(`select ${SELECCION} ${DESDE} where s.id = $1${bloquear ? ' for update of s' : ''}`, [id]);
  return rows[0];
}

/** Abiertas primero (en servicio ahora y solicitadas; luego los agendados confirmados, por inicio) y luego las 20 finales más recientes. */
export async function listarSolicitudes(bd: Consultable, alcance: { duenoId: string } | { proveedorUsuarioId: string }): Promise<FilaSolicitud[]> {
  const [condicion, valor] = 'duenoId' in alcance ? ['s.dueno_id = $1', alcance.duenoId] : ['p.usuario_id = $1', alcance.proveedorUsuarioId];
  const abiertas = await bd.query<FilaSolicitud>(
    `select ${SELECCION} ${DESDE} where ${condicion} and s.estado in (${SQL_ABIERTOS})
     order by (s.estado = 'confirmada' and s.modalidad = 'agendado'), case when s.estado = 'confirmada' and s.modalidad = 'agendado' then s.inicio end, s.creada_en desc, s.id`, [valor]);
  const finales = await bd.query<FilaSolicitud>(
    `select ${SELECCION} ${DESDE} where ${condicion} and s.estado in (${SQL_FINALES}) order by s.actualizada_en desc, s.id limit 20`, [valor]);
  return [...abiertas.rows, ...finales.rows];
}

/** Para el administrador: las últimas 100, con un filtro opcional por estado. */
export async function listarParaAdmin(bd: Consultable, estado: string | null): Promise<FilaSolicitud[]> {
  const { rows } = await bd.query<FilaSolicitud>(
    `select ${SELECCION} ${DESDE} where ($1::text is null or s.estado = $1) order by s.creada_en desc, s.id limit 100`, [estado]);
  return rows;
}

export const solicitudVencida = () => new ErrorApi(409, 'solicitud_vencida', 'La solicitud venció: nadie la respondió a tiempo.');
export const estadoInvalido = (mensaje = 'Esta acción ya no corresponde al estado del servicio.') => new ErrorApi(409, 'estado_invalido', mensaje);

/**
 * Bloquea primero al proveedor y luego la solicitud, siempre en ese orden, para que acciones simultáneas no se crucen:
 * gana una sola. Si la solicitud ya venció, queda registrada como vencida y se responde 409 `solicitud_vencida`.
 */
export async function conBloqueo<T>(pool: pg.Pool, id: string, fn: (c: pg.PoolClient, fila: FilaSolicitud) => Promise<T>, vencidaEsInvalida = false): Promise<T> {
  const { rows } = await pool.query<{ proveedorId: string }>('select proveedor_id as "proveedorId" from solicitudes where id = $1', [id]);
  if (!rows[0]) throw noEncontrado();
  const resultado = await transaccion(pool, async (c) => {
    await c.query('select 1 from proveedores where id = $1 for update', [rows[0]!.proveedorId]);
    const fila = await cargarSolicitud(c, id, true);
    if (!fila) throw noEncontrado();
    if (fila.estado === 'vencida') return 'vencida' as const;
    if (fila.estado === 'solicitada' && fila.venceEnSeg <= 0) {
      await cambiarEstado(c, id, 'vencida', 'sistema');
      return 'vencida' as const;
    }
    let actual = fila;
    if (fila.noRealizado) {
      // Nadie salió y el servicio ya terminó: queda cancelado por el sistema.
      await cambiarEstado(c, id, 'cancelada', 'sistema', { motivo: 'no_realizado', canceladaPor: 'sistema' });
      if (!vencidaEsInvalida) return 'no_realizado' as const;
      actual = (await cargarSolicitud(c, id, true))!;
    }
    return { valor: await fn(c, actual) };
  });
  // Informar un problema sobre algo que nunca se confirmó es simplemente un estado que no corresponde (D8).
  if (resultado === 'no_realizado') throw estadoInvalido();
  if (resultado === 'vencida') throw vencidaEsInvalida ? estadoInvalido('Solo puedes informar un problema de un servicio que ya fue aceptado.') : solicitudVencida();
  return resultado.valor;
}

interface Cambio {
  motivo?: string | null;
  canceladaPor?: 'dueno' | 'proveedor' | 'administrador' | 'sistema';
  sinPerjuicio?: boolean;
  /** El proveedor cancela porque nadie abrió tras 10 minutos: se cobra el 50 %. No se deduce del motivo, que es texto libre. */
  noRespondio?: boolean;
  notaFinal?: string | null;
  fotoFinalId?: string | null;
}

/**
 * Cambia el estado y lo anota en el historial. Al llegar a un estado final borra las coordenadas de la copia de la
 * dirección y los datos del perro que el proveedor solo ve durante el servicio. Aquí, y solo aquí, se crea y se cierra el pago
 * (en la misma transacción), así que hay que llamarla siempre dentro de una transacción y con la fila bloqueada.
 */
export async function cambiarEstado(bd: Consultable, id: string, estado: EstadoSolicitud, por: Autor, cambio: Cambio = {}): Promise<void> {
  if ('totalCount' in bd) throw new Error('cambiarEstado debe llamarse dentro de una transacción.');
  const final = esFinal(estado);
  // Pago (R9, R10): se retiene al aceptar y se cierra al terminar o cancelar. El costo se calcula con el estado de antes del cambio.
  let conCosto: boolean | null = null;
  if (estado === 'confirmada') {
    await crearPago(bd, id);
  } else if (estado === 'terminada') {
    await cerrarPagoTerminado(bd, id);
  } else if (estado === 'cancelada') {
    const antes = await cargarSolicitud(bd, id);
    if (!antes) throw noEncontrado();
    const cobrado = cobroCancelacion(antes, por, cambio.noRespondio);
    await cerrarPagoCancelado(bd, id, cobrado, antes.comisionPorcentaje);
    conCosto = cobrado > 0;
  }
  await bd.query(
    `update solicitudes set estado = $2::text, actualizada_en = ahora(),
       motivo = case when $3::text is null then motivo else $3 end,
       cancelada_por = coalesce($4, cancelada_por),
       con_costo = coalesce($5, con_costo),
       sin_perjuicio = coalesce($9, sin_perjuicio),
       llegada_en = case when $2::text = 'en_puerta' then ahora() else llegada_en end,
       nota_final = coalesce($6, nota_final),
       foto_final_id = coalesce($7, foto_final_id),
       lat = case when $8 then null else lat end,
       lng = case when $8 then null else lng end,
       perro = case when $8 then ${SQL_PERRO_PUBLICO} else perro end
     where id = $1`,
    [id, estado, cambio.motivo ?? null, cambio.canceladaPor ?? null, conCosto, cambio.notaFinal ?? null, cambio.fotoFinalId ?? null, final, cambio.sinPerjuicio ?? null]);
  await bd.query('insert into solicitud_historial (solicitud_id, estado, por) values ($1, $2, $3)', [id, estado, por]);
  await avisarCambio(bd, id, estado, por);
  // Privacidad: si ya había salido hacia el servicio, al cerrarse queda no disponible y vuelve al mapa solo cuando él lo active.
  // Así no reaparece junto a la casa del cliente. Quien llama borra después la posición con `liberarProveedor`.
  if (final) {
    await bd.query(
      `update proveedores p set disponible = false from solicitudes s
       where s.id = $1 and p.id = s.proveedor_id and p.disponible
         and exists (select 1 from solicitud_historial h where h.solicitud_id = s.id and h.estado = 'en_camino')`, [id]);
  }
}

/** Aviso por correo (T6) del cambio recién hecho; el pago ya está cerrado, así que sus montos son los definitivos. */
async function avisarCambio(bd: Consultable, id: string, estado: EstadoSolicitud, por: Autor): Promise<void> {
  if (estado === 'confirmada') {
    await encolarAviso(bd, id, 'respuesta', ['dueno'], 'aceptaron tu solicitud', 'El proveedor aceptó tu solicitud.');
  } else if (estado === 'rechazada') {
    await encolarAviso(bd, id, 'respuesta', ['dueno'], 'no pudieron aceptar tu solicitud', 'El proveedor no pudo aceptar tu solicitud.');
  } else if (estado === 'vencida') {
    await encolarAviso(bd, id, 'respuesta', ['dueno'], 'tu solicitud venció', 'Tu solicitud venció: nadie la respondió a tiempo.');
  } else if (estado === 'cancelada') {
    // A la otra persona; si cancela el administrador (o el sistema), a las dos.
    const destinos = por === 'dueno' ? ['proveedor'] as const : por === 'proveedor' ? ['dueno'] as const : ['dueno', 'proveedor'] as const;
    await encolarAviso(bd, id, 'cancelacion', destinos, 'se canceló un servicio', 'Se canceló un servicio.');
  }
}

/** Teléfono para `wa.me`: solo dígitos y con el 56 de Chile. Una cuenta eliminada no tiene teléfono. */
function contactoWhatsapp(estado: EstadoSolicitud, telefono: string): string | null {
  const digitos = telefono.replace(/\D/g, '');
  if (!esActivo(estado) || !digitos) return null;
  return digitos.startsWith('56') && digitos.length > 9 ? digitos : `56${digitos}`;
}

/** Tras terminar o cancelar un servicio activo, si el proveedor no está disponible se borra su posición. */
export const liberarProveedor = borrarPosicionSiLibre;

// ---------- Vistas ----------

const SEG_POSICION = SEG_VIGENTE;

function comun(f: FilaSolicitud, rol: 'dueno' | 'proveedor') {
  return {
    id: f.id,
    rol,
    estado: f.estado,
    servicio: f.servicio,
    modalidad: f.modalidad,
    inicio: f.modalidad === 'agendado' ? f.inicio : null,
    fin: f.modalidad === 'agendado' ? f.fin : null,
    precio: f.precio,
    nota: f.nota,
    primerEncuentro: f.primerEncuentro,
    creadaEn: f.creadaEn,
    venceEn: f.venceEn,
    venceEnSeg: f.estado === 'solicitada' ? f.venceEnSeg : null,
    motivo: f.motivo,
    canceladaPor: f.canceladaPor,
    conCosto: f.conCosto,
    esperaPuertaSeg: f.esperaPuertaSeg,
    historial: f.historial,
    notaFinal: f.notaFinal,
    tieneFotoFinal: f.tieneFotoFinal,
    emergencia: f.emergencia,
  };
}

/** Lo que recibe el proveedor y la comisión: lo copiado mientras no termina; al cerrarse el pago, valen sus montos. */
function montos(f: FilaSolicitud) {
  const cerrado = f.pagoEstado === 'cerrado';
  return { comision: cerrado ? f.pagoComision! : f.comision, pagoProveedor: cerrado ? f.pagoRecibe! : f.pagoProveedor };
}

/** Lo que ve el dueño. La posición exacta del proveedor solo sale en `en_camino`, `en_puerta` y `en_curso` (M8). */
export function vistaDueno(f: FilaSolicitud) {
  const activo = esActivo(f.estado);
  const sigue = (f.estado === 'en_camino' || f.estado === 'en_puerta' || f.estado === 'en_curso') && f.posLat !== null && f.posLng !== null
    && f.posHaceSeg !== null && f.posHaceSeg <= SEG_POSICION;
  // Punto exacto de su propia dirección solo con servicio activo; las coordenadas de la copia se borran al llegar a un estado final.
  const lugar = activo && f.lat !== null && f.lng !== null
    ? {
      lat: f.lat, lng: f.lng,
      distanciaKm: sigue ? redondearKm(distanciaKm({ lat: f.posLat!, lng: f.posLng! }, { lat: f.lat, lng: f.lng })) : null,
    }
    : null;
  // R13: solo mientras viene y con posición vigente.
  const etaMin = f.estado === 'en_camino' && sigue && f.lat !== null && f.lng !== null
    ? minutosAPie(distanciaKm({ lat: f.posLat!, lng: f.posLng! }, { lat: f.lat, lng: f.lng })) : null;
  return {
    ...comun(f, 'dueno'),
    etaMin,
    contactoWhatsapp: contactoWhatsapp(f.estado, f.proveedorTelefono),
    // Solo si puede cancelar; es el mismo cálculo que usa `costoVisto` y el cierre del pago.
    costoCancelar: ['solicitada', 'confirmada', 'en_camino', 'en_puerta'].includes(f.estado) ? cobroCancelacion(f, 'dueno') : null,
    calificacion: f.estrellas,
    pago: f.pagoEstado ? { estado: f.pagoEstado, total: f.pagoTotal, cobrado: f.pagoCobrado, devuelto: f.pagoDevuelto } : null,
    perro: { id: f.perroId, nombre: f.copiaPerro.nombre },
    direccion: { texto: f.direccionTexto, detalle: f.direccionDetalle },
    proveedor: activo
      ? { id: f.proveedorId, nombre: f.proveedorNombre, telefono: f.proveedorTelefono }
      : { id: f.proveedorId, nombre: nombrePublico(f.proveedorNombre) },
    posicionProveedor: sigue ? { lat: f.posLat, lng: f.posLng, haceSeg: f.posHaceSeg, antigua: f.posHaceSeg! > SEG_ANTIGUA } : null,
    lugar,
  };
}

/** Lo que ve el proveedor: punto aproximado antes de aceptar y datos exactos solo mientras el servicio está activo (S4, M8, C7). */
export function vistaProveedor(f: FilaSolicitud) {
  const activo = esActivo(f.estado);
  const final = esFinal(f.estado);
  const c = f.copiaPerro;
  const conPosicion = f.posLat !== null && f.posLng !== null && f.posHaceSeg !== null && f.posHaceSeg <= SEG_POSICION;
  const direccion = f.lat !== null && f.lng !== null ? { lat: f.lat, lng: f.lng } : null;
  // M3: un agendado solicitado o confirmado mide la distancia desde su zona base, no desde su posición.
  const zona = f.zonaBaseId ? zonaPorId(f.zonaBaseId) : undefined;
  const desdeBase = f.modalidad === 'agendado' && (f.estado === 'solicitada' || f.estado === 'confirmada');

  let lugar: object | null = null;
  if (!final && direccion) {
    if (activo) {
      const km = desdeBase ? (zona ? redondearKm(distanciaKm(zona, direccion)) : null)
        : conPosicion ? redondearKm(distanciaKm({ lat: f.posLat!, lng: f.posLng! }, direccion)) : null;
      lugar = { ...direccion, distanciaKm: km, texto: f.direccionTexto, detalle: f.direccionDetalle, aproximado: false };
    } else {
      const punto = aproximar(direccion);
      const km = desdeBase ? (zona ? redondearKm(distanciaKm(zona, punto)) : null)
        : conPosicion ? redondearKm(distanciaKm(aproximar({ lat: f.posLat!, lng: f.posLng! }), punto)) : null;
      lugar = { ...punto, distanciaKm: km, aproximado: true };
    }
  }
  const perro = {
    nombre: c.nombre, raza: c.raza, edadAnios: c.edadAnios, tamano: c.tamano, conductaPersonas: c.conductaPersonas,
    conductaPerros: c.conductaPerros, mordeduras: c.mordeduras, mordedurasDetalle: c.mordedurasDetalle,
    ...(activo && {
      pesoKg: c.pesoKg, vacunasAlDia: c.vacunasAlDia, alergiasMedicamentos: c.alergiasMedicamentos ?? null, tieneFoto: c.tieneFoto ?? false,
      veterinario: c.veterinario ?? { nombre: null, telefono: null }, emergencia: c.emergencia,
    }),
  };
  return {
    ...comun(f, 'proveedor'),
    sinPerjuicio: f.sinPerjuicio,
    contactoWhatsapp: contactoWhatsapp(f.estado, f.duenoTelefono),
    ...montos(f),
    pago: f.pagoEstado ? { estado: f.pagoEstado, cobrado: f.pagoCobrado, comision: f.pagoComision, recibe: f.pagoRecibe } : null,
    dueno: activo ? { nombre: f.duenoNombre, telefono: f.duenoTelefono } : { nombre: nombrePublico(f.duenoNombre) },
    perro,
    lugar,
    ...(activo && { autorizacionVeterinaria: { montoMaximo: f.autorizacionMonto } }),
  };
}

/** Vista del administrador: nombres, teléfonos y dirección en texto. Nunca coordenadas. */
export function vistaAdmin(f: FilaSolicitud) {
  return {
    id: f.id,
    estado: f.estado,
    contactoWhatsapp: null,
    servicio: f.servicio,
    modalidad: f.modalidad,
    inicio: f.modalidad === 'agendado' ? f.inicio : null,
    fin: f.modalidad === 'agendado' ? f.fin : null,
    precio: f.precio,
    ...montos(f),
    pago: f.pagoEstado
      ? { estado: f.pagoEstado, total: f.pagoTotal, cobrado: f.pagoCobrado, devuelto: f.pagoDevuelto, comision: f.pagoComision, recibe: f.pagoRecibe }
      : null,
    canceladaPor: f.canceladaPor,
    // R7: si el proveedor cancela, al administrador le aparece destacado; también un agendado no realizado.
    destacado: (f.canceladaPor === 'proveedor' && !f.sinPerjuicio) || f.motivo === 'no_realizado',
    sinPerjuicio: f.sinPerjuicio,
    emergencia: f.emergencia,
    creadaEn: f.creadaEn,
    motivo: f.motivo,
    conCosto: f.conCosto,
    primerEncuentro: f.primerEncuentro,
    nota: f.nota,
    notaFinal: f.notaFinal,
    tieneFotoFinal: f.tieneFotoFinal,
    perro: { nombre: f.copiaPerro.nombre },
    direccion: { texto: f.direccionTexto, detalle: f.direccionDetalle },
    dueno: { id: f.duenoId, nombre: f.duenoNombre, telefono: f.duenoTelefono },
    proveedor: { id: f.proveedorId, nombre: f.proveedorNombre, telefono: f.proveedorTelefono },
    historial: f.historial,
  };
}

export interface FilaReporte {
  id: string; solicitudId: string; tipo: TipoReporte; descripcion: string; estado: 'abierto' | 'resuelto'; creadoEn: Date; notaResolucion: string | null;
}

export const COLUMNAS_REPORTE = `r.id, r.solicitud_id as "solicitudId", r.tipo, r.descripcion, r.estado, r.creado_en as "creadoEn", r.nota_resolucion as "notaResolucion"`;
