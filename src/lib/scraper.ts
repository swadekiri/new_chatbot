import axios from 'axios';
import * as cheerio from 'cheerio';

const BASE_URL = 'https://facilitiesmanagement.byuh.edu/campus-receiving-distribution';
const HOSTNAME = 'facilitiesmanagement.byuh.edu';
const MAX_PAGES = 100;
const DELAY_MS = 500;

export interface ScrapedPage {
  url: string;
  title: string;
  content: string;
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    parsed.search = '';
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    parsed.pathname = path;
    return parsed.toString();
  } catch {
    return '';
  }
}

function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== HOSTNAME) return false;
    const ext = parsed.pathname.split('.').pop()?.toLowerCase();
    if (ext && ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'svg', 'css', 'js', 'ico', 'xml', 'zip'].includes(ext)) return false;
    return true;
  } catch {
    return false;
  }
}

function extractLinks($: cheerio.CheerioAPI, currentUrl: string): string[] {
  const links: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const absolute = new URL(href, currentUrl).toString();
      const normalized = normalizeUrl(absolute);
      if (normalized && isValidUrl(normalized)) {
        links.push(normalized);
      }
    } catch {
      // skip invalid hrefs
    }
  });
  return links;
}

function extractContent($: cheerio.CheerioAPI): string {
  const pageHeading = $('.Page-pageHeading, h1').first().text();
  const pageSubheading = $('.Page-pageSubHeading').first().text();

  // Remove scripts, styles, and invisible elements
  $('script, style, iframe, noscript').remove();

  // Remove site chrome by role and specific class patterns — NOT by tag name
  // (avoids stripping <header> / <footer> tags used for content sections)
  $('[role="navigation"], [role="banner"], [role="contentinfo"]').remove();
  $('nav, .nav, .navigation, .menu, .site-header, .site-footer').remove();
  $('[class*="mobile-menu"], [class*="burger"], [id*="mobile-nav"], [id*="main-menu"]').remove();
  $('.breadcrumb, .pagination, .social-links, .cookie-notice, .skip-link').remove();

  // Try semantic containers, then common CMS content wrappers, then body
  const target =
    $('main, article, [role="main"]').first().length
      ? $('main, article, [role="main"]').first()
      : $('#content, #main-content, .content, .page-content, .entry-content, .region-content, [class*="page-body"]').first().length
        ? $('#content, #main-content, .content, .page-content, .entry-content, .region-content, [class*="page-body"]').first()
        : $('body');

  return [pageHeading, pageSubheading, target.text()]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function scrapeWebsite(): Promise<ScrapedPage[]> {
  const visited = new Set<string>();
  const queue: string[] = [normalizeUrl(BASE_URL)];
  const pages: ScrapedPage[] = [];

  console.log('Starting scrape from:', BASE_URL);

  while (queue.length > 0 && pages.length < MAX_PAGES) {
    const url = queue.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);

    try {
      await delay(DELAY_MS);
      const response = await axios.get(url, {
        timeout: 10000,
        headers: { 'User-Agent': 'BYUH-Receiving-Bot/1.0 (educational crawler)' },
      });

      const contentType = String(response.headers['content-type'] ?? '');
      if (!contentType.includes('text/html')) continue;

      const $ = cheerio.load(response.data);
      const title = $('title').text().trim() || $('h1').first().text().trim() || url;
      const content = extractContent($);

      if (content.length < 50) {
        console.log(`  Skipping (too short): ${url}`);
        continue;
      }

      console.log(`Scraping: ${url}\n  -> ${title} (${content.length} chars)`);
      pages.push({ url, title, content });

      // Enqueue new links
      const links = extractLinks($, url);
      for (const link of links) {
        if (!visited.has(link) && !queue.includes(link)) {
          queue.push(link);
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`  Failed to scrape ${url}: ${message}`);
    }
  }

  console.log(`\nCrawl complete: ${pages.length} pages scraped`);
  return pages;
}
