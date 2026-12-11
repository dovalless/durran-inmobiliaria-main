import { useEffect, useState } from 'react';
import {
  AnalyticsPeriod,
  AdminAnalyticsPayload,
  fetchAdminAnalytics,
} from '../../lib/admin-analytics';

/**
 * Hook compartido del Centro de Mando: carga /api/admin-analytics para una
 * sección con su selector de rango y reintento. Cada sección que lo usa hace
 * UNA lectura (solo se monta la sección activa, así no hay fetch redundante).
 */
export function useAdminAnalytics(initial: AnalyticsPeriod = 30) {
  const [period, setPeriod] = useState<AnalyticsPeriod>(initial);
  const [data, setData] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchAdminAnalytics(period)
      .then((d) => {
        if (!alive) return;
        setData(d);
      })
      .catch((e: Error) => {
        if (!alive) return;
        setError(e?.message || 'Error al cargar los datos.');
        setData(null);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period, refresh]);

  const retry = () => setRefresh((r) => r + 1);

  return { period, setPeriod, data, loading, error, retry };
}