import { AnalyticsEvents } from "./AnalyticsEvents";
import {
  extractGa4Id,
  extractGoogleAdsId,
  extractGtmId,
  extractMetaPixelId,
} from "../lib/tracking-codes";

function match(value: string | undefined, pattern: RegExp) {
  const trimmed = value?.trim() ?? "";
  return pattern.test(trimmed) ? trimmed : "";
}

function resolveIds(settings: Record<string, string>) {
  const gtmId = extractGtmId(settings.gtm_id);
  const ga4Id = extractGa4Id(settings.ga4_id);
  const adsId = extractGoogleAdsId(settings.google_ads_id);
  const conversionLabel = match(
    settings.google_ads_conversion_label,
    /^[A-Za-z0-9_-]+$/,
  );
  const metaPixelId = extractMetaPixelId(settings.meta_pixel_id);
  const directGoogleIds = [ga4Id, adsId].filter(Boolean);
  const primaryGoogleId = directGoogleIds[0];

  return { gtmId, adsId, conversionLabel, metaPixelId, directGoogleIds, primaryGoogleId };
}

export function TrackingHeadScripts({
  settings,
}: {
  settings: Record<string, string>;
}) {
  const { gtmId, metaPixelId, directGoogleIds, primaryGoogleId } =
    resolveIds(settings);

  return (
    <>
      {gtmId && (
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${gtmId}');`,
          }}
        />
      )}

      {primaryGoogleId && (
        <>
          <script
            async
            src={`https://www.googletagmanager.com/gtag/js?id=${primaryGoogleId}`}
          />
          <script
            dangerouslySetInnerHTML={{
              __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
window.gtag=gtag;gtag('js',new Date());${directGoogleIds
                .map((id) => `gtag('config','${id}');`)
                .join("")}`,
            }}
          />
        </>
      )}

      {metaPixelId && (
        <script
          dangerouslySetInnerHTML={{
            __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${metaPixelId}');fbq('track','PageView');`,
          }}
        />
      )}
    </>
  );
}

export function TrackingScripts({
  settings,
}: {
  settings: Record<string, string>;
}) {
  const { gtmId, adsId, conversionLabel, metaPixelId } = resolveIds(settings);

  return (
    <>
      {gtmId && (
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
            height="0"
            width="0"
            title="Google Tag Manager"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
      )}

      {metaPixelId && (
        <noscript>
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            alt=""
            src={`https://www.facebook.com/tr?id=${metaPixelId}&ev=PageView&noscript=1`}
          />
        </noscript>
      )}

      <AnalyticsEvents
        googleAdsId={adsId || undefined}
        conversionLabel={conversionLabel || undefined}
      />
    </>
  );
}
