import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ErrorApi, api, mensajeDe } from '../api.ts';
import { useApp } from '../contexto.tsx';
import { Formulario, Parrafo } from '../formulario.tsx';
import { useSolicitudes } from '../solicitudes.tsx';
import { AUTORES, ESTADOS_SOLICITUD, SERVICIOS, cuentaRegresiva, fechaHoraChile, horaChile, motivoLegible, cuandoTexto, vencimientoTexto } from '../textos.ts';
import type { EstadoSolicitud, TipoServicio } from '../tipos.ts';

export const Estadito = ({ estado }: { estado: EstadoSolicitud }) => (
  <span className={`estado estado-s-${estado}`}>{ESTADOS_SOLICITUD[estado]}</span>
);

/** Segundos que quedan, contados desde que llegó la respuesta del servidor. Al llegar a cero se vuelve a consultar. */
export function useRestante(venceEnSeg: number | null, recibidoEn: number): number | null {
  const { refrescar } = useSolicitudes();
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => {
    if (venceEnSeg === null) return;
    const reloj = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(reloj);
  }, [venceEnSeg]);
  // `ahora` puede ser hasta 1 s anterior a `recibidoEn`: sin el segundo máximo, un plazo vencido volvería a mostrar 0:01.
  const restante = venceEnSeg === null ? null : Math.max(0, venceEnSeg - Math.floor(Math.max(0, ahora - recibidoEn) / 1000));
  const aviso = useRef(false);
  useEffect(() => {
    if (restante === 0 && !aviso.current) { aviso.current = true; void refrescar(); }
    if (restante !== 0) aviso.current = false;
  }, [restante, refrescar]);
  return restante;
}

export function CuentaRegresiva({ venceEnSeg, recibidoEn }: { venceEnSeg: number | null; recibidoEn: number }) {
  const restante = useRestante(venceEnSeg, recibidoEn);
  if (restante === null) return null;
  return (
    <p className={`cuenta${restante <= 60 ? ' cuenta-urgente' : ''}`}>
      {restante === 0 ? 'Venciendo…' : <>Vence en <strong>{cuentaRegresiva(restante)}</strong></>}
    </p>
  );
}

/** Vencimiento de una solicitud: cuenta regresiva si es inmediata; "Responde antes de las HH:MM" si es para otro día. */
export function Vencimiento({ s, recibidoEn }: { s: { modalidad: 'inmediato' | 'agendado'; venceEn: string; venceEnSeg: number | null }; recibidoEn: number }) {
  if (s.modalidad === 'agendado') return <p className="cuenta">{vencimientoTexto(s.venceEn)}</p>;
  return <CuentaRegresiva venceEnSeg={s.venceEnSeg} recibidoEn={recibidoEn} />;
}

/** Fecha y hora de un servicio agendado, destacadas. */
export function Cuando({ inicio, fin }: { inicio: string | null; fin: string | null }) {
  if (!inicio) return null;
  return (
    <p className="cuando">
      <span>Servicio agendado</span>
      <strong>{cuandoTexto(inicio)}{fin && <> a {horaChile(fin)}</>}</strong>
    </p>
  );
}

export function AvisoPrimerEncuentro({ quien }: { quien: string }) {
  return (
    <p className="nota" role="note">
      <strong>Primer servicio juntos.</strong> Se encuentran en la puerta{quien ? ` con ${quien.replace(/\.$/, '')}` : ''}. Cualquiera de los dos puede cancelar ahí, sin costo.
    </p>
  );
}

/** Ejecuta una acción de la API con el botón bloqueado mientras se envía. Al terminar vuelve a consultar las solicitudes. */
export function useAccion() {
  const { avisar } = useApp();
  const { refrescar } = useSolicitudes();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ejecutar = useCallback(async (ruta: string, cuerpo?: unknown, aviso?: string, antes?: () => Promise<void>): Promise<boolean> => {
    setEnviando(true);
    setError(null);
    try {
      await antes?.();
      await api('POST', ruta, cuerpo);
      if (aviso) avisar(aviso);
      await refrescar();
      return true;
    } catch (e) {
      // si aún no está en la casa, el proveedor no ve ningún aviso; solo su mapa.
      if (!(e instanceof ErrorApi && e.codigo === 'lejos_de_la_casa')) setError(mensajeDe(e));
      // Si el estado cambió mientras tanto, se muestra el nuevo.
      await refrescar();
      return false;
    } finally {
      setEnviando(false);
    }
  }, [avisar, refrescar]);
  return { enviando, error, ejecutar };
}

