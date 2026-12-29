import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ErrorApi, api, mensajeDe } from '../api.ts';
import { Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Formulario, Parrafo, Seleccion, Texto } from '../formulario.tsx';
import { esActiva, useSolicitudes } from '../solicitudes.tsx';
import { DIAS_SEMANA, SERVICIOS, ahoraChile, diaChile, etiquetaDia, fechaHoraChile, horaChile, horasCadaCuarto } from '../textos.ts';
import type { Bloqueo, HorarioProveedor, SolicitudProveedor, TramoHorario } from '../tipos.ts';
import { Estadito } from './serviciosComunes.tsx';

const rutaGoogle = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
const DESDE = horasCadaCuarto();
const HASTA = horasCadaCuarto(true);
const MAX_TRAMOS = 3;

/** Agenda (modo proveedor): servicios agendados por día, mi horario y los bloqueos. */
export function Agenda() {
  const { usuario } = useApp();
  const sinPostular = usuario?.estadoProveedor === null;
  return (
    <Pagina titulo="Agenda">
      {sinPostular
        ? (
          <>
            <p className="vacio">Aún no eres proveedor, así que no tienes agenda.</p>
            <Link className="boton" to="/proveedor/postulacion">Quiero ser proveedor</Link>
          </>
        )
        : (
          <>
            <ProximosServicios />
            <HorarioYBloqueos />
          </>
        )}
    </Pagina>
  );
}

function ProximosServicios() {
  const { proveedor, error } = useSolicitudes();
  const grupos = useMemo(() => {
    const agendados = (proveedor ?? []).filter((s) => s.modalidad === 'agendado' && s.inicio && esActiva(s.estado))
      .sort((a, b) => new Date(a.inicio!).getTime() - new Date(b.inicio!).getTime());
    const porDia = new Map<string, SolicitudProveedor[]>();
    for (const s of agendados) {
      const dia = diaChile(s.inicio!);
      porDia.set(dia, [...(porDia.get(dia) ?? []), s]);
    }
    return [...porDia];
  }, [proveedor]);
  return (
    <section aria-labelledby="titulo-proximos">
      <h2 id="titulo-proximos" className="titulo-compacto">Servicios agendados</h2>
      {!proveedor && !error && <p className="cargando" role="status">Cargando…</p>}
      {error && !proveedor && <p className="nota nota-error" role="alert">{error}</p>}
      {proveedor && grupos.length === 0 && (
        <p className="vacio">No tienes servicios agendados confirmados. Cuando aceptes uno para otro día, lo verás aquí.</p>
      )}
      {grupos.map(([dia, lista]) => (
        <section key={dia} aria-labelledby={`dia-${dia}`}>
          <h3 id={`dia-${dia}`} className="grupo-dia">{etiquetaDia(dia)}</h3>
          <ul className="solicitudes">
            {lista.map((s) => <li key={s.id}><ItemAgenda s={s} /></li>)}
          </ul>
        </section>
      ))}
    </section>
  );
}

function ItemAgenda({ s }: { s: SolicitudProveedor }) {
  const lugar = s.lugar;
  return (
    <article className="solicitud solicitud-abierta" aria-label={`${SERVICIOS[s.servicio]} a las ${horaChile(s.inicio!)}`}>
      <div className="solicitud-cabecera">
        <h4 className="titulo-item">{horaChile(s.inicio!)}{s.fin && <> a {horaChile(s.fin)}</>}</h4>
        <Estadito estado={s.estado} />
      </div>
      <p><strong>{SERVICIOS[s.servicio]}</strong> · {s.perro.nombre}, de {s.dueno.nombre}</p>
      {lugar && !lugar.aproximado && (
        <p className="multilinea"><strong>Dirección:</strong> {lugar.texto}{lugar.detalle ? `\n${lugar.detalle}` : ''}</p>
      )}
      {s.dueno.telefono && <p><strong>Teléfono:</strong> <a href={`tel:${s.dueno.telefono}`}>{s.dueno.telefono}</a></p>}
      <div className="acciones">
        {lugar && !lugar.aproximado && (
          <a className="boton boton-claro" href={rutaGoogle(lugar.lat, lugar.lng)} target="_blank" rel="noopener noreferrer">
            Abrir ruta en Google Maps<span className="solo-lector"> (se abre en otra pestaña)</span>
          </a>
        )}
        <Link className="boton boton-claro" to="/proveedor">Ver en Solicitudes</Link>
      </div>
    </article>
  );
}

/** Carga el horario una sola vez; luego se actualiza con lo que responde cada acción, sin volver a cargar la página. */
function HorarioYBloqueos() {
  const carga = useDatos<HorarioProveedor>('/proveedor/horario');
  return <Segun carga={carga}>{(datos) => <Editor inicial={datos} />}</Segun>;
}

