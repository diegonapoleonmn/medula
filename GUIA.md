# Cómo poner la web en línea

Te toma unos 30 minutos la primera vez. No necesitas programar.

## 0. Probarla en tu computadora (modo demo)
1. Abre una terminal en esta carpeta y escribe: `python3 -m http.server 8000`
2. Entra a http://localhost:8000 y crea un usuario (en demo cualquier correo sirve).
3. En modo demo todo se guarda solo en ese navegador. Sale una franja amarilla que lo dice.
4. La cuenta nueva empieza en la versión gratis (60 preguntas de muestra). En **Desbloquear** el botón "Simular pago (demo)" desbloquea todo sin cobrar nada, para que veas cómo queda.

## 1. Crear el proyecto en Supabase
1. Entra a https://supabase.com, crea una cuenta y luego **New project** (plan gratis). Elige una región cercana (São Paulo) y guarda la contraseña de la base de datos.
2. Cuando termine de crearse, ve a **SQL Editor** → **New query**.
3. Abre `supabase/schema.sql`, copia todo, pégalo y presiona **Run**. Debe decir "Success".
   Si ya lo habías corrido antes de esta versión, córrelo de nuevo (no borra nada) y luego corre también esta línea para activar el cobro: `update public.app_settings set require_access = true;`
4. Haz lo mismo con cada archivo `supabase/seed_01.sql`, `seed_02.sql`, … en orden. Esto sube las preguntas, simulacros y resúmenes. Si alguna vez actualizo las preguntas, solo vuelves a correr los seeds nuevos; no se duplica nada.

## 2. Ajustar el inicio de sesión
1. **Authentication** → **Sign In / Providers**: deja activado **Email**.
2. **Confirm email**: si lo dejas activado, cada persona debe confirmar su correo antes de entrar (más seguro, pero el correo gratis de Supabase envía pocos por hora). Para la preventa puedes desactivarlo y activarlo después.
3. **Authentication** → **URL Configuration** → **Site URL**: pon la dirección de tu web en GitHub Pages (paso 4), por ejemplo `https://tuusuario.github.io/medula/`. Agrégala también en **Redirect URLs**. Sin esto, los enlaces de "olvidé mi contraseña" no vuelven a tu web.

## 3. Conectar la web con Supabase
1. En Supabase: **Project Settings** → **API** (o **Data API**). Copia **Project URL** y la clave **anon public**.
2. Abre `js/config.js` y pega:
   - `SUPABASE_URL = 'https://xxxx.supabase.co'`
   - `SUPABASE_ANON_KEY = 'eyJ...'`
   La clave anon es pública por diseño: lo que protege el banco son las reglas del paso 1 (solo usuarios con cuenta lo pueden leer).
3. Ahí mismo puedes cambiar `BRAND` (el nombre) y `NEXT_EXAM_DATE` (la fecha del próximo ENAM, para la cuenta regresiva).

## 4. Publicar en GitHub Pages
1. En GitHub crea un repositorio nuevo (por ejemplo `medula`).
2. Sube los archivos de esta carpeta **menos** `data/questions.json` y los `supabase/seed_*.sql`: esos tienen el banco completo y el repositorio es público. Si usas git, el archivo `.gitignore` ya los deja fuera. Si subes con el botón "Add file → Upload files" de la web de GitHub, no los arrastres.
3. En el repositorio: **Settings** → **Pages** → **Source: Deploy from a branch** → rama `main`, carpeta `/ (root)` → **Save**.
4. En uno o dos minutos te da la dirección (`https://tuusuario.github.io/medula/`). Ponla en Supabase (paso 2.3).

## 5. Probar
1. Abre la dirección, crea tu usuario y haz un bloque corto.
2. Entra desde otro navegador o el celular con el mismo usuario: tu progreso debe aparecer.
3. Los reportes de error que manden los usuarios quedan en Supabase → **Table Editor** → `reports`.

## 6. Cobrar con Mercado Pago (la cuenta se desbloquea sola)
Cómo funciona: crear cuenta es gratis y da una muestra de 60 preguntas y 9 resúmenes. El botón **Desbloquear** lleva a la página de pago de Mercado Pago. Cuando el pago se aprueba, Mercado Pago avisa a tu Supabase, la función revisa el pago directamente con Mercado Pago y activa la cuenta hasta la fecha que pongas. La persona vuelve a la web y ya tiene todo, sin que tú hagas nada.

