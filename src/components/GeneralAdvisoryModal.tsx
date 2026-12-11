import React, { useState, useEffect } from 'react';
import { X, MessageSquare, Mail, Sparkles } from 'lucide-react';

interface GeneralAdvisoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const WHATSAPP_NUMBER = '18298530986';
const ADVISOR_EMAIL = 'jfdjuanduran@gmail.com';

/**
 * Asesoría GENERAL: formulario sin vínculo a ningún proyecto del catálogo.
 * El campo de descripción del tema es grande (textarea) para que el cliente
 * cuente su situación con detalle y se envía por WhatsApp o correo.
 */
export const GeneralAdvisoryModal: React.FC<GeneralAdvisoryModalProps> = ({ isOpen, onClose }) => {
  const [form, setForm] = useState({ name: '', phone: '', topic: '' });

  useEffect(() => {
    if (isOpen) setForm({ name: '', phone: '', topic: '' });
  }, [isOpen]);

  if (!isOpen) return null;

  const buildMessage = () =>
    `¡Hola Inmobiliaria Durán! 👋\n\nQuiero una *ASESORÍA GENERAL* (sin un proyecto específico del catálogo).\n\n📝 *Tema / Descripción:*\n${form.topic.trim() || '(sin descripción)'}\n\n👤 *Mis Datos:*\nNombre: ${form.name || '(pendiente)'}\nTeléfono: ${form.phone || '(pendiente)'}\n\n¡Gracias!`;

  const handleWhatsApp = () => {
    window.open(
      `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(buildMessage())}`,
      '_blank'
    );
  };

  const mailtoHref = `mailto:${ADVISOR_EMAIL}?subject=${encodeURIComponent(
    'Asesoría General - Inmobiliaria Durán'
  )}&body=${encodeURIComponent(
    `Hola Inmobiliaria Durán,\n\nQuiero una ASESORÍA GENERAL (sin un proyecto específico del catálogo).\n\nTema / Descripción:\n${
      form.topic || '(sin descripción)'
    }\n\nMis datos:\nNombre: ${form.name || '(pendiente)'}\nTeléfono: ${
      form.phone || '(pendiente)'
    }\n\n¡Gracias!`
  )}`;

  return (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg crystal-glass glass-edge border-white/60 rounded-3xl text-slate-800 shadow-2xl overflow-hidden bg-white/95 my-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#0214a4]/10 border border-[#0214a4]/20 text-[#0214a4]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Asesoría General</h3>
              <p className="text-xs text-slate-500">Cuéntanos tu necesidad y te orientamos</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form
          className="p-5 sm:p-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleWhatsApp();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 font-semibold mb-1 block">
                Nombre y Apellido *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej: Carlos Rodríguez"
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500 font-semibold mb-1 block">
                Teléfono / WhatsApp *
              </label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="829-000-0000"
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Campo GRANDE de descripción del tema */}
          <div>
            <label className="text-xs text-slate-500 font-semibold mb-1 block">
              ¿Sobre qué quieres asesoría? Descríbelo con detalle *
            </label>
            <textarea
              required
              rows={6}
              value={form.topic}
              onChange={(e) => setForm({ ...form, topic: e.target.value })}
              placeholder={
                'Ej: Tengo un terreno en Santiago de 400m² y quiero saber qué modelo me conviene, costos aproximados, tiempos de obra y opciones de financiamiento...'
              }
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-3 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 resize-y min-h-[130px] leading-relaxed"
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Escribe con libertad: presupuesto, ubicación, tiempos, dudas de financiamiento, etc.
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="submit"
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Enviar por WhatsApp (829-853-0986)</span>
            </button>

            <a
              href={mailtoHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 text-blue-600 border border-blue-500/30 font-bold text-xs flex items-center justify-center gap-2 transition-all"
            >
              <Mail className="w-4 h-4" />
              <span>Enviar por Correo a {ADVISOR_EMAIL}</span>
            </a>
          </div>
        </form>
      </div>
    </div>
  );
};
