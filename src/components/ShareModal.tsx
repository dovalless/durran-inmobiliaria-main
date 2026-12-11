import React, { useState } from 'react';
import { X, Copy, MessageSquare, Check } from 'lucide-react';
import { DuranLogo } from './DuranLogo';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  url: string;
  title: string;
}

export const ShareModal: React.FC<ShareModalProps> = ({ isOpen, onClose, url, title }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}&format=png&ecc=H`;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareWhatsApp = () => {
    const text = `Te comparto esta propiedad de Inmobiliaria Durán: ${title}\n${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#f6f0e4] rounded-3xl p-6 w-full max-w-sm shadow-2xl border border-[#c9a35f]/30">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-lg font-bold text-[#141312]">Compartir Propiedad</h3>
          <button onClick={onClose} className="p-1 rounded-full hover:bg-[#c9a35f]/20">
            <X className="w-5 h-5 text-[#141312]" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-4">
          <div className="relative w-48 h-48 bg-white p-2 rounded-xl shadow-inner border border-[#c9a35f]/20">
            <img src={qrUrl} alt="QR Code" className="w-full h-full" />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="bg-white p-1 rounded-lg border border-[#c9a35f]/30">
                <DuranLogo className="w-10 h-10" variant="dark" />
              </div>
            </div>
          </div>

          <p className="text-xs font-medium text-[#4a443a] text-center">{title}</p>

          <div className="w-full flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={url}
              className="flex-1 text-xs px-3 py-2 bg-white/70 border border-[#c9a35f]/20 rounded-lg text-[#141312]"
            />
            <button
              onClick={copyToClipboard}
              className="p-2 bg-[#0214a4] text-white rounded-lg hover:bg-[#1e2fbb] transition-all"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>

          <button
            onClick={shareWhatsApp}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30"
          >
            <MessageSquare className="w-4 h-4" />
            Compartir por WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
};
