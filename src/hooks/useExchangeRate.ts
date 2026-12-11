import { useEffect, useState } from 'react';
import { getUsdToDopRate } from '../lib/exchange-rate';
import { DOP_PER_USD } from '../lib/format';

/**
 * Tasa USD → DOP en vivo (fawazahmed0 Currency API con caché 12h).
 *
 * Expone la tasa actual para el panel del admin (indicador de tipo de cambio y
 * equivalencias USD/DOP en los campos de precio). Arranca en la tasa de
 * referencia (60) y se actualiza apenas llega la respuesta de la API, por lo
 * que nunca rompe la UI mientras carga.
 */
export function useExchangeRate(): number {
  const [rate, setRate] = useState<number>(DOP_PER_USD);

  useEffect(() => {
    let active = true;
    getUsdToDopRate().then((r) => {
      if (active) setRate(r);
    });
    return () => {
      active = false;
    };
  }, []);

  return rate;
}
