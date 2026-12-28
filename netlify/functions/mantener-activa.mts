// Consulta la base una vez al día para que Supabase no la pause por falta de uso
// (el plan gratis la pausa tras 7 días sin actividad).
// Usa la clave publishable, que es pública; RLS no devuelve datos sin sesión,
// pero la consulta sí llega a la base y cuenta como actividad.

const SUPABASE_URL = 'https://rqxnrplkbctcicaozgrt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C5mu2SE6VR3yZZ9R8YqYQg_7C_Ff_CT';

export default async () => {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/proformas?select=id&limit=1`, {
      headers: { apikey: SUPABASE_KEY },
    });
    console.log('Base de datos consultada:', r.status);
  } catch (err) {
    console.error('No se pudo consultar la base de datos:', err);
  }
};

export const config = {
  // todos los días a las 13:17 UTC = 8:17 a. m. en Perú (UTC-5, sin horario de verano)
  schedule: '17 13 * * *',
};
