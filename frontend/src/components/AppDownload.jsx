import { useEffect, useState } from 'react';
import { IS_NATIVE_APP, api } from '../api';
import Icon from './icons';

// Public settings are fetched once per page load and shared by every caller.
let publicSettings = null;
const loadPublicSettings = () => {
  publicSettings ??= api('/settings/public').then((r) => r.settings).catch(() => { publicSettings = null; return null; });
  return publicSettings;
};

// Only https links or same-site paths. The server already checks this; this is a second guard.
const safeUrl = (url) => typeof url === 'string' && (/^https:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//')));

// "Download the Android app" bar. Renders nothing until an admin turns it on in Settings → App download.
export default function AppDownload({ compact = false }) {
  const [download, setDownload] = useState(null);
  useEffect(() => {
    if (IS_NATIVE_APP) return undefined;
    let live = true;
    loadPublicSettings().then((s) => { if (live) setDownload(s?.appDownload || null); });
    return () => { live = false; };
  }, []);
  // Hidden inside the Android app itself, and until an admin sets a safe link.
  if (IS_NATIVE_APP || !download || !safeUrl(download.url)) return null;
  const sameSite = download.url.startsWith('/');
  return (
    <div className={`app-download ${compact ? 'compact' : ''}`} role="region" aria-label="Android app">
      <span className="app-download-icon" aria-hidden="true"><Icon name="download" size={22} /></span>
      <span className="app-download-text">
        <strong>Get the Android app</strong>
        <span className="muted small">{download.version ? `Version ${download.version} · ` : ''}Install the APK on your phone</span>
      </span>
      <a
        className="btn primary small"
        href={download.url}
        {...(sameSite ? { download: '' } : { target: '_blank', rel: 'noopener noreferrer' })}
      >
        <Icon name="download" size={18} />Download APK
      </a>
    </div>
  );
}
