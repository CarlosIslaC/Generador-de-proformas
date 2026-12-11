// Configuración de la app.
// SUPABASE_URL y SUPABASE_KEY salen del panel de Supabase:
//   Project Settings → API → Project URL y la clave "publishable" (o "anon").
// Esa clave es pública: los datos están protegidos por las políticas RLS
// de supabase/schema.sql (solo correos en la tabla usuarios_permitidos).
export const SUPABASE_URL = 'https://rqxnrplkbctcicaozgrt.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_C5mu2SE6VR3yZZ9R8YqYQg_7C_Ff_CT';

// Datos fijos de la empresa que salen en cada proforma.
export const EMPRESA = {
  nombre: 'Metálicas Pairazaman',
  lema: 'Diseño · Fabricación · Mantenimiento',
  descripcion: 'Fabricación, montaje y mantenimiento de estructuras en general',
  especialidad: 'Carpintería metálica · Acero inoxidable',
  oficina: 'Pablo Federico Llontop N.° 883 — Pacasmayo',
  ciudad: 'Pacasmayo',
  celular: '947 959 199',
  email: 'metalicaspairazaman@gmail.com',
  dniContratista: '72470722',
  logo: './pasted-1786377489535-0-msnf18la-vxhg.png',
};

export const NOTA_TOTAL_POR_DEFECTO =
  'Incluye fabricación, materiales, montaje e instalación según la descripción técnica.';
