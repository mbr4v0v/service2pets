import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { TIPOS_SERVICIO, leerAjustes, servicioActivo, type Ajustes, type TipoServicio } from '../ajustes.ts';
import { transaccion } from '../bd.ts';
import { ErrorApi } from '../errores.ts';
import { anotarHistorial, proveedorDe } from '../proveedores.ts';
import { Validador, numeroChileno } from '../validar.ts';
import { IDS_ZONAS } from '../zonas.ts';
import { borrarFotoSinUso, validarFoto } from './fotos.ts';

const TAMANOS = ['pequeno', 'mediano', 'grande'];

function validarReferencias(v: Validador) {
  const lista = v.lista('referencias');
  if (lista.length !== 2) {
    v.error('referencias', 'Indica exactamente dos referencias.');
    return [];
  }
  const referencias = lista.map((r, i) => {
    const vr = new Validador(r, `referencias.${i}`, v.campos);
    return { nombre: vr.texto('nombre', 1, 80), telefono: vr.celular('telefono'), relacion: vr.texto('relacion', 1, 80) };
  });
  const [a, b] = referencias;
  if (a!.telefono && a!.telefono === b!.telefono) v.error('referencias.1.telefono', 'Usa un teléfono distinto al de la primera referencia.');
  return referencias;
}

function validarPerfil(cuerpo: unknown, ajustes: Ajustes) {
  const v = new Validador(cuerpo);
  const lista = v.lista('servicios');
  if (lista.length < 1 || lista.length > TIPOS_SERVICIO.length) v.error('servicios', 'Elige al menos un servicio.');
  const vistos = new Set<TipoServicio>();
  const servicios = lista.slice(0, TIPOS_SERVICIO.length).map((s, i) => {
    const vs = new Validador(s, `servicios.${i}`, v.campos);
    const tipo = vs.opcion('tipo', TIPOS_SERVICIO);
    if (vistos.has(tipo)) vs.error('tipo', 'Este servicio está repetido.');
    vistos.add(tipo);
    if (!servicioActivo(ajustes, tipo)) vs.error('tipo', 'Este servicio no está disponible por ahora.');
    const { min, max } = ajustes.precios[tipo];
    const precio = vs.valor('precio');
    if (typeof precio !== 'number' || !Number.isInteger(precio) || precio < min || precio > max) {
      vs.error('precio', `Escribe un precio entre $${numeroChileno(min)} y $${numeroChileno(max)}, sin decimales.`);
    }
    return { tipo, precio: precio as number };
  });

  const tamanos = v.lista('tamanos');
  if (!tamanos.length || !tamanos.every((t) => typeof t === 'string' && TAMANOS.includes(t))) {
    v.error('tamanos', 'Elige al menos un tamaño de perro.');
  }
  const zonaBaseId = v.opcion('zonaBaseId', IDS_ZONAS);
  const distanciaMaximaKm = v.numero('distanciaMaximaKm', 0.5, ajustes.radioKm);
  v.terminar();
  return { servicios, tamanos: TAMANOS.filter((t) => tamanos.includes(t)), zonaBaseId, distanciaMaximaKm };
}

export function rutasProveedor(app: FastifyInstance, pool: pg.Pool): void {
  app.get('/api/proveedor', async (req) => ({ proveedor: await proveedorDe(pool, req.usuario.id) }));

  app.post('/api/proveedor/postulacion', async (req, res) => {
    const usuarioId = req.usuario.id;
    const v = new Validador(req.body);
    const fotoId = await validarFoto(v, pool, usuarioId);
    if (!fotoId) v.error('fotoId', 'Agrega una foto tuya.');
    const presentacion = v.texto('presentacion', 20, 1000);
    const experiencia = v.texto('experiencia', 20, 1000);
    const referencias = validarReferencias(v);
    v.terminar();

    let fotoAnterior: string | null = null;
    const proveedor = await transaccion(pool, async (c) => {
      fotoAnterior = (await c.query<{ foto_id: string }>('select foto_id from proveedores where usuario_id = $1 for update', [usuarioId])).rows[0]?.foto_id ?? null;
      const { rows } = await c.query<{ id: string }>(
        `insert into proveedores as p (usuario_id, estado, foto_id, presentacion, experiencia, referencias)
         values ($1, 'pendiente', $2, $3, $4, $5)
         on conflict (usuario_id) do update set estado = 'pendiente', motivo = null, foto_id = excluded.foto_id,
           presentacion = excluded.presentacion, experiencia = excluded.experiencia, referencias = excluded.referencias
         where p.estado = 'rechazado' returning p.id`,
        [usuarioId, fotoId, presentacion, experiencia, JSON.stringify(referencias)]);
      if (!rows[0]) throw new ErrorApi(409, 'postulacion_existente', 'Ya tienes una postulación.');
      await anotarHistorial(c, rows[0].id, 'postular', 'pendiente', null, usuarioId);
      return proveedorDe(c, usuarioId);
    });
    if (fotoAnterior !== fotoId) await borrarFotoSinUso(pool, fotoAnterior);
    return res.code(201).send({ proveedor });
  });

  app.put('/api/proveedor/perfil', async (req) => {
    const perfil = validarPerfil(req.body, await leerAjustes(pool));
    const proveedor = await transaccion(pool, async (c) => {
      const { rows } = await c.query<{ id: string; estado: string }>(
        'select id, estado from proveedores where usuario_id = $1 for update', [req.usuario.id]);
      const actual = rows[0];
      if (!actual) throw new ErrorApi(409, 'sin_postulacion', 'Primero debes postular como proveedor.');
      if (actual.estado === 'suspendido') {
        throw new ErrorApi(409, 'proveedor_suspendido', 'No puedes editar el perfil mientras estés suspendido.');
      }
      await c.query('update proveedores set tamanos = $2, zona_base_id = $3, distancia_maxima_km = $4 where id = $1',
        [actual.id, perfil.tamanos, perfil.zonaBaseId, perfil.distanciaMaximaKm]);
      await c.query('delete from proveedor_servicios where proveedor_id = $1', [actual.id]);
      await c.query(
        'insert into proveedor_servicios (proveedor_id, tipo, precio) select $1, * from unnest($2::text[], $3::int[])',
        [actual.id, perfil.servicios.map((s) => s.tipo), perfil.servicios.map((s) => s.precio)]);
      return proveedorDe(c, req.usuario.id);
    });
    return { proveedor };
  });
}
