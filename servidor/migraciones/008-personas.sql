-- A6: eliminar los datos de una persona. La cuenta queda vacía y sin identificar, para conservar los servicios y montos de los demás.
alter table usuarios add column eliminado_en timestamptz;
alter table proveedores alter column foto_id drop not null;
