// Único sitio que lee las variables de entorno. Los módulos de src/net reciben
// la URL y la clave como parámetros, así los tests no dependen de un .env.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
