import type { Punto, Zona } from '../tipos.ts';
import { separar } from './vista.ts';
import type { Mapa, MarcadorProveedor, MarcadorServicio, MarcadorSolicitud } from './tipos.ts';

const NS = 'http://www.w3.org/2000/svg';
const LADO = 640; // Unidades del dibujo; el tamaño en pantalla lo da el CSS.
const KM_POR_GRADO = 111.195;

function crear<K extends keyof SVGElementTagNameMap>(tag: K, atributos: Record<string, string | number> = {}, clase?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, String(v));
  if (clase) el.setAttribute('class', clase);
  return el;
}

/** Mapa esquemático propio, en SVG: el radio, las zonas y los mismos marcadores e interacciones. No pide nada a Google. */
export function crearMapaSimulado(zonas: Zona[]): Mapa {
  const raiz = document.createElement('div');
  raiz.className = 'mapa-simulado';
  const svg = crear('svg', { viewBox: `0 0 ${LADO} ${LADO}`, role: 'group', 'aria-label': 'Mapa esquemático de la zona de cobertura' }, 'mapa-svg');
  const fondo = crear('rect', { width: LADO, height: LADO }, 'mapa-fondo');
  const capaZona = crear('g');
  const capaProveedores = crear('g');
  const capaSolicitudes = crear('g');
  const capaPunto = crear('g');
  const capaPropia = crear('g');
  const capaServicio = crear('g');
  // El punto del servicio queda debajo de los marcadores y no recibe toques, para no tapar a quien esté cerca.
  svg.append(fondo, capaZona, capaPunto, capaSolicitudes, capaProveedores, capaServicio, capaPropia);
  raiz.append(svg);

  let centro: Punto = { lat: 0, lng: 0 };
  let radioKm = 1;
  let firmaActual: string | null = null;
  let punto: { posicion: Punto; el: SVGGElement } | null = null;
  let alTocarFn: ((p: Punto) => void) | null = null;
  let alElegir: (id: string) => void = () => {};
  type Marca = { datos: MarcadorProveedor; el: SVGGElement; texto: SVGTextElement; visible: SVGCircleElement; golpe: SVGCircleElement };
  type MarcaSolicitud = { datos: MarcadorSolicitud; el: SVGGElement; texto: SVGTextElement; visible: SVGRectElement; golpe: SVGCircleElement };
  const marcadores = new Map<string, Marca>();
  const solicitudes = new Map<string, MarcaSolicitud>();
  let alElegirSolicitud: (id: string) => void = () => {};
  let propia: { posicion: Punto; el: SVGGElement; anillo: SVGCircleElement; centro: SVGCircleElement } | null = null;
  let servicio: { datos: MarcadorServicio; el: SVGGElement; visible: SVGCircleElement; texto: SVGTextElement } | null = null;

  // Los marcadores miden lo mismo en pantalla sea cual sea el tamaño del mapa, y su zona táctil es de 44 px o más.
  // `escala` son unidades del dibujo por píxel de pantalla.
  let escala = LADO / 320;
  // Parte del dibujo que se ve (cuadrada): todo, o lo que importa cuando se encuadra.
  const vb = { x: 0, y: 0, lado: LADO };
  const PX_MARCADOR = 17;
  const PX_TACTIL = 23;
  function medir(): void {
    const caja = svg.getBoundingClientRect();
    const lado = Math.min(caja.width, caja.height);
    if (lado > 0) escala = vb.lado / lado;
    for (const m of marcadores.values()) tamanoProveedor(m);
    for (const m of solicitudes.values()) tamanoSolicitud(m);
    if (propia) tamanoPropia();
    if (servicio) tamanoServicio();
  }
  function tamanoProveedor(m: Marca): void {
    const r = (m.datos.elegido ? PX_MARCADOR + 4 : PX_MARCADOR) * escala;
    m.visible.setAttribute('r', r.toFixed(1));
    m.golpe.setAttribute('r', (PX_TACTIL * escala).toFixed(1));
    m.texto.setAttribute('font-size', (15 * escala).toFixed(1));
    m.texto.setAttribute('y', (5.5 * escala).toFixed(1));
  }
  function tamanoSolicitud(m: MarcaSolicitud): void {
    const lado = (m.datos.elegido ? 36 : 32) * escala;
    m.visible.setAttribute('x', (-lado / 2).toFixed(1));
    m.visible.setAttribute('y', (-lado / 2).toFixed(1));
    m.visible.setAttribute('width', lado.toFixed(1));
    m.visible.setAttribute('height', lado.toFixed(1));
    m.visible.setAttribute('rx', (7 * escala).toFixed(1));
    m.golpe.setAttribute('r', (PX_TACTIL * escala).toFixed(1));
    m.texto.setAttribute('font-size', (15 * escala).toFixed(1));
    m.texto.setAttribute('y', (5.5 * escala).toFixed(1));
  }
  function tamanoPropia(): void {
    propia!.anillo.setAttribute('r', (13 * escala).toFixed(1));
    propia!.centro.setAttribute('r', (5 * escala).toFixed(1));
  }
  function tamanoServicio(): void {
    servicio!.visible.setAttribute('r', (18 * escala).toFixed(1));
    servicio!.texto.setAttribute('font-size', (16 * escala).toFixed(1));
    servicio!.texto.setAttribute('y', (6 * escala).toFixed(1));
  }
  new ResizeObserver(medir).observe(raiz);

  const kmPorUnidad = () => (radioKm * 1.2) / (LADO / 2);
  function proyectar(p: Punto): { x: number; y: number } {
    const k = kmPorUnidad();
    return {
      x: LADO / 2 + ((p.lng - centro.lng) * Math.cos((centro.lat * Math.PI) / 180) * KM_POR_GRADO) / k,
      y: LADO / 2 - ((p.lat - centro.lat) * KM_POR_GRADO) / k,
    };
  }
  const poner = (el: SVGGElement, p: Punto, desp?: { dx: number; dy: number }) => {
    const { x, y } = proyectar(p);
    const k = escala;
    el.setAttribute('transform', `translate(${(x + (desp?.dx ?? 0) * k).toFixed(1)} ${(y + (desp?.dy ?? 0) * k).toFixed(1)})`);
  };
  // Marcadores que se tapan se reparten en círculo para poder tocarlos todos.
  function colocar(): void {
    const reparto = (lista: [string, { datos: Punto; el: SVGGElement }][]) => {
      const desp = separar(lista.map(([id, m]) => { const q = proyectar(m.datos); return { id, x: q.x / escala, y: q.y / escala }; }));
      for (const [id, m] of lista) poner(m.el, m.datos, desp.get(id));
    };
    reparto([...marcadores]);
    // Las solicitudes y la posición propia también se separan entre sí para que ambas se vean.
    reparto([...solicitudes, ...(propia ? [['~propia', { datos: propia.posicion, el: propia.el }] as [string, { datos: Punto; el: SVGGElement }]] : [])]);
  }
  function ponerVista(): void {
    svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.lado.toFixed(1)} ${vb.lado.toFixed(1)}`);
    medir();
    colocar();
  }

  function dibujarZona(): void {
    capaZona.replaceChildren();
    const c = proyectar(centro);
    capaZona.append(crear('circle', { cx: c.x, cy: c.y, r: radioKm / kmPorUnidad() }, 'mapa-radio'));
    for (const z of zonas) {
      const { x, y } = proyectar(z);
      if (x < 0 || y < 0 || x > LADO || y > LADO) continue;
      const g = crear('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }, 'mapa-zona');
      const nombre = crear('text', { y: -9, 'text-anchor': 'middle' });
      nombre.textContent = z.nombre;
      g.append(crear('circle', { r: 4 }), nombre);
      capaZona.append(g);
    }
  }

  function estilo(m: Marca): void {
    const { datos, el } = m;
    el.setAttribute('class', `marcador${datos.base ? ' marcador-base' : ''}${datos.antigua ? ' marcador-antiguo' : ''}${datos.elegido ? ' marcador-elegido' : ''}`);
    el.setAttribute('aria-label', datos.etiqueta);
    el.setAttribute('aria-pressed', String(datos.elegido));
    tamanoProveedor(m);
  }

  /** Marcador que se puede tocar o activar con el teclado. */
  function interactivo(id: string, alActivar: () => void): SVGGElement {
    const el = crear('g', { role: 'button', tabindex: 0 });
    el.dataset.id = id;
    el.addEventListener('click', (e) => { e.stopPropagation(); alActivar(); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alActivar(); }
    });
    return el;
  }

  function nuevoMarcador(datos: MarcadorProveedor): Marca {
    const golpe = crear('circle', {}, 'golpe');
    const visible = crear('circle');
    const texto = crear('text', { 'text-anchor': 'middle' });
    const el = interactivo(datos.id, () => alElegir(datos.id));
    el.append(golpe, visible, texto);
    capaProveedores.append(el);
    return { datos, el, texto, visible, golpe };
  }

  function nuevaSolicitud(datos: MarcadorSolicitud): MarcaSolicitud {
    const golpe = crear('circle', {}, 'golpe');
    const visible = crear('rect');
    const texto = crear('text', { 'text-anchor': 'middle' });
    const el = interactivo(datos.id, () => alElegirSolicitud(datos.id));
    el.append(golpe, visible, texto);
    capaSolicitudes.append(el);
    return { datos, el, texto, visible, golpe };
  }

  svg.addEventListener('click', (e) => {
    if (!alTocarFn) return;
    const matriz = svg.getScreenCTM();
    if (!matriz) return;
    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matriz.inverse());
    const k = kmPorUnidad();
    alTocarFn({
      lat: centro.lat - ((y - LADO / 2) * k) / KM_POR_GRADO,
      lng: centro.lng + ((x - LADO / 2) * k) / (KM_POR_GRADO * Math.cos((centro.lat * Math.PI) / 180)),
    });
  });

  return {
    montar(contenedor) { contenedor.append(raiz); firmaActual = null; vb.x = 0; vb.y = 0; vb.lado = LADO; ponerVista(); },
    desmontar() { raiz.remove(); },
    mostrado() { medir(); colocar(); },
    encuadrar(puntos, firma, reiniciar = false) {
      if (firma === firmaActual && !reiniciar) return;
      firmaActual = firma;
      if (!puntos.length) { vb.x = 0; vb.y = 0; vb.lado = LADO; ponerVista(); return; }
      const q = puntos.map(proyectar);
      const x0 = Math.min(...q.map((p) => p.x)), x1 = Math.max(...q.map((p) => p.x));
      const y0 = Math.min(...q.map((p) => p.y)), y1 = Math.max(...q.map((p) => p.y));
      const px = Math.max(1, Math.min(svg.getBoundingClientRect().width, svg.getBoundingClientRect().height) || 320);
      // El margen deja a la vista el marcador entero; el límite evita acercarse a una calle suelta.
      const lado = Math.min(LADO, Math.max(LADO / 3, (Math.max(x1 - x0, y1 - y0) * px) / Math.max(1, px - 120)));
      vb.lado = lado;
      vb.x = Math.min(LADO - lado, Math.max(0, (x0 + x1) / 2 - lado / 2));
      vb.y = Math.min(LADO - lado, Math.max(0, (y0 + y1) / 2 - lado / 2));
      ponerVista();
    },
    configurar(nuevoCentro, nuevoRadio) {
      centro = nuevoCentro;
      radioKm = nuevoRadio;
      dibujarZona();
      colocar();
      if (punto) poner(punto.el, punto.posicion);
      if (servicio) poner(servicio.el, servicio.datos);
    },
    fijarPunto(posicion, etiqueta) {
      if (!posicion) { punto?.el.remove(); punto = null; return; }
      if (!punto) {
        const el = crear('g', { role: 'img' }, 'punto-servicio');
        el.append(crear('path', { d: 'M0 -26 L19 0 L0 26 L-19 0 Z' }), crear('circle', { r: 5 }));
        capaPunto.append(el);
        punto = { posicion, el };
      }
      punto.posicion = posicion;
      punto.el.setAttribute('aria-label', etiqueta);
      poner(punto.el, posicion);
    },
    fijarProveedores(lista, elegir) {
      alElegir = elegir;
      const ids = new Set(lista.map((m) => m.id));
      for (const [id, m] of marcadores) if (!ids.has(id)) { m.el.remove(); marcadores.delete(id); }
      for (const datos of lista) {
        const m = marcadores.get(datos.id) ?? nuevoMarcador(datos);
        marcadores.set(datos.id, m);
        m.datos = datos;
        m.texto.textContent = [...datos.nombre][0] ?? '';
        estilo(m);
      }
      colocar();
    },
    fijarSolicitudes(lista, elegir) {
      alElegirSolicitud = elegir;
      const ids = new Set(lista.map((m) => m.id));
      for (const [id, m] of solicitudes) if (!ids.has(id)) { m.el.remove(); solicitudes.delete(id); }
      for (const datos of lista) {
        const m = solicitudes.get(datos.id) ?? nuevaSolicitud(datos);
        solicitudes.set(datos.id, m);
        m.datos = datos;
        m.texto.textContent = datos.texto;
        m.el.setAttribute('class', `marcador marcador-solicitud${datos.exacto ? ' marcador-exacto' : ''}${datos.elegido ? ' marcador-elegido' : ''}`);
        m.el.setAttribute('aria-label', datos.etiqueta);
        m.el.setAttribute('aria-pressed', String(datos.elegido));
        tamanoSolicitud(m);
      }
      colocar();
    },
    fijarPosicionPropia(posicion, etiqueta) {
      if (!posicion) { propia?.el.remove(); propia = null; colocar(); return; }
      if (!propia) {
        const el = crear('g', { role: 'img' }, 'posicion-propia');
        const anillo = crear('circle');
        const centro = crear('circle');
        el.append(anillo, centro);
        capaPropia.append(el);
        propia = { posicion, el, anillo, centro };
        tamanoPropia();
      }
      propia.posicion = posicion;
      propia.el.setAttribute('aria-label', etiqueta);
      colocar();
    },
    fijarProveedorServicio(datos) {
      if (!datos) { servicio?.el.remove(); servicio = null; return; }
      if (!servicio) {
        const el = crear('g', { role: 'img' });
        const visible = crear('circle');
        const texto = crear('text', { 'text-anchor': 'middle' });
        el.append(visible, texto);
        capaServicio.append(el);
        servicio = { datos, el, visible, texto };
      }
      servicio.datos = datos;
      servicio.texto.textContent = [...datos.nombre][0] ?? '';
      servicio.el.setAttribute('class', `marcador-servicio${datos.antigua ? ' marcador-antiguo' : ''}`);
      servicio.el.setAttribute('aria-label', datos.etiqueta);
      tamanoServicio();
      poner(servicio.el, datos);
    },
    alTocar(llamar) {
      alTocarFn = llamar;
      raiz.classList.toggle('mapa-tocable', llamar !== null);
    },
    alFallar() {}, // Este mapa no depende de nada externo.
  };
}
