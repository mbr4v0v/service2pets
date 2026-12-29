-- Llegada (R14): estado "en la puerta", cuándo llegó el proveedor y si canceló sin perjuicio.
-- Conserva todos los datos: solo amplía los estados y agrega columnas.
alter table solicitudes drop constraint solicitudes_estado_check;
alter table solicitudes add constraint solicitudes_estado_check
  check (estado in ('solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso', 'terminada', 'rechazada', 'vencida', 'cancelada'));
alter table solicitudes add column llegada_en timestamptz;
alter table solicitudes add column sin_perjuicio boolean not null default false;

drop index solicitudes_perro_abierta;
create unique index solicitudes_perro_abierta on solicitudes (perro_id)
  where estado in ('solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso');
drop index solicitudes_proveedor_activa;
create unique index solicitudes_proveedor_activa on solicitudes (proveedor_id)
  where estado in ('confirmada', 'en_camino', 'en_puerta', 'en_curso');
