import type { FastifyInstance, FastifyReply } from 'fastify';
import type pg from 'pg';
import { TIPOS_SERVICIO, leerAjustes, type TipoServicio } from '../ajustes.ts';
import { encolarAviso } from '../avisos.ts';
import { transaccion } from '../bd.ts';
import {
  MIN_SALIDA_ANTES, MIN_TRASLADO, SQL_CHOCA, SQL_COMP_FIN, SQL_COMP_INICIO, convertirHora, duracionMin, finInstante, hayBloqueo, hayChoque,
  type Hueco, type Intervalo,
} from '../agenda.ts';
import type { Consultable } from '../bd.ts';
import { buscarProveedores, centroDe } from '../disponibilidad.ts';
import { ACTIVOS, HORAS_VENCIMIENTO_AGENDADO, MINUTOS_VENCIMIENTO, SQL_ABIERTOS, esActivo, sqlEnServicio, type EstadoSolicitud } from '../estados.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { distanciaKm } from '../geo.ts';
import { cobroCancelacion } from '../pagos.ts';
import {
  cambiarEstado, cargarSolicitud, conBloqueo, estadoInvalido, liberarProveedor, listarSolicitudes, vencerSolicitudes, vistaDueno,
  vistaProveedor, type FilaSolicitud,
} from '../solicitudes.ts';
import { Validador, esId } from '../validar.ts';
import { buscarAgendables, exigirVentana } from './agendables.ts';
import { cargarDireccion } from './direcciones.ts';
import { validarFoto } from './fotos.ts';

/** Distancia máxima a la casa para aceptar "Llegué". */
const M_LLEGADA = 50;

type Rol = 'dueno' | 'proveedor';
const ACCIONES = ['aceptar', 'rechazar', 'en-camino', 'llegar', 'iniciar', 'terminar', 'cancelar', 'emergencia', 'problema', 'calificar'] as const;
type Accion = (typeof ACCIONES)[number];

/** Quién puede hacer cada acción. Quien participa pero no tiene el rol recibe 403 `sin_permiso`. */
const ROLES: Record<Accion, readonly Rol[]> = {
  aceptar: ['proveedor'], rechazar: ['proveedor'], 'en-camino': ['proveedor'], llegar: ['proveedor'], iniciar: ['dueno'], terminar: ['proveedor'],
  emergencia: ['proveedor'], cancelar: ['dueno', 'proveedor'], problema: ['dueno'], calificar: ['dueno'],
};

const proveedorNoDisponible = () =>
  new ErrorApi(409, 'proveedor_no_disponible', 'Este proveedor ya no está disponible para este servicio desde esa dirección o a esa hora.');
const sinPermiso = () => new ErrorApi(403, 'sin_permiso', 'No puedes hacer esto en este servicio.');
const MODALIDADES = ['inmediato', 'agendado'] as const;
const tamanoDe = (pesoKg: number) => (pesoKg <= 10 ? 'pequeno' : pesoKg <= 25 ? 'mediano' : 'grande');