/** Botón de una acción que no se puede deshacer: pide confirmar en la propia página. */
export function Confirmar({ etiqueta, pregunta, confirmar, alConfirmar, enviando, peligro = true, principal = false }: {
  etiqueta: string; pregunta: ReactNode; confirmar: string; alConfirmar: () => void; enviando: boolean; peligro?: boolean; principal?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  if (!abierto) {
    return <button type="button" className={`boton ${peligro ? 'boton-claro boton-borde-peligro' : principal ? 'boton-principal' : 'boton-claro'}`} onClick={() => setAbierto(true)} disabled={enviando}>{etiqueta}</button>;
  }
  return (
    <div className="confirmar" role="group" aria-label={etiqueta}>
      <p>{pregunta}</p>
      <button type="button" className={`boton ${peligro ? 'boton-peligro' : ''}`} onClick={() => { alConfirmar(); setAbierto(false); }} disabled={enviando} autoFocus>{confirmar}</button>
      <button type="button" className="boton boton-claro" onClick={() => setAbierto(false)} disabled={enviando}>No, volver</button>
    </div>
  );
}

/** Pide un motivo opcional y luego confirma. */
export function ConfirmarConMotivo({ etiqueta, pregunta, confirmar, alConfirmar, enviando }: {
  etiqueta: string; pregunta: ReactNode; confirmar: string; alConfirmar: (motivo: string) => void; enviando: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  if (!abierto) {
    return <button type="button" className="boton boton-claro boton-borde-peligro" onClick={() => setAbierto(true)} disabled={enviando}>{etiqueta}</button>;
  }
  return (
    <div className="confirmar" role="group" aria-label={etiqueta}>
      <p>{pregunta}</p>
      <div className="campo">
        <label htmlFor="motivo-accion">Motivo <span className="opcional">(opcional)</span></label>
        <textarea id="motivo-accion" rows={2} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <button type="button" className="boton boton-peligro" onClick={() => { alConfirmar(motivo.trim()); setAbierto(false); }} disabled={enviando}>{confirmar}</button>
      <button type="button" className="boton boton-claro" onClick={() => setAbierto(false)} disabled={enviando}>No, volver</button>
    </div>
  );
}

export function Historial({ historial }: { historial: { estado: EstadoSolicitud; por: keyof typeof AUTORES; en: string }[] }) {
  return (
    <details className="plegable">
      <summary>Historial ({historial.length})</summary>
      <ol className="historial">
        {historial.map((h, i) => (
          <li key={i}><strong>{ESTADOS_SOLICITUD[h.estado]}</strong> · {AUTORES[h.por]} · {fechaHoraChile(h.en)}</li>
        ))}
      </ol>
    </details>
  );
}

export const MotivoDe = ({ motivo, canceladaPor }: { motivo: string | null; canceladaPor: string | null }) => (
  motivo || canceladaPor
    ? <p><strong>Motivo:</strong> <span className="multilinea">{motivo ? motivoLegible(motivo) : `Cancelado por ${canceladaPor === 'dueno' ? 'el dueño' : canceladaPor === 'proveedor' ? 'el proveedor' : canceladaPor === 'sistema' ? 'el sistema' : 'el administrador'}.`}</span></p>
    : null
);

/** Formulario corto con una descripción: emergencia (proveedor) o problema (dueño). */
export function FormularioReporte({ ruta, etiqueta, ayuda, boton, aviso, alEnviado }: {
  ruta: string; etiqueta: string; ayuda: string; boton: string; aviso: string; alEnviado: () => void;
}) {
  const { avisar } = useApp();
  const { refrescar } = useSolicitudes();
  const [descripcion, setDescripcion] = useState('');
  async function enviar() {
    await api('POST', ruta, { descripcion });
    avisar(aviso);
    setDescripcion('');
    alEnviado();
    await refrescar();
  }
  return (
    <Formulario boton={boton} enviar={enviar}>
      <Parrafo campo="descripcion" etiqueta={etiqueta} ayuda={ayuda} valor={descripcion} cambiar={setDescripcion} />
    </Formulario>
  );
}

/** T6: abre WhatsApp con la otra persona y el mensaje ya escrito. La API solo entrega el teléfono con el servicio confirmado. */
export function BotonWhatsapp({ s, perro }: {
  s: { contactoWhatsapp: string | null; servicio: TipoServicio; inicio: string | null; creadaEn: string }; perro: string;
}) {
  const { usuario } = useApp();
  if (!s.contactoWhatsapp || !usuario) return null;
  // Un inmediato no tiene hora fijada: se usa la del pedido.
  const momento = s.inicio ?? s.creadaEn;
  const dia = new Date(momento).toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' });
  const mensaje = `Hola, soy ${usuario.nombre}, de Service2Pets. Te escribo por el servicio de ${SERVICIOS[s.servicio]} de ${perro} del ${dia} a las ${horaChile(momento)}.`;
  return (
    <a className="boton boton-claro" href={`https://wa.me/${s.contactoWhatsapp}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
      Escribir por WhatsApp<span className="solo-lector"> (se abre en otra pestaña)</span>
    </a>
  );
}
