import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorApi, api, mensajeDe } from '../api.ts';
import { Datos, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Movimientos } from '../pagos.tsx';
import { AVISO_SIMULADO, fechaHoraChile, pesos } from '../textos.ts';
import type { PagosDeProveedor, ResumenPagos } from '../tipos.ts';

export function AdminPagos() {
  const carga = useDatos<ResumenPagos>('/admin/pagos');
  return (
    <Pagina titulo="Pagos">
      <p className="ayuda">{AVISO_SIMULADO}</p>
      <Segun carga={carga}>
        {({ resumen: r, proveedores }) => (
          <>
            <section aria-labelledby="titulo-resumen">
              <h2 id="titulo-resumen" className="titulo-compacto">Resumen</h2>
              <Datos filas={[
                ['Retenido (servicios abiertos)', pesos(r.retenido)],
                ['Cobrado', pesos(r.cobrado)],
                ['Comisión de la plataforma', pesos(r.comision)],
                ['Devuelto a dueños', pesos(r.devuelto)],
                ['Transferido a proveedores', pesos(r.transferido)],
                ['Pendiente de transferir', <strong key="p">{pesos(r.pendiente)}</strong>],
              ]} />
            </section>
            <section aria-labelledby="titulo-pendiente">
              <h2 id="titulo-pendiente" className="titulo-compacto">Por proveedor</h2>
              {proveedores.length === 0
                ? <p className="vacio">Aún no hay pagos a proveedores.</p>
                : (
                  <ul className="tarjetas">
                    {proveedores.map((p) => (
                      <li key={p.proveedorId}>
                        <Link className="tarjeta" to={`/admin/pagos/${p.proveedorId}`}>
                          <h3 className="titulo-item">{p.nombre}</h3>
                          <p>Pendiente: <strong>{pesos(p.pendiente)}</strong></p>
                          <p>A recibir en total {pesos(p.recibir)} · transferido {pesos(p.transferido)}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

export function AdminPagosProveedor() {
  const { id = '' } = useParams();
  const carga = useDatos<PagosDeProveedor>(`/admin/pagos/${encodeURIComponent(id)}`);
  return (
    <Pagina titulo="Pagos del proveedor" volver={{ a: '/admin/pagos', texto: 'Pagos' }}>
      <p className="ayuda">{AVISO_SIMULADO}</p>
      <Segun carga={carga}>
        {(d) => (
          <>
            <section className="panel">
              <h2>{d.proveedor.nombre}</h2>
              <p>Pendiente de transferir: <strong>{pesos(d.pendiente)}</strong></p>
              <Transferir d={d} alCambiar={carga.reintentar} />
            </section>
            <section aria-labelledby="titulo-mov">
              <h2 id="titulo-mov" className="titulo-compacto">Movimientos</h2>
              {d.movimientos.length === 0
                ? <p className="vacio">Este proveedor aún no tiene movimientos.</p>
                : (
                  <>
                    <p className="ayuda">Fechas en hora de Chile.</p>
                    <Movimientos lista={d.movimientos} persona="administrador" />
                  </>
                )}
            </section>
            <section aria-labelledby="titulo-transf">
              <h2 id="titulo-transf" className="titulo-compacto">Transferencias simuladas</h2>
              {d.transferencias.length === 0
                ? <p className="vacio">Aún no se registran transferencias.</p>
                : (
                  <ul className="movimientos">
                    {d.transferencias.map((t) => (
                      <li key={t.id}>
                        <p><strong>{pesos(t.monto)}</strong> · {fechaHoraChile(t.en)}</p>
                        {t.referencia && <p className="multilinea">Referencia: {t.referencia}</p>}
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

/** Registrar la transferencia simulada de todo lo pendiente. Envía `montoVisto`; si cambia, recarga y pide confirmar de nuevo. */
function Transferir({ d, alCambiar }: { d: PagosDeProveedor; alCambiar: () => void }) {
  const { avisar } = useApp();
  /** El monto que se vio al abrir; null con el panel cerrado. */
  const [visto, setVisto] = useState<number | null>(null);
  const [referencia, setReferencia] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (visto === null) {
    return (
      <>
        {d.pendiente === 0 && <p className="ayuda">No hay nada pendiente de transferir.</p>}
        <button type="button" className="boton" disabled={d.pendiente === 0} onClick={() => { setError(null); setVisto(d.pendiente); }}>Registrar transferencia simulada</button>
        {error && <p className="error" role="alert">{error}</p>}
      </>
    );
  }

  async function registrar() {
    setEnviando(true);
    setError(null);
    try {
      await api('POST', `/admin/pagos/${d.proveedor.id}/transferencias`, { montoVisto: visto, ...(referencia.trim() && { referencia: referencia.trim() }) });
      avisar(`Registramos la transferencia simulada de ${pesos(visto!)}.`);
      setVisto(null);
      setReferencia('');
    } catch (e) {
      // monto_cambio: la página se recarga y la persona confirma el monto nuevo. Nunca se reintenta solo.
      if (!(e instanceof ErrorApi && e.codigo === 'monto_cambio')) setError(mensajeDe(e));
      else setError(null);
      if (e instanceof ErrorApi && e.codigo === 'nada_pendiente') setVisto(null);
    } finally {
      alCambiar();
      setEnviando(false);
    }
  }

  const cambio = d.pendiente !== visto;
  return (
    <div className="confirmar" role="group" aria-label="Registrar transferencia simulada">
      {cambio
        ? (
          <>
            <p role="alert"><strong>El monto cambió.</strong> Antes eran {pesos(visto)}; ahora hay {pesos(d.pendiente)} pendientes.</p>
            <button type="button" className="boton" onClick={() => { setError(null); setVisto(d.pendiente); }} disabled={enviando || d.pendiente === 0} autoFocus>Ver el monto nuevo</button>
          </>
        )
        : (
          <>
            <p>Vas a registrar una transferencia simulada de <strong>{pesos(visto)}</strong> a {d.proveedor.nombre}. Se marcará como transferido todo lo pendiente. No se mueve dinero real.</p>
            <div className="campo">
              <label htmlFor="referencia-transferencia">Referencia <span className="opcional">(opcional)</span></label>
              <input id="referencia-transferencia" type="text" maxLength={100} value={referencia} onChange={(e) => setReferencia(e.target.value)} disabled={enviando} />
            </div>
            <button type="button" className="boton" onClick={() => void registrar()} disabled={enviando} autoFocus>{enviando ? 'Registrando…' : `Sí, registrar ${pesos(visto)}`}</button>
          </>
        )}
      <button type="button" className="boton boton-claro" onClick={() => setVisto(null)} disabled={enviando}>No, volver</button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
