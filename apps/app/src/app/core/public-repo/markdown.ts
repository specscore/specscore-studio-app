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
  // This host stands for the repository, so `../` can never climb out of it.
  const root = 'https://repository.invalid';
  let url: URL;
  try {
    url = new URL(
      href.trim(),
      `${root}/${place.path.split('/').map(encodeURIComponent).join('/')}`,
    );
  } catch {
    return '';
  }
  if (url.origin === root) {
    return `https://github.com/${place.owner}/${place.repo}/${image ? 'raw' : 'blob'}/${place.ref}${url.pathname}${url.search}${url.hash}`;
  }
  return ['http:', 'https:', ...(image ? [] : ['mailto:'])].includes(
    url.protocol,
  )
    ? url.href
    : '';
}

export function renderMarkdown(source: string, place: MarkdownPlace): string {
  const html = new Marked({ gfm: true, async: false }).parse(source) as string;
  // An inert document: nothing in it loads or runs. One rule covers links
  // written as Markdown and as HTML.
  const page = new DOMParser().parseFromString(html, 'text/html');
  const point = (element: Element, attribute: string, image: boolean) => {
    const address = resolveLink(
      element.getAttribute(attribute) ?? '',
      place,
      image,
    );
    if (address) element.setAttribute(attribute, address);
    else element.removeAttribute(attribute);
  };
  for (const link of page.querySelectorAll('[href]'))
    point(link, 'href', false);
  for (const picture of page.querySelectorAll('[src]'))
    point(picture, 'src', true);
  for (const name of ['srcset', 'poster']) {
    for (const element of page.querySelectorAll(`[${name}]`))
      element.removeAttribute(name);
  }
  return page.body.innerHTML;
}