export function rutasSolicitudes(app: FastifyInstance, pool: pg.Pool): void {
  const vista = (f: FilaSolicitud, rol: Rol) => (rol === 'dueno' ? vistaDueno(f) : vistaProveedor(f));

  // ---------- Autorización veterinaria (S6) ----------

  const autorizacion = async (usuarioId: string) => {
    const { rows } = await pool.query<{ montoMaximo: number; autorizadaEn: Date }>(
      'select monto_maximo as "montoMaximo", autorizada_en as "autorizadaEn" from autorizaciones_veterinarias where usuario_id = $1', [usuarioId]);
    return { autorizacion: rows[0] ?? null };
  };

  app.get('/api/autorizacion-veterinaria', async (req) => autorizacion(req.usuario.id));

  app.put('/api/autorizacion-veterinaria', async (req) => {
    const v = new Validador(req.body);
    if (v.valor('autoriza') !== true) v.error('autoriza', 'Debes autorizar la atención veterinaria urgente para poder solicitar servicios.');
    const monto = v.numero('montoMaximo', 10_000, 2_000_000, true);
    v.terminar();
    await pool.query(
      `insert into autorizaciones_veterinarias (usuario_id, monto_maximo) values ($1, $2)
       on conflict (usuario_id) do update set monto_maximo = excluded.monto_maximo, autorizada_en = now()`, [req.usuario.id, monto]);
    return autorizacion(req.usuario.id);
  });

  // ---------- Solicitar (D4, D6, R5, R8) ----------

  app.post('/api/solicitudes', async (req, res) => {
    const v = new Validador(req.body);
    // Un texto que no es un id existente (o mal escrito) se trata como "no existe": 404 para el perro y la dirección.
    const id = (campo: string): string | null => {
      const valor = v.valor(campo);
      if (typeof valor !== 'string') v.error(campo, 'Elige una opción de la lista.');
      return esId(valor) ? valor : null;
    };
    const proveedorId = id('proveedorId');
    const perroId = id('perroId');
    const direccionId = id('direccionId');
    const servicio: TipoServicio = v.opcion('servicio', TIPOS_SERVICIO);
    const precioVisto = v.numero('precioVisto', 1, 10_000_000, true);
    const nota = v.textoOpcional('nota', 300);
    const modalidad = v.valor('modalidad') === undefined ? 'inmediato' : v.opcion('modalidad', MODALIDADES);
    let fecha = '';
    let hora = '';
    if (modalidad === 'agendado') {
      fecha = v.fecha('fecha');
      hora = v.hora('hora', 15);
    } else {
      for (const campo of ['fecha', 'hora']) if (v.valor(campo) !== undefined) v.error(campo, 'Solo se indica en un servicio para otro día.');
    }
    v.terminar();
    // La hora de Chile se convierte aquí; una hora que no existe por el cambio de hora es 400.
    const hueco = modalidad === 'agendado' ? await convertirHora(pool, fecha, hora) : null;

    const usuarioId = req.usuario.id;
    await vencerSolicitudes(pool);
    if (!perroId || !direccionId) throw noEncontrado();
    const { rows: perros } = await pool.query<{
      id: string; nombre: string; raza: string; edadAnios: number; pesoKg: number; fotoId: string | null; vacunasAlDia: boolean;
      alergiasMedicamentos: string | null; conductaPersonas: string; conductaPerros: string; mordeduras: boolean; mordedurasDetalle: string | null;
      veterinarioNombre: string | null; veterinarioTelefono: string | null; emergenciaNombre: string; emergenciaTelefono: string;
    }>(
      `select id, nombre, raza, edad_anios as "edadAnios", peso_kg as "pesoKg", foto_id as "fotoId", vacunas_al_dia as "vacunasAlDia",
         alergias_medicamentos as "alergiasMedicamentos", conducta_personas as "conductaPersonas", conducta_perros as "conductaPerros",
         mordeduras, mordeduras_detalle as "mordedurasDetalle", veterinario_nombre as "veterinarioNombre",
         veterinario_telefono as "veterinarioTelefono", emergencia_nombre as "emergenciaNombre", emergencia_telefono as "emergenciaTelefono"
       from perros where id = $1 and usuario_id = $2`, [perroId, usuarioId]);
    const perro = perros[0];
    const direccion = await cargarDireccion(pool, direccionId, usuarioId);
    if (!perro || !direccion) throw noEncontrado();

    if (hueco) exigirVentana(hueco);
    const monto = (await autorizacion(usuarioId)).autorizacion?.montoMaximo;
    if (monto === undefined) {
      throw new ErrorApi(409, 'falta_autorizacion', 'Antes de solicitar debes autorizar la atención veterinaria urgente y fijar un monto máximo.');
    }
    if (direccion.lat === null || direccion.lng === null) {
      throw new ErrorApi(409, 'direccion_vencida', 'Las coordenadas de esta dirección caducaron. Vuelve a ubicarla.');
    }
    // G4: las coordenadas de Google no pueden cumplir 30 días antes de que termine el servicio.
    if (hueco && direccion.origen === 'google') {
      const { rows } = await pool.query<{ vencera: boolean }>(
        `select (coordenadas_en + interval '30 days') < $2::timestamptz as vencera from direcciones where id = $1`,
        [direccion.id, finInstante(hueco.inicio, servicio)]);
      if (rows[0]?.vencera) throw new ErrorApi(409, 'direccion_vencida', 'Las coordenadas de esta dirección caducarán antes del servicio. Vuelve a ubicarla.');
    }
    const punto = { lat: direccion.lat, lng: direccion.lng };
    const ajustes = await leerAjustes(pool);
    if (distanciaKm(centroDe(ajustes), punto) > ajustes.radioKm) {
      throw new ErrorApi(409, 'fuera_de_zona', 'Esta dirección está fuera de la zona de cobertura.');
    }
    if (await perroOcupado(pool, perro.id, modalidad, servicio, hueco)) {
      throw new ErrorApi(409, 'perro_ocupado', `${perro.nombre} ya tiene una solicitud abierta.`);
    }

    // Quién aparecería en la búsqueda de esa modalidad: inmediato (posición, "Disponible") o agendado (zona base y horario).
    const buscar = (bd: Consultable) => (hueco
      ? buscarAgendables(bd, ajustes, punto, { servicio, tamano: undefined }, hueco, usuarioId, proveedorId)
      : buscarProveedores(bd, ajustes, punto, { servicio, tamano: undefined }, usuarioId, proveedorId));
    const proveedor = proveedorId ? (await buscar(pool))[0] : undefined;
    const oferta = proveedor?.servicios.find((s) => s.tipo === servicio);
    if (!proveedor || !oferta) throw proveedorNoDisponible();
    const tamano = tamanoDe(perro.pesoKg);
    if (!proveedor.tamanos.includes(tamano)) {
      throw new ErrorApi(409, 'perro_no_compatible', 'Este proveedor no recibe perros de este tamaño.');
    }
    if (oferta.precio !== precioVisto) {
      throw new ErrorApi(409, 'precio_cambio', `El precio cambió: ahora es $${new Intl.NumberFormat('es-CL', { useGrouping: 'always' }).format(oferta.precio)}. Revisa y confirma de nuevo.`);
    }

    const comision = Math.round((oferta.precio * ajustes.comisionPorcentaje) / 100);
    const copia = {
      nombre: perro.nombre, raza: perro.raza, edadAnios: perro.edadAnios, tamano, conductaPersonas: perro.conductaPersonas,
      conductaPerros: perro.conductaPerros, mordeduras: perro.mordeduras, mordedurasDetalle: perro.mordedurasDetalle,
      pesoKg: perro.pesoKg, vacunasAlDia: perro.vacunasAlDia, alergiasMedicamentos: perro.alergiasMedicamentos, tieneFoto: perro.fotoId !== null,
      veterinario: { nombre: perro.veterinarioNombre, telefono: perro.veterinarioTelefono },
      emergencia: { nombre: perro.emergenciaNombre, telefono: perro.emergenciaTelefono },
    };

    const nueva = await transaccion(pool, async (c) => {
      // Siempre en este orden: primero el perro y luego el proveedor. Se vuelve a comprobar todo, por si algo cambió mientras tanto.
      if (!(await c.query('select 1 from perros where id = $1 for update', [perro.id])).rowCount) throw noEncontrado();
      if (!(await c.query('select 1 from proveedores where id = $1 for update', [proveedorId])).rowCount) throw proveedorNoDisponible();
      const actual = (await buscar(c))[0]?.servicios.find((s) => s.tipo === servicio);
      if (!actual) throw proveedorNoDisponible();
      if (actual.precio !== precioVisto) {
        throw new ErrorApi(409, 'precio_cambio', 'El precio cambió. Revisa el nuevo valor y confirma de nuevo.');
      }
      if (await perroOcupado(c, perro.id, modalidad, servicio, hueco)) {
        throw new ErrorApi(409, 'perro_ocupado', `${perro.nombre} ya tiene una solicitud abierta.`);
      }
      const { rows: previas } = await c.query(
        `select 1 from solicitudes where proveedor_id = $1 and dueno_id = $2 and estado = 'terminada' limit 1`, [proveedorId, usuarioId]);
      const insertada = await c.query<{ id: string }>(
        `insert into solicitudes (dueno_id, proveedor_id, perro_id, servicio, modalidad, inicio, fin, estado, precio, comision, pago_proveedor,
           comision_porcentaje, nota, primer_encuentro, vence_en, perro, direccion_texto, direccion_detalle, lat, lng, autorizacion_monto)
         values ($1, $2, $3, $4, $5::text, $6::timestamptz, $7::timestamptz, 'solicitada', $8, $9, $10, $11, $12, $13,
           case when $5::text = 'agendado' then least(ahora() + make_interval(hours => $14), $6::timestamptz) else ahora() + make_interval(mins => $15) end,
           $16, $17, $18, $19, $20, $21) returning id`,
        [usuarioId, proveedorId, perro.id, servicio, modalidad, hueco?.inicio ?? null, hueco ? finInstante(hueco.inicio, servicio) : null,
          actual.precio, comision, actual.precio - comision, ajustes.comisionPorcentaje, nota, !previas.length,
          HORAS_VENCIMIENTO_AGENDADO, MINUTOS_VENCIMIENTO, JSON.stringify(copia), direccion.texto, direccion.detalle, punto.lat, punto.lng, monto]);
      const id = insertada.rows[0]!.id;
      await c.query(`insert into solicitud_historial (solicitud_id, estado, por) values ($1, 'solicitada', 'dueno')`, [id]);
      await encolarAviso(c, id, 'solicitud_nueva', ['proveedor'], 'te pidieron un servicio', 'Tienes una solicitud nueva por responder.');
      return (await cargarSolicitud(c, id))!;
    });
    return res.code(201).send({ solicitud: vistaDueno(nueva) });
  });

  /** Intervalo que ocuparía una solicitud nueva: el del agendado, o desde ahora con el traslado y la duración si es inmediata. */
  async function intervaloNuevo(bd: Consultable, servicio: TipoServicio, hueco: Hueco | null): Promise<Intervalo> {
    if (hueco) return { inicio: hueco.inicio, fin: finInstante(hueco.inicio, servicio) };
    const { rows } = await bd.query<{ ahora: Date }>('select ahora() as ahora');
    const inicio = rows[0]!.ahora;
    return { inicio, fin: new Date(inicio.getTime() + (MIN_TRASLADO + duracionMin(servicio)) * 60_000) };
  }

  /** El perro ya está ocupado si tiene otra solicitud abierta que se superpone (sin traslado) o si ambas son inmediatas. */
  async function perroOcupado(bd: Consultable, perroId: string, modalidad: string, servicio: TipoServicio, hueco: Hueco | null): Promise<boolean> {
    const { inicio, fin } = await intervaloNuevo(bd, servicio, hueco);
    const { rowCount } = await bd.query(
      `select 1 from solicitudes s where s.perro_id = $1 and s.estado in (${SQL_ABIERTOS})
         and (($2::text = 'inmediato' and s.modalidad = 'inmediato')
           or (${SQL_COMP_INICIO('s')} < $4::timestamptz and $3::timestamptz < ${SQL_COMP_FIN('s')}))`,
      [perroId, modalidad, inicio, fin]);
    return (rowCount ?? 0) > 0;
  }

  // ---------- Qué ve cada uno ----------

  app.get('/api/solicitudes', async (req) => {
    await vencerSolicitudes(pool);
    return { solicitudes: (await listarSolicitudes(pool, { duenoId: req.usuario.id })).map(vistaDueno) };
  });

  app.get('/api/proveedor/solicitudes', async (req) => {
    await vencerSolicitudes(pool);
    return { solicitudes: (await listarSolicitudes(pool, { proveedorUsuarioId: req.usuario.id })).map(vistaProveedor) };
  });

  /** Carga la solicitud si la persona participa en ella; si no, 404. */
  async function participante(idTexto: string, usuarioId: string): Promise<{ fila: FilaSolicitud; rol: Rol }> {
    if (!esId(idTexto)) throw noEncontrado();
    await vencerSolicitudes(pool);
    const fila = await cargarSolicitud(pool, idTexto);
    if (!fila) throw noEncontrado();
    if (fila.duenoId === usuarioId) return { fila, rol: 'dueno' };
    if (fila.proveedorUsuarioId === usuarioId) return { fila, rol: 'proveedor' };
    throw noEncontrado();
  }

  app.get<{ Params: { id: string } }>('/api/solicitudes/:id', async (req) => {
    const { fila, rol } = await participante(req.params.id, req.usuario.id);
    return { solicitud: vista(fila, rol) };
  });

  async function enviarFoto(res: FastifyReply, fotoId: string | null) {
    if (!fotoId) throw noEncontrado();
    const { rows } = await pool.query<{ tipo: string; datos: Buffer }>('select tipo, datos from fotos where id = $1', [fotoId]);
    if (!rows[0]) throw noEncontrado();
    return res.type(rows[0].tipo).send(rows[0].datos);
  }

  app.get<{ Params: { id: string } }>('/api/solicitudes/:id/foto-final', async (req, res) => {
    const { fila } = await participante(req.params.id, req.usuario.id);
    if (!fila.tieneFotoFinal) throw noEncontrado();
    const { rows } = await pool.query<{ id: string | null }>('select foto_final_id as id from solicitudes where id = $1', [fila.id]);
    return enviarFoto(res, rows[0]?.id ?? null);
  });

  // Solo el proveedor y solo con servicio activo (S4): después, la foto del perro deja de estar a su alcance.
  app.get<{ Params: { id: string } }>('/api/solicitudes/:id/foto-perro', async (req, res) => {
    const { fila, rol } = await participante(req.params.id, req.usuario.id);
    if (rol !== 'proveedor' || !esActivo(fila.estado) || !fila.perroId) throw noEncontrado();
    const { rows } = await pool.query<{ id: string | null }>('select foto_id as id from perros where id = $1', [fila.perroId]);
    return enviarFoto(res, rows[0]?.id ?? null);
  });

  // ---------- Acciones ----------

  for (const accion of ACCIONES) {
    app.post<{ Params: { id: string } }>(`/api/solicitudes/:id/${accion}`, async (req) => {
      const { fila, rol } = await participante(req.params.id, req.usuario.id);
      if (!ROLES[accion].includes(rol)) throw sinPermiso();
      const datos = await leerCuerpo(accion, req.body, req.usuario.id);

      await conBloqueo(pool, fila.id, async (c, actual) => {
        const hecho = await aplicar(c, accion, actual, rol, datos);
        if (hecho.reporte) {
          await c.query('insert into reportes (solicitud_id, autor_id, tipo, descripcion) values ($1, $2, $3, $4)',
            [actual.id, req.usuario.id, hecho.reporte.tipo, hecho.reporte.descripcion]);
        }
      }, accion === 'problema');
      return { solicitud: vista((await cargarSolicitud(pool, fila.id))!, rol) };
    });
  }

  interface Datos { motivo: string | null; nota: string; fotoId: string | null; descripcion: string; costoVisto: number | null; estrellas: number }

  async function leerCuerpo(accion: Accion, cuerpo: unknown, usuarioId: string): Promise<Datos> {
    const datos: Datos = { motivo: null, nota: '', fotoId: null, descripcion: '', costoVisto: null, estrellas: 0 };
    if (accion === 'aceptar' || accion === 'en-camino' || accion === 'llegar' || accion === 'iniciar') return datos;
    const v = new Validador(accion === 'cancelar' || accion === 'rechazar' ? cuerpo ?? {} : cuerpo);
    if (accion === 'cancelar' || accion === 'rechazar') datos.motivo = v.textoOpcional('motivo', 300);
    // R6: el monto que la persona vio antes de cancelar (entero); si cambió, no se cancela.
    if (accion === 'cancelar' && v.valor('costoVisto') !== undefined && v.valor('costoVisto') !== null) datos.costoVisto = v.numero('costoVisto', 0, 100_000_000, true);
    if (accion === 'calificar') datos.estrellas = v.numero('estrellas', 1, 5, true);
    if (accion === 'terminar') {
      datos.nota = v.texto('nota', 5, 500);
      datos.fotoId = await validarFoto(v, pool, usuarioId);
      if (!datos.fotoId) v.error('fotoId', 'Agrega una foto del servicio.');
    }
    if (accion === 'emergencia' || accion === 'problema') datos.descripcion = v.texto('descripcion', 5, 1000);
    v.terminar();
    return datos;
  }

  /** Compromiso de un inmediato que se acepta ahora: desde este momento, el traslado y la duración. */
  async function intervaloAhora(c: pg.PoolClient, servicio: string): Promise<Intervalo> {
    const { rows } = await c.query<{ ahora: Date }>('select ahora() as ahora');
    const inicio = rows[0]!.ahora;
    return { inicio, fin: new Date(inicio.getTime() + (MIN_TRASLADO + duracionMin(servicio)) * 60_000) };
  }

  /** ¿Tiene el proveedor otro servicio en servicio ahora? */
  async function ocupadoAhora(c: pg.PoolClient, proveedorId: string, excluirId: string): Promise<boolean> {
    const { rowCount } = await c.query(
      `select 1 from solicitudes s where s.proveedor_id = $1 and s.id <> $2 and ${sqlEnServicio('s')}`, [proveedorId, excluirId]);
    return (rowCount ?? 0) > 0;
  }

  /** "Llegué" exige una posición de 2 minutos o menos (hora real) y a M_LLEGADA metros o menos de la casa. */
  async function comprobarLlegada(c: pg.PoolClient, f: FilaSolicitud): Promise<void> {
    const { rows } = await c.query<{ lat: number; lng: number }>(
      `select lat, lng from proveedor_posiciones where proveedor_id = $1 and actualizado_en >= now() - interval '2 minutes'`, [f.proveedorId]);
    if (!rows[0]) {
      throw new ErrorApi(409, 'sin_ubicacion', 'No tenemos tu ubicación actual. Activa la ubicación del celular e inténtalo de nuevo.');
    }
    const metros = distanciaKm(rows[0], { lat: f.lat!, lng: f.lng! }) * 1000;
    // al proveedor no se le dice a cuántos metros está; la web no muestra nada.
    if (metros > M_LLEGADA) throw new ErrorApi(409, 'lejos_de_la_casa', 'Todavía no estás en la casa.');
  }

  /** Aplica la acción con la solicitud y el proveedor bloqueados. Devuelve el reporte que haya que crear. */
  async function aplicar(
    c: pg.PoolClient, accion: Accion, f: FilaSolicitud, rol: Rol, datos: Datos,
  ): Promise<{ reporte?: { tipo: 'emergencia' | 'problema'; descripcion: string } }> {
    const desde = (...estados: EstadoSolicitud[]) => {
      if (!estados.includes(f.estado)) throw estadoInvalido();
    };
    switch (accion) {
      case 'aceptar': {
        desde('solicitada');
        const { rows } = await c.query<{ estado: string }>('select estado from proveedores where id = $1', [f.proveedorId]);
        if (rows[0]?.estado !== 'aprobado') {
          throw new ErrorApi(409, 'proveedor_no_aprobado', 'Solo los proveedores aprobados pueden aceptar solicitudes.');
        }
        const inmediato = f.modalidad === 'inmediato';
        // Un inmediato empieza ahora (con el traslado); un agendado tiene su intervalo desde que se pidió.
        const intervalo = inmediato ? await intervaloAhora(c, f.servicio) : { inicio: f.inicio!, fin: f.fin! };
        if (inmediato && await ocupadoAhora(c, f.proveedorId, f.id)) {
          throw new ErrorApi(409, 'proveedor_ocupado', 'Ya tienes un servicio en curso: termínalo antes de aceptar otro.');
        }
        // R4: se vuelve a comprobar el choque con sus compromisos y, si es agendado, con sus bloqueos.
        if (await hayChoque(c, f.proveedorId, intervalo, f.id) || (!inmediato && await hayBloqueo(c, f.proveedorId, intervalo))) {
          throw new ErrorApi(409, 'proveedor_ocupado', 'Este servicio choca con otro que ya tienes o con un bloqueo de tu horario.');
        }
        await cambiarEstado(c, f.id, 'confirmada', 'proveedor');
        if (inmediato) await c.query('update solicitudes set inicio = $2, fin = $3 where id = $1', [f.id, intervalo.inicio, intervalo.fin]);
        // Sus demás solicitudes pendientes que ahora choquen se rechazan; aceptar un inmediato rechaza todos los demás inmediatos.
        const otras = await c.query<{ id: string }>(
          `select o.id from solicitudes o where o.proveedor_id = $1 and o.estado = 'solicitada' and o.id <> $2
             and (($3::boolean and o.modalidad = 'inmediato') or (${SQL_CHOCA('o', '$4', '$5')})) order by o.id for update`,
          [f.proveedorId, f.id, inmediato, intervalo.inicio, intervalo.fin]);
        for (const o of otras.rows) await cambiarEstado(c, o.id, 'rechazada', 'sistema', { motivo: 'proveedor_ocupado' });
        return {};
      }
      case 'rechazar':
        desde('solicitada');
        await cambiarEstado(c, f.id, 'rechazada', 'proveedor', { motivo: datos.motivo });
        return {};
      case 'en-camino':
        desde('confirmada');
        // Un agendado se puede salir a hacer desde 60 minutos antes de su inicio.
        if (f.modalidad === 'agendado' && (f.segHastaInicio ?? 0) > MIN_SALIDA_ANTES * 60) {
          throw new ErrorApi(409, 'muy_temprano', 'Todavía es muy pronto: puedes salir desde 60 minutos antes de la hora del servicio.');
        }
        if (await ocupadoAhora(c, f.proveedorId, f.id)) {
          throw new ErrorApi(409, 'proveedor_ocupado', 'Ya tienes un servicio en curso: termínalo antes de salir a otro.');
        }
        await cambiarEstado(c, f.id, 'en_camino', 'proveedor');
        return {};
      case 'llegar':
        desde('en_camino');
        await comprobarLlegada(c, f);
        await cambiarEstado(c, f.id, 'en_puerta', 'proveedor');
        return {};
      // R14: el servicio comienza cuando el dueño recibe al proveedor en la puerta.
      case 'iniciar':
        desde('en_puerta');
        await cambiarEstado(c, f.id, 'en_curso', 'dueno');
        return {};
      case 'terminar':
        desde('en_curso');
        await cambiarEstado(c, f.id, 'terminada', 'proveedor', { notaFinal: datos.nota, fotoFinalId: datos.fotoId });
        await liberarProveedor(c, f.proveedorId);
        return {};
      case 'cancelar': {
        desde(...(rol === 'dueno' ? (['solicitada', 'confirmada', 'en_camino', 'en_puerta'] as const) : (['confirmada', 'en_camino', 'en_puerta'] as const)));
        // R14 y S1: en la puerta, el proveedor cancela sin perjuicio si es el primer encuentro o si ya esperó 10 minutos.
        const espero = rol === 'proveedor' && f.estado === 'en_puerta' && f.esperaPuertaSeg === 0;
        const sinPerjuicio = espero || (rol === 'proveedor' && f.estado === 'en_puerta' && f.primerEncuentro);
        // Sin motivo propio tras la espera, es porque nadie abrió, y se cobra el 50 %. Con otro motivo se devuelve todo.
        const noRespondio = espero && datos.motivo === null;
        // R6: el costo sale de un único cálculo; si no coincide con lo que la persona vio, no se cancela.
        if (datos.costoVisto !== null && datos.costoVisto !== cobroCancelacion(f, rol, noRespondio)) {
          throw new ErrorApi(409, 'costo_cambio', 'El costo de cancelar cambió. Revisa el nuevo monto y confirma de nuevo.');
        }
        const motivo = noRespondio ? 'cliente_no_respondio' : datos.motivo;
        await cambiarEstado(c, f.id, 'cancelada', rol, { motivo, canceladaPor: rol, sinPerjuicio, noRespondio });
        await liberarProveedor(c, f.proveedorId);
        return {};
      }
      // D9 y R11: una sola calificación por servicio terminado; si dos llegan a la vez, la base deja pasar una.
      case 'calificar': {
        desde('terminada');
        const { rowCount } = await c.query(
          `insert into calificaciones (solicitud_id, proveedor_id, estrellas) values ($1, $2, $3) on conflict (solicitud_id) do nothing`,
          [f.id, f.proveedorId, datos.estrellas]);
        if (!rowCount) throw new ErrorApi(409, 'ya_calificada', 'Ya calificaste este servicio.');
        return {};
      }
      case 'emergencia':
        desde('en_camino', 'en_puerta', 'en_curso');
        return { reporte: { tipo: 'emergencia', descripcion: datos.descripcion } };
      case 'problema': {
        const confirmada = f.historial.some((h) => h.estado === 'confirmada');
        if (!(ACTIVOS as readonly string[]).includes(f.estado) && f.estado !== 'terminada' && !(f.estado === 'cancelada' && confirmada)) {
          throw estadoInvalido('Solo puedes informar un problema de un servicio que ya fue aceptado.');
        }
        return { reporte: { tipo: 'problema', descripcion: datos.descripcion } };
      }
    }
  }
}
