import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { Datos, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Formulario, Parrafo } from '../formulario.tsx';
import { ESTADOS_SOLICITUD, SERVICIOS, cuandoTexto, fechaHoraChile, horaChile, motivoLegible, pesos } from '../textos.ts';
import type { EstadoSolicitud, Reporte, SolicitudAdmin } from '../tipos.ts';
import { Estadito, Historial } from './serviciosComunes.tsx';

const FILTROS = [['todos', 'Todos'], ...Object.entries(ESTADOS_SOLICITUD)] as [EstadoSolicitud | 'todos', string][];
const QUIEN = { dueno: 'el dueño', proveedor: 'el proveedor', administrador: 'el administrador', sistema: 'el sistema' } as const;

export function AdminServicios() {
  const [parametros, setParametros] = useSearchParams();
  const pedido = parametros.get('estado');
  const filtro = FILTROS.find(([id]) => id === pedido)?.[0] ?? 'todos';
  const carga = useDatos<{ solicitudes: SolicitudAdmin[] }>(`/admin/solicitudes${filtro === 'todos' ? '' : `?estado=${filtro}`}`);
  return (
    <Pagina titulo="Servicios">
      <div className="campo">
        <label htmlFor="filtro-servicios">Estado</label>
        <select id="filtro-servicios" value={filtro} onChange={(e) => setParametros({ estado: e.target.value }, { replace: true })}>
          {FILTROS.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </div>
      <Segun carga={carga}>
        {({ solicitudes }) => (solicitudes.length === 0
          ? <p className="vacio">No hay servicios en este estado.</p>
          : (
            <ul className="tarjetas">
              {solicitudes.map((s) => (
                <li key={s.id}>
                  <Link className={`tarjeta${s.destacado || s.emergencia ? ' tarjeta-destacada' : ''}`} to={`/admin/servicios/${s.id}`}>
                    <h2>{s.perro.nombre}: {SERVICIOS[s.servicio]}</h2>
                    <p><Estadito estado={s.estado} /> {pesos(s.precio)}</p>
                    <p>{s.dueno.nombre} → {s.proveedor.nombre}</p>
                    <p>{s.modalidad === 'agendado' && s.inicio ? `Agendado: ${cuandoTexto(s.inicio)}` : 'Inmediato'}</p>
                    {s.destacado && <p className="destacado">{s.motivo === 'no_realizado' ? 'No se realizó: el proveedor no salió' : 'Canceló el proveedor'}</p>}
                    {s.emergencia && <p className="destacado">Emergencia abierta</p>}
                    {s.canceladaPor && !s.destacado && <p>Canceló {QUIEN[s.canceladaPor]}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
      </Segun>
    </Pagina>
  );
}

function PagoAdmin({ pago }: { pago: NonNullable<SolicitudAdmin['pago']> }) {
  if (pago.estado === 'retenido') return <>Retenido: {pesos(pago.total)}</>;
  return (
    <>
      Cobrado {pesos(pago.cobrado ?? 0)} · devuelto {pesos(pago.devuelto ?? 0)} (total {pesos(pago.total)})
      <br />Comisión {pesos(pago.comision ?? 0)} · recibe el proveedor {pesos(pago.recibe ?? 0)}
    </>
  );
}

export function AdminServicio() {
  const { id = '' } = useParams();
  const carga = useDatos<{ solicitud: SolicitudAdmin }>(`/admin/solicitudes/${encodeURIComponent(id)}`);
  return (
    <Pagina titulo="Servicio" volver={{ a: '/admin/servicios', texto: 'Servicios' }}>
      <Segun carga={carga}>
        {({ solicitud: s }) => (
          <>
            <section className="panel">
              <h2>{s.perro.nombre}: {SERVICIOS[s.servicio]} <Estadito estado={s.estado} /></h2>
              {s.destacado && (s.motivo === 'no_realizado'
                ? <p className="nota nota-error" role="status"><strong>No se realizó.</strong> El proveedor no salió a la hora acordada y el sistema canceló el servicio.</p>
                : <p className="nota nota-error" role="status"><strong>Canceló el proveedor.</strong> El dueño ya lo sabe.</p>)}
              {s.motivo && <p><strong>Motivo:</strong> <span className="multilinea">{motivoLegible(s.motivo)}</span></p>}
              <Acciones s={s} alCambiar={carga.reintentar} />
            </section>
            <section>
              <h2>Detalle</h2>
              <Datos filas={[
                ['Dueño', [s.dueno.nombre, s.dueno.telefono].filter(Boolean).join(', ')],
                ['Proveedor', [s.proveedor.nombre, s.proveedor.telefono].filter(Boolean).join(', ')],
                ['Dirección', <span key="d" className="multilinea">{s.direccion.texto}{s.direccion.detalle ? `\n${s.direccion.detalle}` : ''}</span>],
                ['Modalidad', s.modalidad === 'agendado' ? 'Agendado, para otro día' : 'Inmediato'],
                ...(s.inicio ? [['Fecha y hora', `${cuandoTexto(s.inicio)}${s.fin ? ` a ${horaChile(s.fin)}` : ''}`] as [string, string]] : []),
                ['Precio', pesos(s.precio)],
                ['Comisión', pesos(s.comision)],
                ['Pago al proveedor', pesos(s.pagoProveedor)],
                ...(s.pago ? [['Pago (simulado)', <PagoAdmin key="pg" pago={s.pago} />] as [string, React.ReactNode]]
                  : [['Pago (simulado)', s.estado === 'cancelada' && s.conCosto ? 'Cancelación con costo anterior al pago simulado: sin monto registrado' : 'Sin pago'] as [string, string]]),
                ['Primer encuentro', s.primerEncuentro ? 'Sí' : 'No'],
                ...(s.conCosto ? [['Cancelación con costo', 'Sí'] as [string, string]] : []),
                ...(s.nota ? [['Nota del dueño', s.nota] as [string, string]] : []),
                ...(s.notaFinal ? [['Nota final', s.notaFinal] as [string, string]] : []),
                ['Pedido', fechaHoraChile(s.creadaEn)],
              ]} />
              <Historial historial={s.historial} />
            </section>
            <section>
              <h2>Reportes ({s.reportes?.length ?? 0})</h2>
              {(s.reportes ?? []).length === 0
                ? <p className="vacio">Este servicio no tiene reportes.</p>
                : <ul className="tarjetas">{(s.reportes ?? []).map((r) => <li key={r.id}><TarjetaReporte r={r} alCambiar={carga.reintentar} /></li>)}</ul>}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

function Acciones({ s, alCambiar }: { s: SolicitudAdmin; alCambiar: () => void }) {
  const { avisar } = useApp();
  const [motivo, setMotivo] = useState('');
  const abierta = ['solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso'].includes(s.estado);
  if (!abierta) return <p>Este servicio ya terminó: no se puede modificar.</p>;
  const enviar = (ruta: 'cancelar' | 'terminar', aviso: string) => async () => {
    await api('POST', `/admin/solicitudes/${s.id}/${ruta}`, { motivo });
    avisar(aviso);
    setMotivo('');
    alCambiar();
  };
  return (
    <>
      <details>
        <summary>Cancelar el servicio…</summary>
        <Formulario boton="Cancelar con este motivo" enviar={enviar('cancelar', 'Servicio cancelado.')}>
          <Parrafo campo="motivo" etiqueta="Motivo" ayuda="Lo verán el dueño y el proveedor. Entre 3 y 300 caracteres." valor={motivo} cambiar={setMotivo} />
        </Formulario>
      </details>
      {s.estado === 'en_curso' && (
        <details>
          <summary>Terminar el servicio…</summary>
          <Formulario boton="Terminar con este motivo" enviar={enviar('terminar', 'Servicio terminado.')}>
            <Parrafo campo="motivo" etiqueta="Motivo" ayuda="Por qué lo terminas tú. Entre 3 y 300 caracteres." valor={motivo} cambiar={setMotivo} />
          </Formulario>
        </details>
      )}
    </>
  );
}

export function TarjetaReporte({ r, alCambiar, conEnlace = false }: { r: Reporte; alCambiar: () => void; conEnlace?: boolean }) {
  const { avisar } = useApp();
  const [nota, setNota] = useState('');
  async function resolver() {
    await api('POST', `/admin/reportes/${r.id}/resolver`, { nota });
    avisar('Reporte resuelto.');
    alCambiar();
  }
  return (
    <article className={`reporte reporte-${r.tipo}${r.estado === 'abierto' ? ' reporte-abierto' : ''}`}>
      <h3>{r.tipo === 'emergencia' ? 'Emergencia' : 'Problema'} <span className="estado">{r.estado === 'abierto' ? 'Abierto' : 'Resuelto'}</span></h3>
      <p className="multilinea">{r.descripcion}</p>
      <p className="ayuda">{fechaHoraChile(r.creadoEn)}</p>
      {conEnlace && <Link to={`/admin/servicios/${r.solicitudId}`}>Ver el servicio</Link>}
      {r.estado === 'resuelto' && r.notaResolucion && <p><strong>Resolución:</strong> <span className="multilinea">{r.notaResolucion}</span></p>}
      {r.estado === 'abierto' && (
        <details>
          <summary>Resolver…</summary>
          <Formulario boton="Marcar como resuelto" enviar={resolver}>
            <Parrafo campo="nota" etiqueta="Qué se hizo" ayuda="Entre 3 y 500 caracteres." valor={nota} cambiar={setNota} />
          </Formulario>
        </details>
      )}
    </article>
  );
}

export function AdminReportes() {
  const [parametros, setParametros] = useSearchParams();
  const pedido = parametros.get('estado');
  const filtro = ['abierto', 'resuelto', 'todos'].includes(pedido ?? '') ? pedido! : 'abierto';
  const carga = useDatos<{ reportes: Reporte[] }>(`/admin/reportes${filtro === 'todos' ? '' : `?estado=${filtro}`}`);
  return (
    <Pagina titulo="Reportes">
      <div className="campo">
        <label htmlFor="filtro-reportes">Estado</label>
        <select id="filtro-reportes" value={filtro} onChange={(e) => setParametros({ estado: e.target.value }, { replace: true })}>
          <option value="abierto">Abiertos</option>
          <option value="resuelto">Resueltos</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      <Segun carga={carga}>
        {({ reportes }) => (reportes.length === 0
          ? <p className="vacio">No hay reportes en este estado.</p>
          : <ul className="tarjetas">{reportes.map((r) => <li key={r.id}><TarjetaReporte r={r} alCambiar={carga.reintentar} conEnlace /></li>)}</ul>)}
      </Segun>
    </Pagina>
  );
}
