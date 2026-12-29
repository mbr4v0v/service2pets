import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { leerAjustes, type Ajustes } from '../ajustes.ts';
import type { Consultable } from '../bd.ts';
import { transaccion } from '../bd.ts';
import { centroDe } from '../disponibilidad.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import type { Geocodificador } from '../geocodificador.ts';
import { distanciaKm } from '../geo.ts';
import { Validador, esId } from '../validar.ts';

const MAX_DIRECCIONES = 5;
const MAX_POR_MINUTO = 10;
const ORIGENES = ['google', 'gps', 'mapa'] as const;

interface FilaDireccion {
  id: string; nombre: string; texto: string; detalle: string | null; lat: number | null; lng: number | null;
  origen: string; placeId: string | null;
}

const SELECCION = `id, nombre, texto, detalle, lat, lng, origen, place_id as "placeId"`;

export async function cargarDireccion(bd: Consultable, id: string, usuarioId: string): Promise<FilaDireccion | undefined> {
  return (await bd.query<FilaDireccion>(`select ${SELECCION} from direcciones where id = $1 and usuario_id = $2`, [id, usuarioId])).rows[0];
}

/** La zona de una dirección propia se calcula con su punto exacto. Si las coordenadas caducaron, no hay distancia. */
function conZona(d: FilaDireccion, ajustes: Ajustes) {
  if (d.lat === null || d.lng === null) return { ...d, dentroDeZona: false, distanciaCentroKm: null };
  const km = distanciaKm(centroDe(ajustes), { lat: d.lat, lng: d.lng });
  return { ...d, dentroDeZona: km <= ajustes.radioKm, distanciaCentroKm: Math.round(km * 10) / 10 };
}

/** Cuenta una llamada a Google en el día de Chile. Se registra antes de llamar, y sobrevive a los reinicios. */
async function registrarLlamada(pool: pg.Pool, limite: number): Promise<void> {
  const { rowCount } = await pool.query(
    `insert into google_uso (dia, llamadas) values ((now() at time zone 'America/Santiago')::date, 1)
     on conflict (dia) do update set llamadas = google_uso.llamadas + 1 where google_uso.llamadas < $1`, [limite]);
  if (!rowCount) throw new ErrorApi(503, 'limite_google', 'Se agotó el uso diario de la búsqueda de direcciones. Usa tu ubicación o toca el mapa.');
}

export function rutasDirecciones(
  app: FastifyInstance, pool: pg.Pool, geocodificador: Geocodificador | null, limiteDiario: number,
): void {
  const recientes = new Map<string, number[]>();

  function limitarPorMinuto(usuarioId: string): void {
    const ahora = Date.now();
    const vigentes = (recientes.get(usuarioId) ?? []).filter((t) => ahora - t < 60_000);
    if (vigentes.length >= MAX_POR_MINUTO) {
      recientes.set(usuarioId, vigentes);
      throw new ErrorApi(429, 'demasiados_intentos', 'Buscaste demasiadas direcciones. Espera un minuto y vuelve a probar.');
    }
    recientes.set(usuarioId, [...vigentes, ahora]);
    if (recientes.size > 1000) for (const [id, marcas] of recientes) if (!marcas.some((t) => ahora - t < 60_000)) recientes.delete(id);
  }

  app.get('/api/direcciones', async (req) => {
    const ajustes = await leerAjustes(pool);
    const { rows } = await pool.query<FilaDireccion>(`select ${SELECCION} from direcciones where usuario_id = $1 order by creado_en, id`, [req.usuario.id]);
    return { direcciones: rows.map((d) => conZona(d, ajustes)) };
  });

  app.post('/api/direcciones', async (req, res) => {
    const v = new Validador(req.body);
    const origen = v.opcion('origen', ORIGENES);
    const nueva = {
      nombre: v.texto('nombre', 1, 40),
      texto: v.texto('texto', 5, 200),
      detalle: v.textoOpcional('detalle', 100),
      lat: v.numero('lat', -90, 90),
      lng: v.numero('lng', -180, 180),
      placeId: origen === 'google' ? v.texto('placeId', 1, 300) : null,
    };
    v.terminar();
    const ajustes = await leerAjustes(pool);
    const direccion = await transaccion(pool, async (c) => {
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [`direcciones:${req.usuario.id}`]);
      const { rows: [cuenta] } = await c.query<{ n: number }>('select count(*)::int as n from direcciones where usuario_id = $1', [req.usuario.id]);
      if (cuenta!.n >= MAX_DIRECCIONES) {
        throw new ErrorApi(409, 'limite_direcciones', `Puedes guardar hasta ${MAX_DIRECCIONES} direcciones. Elimina una para agregar otra.`);
      }
      const { rows } = await c.query<FilaDireccion>(
        `insert into direcciones (usuario_id, nombre, texto, detalle, lat, lng, origen, place_id) values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning ${SELECCION}`,
        [req.usuario.id, nueva.nombre, nueva.texto, nueva.detalle, nueva.lat, nueva.lng, origen, nueva.placeId]);
      return rows[0]!;
    });
    return res.code(201).send({ direccion: conZona(direccion, ajustes) });
  });

  app.delete<{ Params: { id: string } }>('/api/direcciones/:id', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const { rowCount } = await pool.query('delete from direcciones where id = $1 and usuario_id = $2', [req.params.id, req.usuario.id]);
    if (!rowCount) throw noEncontrado();
    return res.code(204).send();
  });

  app.post('/api/direcciones/geocodificar', async (req) => {
    const v = new Validador(req.body);
    const texto = v.texto('texto', 5, 200);
    v.terminar();
    if (!geocodificador) throw new ErrorApi(503, 'google_no_disponible', 'La búsqueda de direcciones no está disponible. Usa tu ubicación o toca el mapa.');
    limitarPorMinuto(req.usuario.id);
    await registrarLlamada(pool, limiteDiario);
    const ajustes = await leerAjustes(pool);
    try {
      return { resultados: await geocodificador.buscar(texto, centroDe(ajustes), ajustes.radioKm) };
    } catch {
      // Sin registrar el error: puede incluir la dirección escrita o la clave.
      throw new ErrorApi(503, 'google_no_disponible', 'No pudimos buscar la dirección. Usa tu ubicación o toca el mapa.');
    }
  });
}
