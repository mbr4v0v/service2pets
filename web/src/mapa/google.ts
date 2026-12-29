import type { ConfigMapa, Punto } from '../tipos.ts';
import type { Mapa, MarcadorProveedor, MarcadorSolicitud } from './tipos.ts';
import { aMundo, separar, vistaPara, vistaZona } from './vista.ts';

// Lo mínimo que se usa de Maps JavaScript API, sin sumar @types/google.maps.
interface EventoClic { latLng?: { lat(): number; lng(): number } | null }
interface GMapa {
  setCenter(p: Punto): void;
  setZoom(z: number): void;
  getZoom(): number | undefined;
  addListener(evento: string, llamar: (e: EventoClic) => void): { remove(): void };
}
interface GCirculo { setCenter(p: Punto): void; setRadius(metros: number): void }
interface GMarcador { zIndex: number | null; position: Punto | null; map: GMapa | null; content: HTMLElement; title: string; addListener(evento: string, llamar: () => void): unknown }
interface BibliotecaMapas { Map: new (el: HTMLElement, opciones: Record<string, unknown>) => GMapa; Circle: new (opciones: Record<string, unknown>) => GCirculo }
interface BibliotecaMarcadores { AdvancedMarkerElement: new (opciones: Record<string, unknown>) => GMarcador }
interface GoogleMaps {
  importLibrary?: (nombre: string) => Promise<unknown>;
  __ib__?: () => void;
}
declare global {
  interface Window { google?: { maps?: GoogleMaps }; gm_authFailure?: () => void }
}

const ESPERA_MS = 20_000;

/**
 * Cargador oficial de Maps JavaScript API (dynamic library import): el script se pide una sola vez, al primer
 * `importLibrary`, con el nonce de la página para la política de seguridad estricta.
 */
function instalarCargador(clave: string): void {
  const google = (window.google ??= {});
  const maps = (google.maps ??= {});
  if (maps.importLibrary) return;
  const bibliotecas = new Set<string>();
  let carga: Promise<void> | undefined;
  const cargar = () => (carga ??= new Promise<void>((listo, falla) => {
    const script = document.createElement('script');
    const parametros = new URLSearchParams({ key: clave, v: 'weekly', libraries: [...bibliotecas].join(','), callback: 'google.maps.__ib__' });
    maps.__ib__ = listo;
    script.src = `https://maps.googleapis.com/maps/api/js?${parametros}`;
    script.onerror = () => falla(new Error('Google Maps no cargó.'));
    script.nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? '';
    document.head.append(script);
  }));
  maps.importLibrary = (nombre) => {
    bibliotecas.add(nombre);
    // Al terminar de cargar, Google reemplaza importLibrary por la versión definitiva.
    return cargar().then(() => maps.importLibrary!(nombre));
  };
}

function conLimite<T>(promesa: Promise<T>, motivo: string): Promise<T> {
  return new Promise((listo, falla) => {
    const reloj = window.setTimeout(() => falla(new Error(motivo)), ESPERA_MS);
    promesa.then((v) => { window.clearTimeout(reloj); listo(v); }, (e: unknown) => { window.clearTimeout(reloj); falla(e instanceof Error ? e : new Error(motivo)); });
  });
}

