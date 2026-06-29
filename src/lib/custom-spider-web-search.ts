import axios from 'axios';
import * as cheerio from 'cheerio';

const BYUH_ROOT_DOMAIN = 'byuh.edu';
const DEFAULT_SEED_URLS = [
  'https://facilitiesmanagement.byuh.edu/campus-receiving-distribution',
  'https://library.byuh.edu/',
  'https://housing.byuh.edu/',
  'https://calendar.byuh.edu/',
  'https://news.byuh.edu/',
  'https://www.byuh.edu/',
];
const MAX_PAGES = 30;
const DELAY_MS = 250;
const MAX_REDIRECTS = 3;

const BLOCKED_EXTENSIONS = new Set([
  'css',
  'gif',
  'ico',
  'jpg',
  'jpeg',
  'js',
  'json',
  'pdf',
  'png',
  'svg',
  'webp',
  'xml',
  'zip',
]);

export interface SpiderSearchResult {
  title: string;
  url: string;
  snippet: string;
  score: number;
}

export interface SpiderSearchResponse {
  query: string;
  filteredQuery: string;
  subdomain: string;
  domainBoundary: string;
  results: SpiderSearchResult[];
  escalationNeeded: boolean;
  message?: string;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password) return '';
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return '';
    if (!isAllowedByuhHostname(parsed.hostname)) return '';

    parsed.hash = '';
    parsed.search = '';
    parsed.protocol = 'https:';
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.toString();
  } catch {
    return '';
  }
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, '');
}

function isValidDnsHostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253) return false;

  return hostname.split('.').every((label) => {
    return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
  });
}

function isAllowedByuhHostname(hostname: string): boolean {
  const normalizedHostname = normalizeHostname(hostname);

  if (!isValidDnsHostname(normalizedHostname)) return false;

  return (
    normalizedHostname === BYUH_ROOT_DOMAIN ||
    normalizedHostname.endsWith(`.${BYUH_ROOT_DOMAIN}`)
  );
}

function isAllowedByuhUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    if (!isAllowedByuhHostname(parsed.hostname)) return false;

    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return false;

    const extension = parsed.pathname.split('.').pop()?.toLowerCase();
    if (extension && BLOCKED_EXTENSIONS.has(extension)) return false;

    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function allowedDomainBoundary(): string {
  return `${BYUH_ROOT_DOMAIN} and valid *.${BYUH_ROOT_DOMAIN} hostnames`;
}

function cleanSubdomainToken(subdomain?: string): string {
  const token = subdomain?.trim().toLowerCase() ?? '';
  if (!token || token === 'www') return '';
  if (!/^[a-z]+$/.test(token)) return '';
  return token;
}

