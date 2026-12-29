import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { transaccion } from '../bd.ts';
import { SQL_ABIERTOS } from '../estados.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { vencerSolicitudes } from '../solicitudes.ts';
import { Validador, esId } from '../validar.ts';
import { borrarFotoSinUso, validarFoto } from './fotos.ts';

const CONDUCTAS = ['buena', 'temerosa', 'reactiva'] as const;

const COLUMNAS = {
  nombre: 'nombre', raza: 'raza', edadAnios: 'edad_anios', pesoKg: 'peso_kg', fotoId: 'foto_id', microchip: 'microchip',
  vacunasAlDia: 'vacunas_al_dia', vacunasDetalle: 'vacunas_detalle', alergiasMedicamentos: 'alergias_medicamentos',
  conductaPersonas: 'conducta_personas', conductaPerros: 'conducta_perros', mordeduras: 'mordeduras',
  mordedurasDetalle: 'mordeduras_detalle', potencialmentePeligroso: 'potencialmente_peligroso',
  veterinarioNombre: 'veterinario_nombre', veterinarioTelefono: 'veterinario_telefono',
  emergenciaNombre: 'emergencia_nombre', emergenciaTelefono: 'emergencia_telefono',
} as const;
type Campo = keyof typeof COLUMNAS;
type Ficha = Record<Campo, string | number | boolean | null>;

const CAMPOS = Object.keys(COLUMNAS) as Campo[];
const SELECCION = ['id', ...CAMPOS.map((c) => `${COLUMNAS[c]} as "${c}"`)].join(', ');
const NOMBRES = CAMPOS.map((c) => COLUMNAS[c]).join(', ');
const marcadores = (desde: number) => CAMPOS.map((_, i) => `$${i + desde}`).join(', ');

async function validarFicha(cuerpo: unknown, pool: pg.Pool, usuarioId: string): Promise<Ficha> {
  const v = new Validador(cuerpo);
  const mordeduras = v.booleano('mordeduras');
  const ficha: Ficha = {
    nombre: v.texto('nombre', 1, 60),
    raza: v.texto('raza', 1, 60),
    edadAnios: v.numero('edadAnios', 0, 30, true),
    pesoKg: v.numero('pesoKg', 0.5, 120),
    fotoId: await validarFoto(v, pool, usuarioId),
    microchip: v.textoOpcional('microchip', 60),
    vacunasAlDia: v.booleano('vacunasAlDia'),
    vacunasDetalle: v.textoOpcional('vacunasDetalle', 500),
    alergiasMedicamentos: v.textoOpcional('alergiasMedicamentos', 500),
    conductaPersonas: v.opcion('conductaPersonas', CONDUCTAS),
    conductaPerros: v.opcion('conductaPerros', CONDUCTAS),
    mordeduras,
    mordedurasDetalle: mordeduras ? v.texto('mordedurasDetalle', 1, 500) : null,
    potencialmentePeligroso: v.booleano('potencialmentePeligroso'),
    veterinarioNombre: v.textoOpcional('veterinarioNombre', 80),
    veterinarioTelefono: v.textoOpcional('veterinarioTelefono', 40)?.replace(/\s+/g, '') ?? null,
    emergenciaNombre: v.texto('emergenciaNombre', 1, 80),
    emergenciaTelefono: v.celular('emergenciaTelefono'),
  };
  if (ficha.microchip !== null && !/^\d{15}$/.test(String(ficha.microchip))) v.error('microchip', 'El microchip tiene 15 dígitos.');
  if (ficha.veterinarioTelefono !== null && !/^\+?\d{8,15}$/.test(String(ficha.veterinarioTelefono))) {
    v.error('veterinarioTelefono', 'Escribe un teléfono de 8 a 15 dígitos.');
  }
  v.terminar();
  if (ficha.potencialmentePeligroso) {
    throw new ErrorApi(422, 'perro_no_admitido', 'No podemos recibir perros calificados como potencialmente peligrosos.');
  }
  return ficha;
}

const MAX_PERROS = 10;

export function rutasPerros(app: FastifyInstance, pool: pg.Pool): void {
  type ConId = { Params: { id: string } };

  async function buscar(id: string, usuarioId: string): Promise<object> {
    if (!esId(id)) throw noEncontrado();
    const { rows } = await pool.query<object>(`select ${SELECCION} from perros where id = $1 and usuario_id = $2`, [id, usuarioId]);
    if (!rows[0]) throw noEncontrado();
    return rows[0];
  }

  app.get('/api/perros', async (req) => {
    const { rows } = await pool.query(`select ${SELECCION} from perros where usuario_id = $1 order by creado_en, id`, [req.usuario.id]);
    return { perros: rows };
  });

  app.post('/api/perros', async (req, res) => {
    const ficha = await validarFicha(req.body, pool, req.usuario.id);
    const perro = await transaccion(pool, async (c) => {
      // La cuenta se bloquea: dos fichas a la vez no pasan el máximo.
      await c.query('select 1 from usuarios where id = $1 for no key update', [req.usuario.id]);
      const { rows: [cuenta] } = await c.query<{ n: number }>('select count(*)::int as n from perros where usuario_id = $1', [req.usuario.id]);
      if (cuenta!.n >= MAX_PERROS) throw new ErrorApi(409, 'limite_perros', `Puedes tener hasta ${MAX_PERROS} perros. Elimina uno para agregar otro.`);
      const { rows } = await c.query(
        `insert into perros (usuario_id, ${NOMBRES}) values ($1, ${marcadores(2)}) returning ${SELECCION}`,
        [req.usuario.id, ...CAMPOS.map((k) => ficha[k])]);
      return rows[0];
    });
    return res.code(201).send({ perro });
  });

  app.get<ConId>('/api/perros/:id', async (req) => ({ perro: await buscar(req.params.id, req.usuario.id) }));

  app.put<ConId>('/api/perros/:id', async (req) => {
    const anterior = await buscar(req.params.id, req.usuario.id) as { fotoId: string | null };
    const ficha = await validarFicha(req.body, pool, req.usuario.id);
    const { rows } = await pool.query(
      `update perros set (${NOMBRES}) = (${marcadores(3)}) where id = $1 and usuario_id = $2 returning ${SELECCION}`,
      [req.params.id, req.usuario.id, ...CAMPOS.map((c) => ficha[c])]);
    if (!rows[0]) throw noEncontrado();
    if (anterior.fotoId !== ficha.fotoId) await borrarFotoSinUso(pool, anterior.fotoId);
    return { perro: rows[0] };
  });

  app.delete<ConId>('/api/perros/:id', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    await vencerSolicitudes(pool);
    // El perro se bloquea mientras se comprueba: una solicitud nueva no puede abrirse a la vez que se elimina.
    const fotoId = await transaccion(pool, async (c) => {
      const { rows } = await c.query<{ fotoId: string | null }>(
        'select foto_id as "fotoId" from perros where id = $1 and usuario_id = $2 for update', [req.params.id, req.usuario.id]);
      if (!rows[0]) throw noEncontrado();
      if ((await c.query(`select 1 from solicitudes where perro_id = $1 and estado in (${SQL_ABIERTOS})`, [req.params.id])).rowCount) {
        throw new ErrorApi(409, 'perro_en_servicio', 'Este perro tiene una solicitud abierta. Espera a que termine o cancélala para eliminarlo.');
      }
      await c.query('delete from perros where id = $1', [req.params.id]);
      return rows[0].fotoId;
    });
    await borrarFotoSinUso(pool, fotoId);
    return res.code(204).send();
  });
}
