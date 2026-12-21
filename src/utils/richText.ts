/**
 * Utilitaires de texte enrichi sécurisé (sans HTML dangereux ni balises brutes visibles).
 * Fonctionne de façon identique dans le navigateur et dans Node.js (tests unitaires).
 */

export type RichTextAlign = 'left' | 'center' | 'right' | 'justify';

export type RichTagName =
  | 'h2'
  | 'h3'
  | 'h4'
  | 'p'
  | 'ul'
  | 'ol'
  | 'li'
  | 'strong'
  | 'em'
  | 'u'
  | 'a'
  | 'br';

export interface RichElementNode {
  type: 'element';
  tag: RichTagName;
  align?: RichTextAlign;
  href?: string;
  children: RichNode[];
}

export interface RichTextNode {
  type: 'text';
  text: string;
}

export type RichNode = RichElementNode | RichTextNode;

const BLOCK_TAGS = new Set<string>(['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li']);
const ALLOWED_TAGS = new Set<string>([
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'div',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'a',
  'br',
]);
const DROP_WITH_CONTENT_TAGS = new Set<string>([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
  'template',
  'head',
  'meta',
  'link',
  'form',
  'input',
  'textarea',
  'select',
  'button',
]);

const VALID_ALIGNS = new Set<RichTextAlign>(['left', 'center', 'right', 'justify']);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  hellip: '…',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeSafeLinkUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = decodeHtmlEntities(rawUrl).trim();
  if (!trimmed) return null;
  // Bloquer tout caractère de contrôle ou schéma dangereux (javascript:, data:, vbscript:, file:)
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeTag(rawTag: string): RichTagName | null {
  const lower = rawTag.toLowerCase();
  if (lower === 'b') return 'strong';
  if (lower === 'i') return 'em';
  if (lower === 'h1') return 'h2';
  if (lower === 'div') return 'p';
  if (
    lower === 'h2' ||
    lower === 'h3' ||
    lower === 'h4' ||
    lower === 'p' ||
    lower === 'ul' ||
    lower === 'ol' ||
    lower === 'li' ||
    lower === 'strong' ||
    lower === 'em' ||
    lower === 'u' ||
    lower === 'a' ||
    lower === 'br'
  ) {
    return lower;
  }
  return null;
}

