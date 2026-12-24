// Ajustes de la web. Cambia solo estos valores.
export const BRAND = 'Médula';           // nombre de la marca (aparece en todo el sitio)
export const EXAM = 'enam';              // examen que muestra esta web
export const EXAM_LABEL = 'ENAM';
export const SUPABASE_URL = 'https://zjwbtsqzazxvbdiiujsx.supabase.co';          // vacío = modo demo (todo se guarda en este navegador)
export const SUPABASE_ANON_KEY = 'sb_publishable_gTY9Q0Ly19xMtpzu3SUlJQ_sucCLcFc';     // la "anon public key" de Supabase
export const NEXT_EXAM_DATE = '';        // ej. '2027-03-21T08:00:00-05:00'; vacío = "fecha por confirmar"
export const REQUIRE_ACCESS = true;      // solo para el modo demo: true = muestra la versión gratis y el pago simulado (en Supabase lo decide app_settings)
export const PRICE_LABEL = 'S/ 39';      // precio que se muestra (el que se cobra se pone en la función de Supabase: PRICE_PEN)
export const ACCESS_LABEL = 'hasta el próximo ENAM';
export const CATALOG = { simulacros: 4 };  // lo que trae el acceso completo (no se muestra el número de preguntas del banco)
export const AI_GEN = true;              // la función `generar` está activa: el recorrido y la compra prometen que los repasos nunca repiten la pregunta
export const SUPPORT_CONTACT = '';       // correo o WhatsApp de soporte (opcional)
