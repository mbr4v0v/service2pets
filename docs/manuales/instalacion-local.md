# Instalar Service2Pets en tu equipo o red local

<img src="imagenes/portada.jpg" width="420" alt="Un perro feliz en el pasto, junto a un celular con el mapa de la app">

Versión 3, 29-12-2026. Para un computador o servidor propio (on premise), con los celulares en el mismo wifi.
¿La quieres en internet? Usa el [manual para Google Cloud](instalacion-google-cloud.md).

- [1. Qué necesitas](#1-qué-necesitas)
- [2. Instalar Docker](#2-instalar-docker)
- [3. Descargar e instalar la app](#3-descargar-e-instalar-la-app)
- [4. Entrar](#4-entrar)
- [5. Preparar cada celular](#5-preparar-cada-celular)
- [6. Google Maps (opcional)](#6-google-maps-opcional)
- [7. Mantención](#7-mantención)
- [8. Si algo falla](#8-si-algo-falla)

## 1. Qué necesitas

| | |
|---|---|
| Equipo | Linux de 64 bits, encendido y en tu red. Comprobado en Ubuntu 24.04. En Windows y Mac no se ha probado |
| Memoria y disco | 2 GB de memoria y 5 GB libres, como punto de partida |
| Internet | Para descargar la app y sus componentes la primera vez |
| Puertos libres | 8080, 8443, 8025 y 5432 |
| Celulares | En el mismo wifi que el equipo |

No necesitas cuenta de Google, tarjeta ni dominio.

## 2. Instalar Docker

Si `docker compose version` muestra 2.24.4 o posterior, pasa al punto 3. Si no, en Ubuntu:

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
```

**Cierra la sesión y vuelve a entrar** para que tu usuario pueda usar Docker. Compruébalo con `docker run --rm hello-world`.

Otros sistemas: [guía oficial de Docker](https://docs.docker.com/engine/install/).

## 3. Descargar e instalar la app

```bash
git clone https://github.com/mbr4v0v/service2pets.git
cd service2pets
./instalar.sh
```

Para usar tu correo como administrador: `./instalar.sh --correo tu@correo.cl`.

El instalador crea el archivo `.env` con contraseñas nuevas, enciende la app y crea el administrador. La primera vez tarda unos minutos. Termina así:

```text
Listo. Service2Pets está funcionando.
  En este equipo: http://localhost:8080
  En celulares:   https://192.168.1.20:8443
```

La dirección con números es la de tu equipo. Si no es la correcta, corrige `HTTPS_HOST` en `.env` y ejecuta `docker compose up -d`.

**Comprueba:** `curl http://localhost:8080/api/salud` debe responder `{"estado":"ok"}`.

<details>
<summary>Prefiero hacerlo a mano, sin el instalador</summary>

```bash
cp .env.example .env
chmod 600 .env
```

Abre `.env` y cambia **cada** `***`: están a la vista en internet y no sirven como contraseña. Para inventar una contraseña: `openssl rand -hex 24`.

| Valor | Qué poner |
|---|---|
| `BD_CONTRASENA` | Una contraseña nueva. Cambiarla después aquí no cambia la de la base |
| `ADMIN_CORREO`, `ADMIN_CONTRASENA` | Tu acceso de administrador. La contraseña, de 10 caracteres o más |
| `HTTPS_HOST` | La dirección del equipo. La entrega `hostname -I`: es la primera |
| `CORREO_BUZON_USUARIO`, `CORREO_BUZON_CONTRASENA` | Acceso al buzón de prueba, sin espacios |

```bash
docker compose up -d --build --wait
docker compose run --rm --no-deps --env-from-file .env app node servidor/src/crear-admin.ts
```

</details>

## 4. Entrar

| Dirección | Para qué |
|---|---|
| `http://localhost:8080` | Usarla en el mismo equipo. Desde otros no abre: va sin cifrar |
| `https://IP-DE-TU-EQUIPO:8443` | Usarla en los celulares |
| `https://IP-DE-TU-EQUIPO:8025` | Ver los correos de prueba. Usuario y contraseña: `CORREO_BUZON_...` en `.env` |

<img src="imagenes/01-inicio.jpg" width="240" alt="Pantalla de inicio">

| Para entrar como | Correo | Contraseña |
|---|---|---|
| Administrador | `ADMIN_CORREO`, en `.env` | `ADMIN_CONTRASENA`, en `.env` |
| Cliente o proveedor | El que registres en **Crear cuenta** | La que elijas |

Para ver las de `.env`: `grep CONTRASENA .env`. **No compartas ese archivo ni lo subas a GitHub.**

**Para partir:** la app viene vacía.

1. Como administrador, entra a **Admin**, **Ajustes** y elige tu zona. Parte en Metro Santa Ana, Santiago de Chile.
2. Crea una cuenta para el proveedor, toca **Quiero ser proveedor**, postula y completa el perfil.
3. Como administrador, apruébalo en **Admin**, **Proveedores**.
4. Crea otra cuenta para el cliente y registra un perro. Usa otro celular o una ventana privada.

El resto está en el [manual de uso](uso.md).

## 5. Preparar cada celular

El celular solo comparte la ubicación en una página segura. Por eso hay que instalar el certificado de tu app, una vez por celular.

**Úsalo solo en celulares de prueba y quítalo al terminar.** Mientras esté instalado, ese celular confía en todo lo que firme tu equipo: si alguien robara la clave que está guardada en él, podría hacerse pasar por otros sitios, como el de un banco.

1. En el equipo, copia el certificado:
   ```bash
   docker compose cp https:/data/caddy/pki/authorities/local/root.crt ./caddy-raiz.crt
   ```
   Si dice que no existe, abre una vez `https://IP-DE-TU-EQUIPO:8443` y repite.
2. Envía `caddy-raiz.crt` al celular por cable, correo o Drive. No contiene claves.
3. Instálalo:
   - **Android:** Ajustes, Seguridad y privacidad, Más seguridad, Cifrado y credenciales, **Instalar un certificado**, **Certificado de CA**. Los nombres cambian según la marca.
   - **iPhone:** abre el archivo y acepta el perfil. Instálalo en Ajustes, **Perfil descargado**. Luego ve a General, Información, **Ajustes de confianza de certificados** y actívalo.
4. En el mismo wifi, abre `https://IP-DE-TU-EQUIPO:8443`. Debe entrar sin advertencias.

Si usas un firewall en el equipo, permite los puertos 8443 y 8025 desde tu red. No abras estos puertos hacia internet en tu router.

**Al terminar de probar, quita el certificado de cada celular** en el mismo menú.

## 6. Google Maps (opcional)

Sin clave, la app funciona completa con un mapa dibujado, pero sin buscar direcciones. Para usar el de Google:

1. Crea una clave en [Google Maps Platform](https://developers.google.com/maps/documentation/javascript/demo-key). La Demo Key no pide tarjeta y sirve solo para desarrollo.
2. Escríbela solo en `.env`: `GOOGLE_MAPS_CLAVE=***`
3. Aplica el cambio: `docker compose up -d`

Con una clave normal, permite solo **Maps JavaScript API** y **Geocoding API** y fija un límite de consumo. Si la limitas por sitio web, el mapa funciona, pero la búsqueda de direcciones no. Al usarla aceptas los términos de Google.

## 7. Mantención

Los comandos se ejecutan dentro de la carpeta de la app.

| Para | Comando |
|---|---|
| Ver si está encendida | `docker compose ps` |
| Apagar, sin perder datos | `docker compose down` |
| Encender | `docker compose up -d` |
| Ver fallas | `docker compose logs --tail 50 app` |
| Actualizar | Descargar lo nuevo con `git pull` y luego, en orden: `docker compose pull --ignore-buildable`, `docker compose build --pull` y `docker compose up -d --wait`. Así se renuevan también la base, Caddy, el buzón y Node |
| Mantenerla al día | Repetir **Actualizar** una vez al mes, aunque la app no haya cambiado |
| Cambiar la contraseña del administrador | Cambiarla en `.env` y ejecutar `./instalar.sh` |

Tras un reinicio del equipo, la app se enciende sola.

**`docker compose down -v` borra todos los datos y las fotos.** Úsalo solo para desinstalar.

## 8. Si algo falla

| Qué pasa | Qué revisar |
|---|---|
| "Docker no responde" | Cierra la sesión y vuelve a entrar, o enciéndelo: `sudo systemctl start docker` |
| "port is already allocated" | Otro programa usa ese puerto. Apágalo, o cambia el número de la izquierda en `compose.yaml` |
| "Falta BD_CONTRASENA en .env" o similar | Ese valor está vacío, o falta `.env` |
| La app no conecta con la base | `BD_CONTRASENA` cambió después de instalar. Vuelve a poner la original |
| El celular muestra una advertencia | Falta instalar el certificado, punto 5 |
| El celular no abre la página | Revisa que esté en el mismo wifi, y el firewall del equipo |
| No deja compartir la ubicación | Se abrió con `http://`. Usa la dirección `https://` |
| El administrador no se crea | `ADMIN_CONTRASENA` necesita 10 caracteres o más |
| No se encuentran direcciones | Falta la clave de Google, o se agotó el límite diario (`GOOGLE_LIMITE_DIARIO`) |