function extractAttrValue(attrs: string, attrName: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`]+))',
    'i'
  );
  const m = attrs.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function extractAlignment(attrs: string): RichTextAlign | undefined {
  const dataAlign = extractAttrValue(attrs, 'data-align')?.toLowerCase();
  if (dataAlign && VALID_ALIGNS.has(dataAlign as RichTextAlign)) {
    return dataAlign as RichTextAlign;
  }
  const alignAttr = extractAttrValue(attrs, 'align')?.toLowerCase();
  if (alignAttr && VALID_ALIGNS.has(alignAttr as RichTextAlign)) {
    return alignAttr as RichTextAlign;
  }
  const styleAttr = extractAttrValue(attrs, 'style');
  if (styleAttr) {
    const match = styleAttr.match(/text-align\s*:\s*(left|center|right|justify)/i);
    if (match) {
      const val = match[1].toLowerCase() as RichTextAlign;
      if (VALID_ALIGNS.has(val)) return val;
    }
  }
  return undefined;
}

/**
 * Détecte si une chaîne contient déjà des balises HTML structurelles.
 */
export function looksLikeRichHtml(input: string | null | undefined): boolean {
  if (!input) return false;
  return /<\s*\/?\s*(p|div|h[1-4]|ul|ol|li|strong|b|em|i|u|a|br)\b[^>]*>/i.test(input);
}

/**
 * Convertit un texte brut existant (paragraphes, retours à la ligne, listes "- ")
 * en HTML structuré sûr compatible avec l'éditeur enrichi.
 */
export function plainTextToRichTextHtml(plain: string | null | undefined): string {
  if (!plain) return '';
  const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return '';

  const blocks = normalized.split(/\n{2,}/);
  const htmlBlocks: string[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);
    if (lines.length === 0) continue;

    const allBullets = lines.every((line) => /^\s*[-•*]\s+/.test(line));
    const allNumbered = lines.every((line) => /^\s*\d+[.)]\s+/.test(line));

    if (allBullets) {
      const items = lines.map((line) => `<li>${escapeHtml(line.replace(/^\s*[-•*]\s+/, ''))}</li>`);
      htmlBlocks.push(`<ul>${items.join('')}</ul>`);
    } else if (allNumbered) {
      const items = lines.map((line) =>
        `<li>${escapeHtml(line.replace(/^\s*\d+[.)]\s+/, ''))}</li>`
      );
      htmlBlocks.push(`<ol>${items.join('')}</ol>`);
    } else {
      // Mélange paragraphe intro + puces consécutives dans un même bloc
      const parts: string[] = [];
      let currentBullets: string[] = [];
      let currentParagraph: string[] = [];

      const flushParagraph = () => {
        if (currentParagraph.length > 0) {
          parts.push(`<p>${currentParagraph.map((l) => escapeHtml(l.trim())).join('<br />')}</p>`);
          currentParagraph = [];
        }
      };
      const flushBullets = () => {
        if (currentBullets.length > 0) {
          parts.push(`<ul>${currentBullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`);
          currentBullets = [];
        }
      };

      for (const line of lines) {
        if (/^\s*[-•*]\s+/.test(line)) {
          flushParagraph();
          currentBullets.push(line.replace(/^\s*[-•*]\s+/, '').trim());
        } else {
          flushBullets();
          currentParagraph.push(line);
        }
      }
      flushParagraph();
      flushBullets();
      htmlBlocks.push(parts.join(''));
    }
  }

  return htmlBlocks.join('');
}

/**
 * Parse du HTML enrichi en un AST strictement filtré (allowlist).
 * Élimine tout script, style, attribut événementiel ou lien dangereux.
 */
export function parseSafeRichTextAst(rawInput: string | null | undefined): RichNode[] {
  if (!rawInput) return [];
  const source = looksLikeRichHtml(rawInput) ? rawInput : plainTextToRichTextHtml(rawInput);
  if (!source.trim()) return [];

  const root: RichElementNode = { type: 'element', tag: 'p', children: [] };
  const stack: RichElementNode[] = [root];

  const tokenRegex = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)/g;
  let droppedTagDepth: string | null = null;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(source)) !== null) {
    const full = match[0];
    if (full.startsWith('<!--')) continue;

    if (match[3] !== undefined) {
      if (droppedTagDepth) continue;
      const decoded = decodeHtmlEntities(match[3]);
      if (decoded.length > 0) {
        stack[stack.length - 1].children.push({ type: 'text', text: decoded });
      }
      continue;
    }

    const rawTagName = match[1].toLowerCase();
    const rawAttrs = match[2] ?? '';
    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>') || rawTagName === 'br';

    if (DROP_WITH_CONTENT_TAGS.has(rawTagName)) {
      if (isClosing && droppedTagDepth === rawTagName) {
        droppedTagDepth = null;
      } else if (!isClosing && !isSelfClosing && !droppedTagDepth) {
        droppedTagDepth = rawTagName;
      }
      continue;
    }

    if (droppedTagDepth) continue;
    if (!ALLOWED_TAGS.has(rawTagName)) continue;

    const normalizedTag = normalizeTag(rawTagName);
    if (!normalizedTag) continue;

    if (normalizedTag === 'br') {
      stack[stack.length - 1].children.push({
        type: 'element',
        tag: 'br',
        children: [],
      });
      continue;
    }

    if (isClosing) {
      // Fermer jusqu'à l'élément correspondant dans la pile
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === normalizedTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    // Éviter des blocs imbriqués invalides (<p> dans <p>)
    if (normalizedTag === 'p' && stack.length > 1 && stack[stack.length - 1].tag === 'p') {
      stack.pop();
    }
    if (normalizedTag === 'li' && stack.length > 1 && stack[stack.length - 1].tag === 'li') {
      stack.pop();
    }

    const node: RichElementNode = {
      type: 'element',
      tag: normalizedTag,
      children: [],
    };

    if (BLOCK_TAGS.has(normalizedTag)) {
      const align = extractAlignment(rawAttrs);
      if (align) node.align = align;
    }

    if (normalizedTag === 'a') {
      const href = normalizeSafeLinkUrl(extractAttrValue(rawAttrs, 'href'));
      if (href) {
        node.href = href;
      }
    }

    stack[stack.length - 1].children.push(node);
    if (!isSelfClosing) {
      stack.push(node);
    }
  }

  return pruneEmptyNodes(root.children);
}

function pruneEmptyNodes(nodes: RichNode[]): RichNode[] {
  const out: RichNode[] = [];
  for (const node of nodes) {
    if (node.type === 'text') {
      out.push(node);
      continue;
    }
    if (node.tag === 'br') {
      out.push(node);
      continue;
    }
    const cleanedChildren = pruneEmptyNodes(node.children);
    // Retirer les nœuds inline ou listes vides sans texte
    if (
      cleanedChildren.length === 0 &&
      (node.tag === 'strong' || node.tag === 'em' || node.tag === 'u' || node.tag === 'ul' || node.tag === 'ol' || node.tag === 'a')
    ) {
      continue;
    }
    // Garder un <p> vide uniquement s'il représente un espacement intentionnel (limité)
    if (node.tag === 'p' && cleanedChildren.length === 0) {
      continue;
    }
    out.push({ ...node, children: cleanedChildren });
  }
  return out;
}

function serializeAstNode(node: RichNode): string {
  if (node.type === 'text') {
    return escapeHtml(node.text);
  }
  if (node.tag === 'br') {
    return '<br />';
  }
  const attrs: string[] = [];
  if (node.align && BLOCK_TAGS.has(node.tag) && node.align !== 'left') {
    attrs.push(`data-align="${node.align}"`);
  }
  if (node.tag === 'a') {
    if (!node.href) {
      return node.children.map(serializeAstNode).join('');
    }
    attrs.push(`href="${escapeHtml(node.href)}"`);
    if (node.href.startsWith('http://') || node.href.startsWith('https://')) {
      attrs.push('target="_blank" rel="noopener noreferrer"');
    }
  }
  const attrString = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  const inner = node.children.map(serializeAstNode).join('');
  return `<${node.tag}${attrString}>${inner}</${node.tag}>`;
}

/**
 * Nettoie et normalise du HTML enrichi en limitant strictement les balises et attributs.
 * Bloque totalement scripts, iframes, styles arbitraires et liens javascript:/data:.
 */
export function sanitizeRichTextHtml(rawInput: string | null | undefined, maxLen = 24000): string {
  if (!rawInput) return '';
  const ast = parseSafeRichTextAst(rawInput);
  const serialized = ast.map(serializeAstNode).join('').trim();
  if (!serialized) return '';
  return serialized.length > maxLen ? serialized.slice(0, maxLen) : serialized;
}

function astNodesToPlainText(nodes: RichNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === 'text') {
      parts.push(node.text);
      continue;
    }
    if (node.tag === 'br') {
      parts.push('\n');
      continue;
    }
    if (node.tag === 'li') {
      const text = astNodesToPlainText(node.children).trim();
      if (text) parts.push(`- ${text}\n`);
      continue;
    }
    if (node.tag === 'h2' || node.tag === 'h3' || node.tag === 'h4' || node.tag === 'p') {
      const text = astNodesToPlainText(node.children).trim();
      if (text) parts.push(`${text}\n\n`);
      continue;
    }
    if (node.tag === 'ul' || node.tag === 'ol') {
      const text = astNodesToPlainText(node.children);
      if (text.trim()) parts.push(`${text}\n`);
      continue;
    }
    parts.push(astNodesToPlainText(node.children));
  }
  return parts.join('');
}

/**
 * Extrait un texte brut propre (aucune balise HTML) pour la recherche,
 * les métadonnées fallback ou la colonne `description` historique.
 */
export function richTextToPlainText(rawInput: string | null | undefined, maxLen = 8000): string {
  if (!rawInput) return '';
  const ast = parseSafeRichTextAst(rawInput);
  const plain = astNodesToPlainText(ast)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!plain) return '';
  return plain.length > maxLen ? plain.slice(0, maxLen) : plain;
}

/**
 * Retourne un extrait lisible sur une ou plusieurs lignes sans aucune balise HTML.
 */
export function getRichTextPreviewExcerpt(
  htmlOrText: string | null | undefined,
  maxLen = 160
): string {
  const plain = richTextToPlainText(htmlOrText, maxLen + 80)
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}
