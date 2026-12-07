/**
 * Helpers for normalizing Google Search Console verification tokens and
 * advertising / analytics tag IDs from either raw IDs or pasted HTML snippets.
 */

export function extractGoogleVerificationToken(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";

  const metaContentMatch = value.match(/content\s*=\s*["']([^"']+)["']/i);
  if (metaContentMatch?.[1]) {
    return metaContentMatch[1].trim();
  }

  const filenameMatch = value.match(/^google([a-z0-9_-]+)\.html$/i);
  if (filenameMatch?.[1]) {
    return value;
  }

  return value;
}

export function extractBingVerificationToken(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";

  const metaContentMatch = value.match(/content\s*=\s*["']([^"']+)["']/i);
  if (metaContentMatch?.[1]) {
    return metaContentMatch[1].trim();
  }

  return value;
}

export function extractGtmId(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";
  const found = value.match(/GTM-[A-Z0-9]+/i);
  return found ? found[0].toUpperCase() : "";
}

export function extractGa4Id(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";
  const found = value.match(/\bG-[A-Z0-9]+\b/i);
  return found ? found[0].toUpperCase() : "";
}

export function extractGoogleAdsId(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";
  const found = value.match(/\bAW-[0-9]+\b/i);
  return found ? found[0].toUpperCase() : "";
}

export function extractMetaPixelId(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";
  if (/^[0-9]+$/.test(value)) return value;
  const initMatch = value.match(/fbq\s*\(\s*['"]init['"]\s*,\s*['"]([0-9]+)['"]/i);
  if (initMatch?.[1]) return initMatch[1];
  const srcMatch = value.match(/[?&]id=([0-9]+)/i);
  if (srcMatch?.[1]) return srcMatch[1];
  return "";
}

export function normalizeTrackingSetting(key: string, value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  switch (key) {
    case "google_site_verification":
      return extractGoogleVerificationToken(trimmed);
    case "bing_site_verification":
      return extractBingVerificationToken(trimmed);
    case "gtm_id":
      return extractGtmId(trimmed) || trimmed;
    case "ga4_id":
      return extractGa4Id(trimmed) || trimmed;
    case "google_ads_id":
      return extractGoogleAdsId(trimmed) || trimmed;
    case "meta_pixel_id":
      return extractMetaPixelId(trimmed) || trimmed;
    default:
      return trimmed;
  }
}
