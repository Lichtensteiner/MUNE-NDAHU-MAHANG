import React, { useState } from 'react';
import { sanitizeAvatarUrl } from '../services/memberService';

interface MemberAvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'M').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const MemberAvatar: React.FC<MemberAvatarProps> = ({
  src,
  name,
  email,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = sanitizeAvatarUrl(src);

  const sizeClass =
    size === 'sm'
      ? 'w-7 h-7 text-[11px]'
      : size === 'lg'
      ? 'w-16 h-16 text-lg'
      : 'w-9 h-9 text-xs';

  if (safeSrc && !imgFailed) {
    return (
      <img
        src={safeSrc}
        alt={name || 'Photo de profil'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#A68438]/60 bg-[#1B4332] shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      aria-label={name || 'Initiales du membre'}
      className={`${sizeClass} rounded-full bg-[#1B4332] border border-[#A68438]/70 text-[#F8F6F0] font-semibold inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {getInitials(name, email)}
    </span>
  );
};
