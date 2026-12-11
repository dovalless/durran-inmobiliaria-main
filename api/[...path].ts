/**
 * Única Vercel Function del proyecto.
 *
 * El catch-all conserva cada URL pública existente (/api/*), incluidos los
 * endpoints del panel, IA, emails y los cron jobs. Así no hay una Function
 * por endpoint y se respeta el máximo de 12 Functions del plan Hobby.
 */
import app from '../server';

export default app;
