export const ZONAS = [
  { id: 'santa-ana', nombre: 'Santa Ana', lat: -33.4383, lng: -70.6597 },
  { id: 'cal-y-canto', nombre: 'Cal y Canto', lat: -33.4327, lng: -70.6527 },
  { id: 'plaza-de-armas', nombre: 'Plaza de Armas', lat: -33.4378, lng: -70.6504 },
  { id: 'universidad-de-chile', nombre: 'Universidad de Chile', lat: -33.444, lng: -70.6505 },
  { id: 'la-moneda', nombre: 'La Moneda', lat: -33.4449, lng: -70.6552 },
  { id: 'los-heroes', nombre: 'Los Héroes', lat: -33.4464, lng: -70.6607 },
  { id: 'republica', nombre: 'República', lat: -33.4477, lng: -70.6672 },
  { id: 'union-latinoamericana', nombre: 'Unión Latinoamericana', lat: -33.4486, lng: -70.6724 },
  { id: 'cumming', nombre: 'Cumming', lat: -33.4389, lng: -70.6683 },
  { id: 'quinta-normal', nombre: 'Quinta Normal', lat: -33.4403, lng: -70.68 },
  { id: 'bellas-artes', nombre: 'Bellas Artes', lat: -33.4365, lng: -70.644 },
  { id: 'universidad-catolica', nombre: 'Universidad Católica', lat: -33.4412, lng: -70.6403 },
  { id: 'baquedano', nombre: 'Baquedano', lat: -33.4371, lng: -70.6342 },
  { id: 'patronato', nombre: 'Patronato', lat: -33.4315, lng: -70.647 },
  { id: 'cerro-blanco', nombre: 'Cerro Blanco', lat: -33.4247, lng: -70.6457 },
  { id: 'barrio-brasil', nombre: 'Barrio Brasil', lat: -33.4415, lng: -70.6652 },
  { id: 'barrio-yungay', nombre: 'Barrio Yungay', lat: -33.4386, lng: -70.6765 },
] as const;

export const IDS_ZONAS = ZONAS.map((z) => z.id);

export const zonaPorId = (id: string) => ZONAS.find((z) => z.id === id);
