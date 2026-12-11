import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, apiObjectUrl, apiUpload } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, ConfirmButton } from '../../components/ui';
import Icon from '../../components/icons';
import { fmtDateTime, toLocalInput } from '../../format';
import { BannerSlide } from '../../player/Banner';
import {
  AdminPage, Field, Loading, Panel,
} from '../ui';

const STATUS_TAG = {
  live: <span className="tag good">Live</span>,
  scheduled: <span className="tag info">Scheduled</span>,
  expired: <span className="tag">Expired</span>,
  draft: <span className="tag warn">Draft</span>,
};
const PAGES = [
  { value: 'wallet', label: 'Wallet page' },
  { value: 'bonus', label: 'Daily Bonus page' },
  { value: 'request_points', label: 'Request points section (JPG)' },
];
const AUDIENCE = { all: 'Players and agents', players: 'Players only', agents: 'Agents only' };
const LINK_RE = /^\/(play|agent)(\/[\w\-/?=&]*)?$/;
const strip = (u) => u?.replace(/^\/api/, '');
const kb = (n) => `${Math.round(n / 1024)} KB`;

// Loads an admin-only image (needs the token) as an object URL.
function useAdminImage(url) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!url) { setSrc(null); return undefined; }
    let alive = true;
    let made;
    apiObjectUrl(strip(url)).then((u) => { made = u; if (alive) setSrc(u); }).catch(() => alive && setSrc(null));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [url]);
  return src;
}

const readSize = (file) => new Promise((resolve) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => resolve({ url, width: img.naturalWidth, height: img.naturalHeight });
  img.onerror = () => resolve({ url, width: 0, height: 0 });
  img.src = url;
});

function checkFile(file, info, rule, maxBytes, jpegOnly) {
  if (jpegOnly ? file.type !== 'image/jpeg' : !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    return jpegOnly ? 'Use a JPG/JPEG image for the Request points section.' : 'Use a PNG, JPEG, WebP or GIF image.';
  }
  if (file.size > maxBytes) return `This file is ${kb(file.size)}. The limit is ${kb(maxBytes)}.`;
  if (!info.width) return 'This image could not be read.';
  if (info.width < rule.minWidth || info.height < rule.minHeight) return `This image is ${info.width} × ${info.height} px. Minimum ${rule.minWidth} × ${rule.minHeight} px.`;
  if (info.width > rule.maxSide || info.height > rule.maxSide) return `Images can be at most ${rule.maxSide} px on each side.`;
  if (rule.landscape && info.width < info.height * 1.5) return `Desktop images should be a wide strip (at least 3:2). This one is ${info.width} × ${info.height} px.`;
  return null;
}

