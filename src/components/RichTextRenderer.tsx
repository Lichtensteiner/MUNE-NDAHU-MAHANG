import React, { useMemo } from 'react';
import {
  normalizeSafeLinkUrl,
  parseSafeRichTextAst,
  type RichNode,
  type RichTextAlign,
} from '../utils/richText';

interface RichTextRendererProps {
  html?: string | null;
  fallbackText?: string | null;
  variant?: 'default' | 'compact' | 'light';
  className?: string;
}

const ALIGN_CLASS_MAP: Record<RichTextAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
  justify: 'text-justify',
};

function renderNode(
  node: RichNode,
  key: string,
  variant: 'default' | 'compact' | 'light'
): React.ReactNode {
  if (node.type === 'text') {
    return node.text;
  }

  const children = node.children.map((child, idx) =>
    renderNode(child, `${key}-${idx}`, variant)
  );
  const alignClass = node.align ? ALIGN_CLASS_MAP[node.align] : '';
  const isLight = variant === 'light';
  const isCompact = variant === 'compact';

  switch (node.tag) {
    case 'br':
      return <br key={key} />;
    case 'h2':
      return (
        <h2
          key={key}
          className={`font-serif font-semibold tracking-tight ${
            isCompact ? 'text-base mt-3 mb-1.5' : 'text-xl sm:text-2xl mt-5 mb-2'
          } ${
            isLight ? 'text-[#F8F6F0]' : 'text-[#111411] dark:text-[#F8F6F0]'
          } ${alignClass}`}
        >
          {children}
        </h2>
      );
    case 'h3':
      return (
        <h3
          key={key}
          className={`font-serif font-semibold ${
            isCompact ? 'text-sm mt-2.5 mb-1' : 'text-lg mt-4 mb-1.5'
          } ${
            isLight ? 'text-[#E5C97B]' : 'text-[#1B4332] dark:text-[#A68438]'
          } ${alignClass}`}
        >
          {children}
        </h3>
      );
    case 'h4':
      return (
        <h4
          key={key}
          className={`font-semibold ${
            isCompact ? 'text-xs mt-2 mb-1' : 'text-sm mt-3 mb-1'
          } ${
            isLight ? 'text-[#F8F6F0]' : 'text-[#111411] dark:text-[#F8F6F0]'
          } ${alignClass}`}
        >
          {children}
        </h4>
      );
    case 'p':
      return (
        <p
          key={key}
          className={`${isCompact ? 'text-xs my-1.5' : 'text-sm my-2.5'} leading-relaxed ${
            isLight ? 'text-[#F8F6F0]/85' : 'text-[#5C4033] dark:text-[#D5CFC2]'
          } ${alignClass}`}
        >
          {children}
        </p>
      );
    case 'ul':
      return (
        <ul
          key={key}
          className={`list-disc pl-5 space-y-1 ${isCompact ? 'text-xs my-1.5' : 'text-sm my-2.5'} ${
            isLight ? 'text-[#F8F6F0]/85' : 'text-[#5C4033] dark:text-[#D5CFC2]'
          } ${alignClass}`}
        >
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol
          key={key}
          className={`list-decimal pl-5 space-y-1 ${isCompact ? 'text-xs my-1.5' : 'text-sm my-2.5'} ${
            isLight ? 'text-[#F8F6F0]/85' : 'text-[#5C4033] dark:text-[#D5CFC2]'
          } ${alignClass}`}
        >
          {children}
        </ol>
      );
    case 'li':
      return (
        <li key={key} className={`leading-relaxed ${alignClass}`}>
          {children}
        </li>
      );
    case 'strong':
      return (
        <strong
          key={key}
          className={`font-semibold ${
            isLight ? 'text-[#F8F6F0]' : 'text-[#111411] dark:text-[#F8F6F0]'
          }`}
        >
          {children}
        </strong>
      );
    case 'em':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 'a': {
      const safeHref = normalizeSafeLinkUrl(node.href);
      if (!safeHref) return <React.Fragment key={key}>{children}</React.Fragment>;
      const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
      return (
        <a
          key={key}
          href={safeHref}
          target={isExternal ? '_blank' : undefined}
          rel={isExternal ? 'noopener noreferrer' : undefined}
          className={`underline underline-offset-2 font-medium transition-colors ${
            isLight
              ? 'text-[#E5C97B] hover:text-[#F8F6F0]'
              : 'text-[#1B4332] dark:text-[#A68438] hover:text-[#A68438] dark:hover:text-[#F8F6F0]'
          }`}
        >
          {children}
        </a>
      );
    }
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

/**
 * Restitue de façon sécurisée une description enrichie en éléments React purs
 * (zéro dangerouslySetInnerHTML, zéro balise HTML brute visible).
 */
export const RichTextRenderer: React.FC<RichTextRendererProps> = ({
  html,
  fallbackText,
  variant = 'default',
  className = '',
}) => {
  const nodes = useMemo(() => {
    const source = html && html.trim().length > 0 ? html : fallbackText ?? '';
    return parseSafeRichTextAst(source);
  }, [fallbackText, html]);

  if (nodes.length === 0) return null;

  return (
    <div className={`break-words [&>:first-child]:mt-0 [&>:last-child]:mb-0 ${className}`}>
      {nodes.map((node, idx) => renderNode(node, `rt-${idx}`, variant))}
    </div>
  );
};
