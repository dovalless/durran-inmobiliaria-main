import React from 'react';
import logoSrcDark from '../../assets/logo-dark.png';
import logoSrcLight from '../../assets/logo-light.png';

interface DuranLogoProps {
  className?: string;
  variant?: 'light' | 'dark'; // 'light' for dark backgrounds (default), 'dark' for light backgrounds
}

export const DuranLogo: React.FC<DuranLogoProps> = ({ className = 'h-8', variant = 'light' }) => {
  // variant='light' (on dark background) -> uses logo-dark.png (5134353053132721349)
  // variant='dark' (on light background) -> uses logo-light.png (5134353053132721348)
  const logoSrc = variant === 'light' ? logoSrcDark : logoSrcLight;

  return (
    <div className={`inline-flex items-center select-none ${className}`}>
      <img
        src={logoSrc}
        alt="DURÁN Inmobiliaria"
        className="h-full w-auto object-contain drop-shadow-md"
      />
    </div>
  );
};