function ImageSlot({ banner, variant, limits, current, onChanged, onLocal, requestPoints, placementChanged }) {
  const jpegOnly = requestPoints || banner.placements.includes('request_points');
  const rule = jpegOnly ? limits.dimensions.requestPoints : limits.dimensions[variant];
  const [pending, setPending] = useState(null); // { file, url, width, height, error }
  const action = useAction();
  const meta = banner[`${variant}Image`];
  // Released a moment later so a preview still showing it can switch to the uploaded image first.
  useEffect(() => () => { const u = pending?.url; if (u) setTimeout(() => URL.revokeObjectURL(u), 5000); }, [pending]);
  useEffect(() => { onLocal(variant, pending && !pending.error ? pending.url : null); }, [pending, variant, onLocal]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const info = await readSize(file);
    setPending({ file, ...info, error: checkFile(file, info, rule, limits.maxBytes, jpegOnly) });
  };
  const upload = () => action.run(async () => {
    const res = await apiUpload(`/admin/banners/${banner.id}/image/${variant}`, pending.file);
    setPending(null);
    await onChanged(res.message);
  });
  const remove = () => action.run(async () => {
    const res = await api(`/admin/banners/${banner.id}/image/${variant}`, { method: 'DELETE' });
    await onChanged(res.message);
  });

  return (
    <div className="img-slot">
      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <strong>{variant === 'desktop' ? 'Desktop image' : 'Mobile image'}{variant === 'desktop' ? ' (required)' : ' (optional)'}</strong>
        <span className="small muted">Recommended {rule.recommended}</span>
      </div>
      <div className="img-thumb">
        {pending?.url ? <img src={pending.url} alt="" /> : current ? <img src={current} alt="" /> : <span className="muted small">{variant === 'mobile' ? 'Phones will use the desktop image' : 'No image yet'}</span>}
      </div>
      <div className="small muted">
        {pending ? `New: ${pending.width} × ${pending.height} px · ${kb(pending.file.size)} (not uploaded yet)`
          : meta ? `${meta.width} × ${meta.height} px · ${kb(meta.size)}` : `${jpegOnly ? 'JPG/JPEG' : 'PNG, JPEG, WebP or GIF'} up to ${kb(limits.maxBytes)}`}
      </div>
      {pending?.error && <span className="field-error">{pending.error}</span>}
      <div className="toolbar">
        <label className="btn small">
          <Icon name="plus" size={14} />{meta || pending ? 'Choose another' : 'Choose image'}
          <input type="file" accept={jpegOnly ? 'image/jpeg,.jpg,.jpeg' : 'image/png,image/jpeg,image/webp,image/gif'} onChange={pick} hidden />
        </label>
        {pending && !pending.error && <button type="button" className="primary small" disabled={action.busy || placementChanged} onClick={upload}>{action.busy ? 'Uploading…' : meta ? 'Replace image' : 'Upload image'}</button>}
        {pending && <button type="button" className="small ghost" onClick={() => setPending(null)}>Discard</button>}
        {!pending && meta && (variant === 'mobile' || !banner.active) && (
          <ConfirmButton className="danger" disabled={action.busy} onConfirm={remove} confirmLabel="Remove image?">Remove</ConfirmButton>
        )}
      </div>
      {placementChanged && <span className="small muted">Save the selected page placements before uploading.</span>}
      {action.error && <span className="field-error">{action.error}</span>}
    </div>
  );
}

const toForm = (b) => ({
  title: b.title, description: b.description, buttonText: b.buttonText, buttonLink: b.buttonLink, altText: b.altText,
  placements: b.placements, audience: b.audience,
  startsAt: b.startsAt ? toLocalInput(b.startsAt) : '', endsAt: b.endsAt ? toLocalInput(b.endsAt) : '',
});

