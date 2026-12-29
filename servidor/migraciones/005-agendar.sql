-- Parte 2, agendar: modalidad e intervalo de cada solicitud, horario y bloqueos del proveedor, y el reloj `ahora()`.
-- Conserva todos los datos: solo agrega y amplía restricciones.

-- Reloj: devuelve la hora actual.
create function ahora() returns timestamptz language sql stable as $$ select now() $$;

alter table solicitudes add column modalidad text not null default 'inmediato' check (modalidad in ('inmediato', 'agendado'));
-- Intervalo de compromiso. Se guarda también para los inmediatos (al aceptar); las vistas lo ocultan en ellos.
alter table solicitudes add column inicio timestamptz;
alter table solicitudes add column fin timestamptz;
-- Porcentaje de comisión de cada solicitud; en las existentes se calcula con su comisión y su precio.
alter table solicitudes add column comision_porcentaje integer;
update solicitudes set comision_porcentaje = least(100, round(comision * 100.0 / precio));
alter table solicitudes alter column comision_porcentaje set not null;
alter table solicitudes add check (comision_porcentaje between 0 and 100);

-- Los inmediatos ya activos reciben su intervalo: desde que se aceptaron, 30 minutos de traslado más la duración.
update solicitudes s set
  inicio = c.inicio,
  fin = c.inicio + make_interval(mins => 30 + case s.servicio when 'paseo30' then 30 else 60 end)
from (select s2.id, coalesce((select min(h.en) from solicitud_historial h where h.solicitud_id = s2.id and h.estado = 'confirmada'), s2.actualizada_en) as inicio
      from solicitudes s2) c
where c.id = s.id and s.modalidad = 'inmediato' and s.estado in ('confirmada', 'en_camino', 'en_puerta', 'en_curso');
alter table solicitudes add check ((inicio is null) = (fin is null));
alter table solicitudes add check (fin is null or fin > inicio);
alter table solicitudes add check (modalidad = 'inmediato' or inicio is not null);

-- Cancelaciones del sistema (servicio agendado no realizado).
alter table solicitudes drop constraint solicitudes_cancelada_por_check;
alter table solicitudes add constraint solicitudes_cancelada_por_check
  check (cancelada_por in ('dueno', 'proveedor', 'administrador', 'sistema'));

-- Un perro, una sola inmediata abierta; un proveedor, un solo servicio "en servicio ahora".
drop index solicitudes_perro_abierta;
create unique index solicitudes_perro_abierta on solicitudes (perro_id)
  where modalidad = 'inmediato' and estado in ('solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso');
drop index solicitudes_proveedor_activa;
create unique index solicitudes_proveedor_activa on solicitudes (proveedor_id)
  where estado in ('en_camino', 'en_puerta', 'en_curso') or (estado = 'confirmada' and modalidad = 'inmediato');
create index on solicitudes (proveedor_id, inicio) where estado in ('confirmada', 'en_camino', 'en_puerta', 'en_curso');
create index on solicitudes (perro_id) where perro_id is not null and estado in ('solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso');

-- Solicitudes, historial y reportes usan el reloj `ahora()`.
alter table solicitudes alter column creada_en set default ahora();
alter table solicitudes alter column actualizada_en set default ahora();
alter table solicitud_historial alter column en set default ahora();
alter table reportes alter column creado_en set default ahora();

-- C3: horario semanal (hora de Chile). Minutos desde las 00:00; `hasta` admite 1440 ("24:00").
create table proveedor_horario (
  proveedor_id uuid not null references proveedores on delete cascade,
  dia smallint not null check (dia between 1 and 7),
  desde smallint not null check (desde between 0 and 1425 and desde % 15 = 0),
  hasta smallint not null check (hasta between 15 and 1440 and hasta % 15 = 0),
  primary key (proveedor_id, dia, desde),
  check (desde < hasta)
);

-- C3: bloqueos de días u horas. Solo los ve el proveedor.
create table proveedor_bloqueos (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references proveedores on delete cascade,
  desde timestamptz not null,
  hasta timestamptz not null check (hasta > desde),
  motivo text check (motivo is null or char_length(motivo) <= 100),
  creado_en timestamptz not null default ahora()
);
create index on proveedor_bloqueos (proveedor_id, hasta);
