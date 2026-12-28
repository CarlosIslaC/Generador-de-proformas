// Reactiva la base de datos de Supabase cuando está en pausa.
// El plan gratis de Supabase la pausa tras varios días sin uso.
//   GET  /api/reactivar-base  → { estado }  (ACTIVE_HEALTHY, INACTIVE, COMING_UP, RESTORING…)
//   POST /api/reactivar-base  → si está en pausa, pide reactivarla
// Necesita la variable de entorno SUPABASE_ACCESS_TOKEN en Netlify (token personal de
// Supabase: supabase.com/dashboard/account/tokens). Nunca va en el código ni en la página.
// Solo puede reactivar ESTE proyecto: no recibe parámetros del navegador.

const PROYECTO = 'rqxnrplkbctcicaozgrt';
const EN_PAUSA = new Set(['INACTIVE', 'PAUSED']);

const json = (datos: unknown, status = 200) =>
  Response.json(datos, { status, headers: { 'cache-control': 'no-store' } });

export default async (req: Request) => {
  const token = Netlify.env.get('SUPABASE_ACCESS_TOKEN');
  if (!token) {
    return json(
      {
        error: 'falta_token',
        mensaje: 'Falta configurar SUPABASE_ACCESS_TOKEN en Netlify. Avisa al administrador.',
      },
      503,
    );
  }

  const api = `https://api.supabase.com/v1/projects/${PROYECTO}`;
  const cabeceras = { Authorization: `Bearer ${token}` };

  const r = await fetch(api, { headers: cabeceras });
  if (!r.ok) {
    return json({ error: 'supabase', mensaje: `Supabase respondió ${r.status} al consultar el estado.` }, 502);
  }
  const { status } = (await r.json()) as { status: string };

  if (req.method === 'POST' && EN_PAUSA.has(status)) {
    const rr = await fetch(`${api}/restore`, { method: 'POST', headers: cabeceras });
    if (!rr.ok) {
      const detalle = (await rr.text()).slice(0, 300);
      return json({ error: 'restore', estado: status, mensaje: `Supabase no dejó reactivarla (${rr.status}): ${detalle}` }, 502);
    }
    return json({ estado: 'RESTORING' });
  }

  return json({ estado: status });
};

export const config = {
  path: '/api/reactivar-base',
  method: ['GET', 'POST'],
};
