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
Cómo funciona: entrar sin cuenta o crear cuenta es gratis y da una muestra de 60 preguntas. El botón **Desbloquear** crea una *order* de Mercado Pago (Checkout Pro vía **API de Orders**) y lleva a su página de pago. Cuando el pago se aprueba, la función revisa la order directamente con Mercado Pago y activa la cuenta hasta la fecha que pongas. La persona vuelve a la web y ya tiene todo, sin que tú hagas nada.

1. **Crea la aplicación en Mercado Pago.** Entra a https://www.mercadopago.com.pe/developers con tu cuenta → **Tus integraciones** → **Crear aplicación** → pagos online → **Checkout Pro** → cuando pregunte la API, elige **API de Orders** (no Preferences).
2. **Copia el Access Token de prueba** (en **Credenciales de prueba**). Con ese no se cobra dinero real.
3. **Sube la función a Supabase.** **Edge Functions** → **Deploy a new function** → **Via Editor**. Nombre exactamente `mercadopago`, borra el ejemplo, pega todo `supabase/functions/mercadopago/index.ts` → **Deploy**. Si ya la tenías, ábrela, reemplaza todo el código por el nuevo y vuelve a desplegar.
4. **Apaga "Verify JWT" en esa función** (en sus ajustes, "Enforce JWT verification" o "Verify JWT" → apagado). Mercado Pago no tiene cuenta en tu web, así que si queda prendido sus avisos se rechazan. La función revisa ella misma quién es cada usuario.
5. **Pon los secretos.** **Edge Functions** → **Secrets** → agrega:
   - `MP_ACCESS_TOKEN` = el Access Token de prueba
   - `SITE_URL` = la dirección de tu web, por ejemplo `https://tuusuario.github.io/medula/`
   - `PRICE_PEN` = `39` (el precio normal; si lo cambias, cambia también `PRICE_LABEL` en `js/config.js`)
   - Precio de lanzamiento: la función cobra **S/ 29 hasta el 6 de enero de 2027 a las 23:59 (Lima)** y después S/ 39 sola. No hace falta ningún secreto para eso. Para cambiarlo: `LAUNCH_PRICE_PEN` (por defecto 29) y `LAUNCH_UNTIL` (por defecto `2027-01-06T23:59:59-05:00`), y en `js/config.js` `LAUNCH_PRICE_LABEL` y `LAUNCH_UNTIL`. Una compra hecha antes del cierre que Mercado Pago acredite después igual da acceso.
   - `ACCESS_UNTIL` = hasta cuándo vale el acceso, por ejemplo `2027-04-30T23:59:59-05:00` (ponlo unos días después del próximo ENAM)
   - `APP_NAME` = `Médula` (el nombre que sale en Mercado Pago)
   El access token nunca va en `js/config.js` ni en GitHub: solo aquí.
6. **Configura el aviso (webhook).** Con la API de Orders la dirección del aviso no va en el código: va en el panel. En Mercado Pago → tu aplicación → **Webhooks** (configurar notificaciones) → modo **Prueba** → URL `https://TU-PROYECTO.supabase.co/functions/v1/mercadopago` → marca el evento **Order (Mercado Pago)** → **Guardar**. Copia la **clave secreta** que aparece y ponla en Supabase como secreto `MP_WEBHOOK_SECRET`. Sin este paso igual funciona cuando la persona vuelve a tu web, pero los pagos pendientes (por ejemplo en efectivo) y los reembolsos no se actualizarían solos.
7. **Pruébalo.** En tu web crea una cuenta nueva → **Desbloquear** → **Pagar con Mercado Pago**. Paga con una **cuenta compradora de prueba** y una tarjeta de prueba (Mercado Pago las da en **Tus integraciones** → **Cuentas de prueba** y en su documentación de tarjetas de prueba). Al volver a tu web debe decir "¡Listo, ya tienes acceso completo!". En Supabase → **Table Editor** verás la order en `payments` (su id empieza con `ORD`) y el acceso en `access`. En el panel de Webhooks de Mercado Pago también puedes usar **Simular notificación**.
8. **Para cobrar de verdad:** cambia `MP_ACCESS_TOKEN` por el **Access Token de producción** y en **Webhooks** configura también el modo **Producción** con la misma URL y el evento **Order (Mercado Pago)**; si te da otra clave secreta, actualiza `MP_WEBHOOK_SECRET`. Mercado Pago puede pedirte completar datos de tu cuenta (por ejemplo RUC o datos del negocio) antes de darte las credenciales de producción.