1. **Crea la aplicación en Mercado Pago.** Entra a https://www.mercadopago.com.pe/developers con tu cuenta de Mercado Pago → **Tus integraciones** → **Crear aplicación** → elige pagos online con **Checkout Pro**.
2. **Copia el Access Token de prueba** (en **Credenciales de prueba**). Con ese no se cobra dinero real.
3. **Sube la función a Supabase.** En Supabase: **Edge Functions** → **Deploy a new function** → **Via Editor**. Ponle de nombre exactamente `mercadopago`, borra el ejemplo, pega todo el archivo `supabase/functions/mercadopago/index.ts` y presiona **Deploy**.
4. **Apaga "Verify JWT" en esa función** (en los ajustes de la función, "Enforce JWT verification" o "Verify JWT" → apagado). Mercado Pago no tiene cuenta en tu web, así que si queda prendido sus avisos se rechazan. La función revisa ella misma quién es cada usuario.
5. **Pon los secretos.** **Edge Functions** → **Secrets** → agrega:
   - `MP_ACCESS_TOKEN` = el Access Token de prueba
   - `SITE_URL` = la dirección de tu web, por ejemplo `https://tuusuario.github.io/medula/`
   - `PRICE_PEN` = `49` (el precio que se cobra; si lo cambias, cambia también `PRICE_LABEL` en `js/config.js`)
   - `ACCESS_UNTIL` = hasta cuándo vale el acceso, por ejemplo `2027-04-30T23:59:59-05:00` (ponlo unos días después del próximo ENAM)
   - `APP_NAME` = `Médula` (el nombre que sale en Mercado Pago)
   El access token nunca va en `js/config.js` ni en GitHub: solo aquí.
6. **Pruébalo.** En tu web crea una cuenta nueva → **Desbloquear** → **Pagar con Mercado Pago**. Paga con una cuenta compradora de prueba y una tarjeta de prueba (Mercado Pago las da en **Tus integraciones** → **Cuentas de prueba** y en su documentación de "tarjetas de prueba"). Al volver a tu web debe decir "¡Listo, ya tienes acceso completo!". En Supabase → **Table Editor** verás el pago en `payments` y el acceso en `access`.
7. **Para cobrar de verdad:** cambia `MP_ACCESS_TOKEN` por el **Access Token de producción** (empieza con `APP_USR-`). Mercado Pago puede pedirte completar datos de tu cuenta (por ejemplo RUC o datos del negocio) antes de darte las credenciales de producción.
8. **Opcional, más seguro:** en Mercado Pago → tu aplicación → **Webhooks**, pon como URL `https://TU-PROYECTO.supabase.co/functions/v1/mercadopago`, marca el evento **Pagos**, y copia la **clave secreta** al secreto `MP_WEBHOOK_SECRET`. Así la función también verifica la firma de cada aviso.

Detalles:
- Si un pago queda **pendiente** (por ejemplo pago en efectivo), la cuenta se activa sola cuando Mercado Pago lo apruebe.
- Si haces un **reembolso** desde Mercado Pago, ese acceso se quita solo.
- **Dar acceso a mano** (por ejemplo a un amigo tester): **Table Editor** → `access` → **Insert row** con su `user_id` (está en Authentication → Users), `exam` = `enam` y `valid_until`.
- **Preguntas ocultas:** las 253 con "clave por verificar" (251 de la revisión inicial y 2 de la reescritura profunda) están en la base pero ocultas (columna `hidden` en la tabla `items`), así que salen 1467 preguntas activas. Cuando revises una y esté bien, ábrela en **Table Editor** → `items`, cambia `hidden` a `false` y ya aparece en bloques y simulacros. Si prefieres, mándame la lista de las que revisaste y te armo los archivos actualizados (también les quito la etiqueta "clave por verificar"). Si subes una nueva, cambia también el número en `CATALOG` de `js/config.js`.
- **Abrir todo gratis por un tiempo:** en `app_settings` cambia `require_access` a `false`. Vuelve a `true` para cobrar.
