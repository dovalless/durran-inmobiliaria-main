import React from 'react';
import { X, CheckCircle, ShieldCheck, PhoneCall, Calendar, MessageSquare } from 'lucide-react';

interface QuoteSuccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  houseTitle?: string;
  calculatedPriceUSD?: number;
  houseImageUrl?: string;
}

export const QuoteSuccessModal: React.FC<QuoteSuccessModalProps> = ({
  isOpen,
  onClose,
  houseTitle,
  calculatedPriceUSD,
  houseImageUrl,
}) => {
  if (!isOpen) return null;

  const handleWhatsAppClick = () => {
    const phoneNumber = '18298530986';
    const message = `¡Hola Inmobiliaria Durán! 👋\n\nMe interesa cotizar el modelo *${houseTitle || 'Proyecto Personalizado'}*.\n${calculatedPriceUSD ? `Presupuesto de referencia: *$${calculatedPriceUSD.toLocaleString()} USD*.\n` : ''}\n${houseImageUrl ? `🖼️ *Foto del proyecto:* ${houseImageUrl}\n` : ''}Por favor, ¿podrían brindarme más información y asesoría? ¡Gracias!`;
    const encodedMessage = encodeURIComponent(message);
    window.open(`https://wa.me/${phoneNumber}?text=${encodedMessage}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-900/60 backdrop-blur-xl flex items-center justify-center p-4">
      <div
        className="w-full max-w-md crystal-glass glass-static glass-edge border-white/60 rounded-3xl text-slate-800 shadow-2xl overflow-hidden p-6 text-center space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-500/40">
          <CheckCircle className="w-8 h-8" />
        </div>

        <div>
          <h3 className="text-xl font-bold text-slate-900">¡Solicitud de Cotización Registrada!</h3>
          <p className="text-xs text-slate-600 mt-2 leading-relaxed">
            Hemos recibido tu consulta {houseTitle ? `para el modelo ${houseTitle}` : 'para tu proyecto personalizado'}.
            {calculatedPriceUSD ? ` Presupuesto de referencia: $${calculatedPriceUSD.toLocaleString()} USD.` : ''}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-left space-y-2 text-xs">
          <div className="flex items-center gap-2 text-[#0214a4] font-bold">
            <ShieldCheck className="w-4 h-4" />
            <span>Próximos Pasos</span>
          </div>
          <p className="text-slate-600">• Un arquitecto comercial revisará tu solicitud.</p>
          <p className="text-slate-600">• Te enviaremos el dossier técnico PDF a tu correo.</p>
          <p className="text-slate-600">• Coordinaremos una visita a terreno o reunión virtual sin costo.</p>
        </div>

        <div className="space-y-2.5">
          <button
            onClick={handleWhatsAppClick}
            className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Enviar Ficha por WhatsApp (829-853-0986)</span>
          </button>

          <button
            onClick={onClose}
            className="w-full py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all"
          >
            Entendido, Continuar Explorando
          </button>
        </div>
      </div>
    </div>
  );
};
