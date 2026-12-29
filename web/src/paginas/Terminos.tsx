import { Pagina } from '../componentes.tsx';

export function Terminos() {
  return (
    <Pagina titulo="Términos provisorios">
      <p className="nota">Este texto es solo para la versión de prueba. Falta la revisión de un abogado.</p>
      <h2>Qué es esta versión</h2>
      <p>Service2Pets es una prueba de una plataforma de paseo y cuidado de perros. No se prestan servicios ni se cobra dinero.</p>
      <h2>Datos que puedes ingresar</h2>
      <p>Usa solo datos ficticios. No ingreses datos, teléfonos ni fotos reales, tuyos ni de otras personas.</p>
      <h2>Qué guardamos</h2>
      <ul className="lista-simple">
        <li>Tu nombre, correo, celular y contraseña. La contraseña se guarda cifrada y nadie puede leerla.</li>
        <li>Las fichas de tus perros y, si postulas, tu postulación y tu perfil de proveedor.</li>
        <li>Las fotos que subes, reducidas y sin datos como la ubicación.</li>
        <li>La fecha y la versión de los términos que aceptas.</li>
        <li>La dirección IP desde la que te conectas, con la fecha y la página o acción, por 30 días, solo para investigar ataques o abusos. Después se borra sola.</li>
      </ul>
      <h2>Quién los ve</h2>
      <p>Las fichas de tus perros las ves tú. Cuando pides un servicio, el proveedor ve una parte antes de aceptar, la ficha completa mientras dura y solo lo básico después. Quien administra puede ver las postulaciones, con sus datos de contacto y referencias, y las fotos. También puede descargar todos los datos de una persona, incluidas las fichas, sus direcciones y las estrellas que puso, para entregárselos si los pide.</p>
      <h2>Perros que no se admiten</h2>
      <p>No se admiten perros calificados como potencialmente peligrosos. Debes declarar las mordeduras anteriores.</p>
      <p className="ayuda">Versión del 28 de diciembre de 2026.</p>
    </Pagina>
  );
}
