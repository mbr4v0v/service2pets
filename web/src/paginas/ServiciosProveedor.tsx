import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { Datos, Segun } from '../componentes.tsx';
import { useCompartir } from '../compartir.tsx';
import { useApp } from '../contexto.tsx';
import { Formulario, Foto, Parrafo } from '../formulario.tsx';
import type { MarcadorSolicitud } from '../mapa/index.ts';
import { useDatosMapa, useMapa } from '../mapa/usar.ts';
import { esAbierta, esActiva, useSolicitudes } from '../solicitudes.tsx';
import { CONDUCTAS, SERVICIOS, TAMANOS, cuandoTexto, cuentaRegresiva, numero, pesos } from '../textos.ts';
import type { ConfigMapa, SolicitudProveedor, Zona } from '../tipos.ts';
import { enviarPosicionActual } from '../ubicacion.ts';
import {
  AvisoPrimerEncuentro, BotonWhatsapp, Confirmar, ConfirmarConMotivo, Cuando, Estadito, FormularioReporte, Historial, MotivoDe, Vencimiento, useAccion, useRestante,
} from './serviciosComunes.tsx';

const SIGUIENTE = {
  confirmada: { ruta: 'en-camino', boton: 'Voy en camino', aviso: 'Avisamos al dueño que vas en camino.' },
  en_camino: { ruta: 'llegar', boton: 'Llegué', aviso: 'Avisamos al dueño que estás en la puerta.' },
} as const;

const rutaGoogle = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

