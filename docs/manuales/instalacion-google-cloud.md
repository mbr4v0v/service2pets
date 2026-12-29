# Instalar Service2Pets en Google Cloud

<img src="imagenes/portada.jpg" width="420" alt="Un perro feliz en el pasto, junto a un celular con el mapa de la app">

Versión 2, 29-12-2026. Para tener la app en internet, con dominio propio y certificado público.
¿Solo la quieres en tu red? Usa el [manual local](instalacion-local.md).

**Estado:** los comandos se revisaron con la documentación de Google y Docker del 29-12-2026, y el instalador se probó en un equipo local. **Aún no se ha hecho completo en un servidor real de Google.**

- [1. Antes de abrirla al público](#1-antes-de-abrirla-al-público)
- [2. Qué necesitas](#2-qué-necesitas)
- [3. Preparar el proyecto en Google Cloud](#3-preparar-el-proyecto-en-google-cloud)
- [4. Dirección fija y dominio](#4-dirección-fija-y-dominio)
- [5. Abrir solo los puertos necesarios](#5-abrir-solo-los-puertos-necesarios)
- [6. Crear el servidor](#6-crear-el-servidor)
- [7. Instalar Docker](#7-instalar-docker)
- [8. Instalar la app](#8-instalar-la-app)
- [9. Comprobar](#9-comprobar)
- [10. Google Maps (opcional)](#10-google-maps-opcional)
- [11. Correos reales (opcional)](#11-correos-reales-opcional)
- [12. Mantención](#12-mantención)
- [13. Apagar o eliminar todo](#13-apagar-o-eliminar-todo)
- [14. Si algo falla](#14-si-algo-falla)

```text
  celular ──https──> dominio ──> IP fija ──> firewall (80, 443, 8443)
                                                   │
                                   servidor Ubuntu en Google Cloud
                                                   │
                              Caddy (certificado) ──> app ──> base de datos
```

## 1. Antes de abrirla al público

**Úsala solo con gente conocida y datos ficticios.** Es una versión de prueba y no está lista para clientes reales:

- El pago es simulado.
- Al cambiar o recuperar una contraseña se aceptan solo 4 caracteres. Elige una larga, sobre todo la del administrador.
- Los avisos por correo no salen a internet si no configuras un servicio, punto 11.
- Los términos son provisorios: no los ha revisado un abogado.

**Cualquiera que tenga la dirección puede crear una cuenta.** Hay un máximo por conexión, pero no se comprueba quién es. Compártela solo con quienes la prueban.

## 2. Qué necesitas

- Una cuenta de Google Cloud con facturación activa. **Pide tarjeta, y el servidor, el disco, la dirección fija y el tráfico se cobran.** Calcula antes con la [calculadora de Google](https://cloud.google.com/products/calculator) y crea una alerta de presupuesto en **Facturación, Presupuestos y alertas**. La alerta avisa, pero no detiene el gasto.
- Un dominio propio, por ejemplo `app.tudominio.cl`.
- Un navegador. Los comandos se escriben en **Cloud Shell**, el terminal de la consola de Google (el ícono `>_`, arriba a la derecha). No hay que instalar nada.

## 3. Preparar el proyecto en Google Cloud

Crea en la [consola](https://console.cloud.google.com) un **proyecto nuevo, solo para esta app**, y asóciale la facturación. Usar uno nuevo es importante: el punto 5 cambia cómo se entra a todos sus servidores.

Abre Cloud Shell. Cambia `TU-PROYECTO` por el identificador del proyecto. El ejemplo usa la región de Santiago de Chile:

```bash
export PROYECTO=TU-PROYECTO
export REGION=southamerica-west1
export ZONA=southamerica-west1-a
gcloud config set project "$PROYECTO"
gcloud services enable compute.googleapis.com iap.googleapis.com
```

Si Cloud Shell se cierra, repite las tres líneas `export` antes de seguir.

## 4. Dirección fija y dominio

1. Reserva la dirección y mírala:
   ```bash
   gcloud compute addresses create service2pets-ip --region="$REGION"
   export IP=$(gcloud compute addresses describe service2pets-ip --region="$REGION" --format='value(address)')
   echo "$IP"
   ```
2. Donde administras tu dominio, crea un registro **A**: nombre `app`, valor esa IP. Si ya tienes un registro **AAAA** con ese nombre, bórralo.
3. Espera a que responda con la misma IP. Puede tardar desde minutos hasta horas:
   ```bash
   getent ahostsv4 app.tudominio.cl
   ```

**No sigas hasta que coincida:** sin eso no se puede obtener el certificado.

## 5. Abrir solo los puertos necesarios

```bash
# La app, para todos
gcloud compute firewall-rules create service2pets-web \
  --direction=INGRESS --allow=tcp:80,tcp:443,tcp:8443 \
  --source-ranges=0.0.0.0/0 --target-tags=service2pets

# Administrar el servidor, solo a través de Google (IAP) y con tu cuenta
gcloud compute firewall-rules create service2pets-ssh \
  --direction=INGRESS --allow=tcp:22 \
  --source-ranges=35.235.240.0/20 --target-tags=service2pets

# Cerrar los accesos que Google trae abiertos a todo internet
gcloud compute firewall-rules update default-allow-ssh --disabled
gcloud compute firewall-rules update default-allow-rdp --disabled
```

Si alguna de las dos últimas dice que la regla no existe, no hay nada que cerrar.

| Puerto | Para qué |
|---|---|
| 80 | Obtener el certificado y pasar a la página segura |
| 443 | La app |
| 8443 | La app, desde los enlaces de los correos |
| 22 | Administración, solo por IAP |

No abras 8080, 5432 ni 8025.

## 6. Crear el servidor

```bash
gcloud compute instances create service2pets \
  --zone="$ZONA" --machine-type=e2-medium \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=20GB --boot-disk-type=pd-balanced \
  --address="$IP" --tags=service2pets \
  --no-service-account --no-scopes --shielded-secure-boot
```

- `e2-medium` tiene 4 GB de memoria. La app en marcha usa poco, pero construirla pide más.
- `--no-service-account` y `--no-scopes` evitan que el servidor tenga permisos sobre tu cuenta de Google: la app no los necesita.

Entra al servidor. La primera vez crea una llave; acepta lo que propone:

```bash
gcloud compute ssh service2pets --zone="$ZONA" --tunnel-through-iap
```

Si lo rechaza y el proyecto no es tuyo, pide el permiso **Usuario de túneles protegidos con IAP** (`roles/iap.tunnelResourceAccessor`).

## 7. Instalar Docker

**Desde aquí hasta el punto 8, los comandos van dentro del servidor.**

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
exit
```

`exit` te saca del servidor: hace falta para que tu usuario pueda usar Docker. Vuelve a entrar con el último comando del punto 6 y comprueba:

```bash
docker run --rm hello-world
```

## 8. Instalar la app

Cambia el dominio y el correo por los tuyos:

```bash
git clone https://github.com/mbr4v0v/service2pets.git
cd service2pets
./instalar.sh --nube app.tudominio.cl --correo tu@correo.cl
```

El instalador crea `.env` con contraseñas nuevas, usa la configuración de nube (`compose.nube.yaml`), enciende la app y crea el administrador. La app parte vacía: el administrador elige la zona y aprueba a los proveedores.

Para ver tu contraseña de administrador:

```bash
grep '^ADMIN_CONTRASENA=' .env
```

Guárdala en un lugar seguro. **No envíes ese archivo ni lo subas a GitHub.**

## 9. Comprobar

1. `https://app.tudominio.cl` abre con candado y sin advertencias. El certificado puede tardar un minuto.
2. `http://app.tudominio.cl` pasa solo a `https://`.
3. `https://app.tudominio.cl:8443` también abre.
4. `http://app.tudominio.cl:8080` y `https://app.tudominio.cl:8025` **no** abren.
5. Entras como administrador. En **Admin**, **Ajustes**, elige tu zona: parte en Metro Santa Ana, Santiago de Chile.
6. Un celular con datos móviles entra y puede usar su ubicación. En la nube no se instala ningún certificado.

<img src="imagenes/01-inicio.jpg" width="240" alt="Pantalla de inicio"> <img src="imagenes/34-ajustes.jpg" width="240" alt="Ajustes de la zona">

## 10. Google Maps (opcional)

Sin clave, la app funciona con un mapa dibujado y sin buscar direcciones. Para el público se necesita una clave normal, con facturación; la Demo Key es solo para desarrollo.

1. En la consola, activa **Maps JavaScript API** y **Geocoding API**.
2. En **Claves y credenciales** de Google Maps Platform, crea una clave y restríngela a esas dos API.
3. En **Cuotas**, fija un límite diario para cada una. La clave llega al navegador de quien usa la app: por eso importan los límites.
4. En el servidor, escríbela solo en `.env` y aplica:
   ```bash
   nano .env                # GOOGLE_MAPS_CLAVE=***
   docker compose up -d
   ```

Si limitas la clave por sitio web, el mapa funciona, pero Google rechaza la búsqueda de direcciones.

## 11. Correos reales (opcional)

Si no cambias nada, los avisos quedan en un buzón de prueba que en la nube no se puede abrir. Para enviarlos, contrata un servicio de correo y completa `.env` con sus datos:

```text
SMTP_HOST=smtp.tuproveedor.cl
SMTP_PUERTO=587
SMTP_USUARIO=***
SMTP_CONTRASENA=***
SMTP_TLS=
CORREO_REMITENTE="Service2Pets <avisos@tudominio.cl>"
```

Aplica con `docker compose up -d`. Usa el puerto 587, o el 465 con `SMTP_TLS=true`: **Google bloquea la salida por el 25.** El envío real aún no se ha probado.

## 12. Mantención

Entra al servidor como en el punto 6 y ve a la carpeta: `cd service2pets`.

| Para | Comando |
|---|---|
| Ver si está encendida | `docker compose ps` |
| Apagar la app, sin perder datos | `docker compose down` |
| Encender | `docker compose up -d` |
| Ver fallas | `docker compose logs --tail 50 app` |
| Actualizar | Descargar lo nuevo con `git pull` y luego, en orden: `docker compose pull --ignore-buildable`, `docker compose build --pull` y `docker compose up -d --wait`. Así se renuevan también la base, Caddy, el buzón y Node |
| Mantenerla al día | Repetir **Actualizar** una vez al mes, aunque la app no haya cambiado |
| Ver el espacio del disco | `df -h /` |
| Actualizar Ubuntu | `sudo apt update && sudo apt upgrade -y` |
| Cambiar la contraseña del administrador | Cambiarla en `.env` y ejecutar `./instalar.sh` |

**`docker compose down -v` borra todos los datos y las fotos.**

## 13. Apagar o eliminar todo

Desde Cloud Shell. **Detener** el servidor no borra nada, pero el disco y la dirección fija se siguen cobrando:

```bash
gcloud compute instances stop service2pets --zone="$ZONA"
gcloud compute instances start service2pets --zone="$ZONA"
```

**Eliminar borra la app y todos sus datos, sin vuelta atrás:**

```bash
gcloud compute instances delete service2pets --zone="$ZONA"
gcloud compute addresses delete service2pets-ip --region="$REGION"
```

Lo más seguro para que no quede ningún cobro es eliminar el proyecto completo, si lo creaste solo para esto: consola, **IAM y administración**, **Configuración**, **Cerrar**.

## 14. Si algo falla

| Qué pasa | Qué revisar |
|---|---|
| No hay certificado o el navegador advierte | El dominio debe apuntar a la IP y el puerto 80 estar abierto. Detalle: `docker compose logs https` |
| No puedo entrar al servidor | La regla `service2pets-ssh`, el permiso de IAP y que uses `--tunnel-through-iap` |
| "Docker no responde" | Sal con `exit` y vuelve a entrar, punto 7 |
| La construcción se corta sin explicación | Falta memoria. Usa `e2-medium` o mayor |
| "Quota exceeded" o "ZONE_RESOURCE_POOL_EXHAUSTED" al crear el servidor | Prueba otra zona, como `southamerica-west1-b`, o pide más cuota |
| La app no conecta con la base | `BD_CONTRASENA` cambió después de instalar. Vuelve a poner la original |
| No llegan correos | Los datos del punto 11. Detalle: `docker compose logs app` |
| No se encuentran direcciones | Falta la clave de Google Maps, o se agotó `GOOGLE_LIMITE_DIARIO` |

**Documentación oficial:** [dirección fija](https://docs.cloud.google.com/compute/docs/ip-addresses/configure-static-external-ip-address) · [firewall](https://docs.cloud.google.com/firewall/docs/using-firewalls) · [acceso por IAP](https://docs.cloud.google.com/iap/docs/using-tcp-forwarding) · [crear servidores](https://docs.cloud.google.com/sdk/gcloud/reference/compute/instances/create) · [correo desde un servidor](https://docs.cloud.google.com/compute/docs/tutorials/sending-mail) · [Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
