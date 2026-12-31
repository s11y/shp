import type { Tracking } from "../../src/domain/tracking";

// The base code each service gives out. Rendered on the server, so that it runs without waiting for React.
const googleAnalytics = (id: string) =>
  `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","${id}");`;

const metaPixel = (id: string) =>
  `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");fbq("init","${id}");fbq("track","PageView");`;

const Inline = ({ code }: { code: string }) => <script dangerouslySetInnerHTML={{ __html: code }} />;

// Only the public page renders this, so the admin and its preview are never measured.
export function TrackingTags({ googleAnalyticsId, metaPixelId }: Pick<Tracking, "googleAnalyticsId" | "metaPixelId">) {
  return (
    <>
      {googleAnalyticsId ? (
        <>
          <script async src={`https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`} />
          <Inline code={googleAnalytics(googleAnalyticsId)} />
        </>
      ) : null}
      {metaPixelId ? <Inline code={metaPixel(metaPixelId)} /> : null}
    </>
  );
}