/** Lo primero que ve el proveedor con solicitudes: el mapa con cada una, y debajo sus tarjetas (M3). */
export function ServiciosProveedor() {
  const { proveedor, recibidoEn } = useSolicitudes();
  const abiertas = useMemo(() => proveedor?.filter((s) => esAbierta(s.estado)) ?? [], [proveedor]);
  const finales = useMemo(() => proveedor?.filter((s) => !esAbierta(s.estado)) ?? [], [proveedor]);
  const [elegida, setElegida] = useState<string | null>(null);
  if (!proveedor) return null;
  if (!abiertas.length && !finales.length) return null;
  return (
    <section aria-labelledby="titulo-solicitudes">
      <h2 id="titulo-solicitudes" className="titulo-compacto">{abiertas.some((s) => s.estado !== 'solicitada') ? 'Servicio y solicitudes' : 'Solicitudes'}</h2>
      {abiertas.length > 0 && <MapaProveedor solicitudes={abiertas} elegida={elegida} elegir={setElegida} />}
      <ul className="solicitudes">
        {abiertas.map((s, i) => <li key={s.id}><Tarjeta s={s} numero={i + 1} elegida={elegida === s.id} recibidoEn={recibidoEn} /></li>)}
      </ul>
      {finales.length > 0 && (
        <details className="plegable" open={abiertas.length === 0}>
          <summary>Servicios anteriores ({finales.length})</summary>
          <ul className="solicitudes">
            {finales.map((s) => <li key={s.id}><Tarjeta s={s} numero={0} elegida={false} recibidoEn={recibidoEn} /></li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

function MapaProveedor(props: { solicitudes: SolicitudProveedor[]; elegida: string | null; elegir: (id: string | null) => void }) {
  const carga = useDatosMapa();
  return <Segun carga={carga}>{([config, { zonas }]) => <MapaListo config={config} zonas={zonas} {...props} />}</Segun>;
}

function MapaListo({ config, zonas, solicitudes, elegida, elegir }: {
  config: ConfigMapa; zonas: Zona[]; solicitudes: SolicitudProveedor[]; elegida: string | null; elegir: (id: string | null) => void;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const { mapa, fallo } = useMapa(config, zonas, contenedor);
  const { posicion } = useCompartir();

  const marcadores = useMemo<MarcadorSolicitud[]>(() => solicitudes.flatMap((s, i) => (s.lugar ? [{
    id: s.id, lat: s.lugar.lat, lng: s.lugar.lng, texto: String(i + 1), exacto: !s.lugar.aproximado, elegido: s.id === elegida,
    etiqueta: `Solicitud ${i + 1}: ${SERVICIOS[s.servicio]}, ${s.lugar.aproximado ? 'zona aproximada' : 'dirección exacta'}${s.lugar.distanciaKm === null ? '' : `, a unos ${numero(s.lugar.distanciaKm)} km`}`,
  }] : [])), [solicitudes, elegida]);

  useEffect(() => {
    mapa?.fijarSolicitudes(marcadores, (id) => {
      elegir(id === elegida ? null : id);
      document.getElementById(`solicitud-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }, [mapa, marcadores, elegida, elegir]);
  useEffect(() => { mapa?.fijarPosicionPropia(posicion, 'Tu posición'); }, [mapa, posicion]);
  // Se acerca a su posición y a las solicitudes cuando cambia el conjunto, no en cada movimiento.
  const hayPropia = posicion !== null;
  const propiaRef = useRef(posicion);
  propiaRef.current = posicion;
  const firma = `${hayPropia ? 'p' : ''}|${marcadores.map((m) => m.id).sort().join(',')}`;
  useEffect(() => {
    if (!mapa) return;
    mapa.encuadrar([...(propiaRef.current ? [propiaRef.current] : []), ...marcadores], firma);
    // marcadores cambia con cada elección; la firma ya resume el conjunto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa, firma]);
  useEffect(() => { mapa?.mostrado(); }, [mapa]);

  return (
    <div className="seccion-mapa">
      {fallo && <p className="nota" role="status">{fallo}</p>}
      <div ref={contenedor} className="mapa" hidden={!mapa} />
      {mapa && (
        <p className="ayuda">
          Los cuadrados numerados son las solicitudes: la zona es <strong>aproximada</strong> hasta que aceptes. El círculo verde con anillo eres tú.
          {config.modo === 'simulado' && ' Mapa esquemático, sin conexión a Google.'}
        </p>
      )}
    </div>
  );
}

/** Lo que recibe el proveedor: en lo abierto y terminado, o en una cancelación con cobro. Nunca la nota del servicio. */
function Recibes({ s }: { s: SolicitudProveedor }) {
  const p = s.pago;
  if (p?.estado === 'cerrado' && s.estado === 'cancelada') {
    return (p.cobrado ?? 0) > 0
      ? <p className="recibes">Recibes <strong>{pesos(p.recibe ?? 0)}</strong> <span>(cancelación con cobro: cobrado {pesos(p.cobrado ?? 0)}, comisión {pesos(p.comision ?? 0)}; monto simulado)</span></p>
      : <p className="recibes"><span>Esta cancelación no genera cobro.</span></p>;
  }
  if (p?.estado === 'cerrado') {
    return <p className="recibes">Recibes <strong>{pesos(p.recibe ?? 0)}</strong> <span>(precio {pesos(s.precio)}, comisión {pesos(p.comision ?? 0)}; monto simulado)</span></p>;
  }
  if (s.estado === 'cancelada' || s.estado === 'rechazada' || s.estado === 'vencida') return null;
  return <p className="recibes">Recibes <strong>{pesos(s.pagoProveedor)}</strong> <span>(precio {pesos(s.precio)}, comisión {pesos(s.comision)}; monto simulado)</span></p>;
}

function Tarjeta({ s, numero: n, elegida, recibidoEn }: { s: SolicitudProveedor; numero: number; elegida: boolean; recibidoEn: number }) {
  const abierta = esAbierta(s.estado);
  const activa = esActiva(s.estado);
  return (
    <article id={`solicitud-${s.id}`} className={`solicitud${abierta ? ' solicitud-abierta' : ''}${elegida ? ' solicitud-elegida' : ''}`}
      aria-label={`${n ? `Solicitud ${n}: ` : ''}${SERVICIOS[s.servicio]}`}>
      <div className="solicitud-cabecera">
        <h3>{n > 0 && <span className="numero" aria-hidden="true">{n}</span>}{SERVICIOS[s.servicio]}</h3>
        <Estadito estado={s.estado} />
      </div>
      {abierta && <Cuando inicio={s.inicio} fin={s.fin} />}
      {s.estado === 'solicitada' && <Vencimiento s={s} recibidoEn={recibidoEn} />}
      <Recibes s={s} />
      {abierta && s.primerEncuentro && <AvisoPrimerEncuentro quien={s.dueno.nombre} />}
      {s.emergencia && <p className="nota nota-error" role="status">Informaste una emergencia. El administrador la verá al entrar a la app.{activa && ' Si es urgente, llama al dueño o al veterinario.'}</p>}
      <DatosSolicitud s={s} activa={activa} />
      {s.estado === 'solicitada' && <Respuesta s={s} />}
      {activa && <Servicio s={s} recibidoEn={recibidoEn} />}
      {!abierta && (
        <>
          {s.inicio && <p><strong>Día y hora:</strong> {cuandoTexto(s.inicio)}</p>}
          <MotivoDe motivo={s.motivo} canceladaPor={s.canceladaPor} />
          {s.estado === 'terminada' && s.notaFinal && <p><strong>Tu nota:</strong> <span className="multilinea">{s.notaFinal}</span></p>}
          {s.estado === 'terminada' && s.tieneFotoFinal && <img className="foto-final" src={`/api/solicitudes/${s.id}/foto-final`} alt="Foto que dejaste al terminar" loading="lazy" />}
        </>
      )}
      <Historial historial={s.historial} />
    </article>
  );
}

function DatosSolicitud({ s, activa }: { s: SolicitudProveedor; activa: boolean }) {
  const p = s.perro;
  const abierta = esAbierta(s.estado);
  const filas: [string, ReactNode][] = [];
  if (s.lugar) {
    if (s.lugar.aproximado) {
      filas.push(['Distancia', s.lugar.distanciaKm === null
        ? 'Activa "Disponible" para ver a qué distancia está.'
        : `A unos ${numero(s.lugar.distanciaKm)} km (aproximado)`]);
      filas.push(['Dónde', 'Zona aproximada, en el mapa. La dirección exacta aparece cuando aceptas.']);
    } else {
      filas.push(['Dirección', <span key="d" className="multilinea">{s.lugar.texto}{s.lugar.detalle ? `\n${s.lugar.detalle}` : ''}</span>]);
      if (s.lugar.distanciaKm !== null) filas.push(['Distancia', `${numero(s.lugar.distanciaKm)} km`]);
    }
  }
  filas.push(['Dueño', s.dueno.nombre]);
  if (s.dueno.telefono) filas.push(['Teléfono', <a key="t" href={`tel:${s.dueno.telefono}`}>{s.dueno.telefono}</a>]);
  filas.push(['Perro', `${p.nombre}, ${p.raza}, ${p.edadAnios === 1 ? '1 año' : `${p.edadAnios} años`}`]);
  filas.push(['Tamaño', TAMANOS[p.tamano]]);
  if (p.pesoKg !== undefined) filas.push(['Peso', `${numero(p.pesoKg)} kg`]);
  filas.push(['Con las personas', CONDUCTAS[p.conductaPersonas]]);
  filas.push(['Con otros perros', CONDUCTAS[p.conductaPerros]]);
  if (s.nota) filas.push(['Nota del dueño', <span key="n" className="multilinea">{s.nota}</span>]);
  if (activa) {
    filas.push(['Vacunas', p.vacunasAlDia ? 'Al día' : 'No están al día']);
    if (p.alergiasMedicamentos) filas.push(['Alergias o medicamentos', <span key="a" className="multilinea">{p.alergiasMedicamentos}</span>]);
  }
  return (
    <>
      {p.mordeduras && (
        <p className="alerta" role="note">
          <strong>Ha mordido antes.</strong> {p.mordedurasDetalle && <span className="multilinea">{p.mordedurasDetalle}</span>}
        </p>
      )}
      {activa && p.tieneFoto && <img className="foto foto-grande" src={`/api/solicitudes/${s.id}/foto-perro`} alt={`Foto de ${p.nombre}`} loading="lazy" />}
      <Datos filas={filas} />
      <BotonWhatsapp s={s} perro={p.nombre} />
      {abierta && !activa && <p className="ayuda">Tú recibes la solicitud sin dirección exacta ni teléfono: los verás al aceptar.</p>}
    </>
  );
}

function Respuesta({ s }: { s: SolicitudProveedor }) {
  const { enviando, error, ejecutar } = useAccion();
  const { actualizar } = useCompartir();
  return (
    <div className="acciones">
      <button type="button" className="boton" disabled={enviando}
        onClick={() => void ejecutar(`/solicitudes/${s.id}/aceptar`, undefined, 'Aceptaste la solicitud.').then(async (ok) => { if (ok) await actualizar(); })}>
        {enviando ? 'Enviando…' : 'Aceptar'}
      </button>
      <ConfirmarConMotivo etiqueta="Rechazar" confirmar="Sí, rechazar" enviando={enviando} pregunta="¿Rechazar esta solicitud? El dueño podrá buscar a otro proveedor."
        alConfirmar={(motivo) => void ejecutar(`/solicitudes/${s.id}/rechazar`, motivo ? { motivo } : {}, 'Rechazaste la solicitud.')} />
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Un agendado se puede iniciar desde 60 minutos antes de su hora. Se habilita solo cuando llega ese momento. */
const ANTES_DE_SALIR_MS = 60 * 60_000;
function useDesde(momento: number | null): boolean {
  const [ahora, setAhora] = useState(Date.now());
  const espera = momento !== null && ahora < momento;
  useEffect(() => {
    if (!espera) return;
    const reloj = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(reloj);
  }, [espera]);
  return momento === null || ahora >= momento;
}

function Servicio({ s, recibidoEn }: { s: SolicitudProveedor; recibidoEn: number }) {
  const espera = useRestante(s.esperaPuertaSeg, recibidoEn);
  const { enviando, error, ejecutar } = useAccion();
  // El paso siguiente tiene su propio error, para mostrarlo junto a su botón.
  const paso = useAccion();
  const { actualizar } = useCompartir();
  const [terminando, setTerminando] = useState(false);
  const siguiente = s.estado === 'confirmada' || s.estado === 'en_camino' ? SIGUIENTE[s.estado] : null;
  const lugar = s.lugar;
  // Solo el primer paso de un agendado ("Voy en camino") espera su hora.
  const salida = s.estado === 'confirmada' && s.inicio ? new Date(s.inicio).getTime() - ANTES_DE_SALIR_MS : null;
  const puedeSalir = useDesde(salida);
  return (
    <div className="servicio-activo">
      {lugar && !lugar.aproximado && (
        <a className="boton boton-claro" href={rutaGoogle(lugar.lat, lugar.lng)} target="_blank" rel="noopener noreferrer">
          Abrir ruta en Google Maps<span className="solo-lector"> (se abre en otra pestaña)</span>
        </a>
      )}
      {s.autorizacionVeterinaria && (
        <p className="ayuda">El dueño autorizó atención veterinaria urgente hasta {pesos(s.autorizacionVeterinaria.montoMaximo)}.</p>
      )}
      {siguiente && (
        <button type="button" className="boton boton-principal" disabled={enviando || paso.enviando || !puedeSalir}
          onClick={() => void paso.ejecutar(`/solicitudes/${s.id}/${siguiente.ruta}`, undefined, siguiente.aviso,
            siguiente.ruta === 'llegar' ? enviarPosicionActual : undefined).then(() => actualizar())}>
          {paso.enviando ? (siguiente.ruta === 'llegar' ? 'Comprobando ubicación...' : 'Enviando…') : siguiente.boton}
        </button>
      )}
      {siguiente && paso.error && <p className="error" role="alert">{paso.error}</p>}
      {salida !== null && !puedeSalir && (
        <p className="nota" role="status">
          Podrás tocar "Voy en camino" desde: <strong>{cuandoTexto(new Date(salida).toISOString())}</strong> (60 minutos antes de la hora del servicio). El botón se habilita solo.
        </p>
      )}
      {s.estado === 'en_curso' && (terminando
        ? <Terminar s={s} cerrar={() => setTerminando(false)} />
        : <button type="button" className="boton boton-principal" onClick={() => setTerminando(true)}>Terminar el servicio</button>)}
      {s.estado === 'en_puerta' && (
        <p className="nota" role="status">
          <strong>Esperando que {s.dueno.nombre} te reciba.</strong> El servicio comienza cuando lo acepte en su celular.{' '}
          {espera === 0 ? 'Ya pasaron 10 minutos: puedes cancelar sin perjuicio y recibir tu parte del 50 %.' : espera !== null && <>Si no responde en <strong>{cuentaRegresiva(espera)}</strong>, podrás cancelar sin perjuicio y recibir tu parte del 50 %.</>}
        </p>
      )}
      {s.estado === 'en_puerta' && espera === 0 && (
        <Confirmar etiqueta="El cliente no abre: cancelar" confirmar="Sí, nadie abrió" enviando={enviando}
          pregunta="¿Cancelar porque nadie abrió? No cuenta en tu contra. Al cliente se le cobra el 50 % y tú recibes tu parte (monto simulado)."
          alConfirmar={() => void ejecutar(`/solicitudes/${s.id}/cancelar`, {}, 'Cancelaste el servicio.').then(() => actualizar())} />
      )}
      {s.estado !== 'en_curso' && (
        <ConfirmarConMotivo etiqueta={espera === 0 ? 'Cancelar por otro motivo' : 'Cancelar el servicio'} confirmar="Sí, cancelar" enviando={enviando}
          pregunta={espera === 0 || (s.estado === 'en_puerta' && s.primerEncuentro) ? '¿Cancelar este servicio? No cuenta en tu contra. No se cobra nada: se le devuelve todo al cliente.' : '¿Cancelar este servicio? Le avisaremos al dueño y al administrador.'}
          alConfirmar={(motivo) => void ejecutar(`/solicitudes/${s.id}/cancelar`, motivo ? { motivo } : espera === 0 ? { motivo: 'Otro motivo' } : {}, 'Cancelaste el servicio.').then(() => actualizar())} />
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <Emergencia s={s} />
    </div>
  );
}

function Terminar({ s, cerrar }: { s: SolicitudProveedor; cerrar: () => void }) {
  const { avisar } = useApp();
  const { refrescar } = useSolicitudes();
  const { actualizar } = useCompartir();
  const [nota, setNota] = useState('');
  const [fotoId, setFotoId] = useState<string | null>(null);
  async function enviar() {
    await api('POST', `/solicitudes/${s.id}/terminar`, { nota, fotoId });
    avisar('Terminaste el servicio. Gracias.');
    await refrescar();
    await actualizar();
  }
  return (
    <div className="confirmar">
      <h4>Terminar el servicio</h4>
      <Formulario boton="Terminar el servicio" enviar={enviar}>
        <Parrafo campo="nota" etiqueta="Nota para el dueño" ayuda="Cómo estuvo el servicio, entre 5 y 500 caracteres." valor={nota} cambiar={setNota} />
        <Foto campo="fotoId" etiqueta="Foto del servicio" fotoId={fotoId} cambiar={setFotoId} descripcion="Foto que dejarás al terminar" />
      </Formulario>
      <button type="button" className="boton boton-texto" onClick={cerrar}>Volver</button>
    </div>
  );
}

/** Siempre a la vista durante el servicio: contactos con enlace `tel:` y el aviso de emergencia (C7). */
function Emergencia({ s }: { s: SolicitudProveedor }) {
  const [abierto, setAbierto] = useState(false);
  const p = s.perro;
  const contactos: [string, string, string][] = [];
  if (s.dueno.telefono) contactos.push(['Dueño', s.dueno.nombre, s.dueno.telefono]);
  if (p.emergencia) contactos.push(['Contacto de emergencia', p.emergencia.nombre, p.emergencia.telefono]);
  if (p.veterinario?.telefono) contactos.push(['Veterinario', p.veterinario.nombre ?? 'Veterinario', p.veterinario.telefono]);
  return (
    <section className="emergencia" aria-label="Emergencia">
      <h4>Emergencia</h4>
      <ul className="contactos">
        {contactos.map(([rol, nombre, telefono]) => (
          <li key={rol}><a className="boton boton-claro" href={`tel:${telefono}`}>Llamar: {rol}, {nombre}<span className="solo-lector"> {telefono}</span></a></li>
        ))}
      </ul>
      {abierto
        ? (
          <>
            <FormularioReporte ruta={`/solicitudes/${s.id}/emergencia`} etiqueta="¿Qué ocurrió?" ayuda="El administrador la verá al entrar a la app. Si es urgente, llama primero al dueño o al veterinario. Entre 5 y 1000 caracteres."
              boton="Informar la emergencia" aviso="Emergencia registrada. El administrador la verá al entrar a la app." alEnviado={() => setAbierto(false)} />
            <button type="button" className="boton boton-texto" onClick={() => setAbierto(false)}>Volver</button>
          </>
        )
        : <button type="button" className="boton boton-peligro" onClick={() => setAbierto(true)}>Informar una emergencia</button>}
    </section>
  );
}