/** Crea el mapa de Google. Falla si el script no carga o no llega a tiempo, si importLibrary falla o si la clave se rechaza. No exige que el mapa esté a la vista. */
export async function crearMapaGoogle(config: ConfigMapa): Promise<Mapa> {
  const fallos: ((motivo: string) => void)[] = [];
  let fallo: string | null = null;
  const fallar = (motivo: string) => {
    if (fallo) return;
    fallo = motivo;
    for (const f of fallos) f(motivo);
  };

  let rechazoClave: (e: Error) => void = () => {};
  const clave = new Promise<never>((_, rechazar) => { rechazoClave = rechazar; });
  clave.catch(() => {});
  window.gm_authFailure = () => {
    rechazoClave(new Error('Google rechazó la clave del mapa.'));
    fallar('Google rechazó la clave del mapa.');
  };

  instalarCargador(config.clave!);
  const importar = window.google!.maps!.importLibrary!;
  const [bMapas, bMarcadores] = await conLimite(
    Promise.race([Promise.all([importar('maps'), importar('marker')]), clave]), 'Google Maps no cargó a tiempo.') as [BibliotecaMapas, BibliotecaMarcadores];

  const raiz = document.createElement('div');
  raiz.className = 'mapa-google';
  const mapa = new bMapas.Map(raiz, {
    center: config.centro, zoom: 13, mapId: config.mapId, gestureHandling: 'greedy',
    mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
  });
  const circulo = new bMapas.Circle({
    map: mapa, center: config.centro, radius: config.radioKm * 1000,
    strokeColor: '#0B4FD9', strokeWeight: 2, fillColor: '#0B4FD9', fillOpacity: 0.05, clickable: false,
  });
  let radio = config.radioKm;
  let centro = config.centro;

  let montado = false;
  let alTocarFn: ((p: Punto) => void) | null = null;
  let alElegir: (id: string) => void = () => {};
  let punto: GMarcador | null = null;
  const marcadores = new Map<string, { m: GMarcador; datos: MarcadorProveedor }>();
  const solicitudes = new Map<string, { m: GMarcador; datos: MarcadorSolicitud }>();
  let alElegirSolicitud: (id: string) => void = () => {};
  let propia: GMarcador | null = null;
  let servicio: GMarcador | null = null;

  mapa.addListener('click', (e) => {
    if (alTocarFn && e.latLng) alTocarFn({ lat: e.latLng.lat(), lng: e.latLng.lng() });
  });

  // Cada marcador es una zona táctil de 44 px como mínimo, con el dibujo visible dentro (clase `pin-cuerpo`).
  const pin = (clase: string, texto = ''): HTMLElement => {
    const el = document.createElement('div');
    el.className = clase;
    const cuerpo = document.createElement('span');
    cuerpo.className = 'pin-cuerpo';
    cuerpo.textContent = texto;
    el.append(cuerpo);
    return el;
  };
  const estilo = (m: GMarcador, datos: MarcadorProveedor) => {
    m.content.className = `pin pin-proveedor${datos.base ? ' pin-base' : ''}${datos.antigua ? ' pin-antiguo' : ''}${datos.elegido ? ' pin-elegido' : ''}`;
    m.title = datos.etiqueta;
  };
  const estiloSolicitud = (m: GMarcador, datos: MarcadorSolicitud) => {
    m.content.className = `pin pin-solicitud${datos.exacto ? ' pin-exacto' : ''}${datos.elegido ? ' pin-elegido' : ''}`;
    m.title = datos.etiqueta;
  };

  // Google no mide un contenedor sin tamaño: se encuadra cuando ya lo tiene (al montar, al volver a verse o al cambiar de tamaño).
  // `objetivo` son los puntos a acercar (null: la zona completa). Si la persona movió o acercó el mapa, no se vuelve a encuadrar.
  let objetivo: Punto[] | null = null;
  let firmaActual: string | null = null;
  let movido = false;
  let pendiente = false;
  const encuadrar = () => {
    if (!montado) return;
    if (!(raiz.clientWidth > 0 && raiz.clientHeight > 0)) { pendiente = true; return; }
    pendiente = false;
    if (objetivo?.length) {
      const v = vistaPara(objetivo, raiz.clientWidth, raiz.clientHeight);
      mapa.setCenter(v.centro);
      mapa.setZoom(v.zoom);
    } else {
      const v = vistaZona(centro, radio, raiz.clientWidth, raiz.clientHeight);
      mapa.setCenter(v.centro);
      mapa.setZoom(v.zoom);
    }
    separarMarcadores();
  };
  // Solo cuentan los gestos reales de la persona sobre el mapa; zoom_changed también llega tras encuadrar por código.
  const mover = () => { movido = true; };
  mapa.addListener('dragstart', mover);
  mapa.addListener('zoom_changed', () => separarMarcadores());
  raiz.addEventListener('wheel', mover, { passive: true });
  raiz.addEventListener('dblclick', mover);
  raiz.addEventListener('touchstart', (e) => { if (e.touches.length > 1) mover(); }, { passive: true });
  raiz.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', '_', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) mover();
  });
  // Controles de zoom y de cámara de Google: botones que no son marcadores.
  raiz.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('.pin')) mover();
  });
  new ResizeObserver(() => { if (pendiente) encuadrar(); }).observe(raiz);

  // Marcadores que se tapan se reparten en círculo para poder tocarlos todos (el del punto del servicio no recibe toques).
  function separarMarcadores(): void {
    const zoom = mapa.getZoom() ?? 13;
    const escala = 2 ** zoom;
    const aplicar = (lista: { id: string; m: GMarcador }[]) => {
      const desp = separar(lista.map(({ id, m }) => { const w = aMundo(m.position!); return { id, x: w.x * escala, y: w.y * escala }; }));
      for (const { id, m } of lista) {
        const d = desp.get(id);
        m.content.style.translate = d ? `${d.dx.toFixed(0)}px ${d.dy.toFixed(0)}px` : '';
        m.zIndex = d ? 2 : 1;
      }
    };
    aplicar([...marcadores].map(([id, { m }]) => ({ id, m })));
    // Las solicitudes y la posición propia también se separan entre sí para que ambas se vean.
    aplicar([...solicitudes].map(([id, { m }]) => ({ id, m })).concat(propia ? [{ id: '~propia', m: propia }] : []));
  }

  const resultado: Mapa = {
    montar(contenedor) {
      contenedor.append(raiz);
      montado = true;
      movido = false;
      firmaActual = null;
      objetivo = null;
      encuadrar();
    },
    desmontar() { raiz.remove(); montado = false; },
    mostrado() { if (!movido) encuadrar(); },
    encuadrar(puntos, firma, reiniciar = false) {
      if (reiniciar) movido = false;
      if (movido || (firma === firmaActual && !reiniciar)) return;
      firmaActual = firma;
      objetivo = puntos;
      encuadrar();
    },
    configurar(nuevoCentro, nuevoRadio) {
      if (nuevoCentro.lat === centro.lat && nuevoCentro.lng === centro.lng && nuevoRadio === radio) return;
      centro = nuevoCentro;
      radio = nuevoRadio;
      circulo.setCenter(centro);
      circulo.setRadius(radio * 1000);
      if (!movido) encuadrar();
    },
    fijarPunto(posicion, etiqueta) {
      if (!posicion) { if (punto) punto.map = null; punto = null; return; }
      if (!punto) punto = new bMarcadores.AdvancedMarkerElement({ map: mapa, position: posicion, content: pin('pin pin-servicio'), title: etiqueta, zIndex: 0 });
      punto.position = posicion;
      punto.title = etiqueta;
      punto.map = mapa;
    },
    fijarProveedores(lista, elegir) {
      alElegir = elegir;
      const ids = new Set(lista.map((d) => d.id));
      for (const [id, { m }] of marcadores) if (!ids.has(id)) { m.map = null; marcadores.delete(id); }
      for (const datos of lista) {
        let actual = marcadores.get(datos.id);
        if (!actual) {
          const m = new bMarcadores.AdvancedMarkerElement({
            map: mapa, position: { lat: datos.lat, lng: datos.lng }, content: pin('pin pin-proveedor', [...datos.nombre][0] ?? ''), gmpClickable: true,
          });
          m.addListener('gmp-click', () => alElegir(datos.id));
          actual = { m, datos };
          marcadores.set(datos.id, actual);
        }
        actual.datos = datos;
        actual.m.position = { lat: datos.lat, lng: datos.lng };
        estilo(actual.m, datos);
      }
      separarMarcadores();
    },
    fijarSolicitudes(lista, elegir) {
      alElegirSolicitud = elegir;
      const ids = new Set(lista.map((d) => d.id));
      for (const [id, { m }] of solicitudes) if (!ids.has(id)) { m.map = null; solicitudes.delete(id); }
      for (const datos of lista) {
        let actual = solicitudes.get(datos.id);
        if (!actual) {
          const m = new bMarcadores.AdvancedMarkerElement({
            map: mapa, position: { lat: datos.lat, lng: datos.lng }, content: pin('pin pin-solicitud', datos.texto), gmpClickable: true,
          });
          m.addListener('gmp-click', () => alElegirSolicitud(datos.id));
          actual = { m, datos };
          solicitudes.set(datos.id, actual);
        }
        actual.datos = datos;
        actual.m.position = { lat: datos.lat, lng: datos.lng };
        (actual.m.content.firstElementChild as HTMLElement).textContent = datos.texto;
        estiloSolicitud(actual.m, datos);
      }
      separarMarcadores();
    },
    fijarPosicionPropia(posicion, etiqueta) {
      if (!posicion) { if (propia) propia.map = null; propia = null; separarMarcadores(); return; }
      if (!propia) propia = new bMarcadores.AdvancedMarkerElement({ map: mapa, position: posicion, content: pin('pin pin-propia'), title: etiqueta });
      propia.position = posicion;
      propia.title = etiqueta;
      propia.map = mapa;
      separarMarcadores();
    },
    fijarProveedorServicio(datos) {
      if (!datos) { if (servicio) servicio.map = null; servicio = null; return; }
      if (!servicio) {
        servicio = new bMarcadores.AdvancedMarkerElement({ map: mapa, position: datos, content: pin('pin pin-en-servicio'), title: datos.etiqueta });
      }
      servicio.position = { lat: datos.lat, lng: datos.lng };
      servicio.content.className = `pin pin-en-servicio${datos.antigua ? ' pin-antiguo' : ''}`;
      (servicio.content.firstElementChild as HTMLElement).textContent = [...datos.nombre][0] ?? '';
      servicio.title = datos.etiqueta;
      servicio.map = mapa;
    },
    alTocar(llamar) { alTocarFn = llamar; raiz.classList.toggle('mapa-tocable', llamar !== null); },
    alFallar(llamar) {
      fallos.push(llamar);
      if (fallo) llamar(fallo);
    },
  };

  return resultado;
}
