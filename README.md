# Generador de proformas · Metálicas Pairazaman

App web para registrar clientes, crear proformas, guardarlas en una base de datos (Supabase) e imprimirlas con el diseño de la empresa.

## Qué hace

- **Clientes**: se registran desde la pestaña Clientes o directamente en la proforma (botón **+ Registrar cliente**). Al hacer una proforma escribes el nombre o el DNI y se llenan sus datos solos.
- **Historial en la misma proforma**: al elegir un cliente aparece su historial. Eliges la que más se parezca con **Usar como plantilla** o empiezas con **+ Proforma nueva**. También puedes buscar plantillas en las proformas de todos los clientes.
- **Plantillas, no ediciones**: una proforma guardada no se modifica. Al usarla como plantilla se copia en una proforma nueva, que sale con **otro número**. La pestaña Historial sigue disponible para buscar, ver y reimprimir.
- **Proformas**: se guardan los datos (no imágenes), cada una con su número correlativo (N.° 00001, 00002…).
- **Imprimir**: imprime la hoja A4 (o "Guardar como PDF" desde el diálogo de impresión).
- Si se cierra el navegador sin guardar, el borrador se recupera al volver.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `index.html` | La app |
| `css/app.css` | Estilos de la app y de la hoja impresa |
| `js/app.js` | Lógica (clientes, proformas, historial, impresión) |
| `js/config.js` | Conexión a Supabase y datos fijos de la empresa |
| `supabase/schema.sql` | Tablas y seguridad de la base de datos |
| `diseno-original.html`, `Proforma Metalicas Pairazaman.dc.html` | El diseño estático original (referencia) |

## Conectar la base de datos (una sola vez)

1. En [supabase.com](https://supabase.com) crea un proyecto (por ejemplo `proformas`).
2. Abre **SQL Editor**, pega todo `supabase/schema.sql` y ejecútalo.
3. En **Project Settings → API** copia la *Project URL* y la clave *publishable* (o *anon*) y pégalas en `js/config.js`.
4. Abre la app, escribe tu correo y una contraseña y pulsa **Crear cuenta con estos datos**. Si Supabase pide confirmar el correo, confírmalo y luego inicia sesión.

La clave publishable es pública a propósito: la protección está en las reglas RLS de `schema.sql`, que hacen que cada cuenta solo vea y modifique sus propios clientes y proformas. Cualquiera puede crear una cuenta y empezar a usarla al instante; la numeración de proformas es propia de cada cuenta.

## Probar en tu computadora

Por usar módulos JS, ábrela desde un servidor y no con doble clic:

```bash
python3 -m http.server 8000
```

y entra a <http://localhost:8000>. También se puede publicar tal cual en Netlify o GitHub Pages.

## Publicación

La app es estática: funciona igual en **GitHub Pages** (https://carlosislac.github.io/Generador-de-proformas/) y en Netlify. El botón «Reactivar base de datos» solo funciona en Netlify (usa una función); en GitHub Pages la base se reactiva sola con GitHub Actions.

## Si la base de datos se pausa

El plan gratis de Supabase pausa la base tras 7 días sin uso. **Los datos no se borran**: solo quedan apagados hasta que se reactiva.

- `.github/workflows/mantener-base.yml` (GitHub Actions, gratis) consulta la base cada hora para que no se pause y, si está en pausa, la reactiva sola. Para que pueda reactivarla necesita el secreto **`SUPABASE_ACCESS_TOKEN`** en GitHub: **Settings → Secrets and variables → Actions → New repository secret**.
- `netlify/functions/mantener-activa.mts` hace la consulta diaria desde Netlify.
- Si aun así se pausa, la app muestra arriba el aviso **«La base de datos está en pausa»** con el botón **Reactivar base de datos**. Cualquier usuario puede pulsarlo; tarda de 3 a 10 minutos y muestra una barra con el porcentaje aproximado de avance.
- El botón usa `netlify/functions/reactivar-base.mts`, que necesita la variable de entorno **`SUPABASE_ACCESS_TOKEN`** en Netlify:
  1. En Supabase: **Account → Access Tokens** (supabase.com/dashboard/account/tokens) → *Generate new token*.
  2. En Netlify: **Project configuration → Environment variables → Add a variable**: nombre `SUPABASE_ACCESS_TOKEN`, valor el token, alcance que incluya **Functions**.
  3. Vuelve a desplegar (Deploys → Trigger deploy).

  El token da acceso a tu cuenta de Supabase: guárdalo solo en Netlify, nunca en el código.
