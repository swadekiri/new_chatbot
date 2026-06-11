import axios from 'axios';
import * as cheerio from 'cheerio';

const QTRACK_HOSTNAME = 'qtrack.io';

export interface QtrackPackageStatus {
  trackingNumber: string;
  status: string;
  location: string;
  details: string;
  found: boolean;
  escalationNeeded: boolean;
  message?: string;
}

function normalizeTrackingNumber(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

function buildQtrackUrl(trackingNumber: string): string | null {
  const template = process.env.QTRACK_LOOKUP_URL;
  if (!template) return null;

  const url = template.includes('{trackingNumber}')
    ? template.replaceAll('{trackingNumber}', encodeURIComponent(trackingNumber))
    : `${template}${template.includes('?') ? '&' : '?'}trackingNumber=${encodeURIComponent(trackingNumber)}`;

  try {
    const parsed = new URL(url);
    if (parsed.hostname !== QTRACK_HOSTNAME && !parsed.hostname.endsWith(`.${QTRACK_HOSTNAME}`)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function textFromSelector($: cheerio.CheerioAPI, selector?: string): string {
  if (!selector) return '';
  return $(selector).text().replace(/\s+/g, ' ').trim();
}

function inferStatus(text: string): string {
  const normalized = text.toLowerCase();

  if (normalized.includes('arrived') || normalized.includes('ready for pickup')) return 'Arrived';
  if (normalized.includes('processing') || normalized.includes('received')) return 'Processing';
  if (normalized.includes('in transit') || normalized.includes('transit')) return 'In Transit';
  if (normalized.includes('delivered')) return 'Delivered';
  if (normalized.includes('not found') || normalized.includes('no results')) return 'Not Found';

  return 'Status unavailable';
}

function inferLocation(text: string): string {
  const locationMatch = text.match(/(?:location|desk|pickup|at)\s*:?\s*([^.;\n]{4,100})/i);
  return locationMatch?.[1]?.trim() || 'Campus Receiving & Distribution desk';
}

export async function checkQtrackPackage(input: string): Promise<QtrackPackageStatus> {
  const trackingNumber = normalizeTrackingNumber(input);
  const lookupUrl = buildQtrackUrl(trackingNumber);

  if (!trackingNumber || trackingNumber.length < 6) {
    return {
      trackingNumber,
      status: 'Invalid tracking number',
      location: 'Campus Receiving & Distribution desk',
      details: '',
      found: false,
      escalationNeeded: true,
      message: 'The tracking number could not be extracted cleanly. Escalate this question to staff.',
    };
  }

  if (!lookupUrl) {
    return {
      trackingNumber,
      status: 'QTrack lookup not configured',
      location: 'Campus Receiving & Distribution desk',
      details: '',
      found: false,
      escalationNeeded: true,
      message:
        'Set QTRACK_LOOKUP_URL to a qtrack.io lookup URL template containing {trackingNumber}. Escalate this question to staff until it is configured.',
    };
  }

  try {
    const response = await axios.get(lookupUrl, {
      timeout: 10000,
      headers: {
        'User-Agent': 'BYUH-Receiving-Bot/1.0 (QTrack package lookup)',
      },
    });

    const $ = cheerio.load(response.data);
    const selectorText = textFromSelector($, process.env.QTRACK_STATUS_SELECTOR);
    const fallbackText = $('body').text().replace(/\s+/g, ' ').trim();
    const details = selectorText || fallbackText;
    const status = inferStatus(details);
    const found = Boolean(details) && status !== 'Not Found' && status !== 'Status unavailable';

    return {
      trackingNumber,
      status,
      location: inferLocation(details),
      details: details.slice(0, 1000),
      found,
      escalationNeeded: !found,
      message: found
        ? undefined
        : 'QTrack did not return a clear live status. Escalate this question to staff.',
    };
  } catch {
    return {
      trackingNumber,
      status: 'QTrack lookup blocked',
      location: 'Campus Receiving & Distribution desk',
      details: '',
      found: false,
      escalationNeeded: true,
      message: 'QTrack could not be reached or is behind a security wall. Escalate this question to staff.',
    };
  }
}
