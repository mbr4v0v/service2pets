-- Privacidad : la búsqueda usa un punto público que se renueva como máximo cada 2 minutos,
-- para que no se note cuándo cruza el proveedor de una celda a otra. Se guarda ya aproximado, sin historial.
-- Las posiciones duran 5 minutos: se descartan las que haya y el celular envía otra en 30 segundos.
delete from proveedor_posiciones;
alter table proveedor_posiciones
  add column publica_lat double precision not null,
  add column publica_lng double precision not null,
  add column publicada_en timestamptz not null default now();
