// Renders repository Markdown. Never trust the result: bind it with
// [innerHTML], so that Angular's sanitizer removes scripts and handlers.
// specscore:implements feature/public-rule-page#req:untrusted-text
import { Marked } from 'marked';

export interface MarkdownPlace {
  readonly owner: string;
  readonly repo: string;
  /** Commit or version that relative links point to. */
  readonly ref: string;
  /** Repository path of the Markdown file. */
  readonly path: string;
}

/** Absolute address for a link in a repository file, or '' when unsafe. */
export function resolveLink(
  href: string,
  place: MarkdownPlace,
  image = false,
): string {
  if (href.startsWith('#')) return image ? '' : href;
  const kind = image ? 'raw' : 'blob';
  const base = `https://github.com/${place.owner}/${place.repo}/${kind}/${place.ref}/`;
  let url: URL;
  try {
    url =
      href.startsWith('/') && !href.startsWith('//')
        ? new URL(base + href.slice(1))
        : new URL(href, base + place.path);
  } catch {
    return '';
  }
  return ['http:', 'https:', ...(image ? [] : ['mailto:'])].includes(
    url.protocol,
  )
    ? url.href
    : '';
}

export function renderMarkdown(source: string, place: MarkdownPlace): string {
  const marked = new Marked({
    gfm: true,
    async: false,
    walkTokens: (token) => {
      if (token.type === 'link') token.href = resolveLink(token.href, place);
      if (token.type === 'image')
        token.href = resolveLink(token.href, place, true);
    },
  });
  // Badges and pictures in READMEs are often written as HTML.
  return (marked.parse(source) as string).replace(
    /(<img\s[^>]*?\bsrc=")([^"]*)(")/gi,
    (_, before: string, src: string, after: string) =>
      before + resolveLink(src, place, true) + after,
  );
}