function cleanQuery(query: string): string {
  return query
    .replace(/\bsite:\S+/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function queryTerms(query: string): string[] {
  return cleanQuery(query)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 2);
}

function extractContent($: cheerio.CheerioAPI): string {
  const pageHeading = $('.Page-pageHeading, h1').first().text();
  const pageSubheading = $('.Page-pageSubHeading').first().text();

  $('script, style, iframe, noscript, svg').remove();
  $('[role="navigation"], [role="banner"], [role="contentinfo"]').remove();
  $('nav, .nav, .navigation, .menu, .site-header, .site-footer').remove();
  $('.breadcrumb, .pagination, .social-links, .cookie-notice, .skip-link').remove();

  const target =
    $('main, article, [role="main"]').first().length
      ? $('main, article, [role="main"]').first()
      : $('#content, #main-content, .content, .page-content, .entry-content, [class*="page-body"]').first()
          .length
        ? $('#content, #main-content, .content, .page-content, .entry-content, [class*="page-body"]').first()
        : $('body');

  return [pageHeading, pageSubheading, target.text()]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function seedUrlsForQuery(query: string, subdomain?: string): string[] {
  const normalizedQuery = query.toLowerCase();
  const requestedSubdomain = cleanSubdomainToken(subdomain);
  const targetedSeed = requestedSubdomain ? [`https://${requestedSubdomain}.${BYUH_ROOT_DOMAIN}/`] : [];

  if (/\b(library|book|research|database|databases|citation|study room|librarian)\b/.test(normalizedQuery)) {
    return [...targetedSeed, 'https://library.byuh.edu/'];
  }

  if (/\b(package|mail|receiving|distribution|delivery|freight|office supplies|surplus)\b/.test(normalizedQuery)) {
    return [...targetedSeed, 'https://facilitiesmanagement.byuh.edu/campus-receiving-distribution'];
  }

  if (/\b(housing|room|hale|dorm|residence)\b/.test(normalizedQuery)) {
    return [...targetedSeed, 'https://housing.byuh.edu/'];
  }

  if (/\b(hours|calendar|event|schedule|closed|holiday)\b/.test(normalizedQuery)) {
    return [
      ...targetedSeed,
      'https://facilitiesmanagement.byuh.edu/campus-receiving-distribution',
      'https://calendar.byuh.edu/',
      'https://news.byuh.edu/',
      'https://www.byuh.edu/',
    ];
  }

  return [...targetedSeed, ...DEFAULT_SEED_URLS];
}

function extractLinks($: cheerio.CheerioAPI, currentUrl: string): string[] {
  const links = new Set<string>();

  $('a[href]').each((_, element) => {
    const href = $(element).attr('href');
    if (!href) return;

    const absolute = normalizeUrl(new URL(href, currentUrl).toString());
    if (absolute && isAllowedByuhUrl(absolute)) {
      links.add(absolute);
    }
  });

  return [...links];
}

async function fetchAllowedHtml(url: string, redirectsRemaining = MAX_REDIRECTS) {
  const response = await axios.get(url, {
    timeout: 10000,
    maxRedirects: 0,
    validateStatus: (status) => (status >= 200 && status < 300) || (status >= 300 && status < 400),
    headers: {
      'User-Agent': `BYUH-Receiving-Bot/1.0 (${allowedDomainBoundary()} domain-limited spider)`,
    },
  });

  if (response.status >= 300 && response.status < 400) {
    if (redirectsRemaining <= 0) return undefined;

    const location = response.headers.location;
    if (!location) return undefined;

    const redirected = normalizeUrl(new URL(String(location), url).toString());
    if (!redirected || !isAllowedByuhUrl(redirected)) return undefined;

    return fetchAllowedHtml(redirected, redirectsRemaining - 1);
  }

  return response;
}

function scorePage(title: string, content: string, terms: string[]): number {
  if (terms.length === 0) return 1;

  const titleText = title.toLowerCase();
  const bodyText = content.toLowerCase();

  return terms.reduce((score, term) => {
    const titleScore = titleText.includes(term) ? 8 : 0;
    const bodyMatches = bodyText.split(term).length - 1;
    return score + titleScore + Math.min(bodyMatches, 12);
  }, 0);
}

function createSnippet(content: string, terms: string[]): string {
  if (!content) return '';
  const lower = content.toLowerCase();
  const matchIndex = terms
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];

  const start = Math.max(0, (matchIndex ?? 0) - 120);
  return content.slice(start, start + 360).trim();
}

export async function customSpiderWebSearch(
  query: string,
  options: { subdomain?: string } = {},
): Promise<SpiderSearchResponse> {
  const cleanedQuery = cleanQuery(query);
  const cleanedSubdomain = cleanSubdomainToken(options.subdomain);
  const filteredQuery = `site:${BYUH_ROOT_DOMAIN} ${cleanedQuery}`.trim();
  const terms = queryTerms(cleanedQuery);
  const queue = [...new Set(seedUrlsForQuery(cleanedQuery, cleanedSubdomain).map(normalizeUrl).filter(Boolean))];
  const visited = new Set<string>();
  const results: SpiderSearchResult[] = [];

  while (queue.length > 0 && visited.size < MAX_PAGES) {
    const url = queue.shift();
    if (!url || visited.has(url) || !isAllowedByuhUrl(url)) continue;
    visited.add(url);

    try {
      await delay(DELAY_MS);
      const response = await fetchAllowedHtml(url);
      if (!response) continue;

      const contentType = String(response.headers['content-type'] ?? '');
      if (!contentType.includes('text/html')) continue;

      const $ = cheerio.load(response.data);
      const title = $('title').text().trim() || $('h1').first().text().trim() || url;
      const content = extractContent($);
      const score = scorePage(title, content, terms);

      if (score > 0 && content.length >= 50) {
        results.push({
          title,
          url,
          snippet: createSnippet(content, terms),
          score,
        });
      }

      for (const link of extractLinks($, url)) {
        if (!visited.has(link) && !queue.includes(link)) {
          queue.push(link);
        }
      }
    } catch {
      // Ignore individual crawl failures. No unofficial fallback is allowed.
    }
  }

  const officialResults = results
    .filter((result) => isAllowedByuhUrl(result.url))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return {
    query: cleanedQuery,
    filteredQuery,
    subdomain: cleanedSubdomain,
    domainBoundary: allowedDomainBoundary(),
    results: officialResults,
    escalationNeeded: officialResults.length === 0,
    message:
      officialResults.length === 0
        ? 'No matching official BYU-Hawaii pages were found. Escalate this question to staff.'
        : undefined,
  };
}
