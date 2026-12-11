import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, assetUrl } from '../api';
import { useApi } from '../hooks';
import Icon from '../components/icons';

// One banner: the mobile image (if any) on narrow screens, the desktop image otherwise.
// `forceVariant` lets the admin preview show either version at any width.
export function BannerSlide({ banner, desktopSrc, mobileSrc, forceVariant }) {
  const desktop = desktopSrc ?? assetUrl(banner.desktopImage?.url);
  const mobile = mobileSrc ?? assetUrl(banner.mobileImage?.url);
  const src = forceVariant === 'mobile' ? (mobile || desktop) : desktop;
  const hasText = banner.title || banner.description || (banner.buttonText && banner.buttonLink);
  return (
    <figure className="wbanner-slide">
      <picture>
        {!forceVariant && mobile && <source media="(max-width: 640px)" srcSet={mobile} />}
        {src
          ? <img className={banner.imageOnly ? 'wallet-banner-image' : undefined} src={src} alt={banner.altText || banner.title || 'Announcement'} loading="lazy" />
          : <div className="wbanner-missing">No image yet</div>}
      </picture>
      {hasText && (
        <figcaption>
          <div style={{ minWidth: 0 }}>
            {banner.title && <strong className="wbanner-title">{banner.title}</strong>}
            {banner.description && <p>{banner.description}</p>}
          </div>
          {banner.buttonText && banner.buttonLink && (
            forceVariant !== undefined
              ? <span className="btn primary small">{banner.buttonText}</span>
              : <Link to={banner.buttonLink} className="btn primary small">{banner.buttonText}<Icon name="arrowRight" size={14} /></Link>
          )}
        </figcaption>
      )}
    </figure>
  );
}

// Banners an admin has published for this page. Renders nothing when there are none.
export default function Banner({ placement = 'wallet' }) {
  const { data, reload } = useApi(() => api('/banners', { query: { placement } }), [placement]);
  const banners = data?.banners || [];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = banners.length;

  // Pick up admin uploads while the wallet stays open; focus/visibility refreshes
  // also make the latest image appear as soon as a player returns to the tab.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    const timer = setInterval(refresh, 10000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  useEffect(() => {
    if (count < 2 || paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), 7000);
    return () => clearInterval(t);
  }, [count, paused]);

  if (!count) return null;
  const i = index % count;
  return (
    <section
      className="wbanner"
      aria-roledescription="carousel"
      aria-label="Announcements"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <BannerSlide banner={banners[i]} />
      {count > 1 && (
        <div className="wbanner-nav">
          <button type="button" className="icon-btn" aria-label="Previous announcement" onClick={() => setIndex((i - 1 + count) % count)}><Icon name="arrowLeft" size={16} /></button>
          {banners.map((b, n) => (
            <button key={b.id} type="button" className={`wbanner-dot ${n === i ? 'on' : ''}`} aria-label={`Announcement ${n + 1} of ${count}`} aria-current={n === i} onClick={() => setIndex(n)} />
          ))}
          <button type="button" className="icon-btn" aria-label="Next announcement" onClick={() => setIndex((i + 1) % count)}><Icon name="arrowRight" size={16} /></button>
        </div>
      )}
    </section>
  );
}
