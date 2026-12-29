import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { aHora, aMinutos, convertirHora } from '../agenda.ts';
import type { Consultable } from '../bd.ts';
import { transaccion } from '../bd.ts';
import { SQL_ACTIVOS } from '../estados.ts';
import { ErrorApi, noEncontrado, validacion } from '../errores.ts';
import { Validador, esId } from '../validar.ts';

const MAX_TRAMOS_POR_DIA = 3;
const MAX_BLOQUEOS = 50;

/** "HH:MM" en múltiplos de 15 minutos, de 00:00 a 24:00, como minutos del día. Si no es válida, anota el error y devuelve null. */
function leerHora(v: Validador, campo: string): number | null {
  const texto = v.valor(campo);
  const m = typeof texto === 'string' ? /^(\d{2}):(\d{2})$/.exec(texto) : null;
  const min = m ? aMinutos(texto as string) : -1;
  if (!m || Number(m[2]) >= 60 || min > 1440 || min % 15 !== 0) {
    v.error(campo, 'Usa una hora de 00:00 a 24:00, en múltiplos de 15 minutos.');
    return null;
  }
  return min;
}

/** C3: horario semanal y bloqueos del proveedor, en hora de Chile. Los bloqueos solo los ve el propio proveedor. */
export function rutasHorario(app: FastifyInstance, pool: pg.Pool): void {
  /** El proveedor de la sesión, bloqueado si `bloquear`. Sin postulación o suspendido, 409. Con `vacio`, sin postulación no es error. */
  async function proveedorDe(bd: Consultable, usuarioId: string, bloquear: boolean, vacio = false): Promise<string | null> {
    const { rows } = await bd.query<{ id: string; estado: string }>(
      `select id, estado from proveedores where usuario_id = $1${bloquear ? ' for update' : ''}`, [usuarioId]);
    const p = rows[0];
    if (!p) {
      if (vacio) return null;
      throw new ErrorApi(409, 'sin_postulacion', 'Primero debes postular como proveedor.');
    }
    if (p.estado === 'suspendido') throw new ErrorApi(409, 'proveedor_suspendido', 'No puedes cambiar tu horario mientras estés suspendido.');
    return p.id;
  }

  async function leer(bd: Consultable, proveedorId: string | null) {
    if (!proveedorId) return { dias: [], bloqueos: [] };
    const dias = await bd.query<{ dia: number; desde: number; hasta: number }>(
      'select dia, desde, hasta from proveedor_horario where proveedor_id = $1 order by dia, desde', [proveedorId]);
    const bloqueos = await bd.query<{ id: string; desde: Date; hasta: Date; motivo: string | null }>(
      `select id, desde, hasta, motivo from proveedor_bloqueos where proveedor_id = $1 and hasta > ahora() order by desde, id`, [proveedorId]);
    return { dias: dias.rows.map((d) => ({ dia: d.dia, desde: aHora(d.desde), hasta: aHora(d.hasta) })), bloqueos: bloqueos.rows };
  }

  app.get('/api/proveedor/horario', async (req) => leer(pool, await proveedorDe(pool, req.usuario.id, false, true)));

  app.put('/api/proveedor/horario', async (req) => {
    const v = new Validador(req.body);
    const lista = v.valor('dias');
    const tramos: { dia: number; desde: number; hasta: number }[] = [];
    if (!Array.isArray(lista)) {
      v.error('dias', 'Envía la lista de tramos del horario.');
    } else if (lista.length > 7 * MAX_TRAMOS_POR_DIA) {
      v.error('dias', 'Hay demasiados tramos.');
    } else {
      lista.forEach((t, i) => {
        const vt = new Validador(t, `dias.${i}`, v.campos);
        const dia = vt.numero('dia', 1, 7, true);
        const desde = leerHora(vt, 'desde');
        const hasta = leerHora(vt, 'hasta');
        if (desde === null || hasta === null) return;
        if (desde >= hasta) vt.error('hasta', 'La hora final debe ser posterior a la inicial.');
        else tramos.push({ dia, desde, hasta });
      });
      for (let dia = 1; dia <= 7; dia++) {
        const delDia = tramos.filter((t) => t.dia === dia).sort((a, b) => a.desde - b.desde);
        if (delDia.length > MAX_TRAMOS_POR_DIA) v.error('dias', 'Como máximo 3 tramos por día.');
        if (delDia.some((t, i) => i > 0 && t.desde < delDia[i - 1]!.hasta)) v.error('dias', 'Los tramos de un mismo día no pueden superponerse.');
      }
    }
    v.terminar();

    return transaccion(pool, async (c) => {
      const id = await proveedorDe(c, req.usuario.id, true);
      await c.query('delete from proveedor_horario where proveedor_id = $1', [id]);
      if (tramos.length) {
        await c.query(
          `insert into proveedor_horario (proveedor_id, dia, desde, hasta) select $1, * from unnest($2::int[], $3::int[], $4::int[])`,
          [id, tramos.map((t) => t.dia), tramos.map((t) => t.desde), tramos.map((t) => t.hasta)]);
      }
      return leer(c, id);
    });
  });

  app.post('/api/proveedor/bloqueos', async (req, res) => {
    const v = new Validador(req.body);
    const desdeFecha = v.fecha('desdeFecha');
    const desdeHora = v.hora('desdeHora');
    const hastaFecha = v.fecha('hastaFecha');
    const hastaHora = v.hora('hastaHora');
    const motivo = v.textoOpcional('motivo', 100);
    v.terminar();
    // Una hora que no existe por el cambio de hora es 400.
    const desde = await convertirHora(pool, desdeFecha, desdeHora, 'desdeHora');
    const hasta = await convertirHora(pool, hastaFecha, hastaHora, 'hastaHora');
    if (hasta.inicio <= desde.inicio) throw validacion({ hastaFecha: 'El final debe ser posterior al inicio.' });
    if (hasta.segHasta <= 0) throw validacion({ hastaFecha: 'El final debe ser posterior al momento actual.' });

    const bloqueo = await transaccion(pool, async (c) => {
      // La fila del proveedor se bloquea: así un bloqueo y un servicio que se aceptan a la vez no se cruzan.
      const id = await proveedorDe(c, req.usuario.id, true);
      const { rows: [cuenta] } = await c.query<{ n: number }>(
        'select count(*)::int as n from proveedor_bloqueos where proveedor_id = $1 and hasta > ahora()', [id]);
      if (cuenta!.n >= MAX_BLOQUEOS) throw new ErrorApi(409, 'limite_bloqueos', 'Llegaste al máximo de 50 bloqueos vigentes. Elimina alguno para agregar otro.');
      const { rowCount } = await c.query(
        `select 1 from solicitudes where proveedor_id = $1 and modalidad = 'agendado' and estado in (${SQL_ACTIVOS}) and inicio < $3 and fin > $2`,
        [id, desde.inicio, hasta.inicio]);
      if (rowCount) throw new ErrorApi(409, 'servicio_en_bloqueo', 'Ese bloqueo se superpone con un servicio agendado que ya confirmaste.');
      const { rows } = await c.query(
        `insert into proveedor_bloqueos (proveedor_id, desde, hasta, motivo) values ($1, $2, $3, $4) returning id, desde, hasta, motivo`,
        [id, desde.inicio, hasta.inicio, motivo]);
      return rows[0];
    });
    return res.code(201).send({ bloqueo });
  });

  app.delete<{ Params: { id: string } }>('/api/proveedor/bloqueos/:id', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const id = await proveedorDe(pool, req.usuario.id, false);
    const { rowCount } = await pool.query('delete from proveedor_bloqueos where id = $1 and proveedor_id = $2', [req.params.id, id]);
    if (!rowCount) throw noEncontrado();
    return res.code(204).send();
  });
}
