import React, { useState, useEffect } from 'react';
import { gravatarUrl, getInitials, avatarColor } from '../../lib/avatar';

/**
 * Avatar de suscriptor: intenta Gravatar, fallback a iniciales con color.
 * Reutilizado en listas, cards y paneles de detalle del admin.
 */
export const SubscriberAvatar: React.FC<{
  email: string;
  name?: string | null;
  size?: number;
}> = ({ email, name, size = 36 }) => {
  const [useGravatar, setUseGravatar] = useState(true);

  // Resetear cuando cambia el email (para que no muestre el avatar del suscriptor anterior)
  useEffect(() => {
    setUseGravatar(true);
  }, [email]);

  const initials = getInitials(name);
  const colorClass = avatarColor(email);
  const fontSize = size <= 32 ? 'text-[11px]' : 'text-xs';

  if (useGravatar && email) {
    return (
      <img
        src={gravatarUrl(email, size * 2)}
        alt={name || email}
        width={size}
        height={size}
        className={`rounded-full object-cover shrink-0 ${colorClass}`}
        onError={() => setUseGravatar(false)}
      />
    );
  }

  return (
    <div
      className={`rounded-full flex items-center justify-center shrink-0 ${colorClass} ${fontSize} font-extrabold text-white`}
      style={{ width: size, height: size }}
    >
      {initials}
    </div>
  );
};
