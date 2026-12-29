export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string;
  readonly campos: Record<string, string>;

  constructor(estado: number, codigo: string, mensaje: string, campos: Record<string, string> = {}) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
    this.campos = campos;
  }
}

/** Textos claros para los errores de la parte "agendar". */
const TEXTOS_ERROR: Record<string, string> = {
  anticipacion_minima: 'Para otro día debes pedir con al menos 12 horas de anticipación. Elige una fecha u hora más adelante.',
  demasiado_lejos: 'Solo puedes agendar hasta 14 días hacia adelante. Elige una fecha más cercana.',
  proveedor_ocupado: 'Tienes otro servicio que choca con este horario (entre uno y otro se necesitan 30 minutos de traslado) o ya estás en un servicio ahora.',
  muy_temprano: 'Todavía es muy pronto: puedes salir desde 60 minutos antes de la hora del servicio.',
  limite_bloqueos: 'Ya tienes 50 bloqueos vigentes. Elimina alguno para crear otro.',
  servicio_en_bloqueo: 'Ese bloqueo se superpone con un servicio que ya aceptaste. Elige otro horario para bloquear.',
  costo_cambio: 'El monto de la cancelación cambió mientras decidías. Revisa el monto nuevo y confirma otra vez.',
  ya_calificada: 'Este servicio ya tiene calificación.',
  monto_cambio: 'El monto pendiente cambió. Revisa el monto nuevo y confirma otra vez.',
  nada_pendiente: 'Este proveedor no tiene nada pendiente de transferir.',
};

let alPerderSesion = () => {};
export const avisarSesionPerdida = (fn: () => void) => { alPerderSesion = fn; };

export async function api<T>(metodo: string, ruta: string, cuerpo?: unknown, senal?: AbortSignal): Promise<T> {
  const esFoto = cuerpo instanceof Blob;
  let res: Response;
  let datos: { error?: { codigo: string; mensaje: string; campos?: Record<string, string> } } | undefined;
  try {
    res = await fetch(`/api${ruta}`, {
      method: metodo,
      credentials: 'same-origin',
      signal: senal ?? null,
      ...(cuerpo !== undefined && {
        headers: { 'content-type': esFoto ? cuerpo.type : 'application/json' },
        body: esFoto ? cuerpo : JSON.stringify(cuerpo),
      }),
    });
    const texto = await res.text();
    datos = texto ? JSON.parse(texto) : undefined;
  } catch {
    throw new ErrorApi(0, 'sin_conexion', 'No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo.');
  }
  if (!res.ok) {
    const { codigo = 'desconocido', mensaje = 'Tuvimos un problema. Inténtalo de nuevo.', campos } = datos?.error ?? {};
    if (codigo === 'no_autenticado') alPerderSesion();
    throw new ErrorApi(res.status, codigo, TEXTOS_ERROR[codigo] ?? mensaje, campos);
  }
  return datos as T;
}

export const mensajeDe = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Tuvimos un problema. Inténtalo de nuevo.');

const LADO_MAXIMO = 1280;

/** Vuelve a codificar la imagen: la reduce y elimina metadatos, como la ubicación donde se tomó. */
async function prepararFoto(archivo: File): Promise<Blob> {
  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(archivo);
  } catch {
    throw new ErrorApi(0, 'foto_ilegible', 'No pudimos abrir esa foto. Prueba con una en formato JPG o PNG.');
  }
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const ctx = lienzo.getContext('2d');
  const blob = ctx && await new Promise<Blob | null>((listo) => {
    ctx.fillStyle = '#fff'; // JPEG no tiene transparencia.
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    lienzo.toBlob(listo, 'image/jpeg', 0.85);
  });
  imagen.close();
  if (!blob) throw new ErrorApi(0, 'foto_ilegible', 'No pudimos preparar esa foto. Prueba con otra.');
  return blob;
}

export async function subirFoto(archivo: File): Promise<string> {
  return (await api<{ id: string }>('POST', '/fotos', await prepararFoto(archivo))).id;
}