function Editor({ inicial }: { inicial: HorarioProveedor }) {
  const [horario, setHorario] = useState(inicial);
  return (
    <>
      <MiHorario dias={horario.dias} guardado={(h) => setHorario(h)} />
      <Bloqueos bloqueos={horario.bloqueos} cambiaron={(bloqueos) => setHorario((h) => ({ ...h, bloqueos }))} />
    </>
  );
}

// ---------- Mi horario ----------

type Borrador = Record<number, { desde: string; hasta: string }[]>;

const aBorrador = (dias: TramoHorario[]): Borrador => {
  const b: Borrador = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  for (const t of [...dias].sort((x, y) => x.dia - y.dia || (x.desde < y.desde ? -1 : 1))) b[t.dia]?.push({ desde: t.desde, hasta: t.hasta });
  return b;
};

function MiHorario({ dias, guardado }: { dias: TramoHorario[]; guardado: (h: HorarioProveedor) => void }) {
  const { avisar } = useApp();
  const [borrador, setBorrador] = useState(() => aBorrador(dias));
  const cambiar = (dia: number, f: (t: { desde: string; hasta: string }[]) => { desde: string; hasta: string }[]) =>
    setBorrador((b) => ({ ...b, [dia]: f(b[dia] ?? []) }));

  async function enviar() {
    const lista: TramoHorario[] = [];
    for (const dia of [1, 2, 3, 4, 5, 6, 7]) {
      for (const t of [...(borrador[dia] ?? [])].sort((x, y) => (x.desde < y.desde ? -1 : 1))) {
        if (t.desde >= t.hasta) throw new ErrorApi(0, 'tramo_invalido', `${DIAS_SEMANA[dia]}: la hora de término debe ser después de la de inicio.`);
        lista.push({ dia, ...t });
      }
    }
    const nuevo = await api<HorarioProveedor>('PUT', '/proveedor/horario', { dias: lista });
    guardado(nuevo);
    setBorrador(aBorrador(nuevo.dias));
    avisar('Guardamos tu horario.');
  }

  return (
    <section aria-labelledby="titulo-horario">
      <h2 id="titulo-horario" className="titulo-compacto">Mi horario</h2>
      <p className="ayuda">Define cuándo puedes recibir servicios para otro día: hasta 3 tramos por día, en múltiplos de 15 minutos. Hora de Chile. Un día sin tramos no recibe servicios. No cambia lo que ya aceptaste ni el servicio inmediato, que depende de "Disponible".</p>
      {dias.length === 0 && <p className="nota" role="status">Aún no tienes horario: nadie podrá agendarte hasta que definas uno.</p>}
      <Formulario boton="Guardar horario" enviar={enviar}>
        {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
          const tramos = borrador[dia] ?? [];
          return (
            <fieldset key={dia} className="dia-horario">
              <legend>{DIAS_SEMANA[dia]}</legend>
              {tramos.length === 0 && <p className="ayuda">Sin atención este día.</p>}
              <div className="tramos">
                {tramos.map((t, i) => (
                  <div key={i} className="tramo">
                    <div className="campo">
                      <label>Desde
                        <select value={t.desde} onChange={(e) => cambiar(dia, (l) => l.map((x, j) => (j === i ? { ...x, desde: e.target.value } : x)))}>
                          {DESDE.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className="campo">
                      <label>Hasta
                        <select value={t.hasta} onChange={(e) => cambiar(dia, (l) => l.map((x, j) => (j === i ? { ...x, hasta: e.target.value } : x)))}>
                          {HASTA.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
                        </select>
                      </label>
                    </div>
                    <button type="button" className="boton boton-texto-peligro" onClick={() => cambiar(dia, (l) => l.filter((_, j) => j !== i))}>
                      Quitar este tramo del {DIAS_SEMANA[dia]!.toLowerCase()}
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="boton boton-claro" disabled={tramos.length >= MAX_TRAMOS}
                onClick={() => cambiar(dia, (l) => [...l, { desde: '08:00', hasta: '21:00' }])}>
                {tramos.length >= MAX_TRAMOS ? 'Máximo 3 tramos' : `Agregar tramo el ${DIAS_SEMANA[dia]!.toLowerCase()}`}
              </button>
            </fieldset>
          );
        })}
      </Formulario>
    </section>
  );
}

// ---------- Bloquear días u horas ----------

function Bloqueos({ bloqueos, cambiaron }: { bloqueos: Bloqueo[]; cambiaron: (b: Bloqueo[]) => void }) {
  const { avisar } = useApp();
  const [inicio] = useState(() => ahoraChile(30));
  const [fin] = useState(() => ahoraChile(90));
  const [desdeFecha, setDesdeFecha] = useState(inicio.fecha);
  const [desdeHora, setDesdeHora] = useState(inicio.hora);
  const [hastaFecha, setHastaFecha] = useState(fin.fecha);
  const [hastaHora, setHastaHora] = useState(fin.hora);
  const [motivo, setMotivo] = useState('');
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Si la lista cambia por otra vía, se cierra la confirmación de algo que ya no está.
  useEffect(() => { if (confirmando && !bloqueos.some((b) => b.id === confirmando)) setConfirmando(null); }, [bloqueos, confirmando]);

  async function crear() {
    const { bloqueo } = await api<{ bloqueo: Bloqueo }>('POST', '/proveedor/bloqueos', {
      desdeFecha, desdeHora, hastaFecha, hastaHora, ...(motivo.trim() && { motivo: motivo.trim() }),
    });
    cambiaron([...bloqueos, bloqueo].sort((a, b) => new Date(a.desde).getTime() - new Date(b.desde).getTime()));
    setMotivo('');
    avisar('Bloqueamos ese horario.');
  }

  async function eliminar(id: string) {
    setEliminando(true);
    setError(null);
    try {
      await api('DELETE', `/proveedor/bloqueos/${encodeURIComponent(id)}`);
      cambiaron(bloqueos.filter((b) => b.id !== id));
      setConfirmando(null);
      avisar('Eliminamos el bloqueo.');
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 404) { cambiaron(bloqueos.filter((b) => b.id !== id)); setConfirmando(null); }
      setError(mensajeDe(e));
    } finally {
      setEliminando(false);
    }
  }

  return (
    <section aria-labelledby="titulo-bloqueos">
      <h2 id="titulo-bloqueos" className="titulo-compacto">Bloquear días u horas</h2>
      <p className="ayuda">Para vacaciones o un trámite. Nadie podrá agendarte en ese rato. No afecta lo que ya aceptaste. Para bloquear un día completo, termina a las 00:00 del día siguiente.</p>
      <Formulario boton="Bloquear" enviar={crear}>
        <div className="par">
          <Texto campo="desdeFecha" etiqueta="Desde el día" type="date" valor={desdeFecha} cambiar={setDesdeFecha} />
          <Seleccion campo="desdeHora" etiqueta="Desde la hora" valor={desdeHora} cambiar={setDesdeHora} opciones={DESDE} />
        </div>
        <div className="par">
          <Texto campo="hastaFecha" etiqueta="Hasta el día" type="date" valor={hastaFecha} cambiar={setHastaFecha} />
          <Seleccion campo="hastaHora" etiqueta="Hasta la hora" valor={hastaHora} cambiar={setHastaHora} opciones={DESDE} />
        </div>
        <Parrafo campo="motivo" etiqueta="Motivo" opcional ayuda="Solo lo ves tú. Hasta 100 caracteres." valor={motivo} cambiar={(v) => setMotivo(v.slice(0, 100))} />
      </Formulario>

      <h3>Tus bloqueos ({bloqueos.length})</h3>
      {bloqueos.length === 0
        ? <p className="vacio">No tienes bloqueos vigentes.</p>
        : (
          <ul className="bloqueos">
            {bloqueos.map((b) => (
              <li key={b.id}>
                <p><strong>{fechaHoraChile(b.desde)}</strong> hasta <strong>{fechaHoraChile(b.hasta)}</strong>{b.motivo ? <><br />{b.motivo}</> : null}</p>
                {confirmando === b.id
                  ? (
                    <div className="confirmar" role="group" aria-label="Eliminar bloqueo">
                      <p>¿Eliminar este bloqueo? Ese horario volverá a estar disponible para agendarte.</p>
                      <button type="button" className="boton boton-peligro" disabled={eliminando} onClick={() => void eliminar(b.id)} autoFocus>Sí, eliminar</button>
                      <button type="button" className="boton boton-claro" disabled={eliminando} onClick={() => setConfirmando(null)}>No, volver</button>
                    </div>
                  )
                  : <button type="button" className="boton boton-claro boton-borde-peligro" onClick={() => setConfirmando(b.id)}>Eliminar bloqueo</button>}
              </li>
            ))}
          </ul>
        )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** Aviso de que un proveedor aprobado aún no define su horario: nadie puede agendarlo. */
export function AvisoSinHorario() {
  const carga = useDatos<HorarioProveedor>('/proveedor/horario');
  if (!carga.datos || carga.datos.dias.length > 0) return null;
  return (
    <p className="nota" role="status">
      Aún no defines tu horario, así que nadie puede agendarte para otro día. <Link to="/proveedor/agenda">Definir mi horario</Link>
    </p>
  );
}
