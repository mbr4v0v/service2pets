export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string;
  readonly campos: Record<string, string> | undefined;
  readonly detalle: Record<string, number> | undefined;

  constructor(estado: number, codigo: string, mensaje: string, campos?: Record<string, string>, detalle?: Record<string, number>) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
    this.campos = campos;
    this.detalle = detalle;
  }
}

export const noEncontrado = () => new ErrorApi(404, 'no_encontrado', 'No encontramos lo que buscas.');
export const noAutenticado = () => new ErrorApi(401, 'no_autenticado', 'Inicia sesión para continuar.');
export const noAutorizado = (mensaje = 'No tienes permiso para hacer esto.') => new ErrorApi(403, 'no_autorizado', mensaje);
export const validacion = (campos: Record<string, string> = {}, mensaje = 'Revisa los datos marcados.') =>
  new ErrorApi(400, 'validacion', mensaje, campos);
