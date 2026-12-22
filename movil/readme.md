# Mis Finanzas (Android)

App móvil de finanzas personales para familia y amigos. Usa la misma API, los mismos usuarios y la
misma base de datos que la web (la raíz de este repositorio); nunca se conecta directo a MongoDB.

- API: <https://finanza-inky-eight.vercel.app>
- Usuarios: Clerk (instancia de desarrollo)

## Ponerla en marcha (una sola vez)

1. **En <https://dashboard.clerk.com>:**
   - **Native applications:** activa *Native API* y agrega la app Android con *namespace* y
     *package name* `com.cesarreyna.misfinanzas`.
   - **Restrictions:** crea primero tu usuario y después elige *Restricted* (solo invitación).
2. **Invitar:** **Users → Invitations**, con el correo de cada persona. Aceptan la invitación,
   crean su cuenta y entran en la app con ella.

## Generar el instalable

```bash
npm install
npm run apk        # crea dist/MisFinanzas.apk
```

Necesita el SDK de Android y un JDK 17 (se busca en `JAVA_HOME` o en `~/.jdks`). La primera vez
tarda varios minutos.

Manda `dist/MisFinanzas.apk` a cada persona. Al abrirlo, Android pide permitir instalar apps de
ese origen.

> **Guarda una copia de `credentials/`** fuera de esta PC. Sin esa clave, una versión nueva no se
> puede instalar encima de la anterior.

Para una versión nueva: sube `version` y `android.versionCode` en `app.json` y repite `npm run apk`.

## Límites de la configuración actual

- La instancia de *desarrollo* de Clerk admite **100 usuarios** y Clerk no la recomienda para uso
  real. La de *producción* exige un dominio propio.
- Los usuarios de desarrollo no pasan solos a producción: cambian de identificador y sus datos
  quedarían sin dueño. Si vas a comprar dominio, hazlo **antes** de invitar a la gente.
- El nivel gratuito de MongoDB Atlas (M0) no hace copias de seguridad automáticas.

## Desarrollo

`.env.local` (ver `.env.example`) apunta a la API real. Para trabajar con datos ficticios:

```
EXPO_PUBLIC_DEMO=1
EXPO_PUBLIC_API_URL=http://localhost:5174
```

```bash
cd .. && npm install && npm run dev:e2e   # backend en memoria
npm run emulador                                  # en movil/, déjalo abierto
npm run android                                   # abre la app con Expo Go
```

El modo de prueba no existe en el APK.

| Comando | Qué hace |
|---|---|
| `npm run typecheck` | Revisa los tipos. |
| `npm run lint` | Revisa el estilo y errores comunes. |
| `npm run sync:shared` | Vuelve a copiar la lógica de negocio desde `../shared`. |

```
src/app/      Pantallas (cada archivo es una ruta)
src/ui/       Componentes, teclado numérico, íconos y colores
src/lib/      Cliente de la API, sesión y consultas
src/shared/   Generado desde la web: no editar aquí
```

## Lo que aún no tiene

Uso sin conexión, bloqueo con huella, recordatorios de pago, editar movimientos o sueldo,
transferencias entre cuentas, reportes y exportar datos. Parte de esto se puede hacer en la web.
