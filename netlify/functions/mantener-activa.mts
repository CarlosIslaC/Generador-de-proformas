// Consulta la base una vez al día para que Supabase no la pause por falta de uso
// (el plan gratis la pausa tras 7 días sin actividad).
// Usa la clave publishable, que es pública, y la función public.ping() (un "select 1"
// que no expone datos): la consulta llega a la base y cuenta como actividad.

const SUPABASE_URL = 'https://rqxnrplkbctcicaozgrt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C5mu2SE6VR3yZZ9R8YqYQg_7C_Ff_CT';

export default async () => {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ping`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: '{}',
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
