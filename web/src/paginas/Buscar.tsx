import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorApi, api, mensajeDe } from '../api.ts';
import { Link } from 'react-router';
import { Cargando, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { juntar, useDatos } from '../datos.ts';
import { Formulario, Texto } from '../formulario.tsx';
import type { MarcadorProveedor } from '../mapa/index.ts';
import { useMapa } from '../mapa/usar.ts';
import { useSolicitudes } from '../solicitudes.tsx';
import { SERVICIOS, TAMANOS, TIPOS_SERVICIO, ahoraChile, diaChile, horasCadaCuarto, notaTexto, numero, pesos, proximosDias } from '../textos.ts';
import type { ConfigMapa, Direccion, PerfilPublico, Punto, ProveedorAgendable, ProveedorCercano, ResultadoGeo, Tamano, TipoServicio, Zona } from '../tipos.ts';
import { ErrorUbicacion, obtenerPosicion } from '../ubicacion.ts';
import { AvisoHttps } from './Disponible.tsx';

const REFRESCAR_CADA_MS = 10_000;
// Para otro día no hay posiciones en vivo: basta mirar de vez en cuando.
const REFRESCAR_OTRO_DIA_MS = 30_000;
const HORAS = horasCadaCuarto();

interface Eleccion {
  punto: Punto;
  etiqueta: string;
  /** Texto para guardarla como dirección. */
  texto: string;
  origen: 'google' | 'gps' | 'mapa' | 'guardada';
  placeId?: string;
  direccionId?: string;
}

type Modo = 'ahora' | 'otro';
type ProveedorLista = ProveedorCercano | ProveedorAgendable;
interface Respuesta { dentroDeZona: boolean; proveedores: ProveedorLista[] }
const esBase = (p: ProveedorLista): p is ProveedorAgendable => 'zonaBase' in p;

export function Buscar() {
  const carga = juntar(
    useDatos<ConfigMapa>('/mapa/configuracion'),
    juntar(useDatos<{ zonas: Zona[] }>('/zonas'), useDatos<{ direcciones: Direccion[] }>('/direcciones')));
  return (
    <Pagina titulo="Buscar proveedores">
      <Segun carga={carga}>
        {([config, [{ zonas }, { direcciones }]]) => <Panel config={config} zonas={zonas} iniciales={direcciones} />}
      </Segun>
    </Pagina>
  );
}

/** Consulta la búsqueda al cambiar el cuerpo y luego cada 10 s, sin peticiones superpuestas y solo con la página visible. */
function useBusqueda(ruta: string, cadaMs: number, cuerpo: object | null) {
  const [estado, setEstado] = useState<{ ruta: string; datos: Respuesta | null; error: string | null }>({ ruta, datos: null, error: null });
  const clave = JSON.stringify([ruta, cuerpo]);
  useEffect(() => {
    if (!cuerpo) { setEstado({ ruta, datos: null, error: null }); return; }
    // Al cambiar de "Ahora" a "Otro día" no se muestran los resultados del otro modo.
    setEstado((previo) => (previo.ruta === ruta ? previo : { ruta, datos: null, error: null }));
    let vigente = true;
    let reloj = 0;
    let actual: AbortController | null = null;
    const pausar = () => { window.clearTimeout(reloj); actual?.abort(); };

    async function ciclo(): Promise<void> {
      pausar();
      if (!vigente || document.hidden) return;
      const control = new AbortController();
      actual = control;
      try {
        const datos = await api<Respuesta>('POST', ruta, cuerpo, control.signal);
        if (!control.signal.aborted) setEstado({ ruta, datos, error: null });
      } catch (e) {
        if (control.signal.aborted) return;
        // Una fecha rechazada no deja a la vista resultados de otra búsqueda.
        const sinResultados = e instanceof ErrorApi && e.estado === 409;
        setEstado((previo) => ({ ...(sinResultados ? { ruta, datos: null } : previo), error: mensajeDe(e) }));
      }
      if (vigente && !control.signal.aborted && !document.hidden) reloj = window.setTimeout(() => void ciclo(), cadaMs);
    }
    const alCambiarVisibilidad = () => { if (document.hidden) pausar(); else void ciclo(); };
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    window.addEventListener('pagehide', pausar);
    void ciclo();
    return () => {
      vigente = false;
      pausar();
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
      window.removeEventListener('pagehide', pausar);
    };
    // El cuerpo se compara por su contenido, no por su identidad.
  }, [clave]);
  return estado.ruta === ruta ? estado : { ruta, datos: null, error: null };
}

/** El día de hoy en Chile: se revisa cada minuto y al volver a ver la página, para que "Hoy" y "Mañana" no queden corridos. */
function useDiaChile(): string {
  const [dia, setDia] = useState(() => diaChile(Date.now()));
  useEffect(() => {
    const revisar = () => setDia(diaChile(Date.now()));
    const reloj = window.setInterval(revisar, 60_000);
    document.addEventListener('visibilitychange', revisar);
    return () => { window.clearInterval(reloj); document.removeEventListener('visibilitychange', revisar); };
  }, []);
  return dia;
}

function Panel({ config, zonas, iniciales }: { config: ConfigMapa; zonas: Zona[]; iniciales: Direccion[] }) {
  const { avisar } = useApp();
  const contenedor = useRef<HTMLDivElement>(null);
  const { mapa, fallo } = useMapa(config, zonas, contenedor);
  const [direcciones, setDirecciones] = useState(iniciales);
  const [eleccion, setEleccion] = useState<Eleccion | null>(null);
  const [vista, setVista] = useState<'mapa' | 'lista'>('mapa');
  const [modo, setModo] = useState<Modo>('ahora');
  const hoy = useDiaChile();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const DIAS = useMemo(() => proximosDias(), [hoy]);
  const [diaElegido, setDia] = useState(() => ahoraChile(12 * 60 + 15).fecha);
  // Si el día elegido ya no está en la lista (pasó la medianoche), se usa el primero válido.
  const dia = DIAS.some((d) => d.id === diaElegido) ? diaElegido : DIAS[0]!.id;
  const [hora, setHora] = useState(() => ahoraChile(12 * 60 + 15).hora);
  const [servicio, setServicio] = useState<'' | TipoServicio>('');
  const [tamano, setTamano] = useState<'' | Tamano>('');
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [tocando, setTocando] = useState(false);
  const [escribiendo, setEscribiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [ubicando, setUbicando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  const otro = modo === 'otro';
  // Para otro día el servicio es obligatorio; si no se había elegido ninguno, se parte con el paseo corto.
  const servicioOtro: TipoServicio = servicio || 'paseo30';
  const cuerpo = useMemo(() => (eleccion ? {
    ...(eleccion.direccionId ? { direccionId: eleccion.direccionId } : eleccion.punto),
    ...(otro ? { servicio: servicioOtro, fecha: dia, hora } : servicio && { servicio }),
    ...(tamano && { tamano }),
  } : null), [eleccion, servicio, servicioOtro, tamano, otro, dia, hora]);
  const { datos, error } = useBusqueda(otro ? '/agendables/buscar' : '/disponibles/buscar', otro ? REFRESCAR_OTRO_DIA_MS : REFRESCAR_CADA_MS, cuerpo);

  const marcadores = useMemo<MarcadorProveedor[]>(() => (datos?.dentroDeZona ? datos.proveedores : []).map((p) => (esBase(p) ? {
    id: p.id, lat: p.lat, lng: p.lng, nombre: p.nombre, antigua: false, base: true, elegido: p.id === seleccion,
    etiqueta: `${p.nombre}, zona base ${p.zonaBase}, a unos ${numero(p.distanciaKm)} km`,
  } : {
    id: p.id, lat: p.lat, lng: p.lng, nombre: p.nombre, antigua: p.antigua, elegido: p.id === seleccion,
    etiqueta: `${p.nombre}, a unos ${numero(p.distanciaKm)} km${p.antigua ? ', posición antigua' : ''}`,
  })), [datos, seleccion]);

  const elegirProveedor = useCallback((id: string) => setSeleccion((actual) => (actual === id ? null : id)), []);
  // R13: el proveedor que viene en camino o está en la puerta también se ve aquí.
  const { dueno } = useSolicitudes();
  const viene = dueno?.find((s) => (s.estado === 'en_camino' || s.estado === 'en_puerta') && s.posicionProveedor) ?? null;
  useEffect(() => {
    const pos = viene?.posicionProveedor;
    mapa?.fijarProveedorServicio(pos ? { lat: pos.lat, lng: pos.lng, nombre: viene.proveedor.nombre, antigua: pos.antigua, etiqueta: `${viene.proveedor.nombre}, viene a tu casa` } : null);
  }, [mapa, viene]);
  useEffect(() => { mapa?.fijarProveedores(marcadores, elegirProveedor); }, [mapa, marcadores, elegirProveedor]);
  // Se acerca a la ubicación elegida y a los proveedores encontrados; al elegir otra ubicación se vuelve a encuadrar siempre.
  const eleccionEncuadrada = useRef<Eleccion | null>(null);
  useEffect(() => {
    if (!mapa) return;
    const reiniciar = eleccionEncuadrada.current !== eleccion;
    eleccionEncuadrada.current = eleccion;
    const puntos = eleccion ? [eleccion.punto, ...marcadores] : [];
    mapa.encuadrar(puntos, eleccion ? `${eleccion.punto.lat},${eleccion.punto.lng}|${marcadores.map((m) => m.id).sort().join(',')}` : '', reiniciar);
  }, [mapa, eleccion, marcadores]);
  useEffect(() => { mapa?.fijarPunto(eleccion?.punto ?? null, eleccion ? `Punto del servicio: ${eleccion.etiqueta}` : ''); }, [mapa, eleccion]);
  useEffect(() => { if (vista === 'mapa') mapa?.mostrado(); }, [mapa, vista]);
  useEffect(() => {
    if (!mapa || !tocando) return;
    mapa.alTocar((punto) => {
      setEleccion({ punto, etiqueta: 'Punto elegido en el mapa', texto: 'Punto elegido en el mapa', origen: 'mapa' });
      setTocando(false);
    });
    return () => mapa.alTocar(null);
  }, [mapa, tocando]);
  // Si el proveedor elegido deja de aparecer, se cierra su ficha.
  useEffect(() => {
    if (seleccion && datos && !datos.proveedores.some((p) => p.id === seleccion)) setSeleccion(null);
  }, [datos, seleccion]);

  const elegir = (nueva: Eleccion) => { setEleccion(nueva); setSeleccion(null); setTocando(false); setEscribiendo(false); setProblema(null); };

  async function usarMiUbicacion() {
    setUbicando(true);
    setProblema(null);
    try {
      const { lat, lng } = await obtenerPosicion();
      elegir({ punto: { lat, lng }, etiqueta: 'Tu ubicación actual', texto: 'Mi ubicación actual', origen: 'gps' });
    } catch (e) {
      setProblema(e instanceof ErrorUbicacion ? e.message : 'No pudimos obtener tu ubicación.');
    } finally {
      setUbicando(false);
    }
  }

  const proveedores = datos?.dentroDeZona ? datos.proveedores : [];
  const elegido = proveedores.find((p) => p.id === seleccion);
  const hayFiltros = otro ? tamano !== '' : servicio !== '' || tamano !== '';
  const cambiarModo = (nuevo: Modo) => { setModo(nuevo); setSeleccion(null); };
  useEffect(() => { if (fallo) { setVista('lista'); setTocando(false); } }, [fallo]);
  const mapaVisible = vista === 'mapa' && mapa !== null;

  return (
    <>
      <div className="conmutador" role="group" aria-label="¿Cuándo necesitas el servicio?">
        <button type="button" aria-pressed={!otro} onClick={() => cambiarModo('ahora')}>Ahora</button>
        <button type="button" aria-pressed={otro} onClick={() => cambiarModo('otro')}>Otro día</button>
      </div>

      <section aria-labelledby="titulo-mapa" className="seccion-mapa">
        <h2 id="titulo-mapa" className="solo-lector">Mapa de proveedores</h2>
        <div className="conmutador" role="group" aria-label="Ver los resultados como">
          <button type="button" aria-pressed={vista === 'mapa'} onClick={() => setVista('mapa')} disabled={!!fallo}>Mapa</button>
          <button type="button" aria-pressed={vista === 'lista'} onClick={() => { setVista('lista'); setTocando(false); }}>Lista</button>
        </div>
        {fallo && <p className="nota" role="status">{fallo}</p>}
        {vista === 'mapa' && !mapa && !fallo && <Cargando />}
        <div ref={contenedor} className="mapa" hidden={!mapaVisible} />
        {mapaVisible && config.modo === 'simulado' && <p className="ayuda">Mapa esquemático de la zona de cobertura, sin conexión a Google.</p>}
        {vista === 'mapa' && elegido && <Tarjeta p={elegido} abierta alternar={() => setSeleccion(null)} eleccion={eleccion} servicio={servicio} otro={otro ? { servicio: servicioOtro, fecha: dia, hora } : null} />}
      </section>

      <section aria-labelledby="titulo-donde">
        <h2 id="titulo-donde" className="titulo-compacto">¿Dónde necesitas el servicio?</h2>
        <div className="acciones acciones-compactas">
          <button type="button" className="boton" onClick={() => void usarMiUbicacion()} disabled={ubicando}>
            {ubicando ? 'Buscando tu ubicación…' : 'Usar mi ubicación'}
          </button>
          {config.buscaDirecciones && (
            <button type="button" className="boton boton-claro" aria-expanded={escribiendo} onClick={() => setEscribiendo((v) => !v)}>Buscar una dirección</button>
          )}
          <button type="button" className="boton boton-claro" aria-pressed={tocando} disabled={!mapa}
            onClick={() => { setVista('mapa'); setTocando((v) => !v); }}>
            {tocando ? 'Cancelar' : 'Tocar el mapa'}
          </button>
        </div>
        {problema && <p className="nota nota-error" role="alert">{problema} {config.buscaDirecciones ? 'Puedes buscar una dirección o tocar el mapa.' : 'Puedes tocar el mapa.'}</p>}
        {!config.buscaDirecciones && <p className="ayuda">La búsqueda por dirección no está disponible por ahora: usa tu ubicación o toca el mapa.</p>}
        {tocando && <p className="nota" role="status">Toca el mapa en el punto donde necesitas el servicio.</p>}
        {config.buscaDirecciones && escribiendo && <BuscarDireccion alElegir={(r) => elegir({ punto: r, etiqueta: r.texto, texto: r.texto, origen: 'google', placeId: r.placeId })} />}
        <p className="elegida" role="status">
          {eleccion ? <>Ubicación elegida: <strong>{eleccion.etiqueta}</strong></> : 'Aún no eliges una ubicación.'}
        </p>
        {eleccion && !eleccion.direccionId && (
          guardando
            ? <GuardarDireccion eleccion={eleccion} cancelar={() => setGuardando(false)} lleno={direcciones.length >= 5}
              guardada={(d) => {
                setDirecciones((l) => [...l, d]);
                setEleccion({ punto: { lat: d.lat!, lng: d.lng! }, etiqueta: d.nombre, texto: d.texto, origen: 'guardada', direccionId: d.id });
                setGuardando(false);
                avisar(d.dentroDeZona ? 'Guardamos tu dirección.' : 'Guardamos tu dirección, pero está fuera de la zona de cobertura.');
              }} />
            : <button type="button" className="boton boton-texto" onClick={() => setGuardando(true)}>Guardar esta dirección</button>
        )}
      </section>

      <Guardadas direcciones={direcciones} actual={eleccion?.direccionId}
        usar={(d) => elegir({ punto: { lat: d.lat!, lng: d.lng! }, etiqueta: d.nombre, texto: d.texto, origen: 'guardada', direccionId: d.id })}
        eliminada={(id) => {
          setDirecciones((l) => l.filter((d) => d.id !== id));
          if (eleccion?.direccionId === id) setEleccion(null);
          avisar('Eliminamos la dirección.');
        }} />

      <section aria-labelledby="titulo-filtros">
        <h2 id="titulo-filtros" className="titulo-compacto">Filtros</h2>
        <div className="par par-filtros">
          <Filtro etiqueta="Servicio" valor={otro ? servicioOtro : servicio} cambiar={(v) => setServicio(v as '' | TipoServicio)} sinTodos={otro}
            opciones={TIPOS_SERVICIO.map((t) => [t, SERVICIOS[t]])} />
          <Filtro etiqueta="Tamaño del perro" valor={tamano} cambiar={(v) => setTamano(v as '' | Tamano)}
            opciones={(Object.keys(TAMANOS) as Tamano[]).map((t) => [t, TAMANOS[t]])} />
        </div>
        {otro && (
          <>
            <div className="par">
              <Filtro etiqueta="Día" valor={dia} cambiar={setDia} sinTodos opciones={DIAS.map((d) => [d.id, d.nombre])} />
              <Filtro etiqueta="Hora" valor={hora} cambiar={setHora} sinTodos opciones={HORAS.map((h) => [h.id, h.nombre])} />
            </div>
            <p className="ayuda">Hora de Chile. Puedes pedir con al menos 12 horas de anticipación y hasta 14 días.</p>
          </>
        )}
      </section>

      <section aria-labelledby="titulo-resultados">
        <h2 id="titulo-resultados" className="titulo-compacto">Proveedores cerca</h2>
        <Estado eleccion={eleccion} datos={datos} error={error} hayFiltros={hayFiltros} radioKm={config.radioKm} otro={otro} />

        {vista === 'lista' && proveedores.length > 0 && (
          <ul className="proveedores" aria-label="Proveedores disponibles">
            {proveedores.map((p) => (
              <li key={p.id}><Tarjeta p={p} abierta={p.id === seleccion} alternar={() => elegirProveedor(p.id)} eleccion={eleccion} servicio={servicio} otro={otro ? { servicio: servicioOtro, fecha: dia, hora } : null} /></li>
            ))}
          </ul>
        )}
        {vista === 'mapa' && proveedores.length > 0 && !elegido && <p className="ayuda">Toca un proveedor del mapa para ver sus datos, o cambia a la lista.</p>}
        {datos?.dentroDeZona && !otro && <p className="ayuda">Se actualiza sola cada 10 segundos mientras esta pantalla esté visible.</p>}
        {otro
          ? (
            <>
              <p className="ayuda leyenda"><span className="leyenda-base" aria-hidden="true" /> <span>Cada proveedor aparece en su <strong>zona base</strong>, no donde está ahora.</span></p>
              <p className="bajada bajada-pie">Mira quién puede atenderte ese día y a esa hora.</p>
            </>
          )
          : <p className="bajada bajada-pie">Mira quién está disponible cerca de ti. Las posiciones son <strong>aproximadas</strong> (unos 150 m) y cambian cada 2 minutos.</p>}
        <AvisoHttps />
      </section>
    </>
  );
}

function Filtro({ etiqueta, valor, cambiar, opciones, sinTodos = false }: {
  etiqueta: string; valor: string; cambiar: (v: string) => void; opciones: [string, string][]; sinTodos?: boolean;
}) {
  return (
    <div className="campo">
      <label>
        {etiqueta}
        <select value={valor} onChange={(e) => cambiar(e.target.value)}>
          {!sinTodos && <option value="">Todos</option>}
          {opciones.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </label>
    </div>
  );
}

function Estado({ eleccion, datos, error, hayFiltros, radioKm, otro }: {
  eleccion: Eleccion | null; datos: Respuesta | null; error: string | null; hayFiltros: boolean; radioKm: number; otro: boolean;
}) {
  if (!eleccion) return <p className="vacio">Elige dónde necesitas el servicio para ver quién está disponible.</p>;
  if (error && !datos) return <p className="nota nota-error" role="alert">{error}</p>;
  if (!datos) return <Cargando />;
  const aviso = error && <p className="nota nota-error" role="alert">{error}</p>;
  if (!datos.dentroDeZona) {
    return (
      <>
        {aviso}
        <p className="vacio" role="status">Este punto está fuera de la zona de cobertura ({numero(radioKm)} km desde el punto central). Elige otra ubicación.</p>
      </>
    );
  }
  if (!datos.proveedores.length) {
    return (
      <>
        {aviso}
        <p className="vacio" role="status">
          {otro
            ? 'Ningún proveedor puede atenderte en ese día y hora. Prueba con otra hora u otro día.'
            : hayFiltros
              ? 'Ningún proveedor disponible cumple tus filtros. Prueba quitando alguno.'
              : 'Por ahora no hay proveedores disponibles cerca de este punto. Volveremos a mirar en unos segundos.'}
        </p>
      </>
    );
  }
  return (
    <>
      {aviso}
      <p role="status" className="resumen">{datos.proveedores.length === 1 ? '1 proveedor disponible' : `${datos.proveedores.length} proveedores disponibles`}{otro ? ' ese día' : ''}</p>
    </>
  );
}

interface OtroDia { servicio: TipoServicio; fecha: string; hora: string }

function Tarjeta({ p, abierta, alternar, eleccion, servicio, otro }: {
  p: ProveedorLista; abierta: boolean; alternar: () => void; eleccion: Eleccion | null; servicio: '' | TipoServicio; otro: OtroDia | null;
}) {
  const base = esBase(p);
  const antigua = !base && p.antigua;
  return (
    <article className={`proveedor${antigua ? ' proveedor-antiguo' : ''}${abierta ? ' proveedor-abierto' : ''}`}>
      <button type="button" className="proveedor-cabecera" aria-expanded={abierta} onClick={alternar}>
        <img className="foto" src={`/api/${base ? 'agendables' : 'disponibles'}/${p.id}/foto`} alt="" />
        <span className="proveedor-datos">
          <strong>{p.nombre}</strong>
          <span>{notaTexto(p.calificacion, p.cantidadCalificaciones)}</span>
          {p.servicios.map((s) => <span key={s.tipo}>{SERVICIOS[s.tipo]}: {pesos(s.precio)}</span>)}
          {base
            ? (
              <>
                <span>Zona base: {p.zonaBase}</span>
                <span>A unos {numero(p.distanciaKm)} km de tu punto</span>
              </>
            )
            : (
              <>
                <span>A unos {numero(p.distanciaKm)} km (aproximado)</span>
                {!antigua && <span>Se actualiza cada 2 minutos</span>}
              </>
            )}
          {antigua && <span className="etiqueta-antigua">Posición antigua: puede que ya no esté ahí</span>}
        </span>
      </button>
      {abierta && <Perfil id={p.id} eleccion={eleccion} servicio={servicio} otro={otro} />}
    </article>
  );
}

function Perfil({ id, eleccion, servicio, otro }: { id: string; eleccion: Eleccion | null; servicio: '' | TipoServicio; otro: OtroDia | null }) {
  const carga = useDatos<{ proveedor: PerfilPublico }>(`/${otro ? 'agendables' : 'disponibles'}/${encodeURIComponent(id)}`);
  return (
    <div className="proveedor-perfil">
      <Segun carga={carga}>
        {({ proveedor: p }) => (
          <>
            <h3>Sobre {p.nombre}</h3>
            <p className="multilinea">{p.presentacion}</p>
            <h3>Experiencia</h3>
            <p className="multilinea">{p.experiencia}</p>
            <h3>Perros que recibe</h3>
            <ul className="lista-simple">{p.tamanos.map((t) => <li key={t}>{TAMANOS[t]}</li>)}</ul>
            <Link className="boton" state={{ eleccion, ...((otro?.servicio ?? servicio) && { servicio: otro?.servicio ?? servicio }) }}
              to={otro ? `/solicitar/${p.id}?${new URLSearchParams({ fecha: otro.fecha, hora: otro.hora })}` : `/solicitar/${p.id}`}>Solicitar</Link>
            <p className="ayuda">Verás el precio total antes de confirmar.</p>
          </>
        )}
      </Segun>
    </div>
  );
}

function BuscarDireccion({ alElegir }: { alElegir: (r: ResultadoGeo) => void }) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<ResultadoGeo[] | null>(null);
  async function enviar() {
    setResultados(null);
    setResultados((await api<{ resultados: ResultadoGeo[] }>('POST', '/direcciones/geocodificar', { texto })).resultados);
  }
  return (
    <div className="bloque">
      <Formulario boton="Buscar" enviar={enviar}>
        <Texto campo="texto" etiqueta="Dirección" ayuda="Calle, número y comuna. Por ejemplo: Alameda 1234, Santiago." valor={texto} cambiar={setTexto} autoComplete="street-address" />
      </Formulario>
      {resultados && (resultados.length === 0
        ? <p className="vacio" role="status">No encontramos esa dirección. Revisa cómo está escrita, usa tu ubicación o toca el mapa.</p>
        : (
          <ul className="resultados" aria-label="Direcciones encontradas">
            {resultados.map((r) => (
              <li key={r.placeId}><button type="button" className="boton boton-claro" onClick={() => alElegir(r)}>{r.texto}</button></li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function GuardarDireccion({ eleccion, cancelar, guardada, lleno }: {
  eleccion: Eleccion; cancelar: () => void; guardada: (d: Direccion) => void; lleno: boolean;
}) {
  const [nombre, setNombre] = useState('');
  const [detalle, setDetalle] = useState('');
  if (lleno) {
    return <p className="nota">Ya guardaste 5 direcciones. Elimina una para guardar esta.</p>;
  }
  async function enviar() {
    const origen = eleccion.origen === 'guardada' ? 'mapa' : eleccion.origen;
    const { direccion } = await api<{ direccion: Direccion }>('POST', '/direcciones', {
      nombre, texto: eleccion.texto, ...(detalle.trim() && { detalle }), lat: eleccion.punto.lat, lng: eleccion.punto.lng, origen,
      ...(origen === 'google' && { placeId: eleccion.placeId }),
    });
    guardada(direccion);
  }
  return (
    <div className="bloque">
      <Formulario boton="Guardar dirección" enviar={enviar} campoPorCodigo={{ limite_direcciones: 'nombre' }}>
        <Texto campo="nombre" etiqueta="Nombre" ayuda="Por ejemplo: Casa." valor={nombre} cambiar={setNombre} />
        <Texto campo="detalle" etiqueta="Departamento o referencia" opcional valor={detalle} cambiar={setDetalle} />
      </Formulario>
      <button type="button" className="boton boton-texto" onClick={cancelar}>Cancelar</button>
    </div>
  );
}

function Guardadas({ direcciones, actual, usar, eliminada }: {
  direcciones: Direccion[]; actual: string | undefined; usar: (d: Direccion) => void; eliminada: (id: string) => void;
}) {
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function eliminar(id: string) {
    setError(null);
    try {
      await api('DELETE', `/direcciones/${id}`);
      setConfirmando(null);
      eliminada(id);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }
  return (
    <details className="plegable">
      <summary>Mis direcciones guardadas ({direcciones.length})</summary>
      {direcciones.length === 0 && <p className="vacio">Aún no guardas direcciones. Elige una ubicación y guárdala para usarla otra vez.</p>}
      <ul className="direcciones">
        {direcciones.map((d) => (
          <li key={d.id} className={d.id === actual ? 'direccion-actual' : undefined}>
            <p><strong>{d.nombre}</strong><br />{d.texto}{d.detalle && <><br />{d.detalle}</>}</p>
            {d.lat === null && <p className="nota">Las coordenadas de esta dirección caducaron. Búscala de nuevo y guárdala otra vez.</p>}
            {d.lat !== null && !d.dentroDeZona && <p className="nota">Está fuera de la zona de cobertura.</p>}
            <div className="acciones">
              <button type="button" className="boton boton-claro" onClick={() => usar(d)} disabled={d.lat === null}>Usar</button>
              {confirmando === d.id
                ? (
                  <>
                    <button type="button" className="boton boton-peligro" onClick={() => void eliminar(d.id)}>Sí, eliminar</button>
                    <button type="button" className="boton boton-claro" onClick={() => setConfirmando(null)} autoFocus>Cancelar</button>
                  </>
                )
                : <button type="button" className="boton boton-texto-peligro" onClick={() => setConfirmando(d.id)}>Eliminar</button>}
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </details>
  );
}