Detalles:
- Si un pago queda **pendiente** (por ejemplo pago en efectivo), la cuenta se activa sola cuando Mercado Pago lo apruebe.
- Si haces un **reembolso total** desde Mercado Pago (o hay un contracargo), ese acceso se quita solo. Un reembolso parcial no quita el acceso.
- **Dar acceso a mano** (por ejemplo a un amigo tester): **Table Editor** → `access` → **Insert row** con su `user_id` (está en Authentication → Users), `exam` = `enam` y `valid_until`.
- **Pago por Yape directo (plan B por WhatsApp):** la web muestra debajo del botón de pago "¿Problemas para pagar? Escríbeme y te paso mi Yape o Plin." con el botón "Escríbeme por WhatsApp", y un aviso con botón de WhatsApp si Mercado Pago rechaza el pago. El número está en `js/config.js` (`WHATSAPP`). Cuando te paguen por Yape, la persona crea su cuenta y tú corres en **SQL Editor**:
  ```sql
  insert into public.access (user_id, exam, valid_until, source)
  select id, 'enam', '2027-04-30 23:59:59-05', 'yape:manual' from auth.users where lower(email) = lower('CORREO@ejemplo.com')
  on conflict (user_id, exam) do update set valid_until = greatest(public.access.valid_until, excluded.valid_until), source = excluded.source;
  ```
  La persona recarga la página y ya tiene acceso completo.
- **Preguntas ocultas:** las 253 con "clave por verificar" (251 de la revisión inicial y 2 de la reescritura profunda) están en la base pero ocultas (columna `hidden` en la tabla `items`), así que salen 1467 preguntas activas. Cuando revises una y esté bien, ábrela en **Table Editor** → `items`, cambia `hidden` a `false` y ya aparece en bloques y simulacros. Si prefieres, mándame la lista de las que revisaste y te armo los archivos actualizados (también les quito la etiqueta "clave por verificar"). Si subes una nueva, cambia también el número en `CATALOG` de `js/config.js`.
- **Abrir todo gratis por un tiempo:** en `app_settings` cambia `require_access` a `false`. Vuelve a `true` para cobrar.

## 7. Preguntas generadas con IA: los repasos nunca repiten la pregunta

Con acceso pagado, **una persona nunca ve dos veces la misma pregunta del banco**. Cuando el modelo de olvido decide que toca repasar algo que ya vio, el repaso llega como una **pregunta hermana**: mismo concepto, otro paciente y otro caso, con alternativas, explicación, trampa, tip y "para recordar" cuando ayudan, creada con Claude solo para esa persona. Su respuesta cuenta en la memoria de la pregunta original. Si falla o adivina la hermana, el concepto vuelve más pronto y llega otra hermana nueva; la cadena sigue mientras el modelo pida repasos (y se corta cuando lo domina).

- Las hermanas se piden **por adelantado**: al terminar un bloque y al abrir el Inicio, la web pide hermanas de lo que será repaso en el próximo día y medio, así casi siempre hay una lista.
- **Si no hay hermana lista** (aún se está creando, sin saldo, error o tope diario), ese repaso **se salta** y entra en un bloque siguiente. Nunca se repite la original.
- **Practicar por tema** sigue la misma regla: lo ya visto llega como hermana nueva; si todavía no hay, se pide y la práctica sale con las que haya (avisa).
- **Versión gratis y modo prueba:** no tienen IA, así que el repaso es la misma pregunta (la muestra es pequeña). El recorrido y la página de compra lo prometen "con el acceso completo".
- Los simulacros son exámenes fijos: si alguien rehace uno, ve las mismas preguntas.
- En la tabla no cambia nada: la primera hermana se guarda con `source_id` = id de la pregunta y las siguientes como `id~1`, `id~2`… (tope de seguridad de 50 por pregunta).

1. **Crea la tabla.** Supabase → **SQL Editor** → pega todo `supabase/gen_items.sql` → **Run**. (Ya viene también al final de `schema.sql`.)
2. **Crea tu cuenta de API de Anthropic** en la consola de Anthropic (platform.claude.com). Es distinta de tu cuenta de claude.ai.
3. **Recarga saldo.** En la consola → **Billing**, carga un monto pequeño (por ejemplo US$5). Te recomiendo poner un **límite de gasto mensual** en la misma página.
4. **Crea una API key.** Consola → **API keys** → **Create key**. Cópiala (empieza con `sk-ant-`); solo se muestra una vez.
5. **Ponla como secreto.** Supabase → **Edge Functions** → **Secrets** → agrega `ANTHROPIC_API_KEY` = tu clave. Opcional: `DAILY_GEN_CAP` = preguntas por usuario por día (por defecto 100). La clave nunca va en `js/config.js` ni en GitHub.
6. **Sube la función.** **Edge Functions** → **Deploy a new function** → **Via Editor** → nombre exactamente `generar` → pega todo `supabase/functions/generar/index.ts` → **Deploy**. A esta **déjale prendido "Verify JWT"** (solo la usan usuarios con sesión).
7. **Pruébala.** Con una cuenta con acceso, termina un Bloque estándar con algunos errores. Uno o dos minutos después vuelve al Inicio: en Supabase → **Table Editor** → `gen_items` deben aparecer las nuevas, y cuando esas preguntas vuelvan como repaso, llegan como preguntas nuevas con la etiqueta "Generada por IA".