function Editor({ banner, limits, onChanged, onClose }) {
  const [form, setForm] = useState(() => toForm(banner));
  useEffect(() => setForm(toForm(banner)), [banner]);
  const action = useAction();
  const desktopSrc = useAdminImage(banner.desktopImage?.url);
  const mobileSrc = useAdminImage(banner.mobileImage?.url);
  const [local, setLocal] = useState({ desktop: null, mobile: null });
  const onLocal = useMemo(() => (variant, url) => setLocal((l) => (l[variant] === url ? l : { ...l, [variant]: url })), []);

  const errors = {
    buttonLink: form.buttonLink && !LINK_RE.test(form.buttonLink.trim()) ? 'Use an in-app path such as /play/games.' : (form.buttonText.trim() && !form.buttonLink.trim()) ? 'Add a link for the button.' : null,
    buttonText: form.buttonLink.trim() && !form.buttonText.trim() ? 'Add button text, or clear the link.' : null,
    endsAt: form.startsAt && form.endsAt && form.endsAt <= form.startsAt ? 'End must be after start.' : null,
    placements: form.placements.length ? null : 'Choose at least one page.',
  };
  const valid = !Object.values(errors).some(Boolean);
  const payload = {
    title: form.title.trim(), description: form.description.trim(), buttonText: form.buttonText.trim(), buttonLink: form.buttonLink.trim(), altText: form.altText.trim(),
    placements: form.placements, audience: form.audience,
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
  };
  const dirty = JSON.stringify(toForm(banner)) !== JSON.stringify(form);
  const placementChanged = JSON.stringify(banner.placements) !== JSON.stringify(form.placements);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = (e) => {
    e?.preventDefault();
    if (!valid) return;
    action.run(async () => { const r = await api(`/admin/banners/${banner.id}`, { method: 'PATCH', body: payload }); await onChanged(r.message); });
  };
  const publish = (active) => action.run(async () => {
    const r = await api(`/admin/banners/${banner.id}`, { method: 'PATCH', body: { ...(dirty ? payload : {}), active } });
    await onChanged(r.message);
  });

  const preview = { ...banner, ...payload };
  return (
    <Panel
      icon="sparkles"
      title={banner.title || 'Untitled banner'}
      subtitle={<>Status: {STATUS_TAG[banner.status]} · last saved {fmtDateTime(banner.updatedAt)}</>}
      actions={(
        <>
          {banner.active
            ? <ConfirmButton disabled={action.busy} onConfirm={() => publish(false)} confirmLabel="Hide from users?">Hide</ConfirmButton>
            : <ConfirmButton className="primary" disabled={action.busy || !banner.desktopImage || !valid} onConfirm={() => publish(true)} confirmLabel="Publish to users?">{banner.desktopImage ? 'Publish' : 'Upload a desktop image to publish'}</ConfirmButton>}
          <button type="button" className="small ghost" onClick={onClose}>Close</button>
        </>
      )}
    >
      <Alert error={action.error && { message: action.error }} />
      <div className="banner-editor">
        <form className="stack" onSubmit={save} noValidate>
          <div className="fgrid">
            <ImageSlot banner={banner} variant="desktop" limits={limits} current={desktopSrc} onChanged={onChanged} onLocal={onLocal} requestPoints={form.placements.includes('request_points')} placementChanged={placementChanged} />
            <ImageSlot banner={banner} variant="mobile" limits={limits} current={mobileSrc} onChanged={onChanged} onLocal={onLocal} requestPoints={form.placements.includes('request_points')} placementChanged={placementChanged} />
            <Field label="Title (optional)" className="full"><input maxLength={80} value={form.title} onChange={set('title')} placeholder="e.g. Festival Prediction Cup" /></Field>
            <Field label="Description (optional)" className="full" hint={`${form.description.length}/300`}><textarea rows={2} maxLength={300} value={form.description} onChange={set('description')} /></Field>
            <Field label="Button text (optional)" error={errors.buttonText}><input maxLength={30} value={form.buttonText} onChange={set('buttonText')} placeholder="e.g. See games" /></Field>
            <Field label="Button link" error={errors.buttonLink} hint="In-app path, e.g. /play/games"><input maxLength={120} value={form.buttonLink} onChange={set('buttonLink')} placeholder="/play/games" /></Field>
            <Field label="Image description" className="full" hint="Read aloud by screen readers. Describe any text in the image."><input maxLength={150} value={form.altText} onChange={set('altText')} /></Field>
            <div className="field">
              Show on
              <div className="toolbar">
                {PAGES.map((p) => (
                  <label key={p.value} className="check-inline">
                    <input type="checkbox" checked={form.placements.includes(p.value)} onChange={(e) => setForm({ ...form, placements: e.target.checked ? [...form.placements, p.value] : form.placements.filter((x) => x !== p.value) })} />{p.label}
                  </label>
                ))}
              </div>
              {errors.placements && <span className="field-error">{errors.placements}</span>}
            </div>
            <Field label="Who sees it">
              <select value={form.audience} onChange={set('audience')}>{Object.entries(AUDIENCE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </Field>
            <Field label="Show from (optional)"><input type="datetime-local" value={form.startsAt} onChange={set('startsAt')} /></Field>
            <Field label="Show until (optional)" error={errors.endsAt}><input type="datetime-local" value={form.endsAt} onChange={set('endsAt')} /></Field>
          </div>
          <p className="small muted">Do not include payment details, contact numbers or anything suggesting points can be bought or cashed out.</p>
          <div className="toolbar">
            <button type="submit" className="primary small" disabled={!valid || !dirty || action.busy}>{action.busy ? 'Saving…' : 'Save details'}</button>
            {dirty && <button type="button" className="small ghost" onClick={() => setForm(toForm(banner))}>Discard changes</button>}
          </div>
        </form>
        <div className="stack">
          <div className="small muted">Preview on a desktop wallet</div>
          <div className="preview-frame desktop"><BannerSlide banner={preview} desktopSrc={local.desktop || desktopSrc} mobileSrc={local.mobile || mobileSrc} forceVariant="desktop" /></div>
          <div className="small muted">Preview on a phone</div>
          <div className="preview-frame mobile"><BannerSlide banner={preview} desktopSrc={local.desktop || desktopSrc} mobileSrc={local.mobile || mobileSrc} forceVariant="mobile" /></div>
        </div>
      </div>
    </Panel>
  );
}

function Thumb({ url }) {
  const src = useAdminImage(url);
  return <span className="banner-thumb">{src ? <img src={src} alt="" /> : <Icon name="sparkles" size={18} />}</span>;
}

function WalletImageUploader({ onUpdated }) {
  const current = useApi(() => api('/admin/banners/wallet-image'), []);
  const currentSrc = useAdminImage(current.data?.image?.url);
  const action = useAction();
  const [file, setFile] = useState(null);
  const [localSrc, setLocalSrc] = useState(null);
  useEffect(() => () => { if (localSrc) URL.revokeObjectURL(localSrc); }, [localSrc]);

  const pick = (event) => {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    if (!['image/jpeg', 'image/png'].includes(next.type)) {
      setFile(null);
      setLocalSrc(null);
      action.setError('Choose a JPG/JPEG or PNG image.');
      return;
    }
    if (next.size > 2 * 1024 * 1024) {
      setFile(null);
      setLocalSrc(null);
      action.setError('The image must be 2 MB or smaller.');
      return;
    }
    action.setError(null);
    setFile(next);
    setLocalSrc(URL.createObjectURL(next));
  };

  const upload = () => action.run(async () => {
    const result = await apiUpload('/admin/banners/wallet-image', file);
    setFile(null);
    setLocalSrc(null);
    await Promise.all([current.reload(), onUpdated()]);
    return result;
  }, (result) => result.message);

  const remove = () => action.run(async () => {
    const result = await api('/admin/banners/wallet-image', { method: 'DELETE' });
    setFile(null);
    setLocalSrc(null);
    await Promise.all([current.reload(), onUpdated()]);
    return result;
  }, (result) => result.message);

  const preview = localSrc || currentSrc;
  return (
    <Panel icon="wallet" title="Wallet image for users" subtitle="Upload once to publish it on the player and agent Wallet pages immediately. JPG/JPEG or PNG, up to 2 MB.">
      <Alert error={current.error || (action.error && { message: action.error })} message={action.message} />
      <p className="small muted">Use announcement artwork only. Do not include payment details; points are virtual and cannot be purchased.</p>
      <div className="grid-2">
        <div className="img-thumb wallet-image-preview">
          {preview ? <img src={preview} alt="Wallet image preview" /> : <span className="small muted">{current.loading ? 'Loading current image…' : 'No wallet image uploaded yet.'}</span>}
        </div>
        <div className="stack-sm" style={{ alignContent: 'center' }}>
          {file && <span className="small muted">Selected: {file.name} · {kb(file.size)}</span>}
          {current.data?.image && !file && <span className="small muted">Current image: {current.data.image.width} × {current.data.image.height} px · {kb(current.data.image.size)}</span>}
          <div className="toolbar">
            <label className="btn small">
              <Icon name="plus" size={14} />{current.data?.image ? 'Choose replacement' : 'Choose JPG or PNG'}
              <input type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" onChange={pick} hidden />
            </label>
            <button type="button" className="primary small" disabled={!file || action.busy} onClick={upload}>{action.busy ? 'Uploading…' : 'Upload and show on Wallet'}</button>
            {current.data?.image && <ConfirmButton className="danger small" disabled={action.busy} onConfirm={remove} confirmLabel="Remove wallet image?">Remove</ConfirmButton>}
          </div>
          <span className="small muted">The image is published to all players and agents. Their Wallet pages refresh automatically within seconds.</span>
        </div>
      </div>
    </Panel>
  );
}

export default function AdminBanners() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('id');
  const { data, error, loading, reload } = useApi(() => api('/admin/banners'), []);
  const action = useAction();
  const banners = data?.banners || [];
  const current = banners.find((b) => b.id === selected);
  const open = (id) => setParams(id ? { id } : {});

  const changed = async (msg) => { action.setMessage(msg); await reload(); };
  const create = () => action.run(async () => {
    const r = await api('/admin/banners', { method: 'POST', body: {} });
    await reload();
    open(r.banner.id);
    return r;
  }, (r) => r.message);
  const move = (index, dir) => action.run(async () => {
    const ids = banners.map((b) => b.id);
    [ids[index], ids[index + dir]] = [ids[index + dir], ids[index]];
    await api('/admin/banners/order', { method: 'PUT', body: { ids } });
    await reload();
  }, 'Order saved.');
  const remove = (b) => action.run(async () => {
    await api(`/admin/banners/${b.id}`, { method: 'DELETE' });
    if (selected === b.id) open(null);
    await reload();
  }, 'Banner deleted.');

  return (
    <AdminPage
      icon="sparkles"
      title="Wallet Banners"
      subtitle="Upload and publish wallet images. Choose the Request points placement to show a JPG inside the player request form."
      actions={<button type="button" className="primary" onClick={create} disabled={action.busy || banners.length >= (data?.limits.maxBanners ?? 20)}><Icon name="plus" size={16} />New banner</button>}
    >
      <Alert error={error || (action.error && { message: action.error })} message={action.message} />
      <WalletImageUploader onUpdated={reload} />
      {current && data && <Editor key={current.id} banner={current} limits={data.limits} onChanged={changed} onClose={() => open(null)} />}
      <Panel icon="list" title="All banners" subtitle="Live banners rotate in their selected wallet placements." flush>
        {!data && loading ? <Loading /> : banners.length === 0 ? (
          <div className="empty">No banners yet. Create one to show an announcement on the Wallet page.</div>
        ) : (
          <div className="banner-list">
            {banners.map((b, i) => (
              <div key={b.id} className={`banner-row ${b.id === selected ? 'selected' : ''}`}>
                <span className="order-btns">
                  <button type="button" className="icon-btn" aria-label={`Move ${b.title || 'banner'} up`} disabled={i === 0 || action.busy} onClick={() => move(i, -1)}><Icon name="chevronDown" size={14} className="flip-y" /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${b.title || 'banner'} down`} disabled={i === banners.length - 1 || action.busy} onClick={() => move(i, 1)}><Icon name="chevronDown" size={14} /></button>
                </span>
                <Thumb url={b.desktopImage?.url} />
                <span style={{ minWidth: 0 }}>
                  <strong className="ellipsis" style={{ display: 'block' }}>{b.title || 'Untitled banner'}</strong>
                  <span className="small muted">
                    {b.placements.map((p) => ({ wallet: 'Wallet', bonus: 'Daily Bonus', request_points: 'Request points' }[p] || p)).join(' + ')} · {AUDIENCE[b.audience]}
                    {b.startsAt && ` · from ${fmtDateTime(b.startsAt)}`}{b.endsAt && ` · until ${fmtDateTime(b.endsAt)}`}
                    {!b.mobileImage && b.desktopImage && ' · no mobile image'}
                  </span>
                </span>
                {STATUS_TAG[b.status]}
                <span className="row-actions">
                  <button type="button" className="small" onClick={() => open(b.id)}>Edit</button>
                  <ConfirmButton className="danger" disabled={action.busy} onConfirm={() => remove(b)} confirmLabel="Delete banner?">Delete</ConfirmButton>
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </AdminPage>
  );
}
