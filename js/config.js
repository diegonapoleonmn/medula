// Ajustes de la web. Cambia solo estos valores.
export const BRAND = 'Médula';           // nombre de la marca (aparece en todo el sitio)
export const EXAM = 'enam';              // examen que muestra esta web
export const EXAM_LABEL = 'ENAM';
export const SUPABASE_URL = 'https://zjwbtsqzazxvbdiiujsx.supabase.co';          // vacío = modo demo (todo se guarda en este navegador)
export const SUPABASE_ANON_KEY = 'sb_publishable_gTY9Q0Ly19xMtpzu3SUlJQ_sucCLcFc';     // la "anon public key" de Supabase
export const NEXT_EXAM_DATE = '';        // ej. '2027-03-21T08:00:00-05:00'; vacío = no se muestra la cuenta regresiva
export const REQUIRE_ACCESS = true;      // solo para el modo demo: true = muestra la versión gratis y el pago simulado (en Supabase lo decide app_settings)
export const PRICE_LABEL = 'S/ 39';      // precio normal que se muestra (el que se cobra lo decide la función de Supabase: PRICE_PEN)
export const LAUNCH_PRICE_LABEL = 'S/ 29';             // precio de lanzamiento (en la función: LAUNCH_PRICE_PEN, por defecto 29)
export const LAUNCH_UNTIL = '2027-01-06T23:59:59-05:00'; // hasta cuándo se muestra; después la web pasa sola a PRICE_LABEL
export const ACCESS_LABEL = 'hasta el próximo ENAM';
export const CATALOG = { simulacros: 4 };  // lo que trae el acceso completo (no se muestra el número de preguntas del banco)
export const AI_GEN = true;              // la función `generar` está activa: el recorrido y la compra prometen que los repasos nunca repiten la pregunta
export const WHATSAPP = '51983855625';   // plan B para pagar (Yape): abre el chat con un mensaje listo; el número no se muestra en la página
export const SUPPORT_CONTACT = '';       // correo o WhatsApp de soporte (opcional)
