import React, { useState, useEffect } from 'react';
import { Calculator, DollarSign, RefreshCw } from 'lucide-react';

export const LoanCalculator: React.FC = () => {
  const [price, setPrice] = useState<number>(500000);
  const [displayPrice, setDisplayPrice] = useState<string>('500,000.00');

  const [term, setTerm] = useState<number>(20);
  const [isMonths, setIsMonths] = useState<boolean>(false);
  const [rate, setRate] = useState<number>(6.5);
  const [downPaymentPercent, setDownPaymentPercent] = useState<number>(20);
  const [currency, setCurrency] = useState<'USD' | 'DOP'>('USD');

  // Actualizar el displayPrice cuando el precio numérico cambia externamente (o al inicio)
  useEffect(() => {
    setDisplayPrice(price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }, [price]);

  const months = Math.max(1, isMonths ? term : term * 12);
  const downPayment = Math.round(price * (downPaymentPercent / 100));
  const principal = Math.max(0, price - downPayment);
  const monthlyRate = rate / 100 / 12;

  const monthlyPayment =
    monthlyRate === 0
      ? principal / months
      : (principal * monthlyRate * Math.pow(1 + monthlyRate, months)) / (Math.pow(1 + monthlyRate, months) - 1);

  const totalPaid = monthlyPayment * months;
  const totalInterest = Math.max(0, totalPaid - principal);

  const formatNumber = (num: number, decimals: number = 0) => {
    return num.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  };

  return (
    <div className="bg-white/70 backdrop-blur-xl p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-2xl max-w-2xl mx-auto text-slate-900">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <div className="bg-[#0214a4] p-3 rounded-2xl text-white shadow-lg shadow-[#0214a4]/20">
            <Calculator size={24} />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Simulador DURÁN</h2>
            <p className="text-xs sm:text-sm text-slate-500 font-medium">Calculadora de financiamiento</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCurrency(currency === 'USD' ? 'DOP' : 'USD')}
          className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-all active:scale-95"
        >
          <RefreshCw size={14} />
          {currency}
        </button>
      </div>

      <div className="space-y-6">
        {/* Precio de la Propiedad (Manual, Formateado) */}
        <div>
          <label className="block text-sm font-bold text-slate-800 mb-2 flex items-center gap-1.5">
            <DollarSign size={16} className="text-[#0214a4]" />
            Precio de la Propiedad ({currency})
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-base pointer-events-none">
              {currency === 'USD' ? '$' : 'RD$'}
            </span>
            <input
              type="text"
              value={displayPrice}
              onChange={(e) => {
                const rawValue = e.target.value.replace(/[^0-9.]/g, '');
                setDisplayPrice(rawValue); // Permitir que el usuario escriba libremente
                const numericValue = parseFloat(rawValue) || 0;
                setPrice(numericValue);
              }}
              onBlur={() => {
                // Formatear al salir del campo
                setDisplayPrice(price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
              }}
              placeholder={`Ej. ${currency === 'USD' ? '350000.00' : '20000000.00'}`}
              className="w-full pl-16 pr-4 py-3 bg-white border border-slate-300 rounded-2xl font-bold text-slate-900 text-lg shadow-inner focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all"
            />
          </div>
        </div>

        {/* Plazo */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="text-sm font-bold text-slate-800">
              Plazo:
              <span className="text-[#0214a4] font-extrabold ml-1">
                {term} {isMonths ? 'meses' : term === 1 ? 'año' : 'años'}
              </span>
            </label>
            <button
              type="button"
              onClick={() => {
                if (isMonths) {
                  const newYears = Math.max(1, Math.min(30, Math.round(term / 12)));
                  setIsMonths(false);
                  setTerm(newYears);
                } else {
                  const newMonths = Math.max(12, Math.min(360, term * 12));
                  setIsMonths(true);
                  setTerm(newMonths);
                }
              }}
              className="text-xs font-bold px-3 py-1.5 bg-[#0214a4] text-white rounded-xl hover:bg-[#0214a4]/90 active:scale-95 transition-all shadow-sm"
            >
              Cambiar a {isMonths ? 'Años' : 'Meses'}
            </button>
          </div>
          <input
            type="range"
            min={isMonths ? 12 : 1}
            max={isMonths ? 360 : 30}
            step="1"
            value={term}
            onChange={(e) => setTerm(Number(e.target.value))}
            className="w-full h-2.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#0214a4]"
          />
        </div>

        {/* Tasa Anual */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="text-sm font-bold text-slate-800">Tasa Anual Estimada</label>
            <span className="text-sm font-extrabold text-[#0214a4]">{rate}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="w-full h-2.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#0214a4]"
          />
        </div>

        {/* Cuota Inicial */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="text-sm font-bold text-slate-800">
              Cuota Inicial ({downPaymentPercent}%):
            </label>
            <span className="text-sm font-extrabold text-[#0214a4]">
              {currency === 'USD' ? '$' : 'RD$'}
              {formatNumber(downPayment)}
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={downPaymentPercent}
            onChange={(e) => setDownPaymentPercent(Number(e.target.value))}
            className="w-full h-2.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#0214a4]"
          />
        </div>
      </div>

      {/* Resultados */}
      <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="bg-[#0214a4]/5 border border-[#0214a4]/20 p-4 rounded-2xl">
          <p className="text-xs text-slate-500 font-semibold mb-1">Cuota mensual estimada</p>
          <p className="text-2xl font-black text-[#0214a4]">
            {currency === 'USD' ? '$' : 'RD$'}
            {formatNumber(monthlyPayment, 2)}
          </p>
        </div>

        <div className="bg-slate-100/80 border border-slate-200/60 p-4 rounded-2xl">
          <p className="text-xs text-slate-500 font-semibold mb-1">Cuota inicial requerida</p>
          <p className="text-xl font-black text-slate-900">
            {currency === 'USD' ? '$' : 'RD$'}
            {formatNumber(downPayment, 2)}
          </p>
        </div>

        <div className="bg-slate-100/80 border border-slate-200/60 p-4 rounded-2xl">
          <p className="text-xs text-slate-500 font-semibold mb-1">Principal financiado</p>
          <p className="text-xl font-black text-slate-900">
            {currency === 'USD' ? '$' : 'RD$'}
            {formatNumber(principal, 2)}
          </p>
        </div>

        <div className="bg-slate-100/80 border border-slate-200/60 p-4 rounded-2xl">
          <p className="text-xs text-slate-500 font-semibold mb-1">Total en intereses</p>
          <p className="text-xl font-black text-slate-900">
            {currency === 'USD' ? '$' : 'RD$'}
            {formatNumber(totalInterest, 2)}
          </p>
        </div>
      </div>
    </div>
  );
};