**Cada vez que cambie `supabase/functions/generar/index.ts` hay que volver a pegarlo** en **Edge Functions** → `generar` → **Code** → **Deploy** (la web no la actualiza sola).

Costo aproximado (modelo Claude Haiku 5.5, US$0.10 por millón de tokens de entrada y US$0.50 por millón de salida): unos **US$0.002 por pregunta generada** (~2 000 tokens de entrada y ~3 000 de salida). Con US$5 salen unas 2 500 preguntas. El tope por usuario al día es 100 (`DAILY_GEN_CAP`), unos US$0.20 diarios como máximo; si alguien lo alcanza, sus repasos restantes de ese día se saltan sin que lo note.

Detalles:
- Las generadas solo las ve el usuario que las originó. Las que se reportan llegan a la tabla `reports` con un id que empieza con `g-`.
- Si la API falla (sin saldo, clave mala), la función se detiene; los repasos se saltan hasta que vuelva a funcionar. Revisa los registros en **Edge Functions** → `generar` → **Logs** y el saldo en la consola de Anthropic.
- `AI_GEN = true` en `js/config.js` hace que el recorrido y la página de compra digan "nunca repites una pregunta". Si algún día se apaga la IA, ponlo en `false`.

## 8. Prueba gratis sin cuenta

Quien abre la web sin sesión entra directo en **modo prueba**: resuelve las preguntas de muestra (las marcadas como gratis, siempre las mismas para todos) y ve su corrección completa; su avance se guarda en ese navegador. Arriba tiene **Entrar** y **Crear cuenta**; si crea su cuenta o entra, ese avance se suma a su cuenta. Para pagar sí tiene que crear cuenta.

Para activarlo: Supabase → **SQL Editor** → pega todo `supabase/prueba_sin_cuenta.sql` → **Run**. Ese SQL solo deja que alguien sin cuenta lea las preguntas y resúmenes marcados como gratis (y la lista de simulacros con candado); el resto del banco, el progreso y los pagos siguen cerrados. Ya viene también en `schema.sql`.

## 9. Practicar por tema

En el menú **Banco** se elige entre el Bloque estándar (recomendado) y **Practicar por tema**, donde cada persona arma su propio bloque, como el "Create Test" de UWorld: elige áreas y temas (varios a la vez), filtra por no vistas, incorrectas, marcadas o dudadas/adivinadas (también varias), decide cuántas preguntas (hasta 100) y el modo (tutor, o examen con o sin tiempo). Solo usa el banco, no los simulacros. El Bloque estándar sigue siendo lo recomendado en el Inicio.

En la versión gratis y en el modo prueba se ve el banco completo, pero solo se puede practicar con las preguntas de muestra; el resto aparece con candado. Esos números salen de `js/catalog.js` (solo títulos de temas y cuántas preguntas hay en cada uno, sin preguntas). Si cambias o activas preguntas, vuelve a generarlo con `python3 tools/catalogo.py` (necesita `data/questions.json`, que no se sube a GitHub) y súbelo.

## 10. Repasos por riesgo de olvido

No hay días fijos de repaso. Cada pregunta vista tiene una estabilidad (cuántos días tarda en bajar a 90% la probabilidad de recordarla) que se ajusta con cada respuesta: fallar o adivinar la baja; acertar dudando la sube poco; acertar seguro la sube más, y más aún si ya había pasado tiempo (curva de olvido de FSRS). El modelo de contenido la acorta en los temas que te cuestan. Cada Bloque estándar toma hasta 20% de repasos entre las vistas con más riesgo de fallarlas hoy, así que no se acumula una pila de pendientes. Una pregunta se retira de los repasos tras 3 aciertos seguros seguidos con estabilidad de 3 semanas o más. El progreso guardado con el sistema anterior se lee igual.
