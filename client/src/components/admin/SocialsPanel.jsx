import React, { useCallback, useEffect, useState } from 'react';
import MediaManager from './MediaManager';

const blankAccount = { platform: 'instagram', handle: '', url: '', label: '', showOnSite: true, followers: '', managedBy: '', notes: '' };
const blankPost = { title: '', caption: '', hashtags: '', platforms: [], plannedAt: '', status: 'Idea', assigneeId: '', media: [], postedLinks: {}, notes: '' };
const STATUS_CLASS = { Idea: 'is-idea', Draft: 'is-draft', Ready: 'is-ready', Posted: 'is-posted' };

const pad = (value) => String(value).padStart(2, '0');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const when = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Marketing > Socials: the shop's social accounts (also shown in the website footer)
// and a planner for posts: caption, photos, where it goes, when, and who posts it.
function SocialsPanel({ request, authHeaders }) {
  const [data, setData] = useState(null);
  const [people, setPeople] = useState({ team: [], groups: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [account, setAccount] = useState(null);
  const [accountId, setAccountId] = useState('');
  const [post, setPost] = useState(null);
  const [postId, setPostId] = useState('');
  const [view, setView] = useState('upcoming');

  const load = useCallback(async () => {
    try {
      const [socials, team] = await Promise.all([request('/socials'), request('/team')]);
      setData(socials);
      setPeople({ team: team.team || [], groups: team.groups || [] });
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn, message) => {
    setError('');
    setNotice('');
    try {
      await fn();
      if (message) setNotice(message);
      await load();
      return true;
    } catch (runError) {
      setError(runError.message);
      return false;
    }
  };

  if (!data) return <div className="admin-card">{error ? <p className="order-message order-message-error">{error}</p> : <p>Loading…</p>}</div>;
  const { accounts, posts, platforms, statuses } = data;
  const label = (platform) => platforms[platform]?.label || platform;
  const personName = (id) => {
    if (!id) return '';
    if (id.startsWith('group:')) return people.groups.find((group) => `group:${group._id}` === id)?.name || '';
    return people.team.find((person) => person._id === id)?.name || '';
  };

  // ---- Accounts ----
  const saveAccount = async (event) => {
    event.preventDefault();
    const body = { ...account, followers: account.followers === '' ? null : account.followers };
    const ok = await run(
      () => (accountId ? request(`/social-accounts/${accountId}`, { method: 'PATCH', body }) : request('/social-accounts', { method: 'POST', body })),
      accountId ? 'Account saved.' : 'Account added.'
    );
    if (ok) setAccount(null);
  };
  const removeAccount = (entry) => {
    if (!window.confirm(`Remove ${label(entry.platform)}${entry.handle ? ` @${entry.handle}` : ''} from the list? (This doesn't touch the account itself.)`)) return;
    run(() => request(`/social-accounts/${entry._id}`, { method: 'DELETE' }), 'Account removed.');
  };
  const moveAccount = (index, direction) => {
    const other = accounts[index + direction];
    const current = accounts[index];
    if (!other) return;
    run(async () => {
      await request(`/social-accounts/${current._id}`, { method: 'PATCH', body: { sort: other.sort } });
      await request(`/social-accounts/${other._id}`, { method: 'PATCH', body: { sort: current.sort } });
    });
  };

  // ---- Posts ----
  const startPost = (entry) => {
    setPostId(entry?._id || '');
    setPost(entry ? { ...blankPost, ...entry, plannedAt: toLocalInput(entry.plannedAt) } : { ...blankPost, platforms: accounts.length ? [accounts[0].platform] : ['instagram'] });
  };
  const savePost = async (event) => {
    event.preventDefault();
    const body = { ...post, plannedAt: post.plannedAt ? new Date(post.plannedAt).toISOString() : '' };
    const ok = await run(
      () => (postId ? request(`/social-posts/${postId}`, { method: 'PATCH', body }) : request('/social-posts', { method: 'POST', body })),
      post.status === 'Ready' && post.assigneeId && post.plannedAt ? `Saved. ${personName(post.assigneeId) || 'They'} will get a task for ${when(body.plannedAt)}.` : 'Post saved.'
    );
    if (ok) setPost(null);
  };
  const setStatus = (entry, status) => run(() => request(`/social-posts/${entry._id}`, { method: 'PATCH', body: { status } }), status === 'Posted' ? 'Marked as posted.' : '');
  const removePost = (entry) => {
    if (!window.confirm(`Delete "${entry.title}"?`)) return;
    run(() => request(`/social-posts/${entry._id}`, { method: 'DELETE' }), 'Post deleted.');
  };
  const copyCaption = async (entry) => {
    const text = [entry.caption.trim(), (entry.hashtags || '').trim()].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Caption copied. Paste it into the app.');
    } catch {
      setError('Copying was blocked by the browser. Select the caption and copy it instead.');
    }
  };
  const togglePlatform = (platform) =>
    setPost((current) => ({ ...current, platforms: current.platforms.includes(platform) ? current.platforms.filter((entry) => entry !== platform) : [...current.platforms, platform] }));

  const now = Date.now();
  const groupsOfPosts = {
    upcoming: posts.filter((entry) => entry.status !== 'Posted' && entry.plannedAt),
    ideas: posts.filter((entry) => entry.status !== 'Posted' && !entry.plannedAt),
    posted: posts.filter((entry) => entry.status === 'Posted').sort((a, b) => String(b.postedAt).localeCompare(String(a.postedAt)))
  };
  const shown = groupsOfPosts[view];
  const captionLength = post ? [post.caption.trim(), post.hashtags.trim()].filter(Boolean).join('\n\n').length : 0;
  const accountFor = (platform) => accounts.find((entry) => entry.platform === platform);

  return (
    <div className="notif-page">
      {error ? <p className="order-message order-message-error" role="alert">{error}</p> : null}
      {notice ? <p className="order-message order-message-success">{notice}</p> : null}

      <section className="admin-card">
        <div className="notif-head">
          <div>
            <h2>Social accounts</h2>
            <p className="notif-sub">Accounts marked "On website" show as links in the site footer, in this order.</p>
          </div>
          {!account ? <button type="button" className="button button-primary" onClick={() => { setAccountId(''); setAccount(blankAccount); }}>+ Add account</button> : null}
        </div>

        {account ? (
          <form className="notif-form" onSubmit={saveAccount}>
            <h3>{accountId ? 'Edit account' : 'Add account'}</h3>
            <div className="notif-add-row">
              <label className="admin-field">
                <span>Platform</span>
                <select value={account.platform} onChange={(event) => setAccount({ ...account, platform: event.target.value })}>
                  {Object.entries(platforms).map(([id, platform]) => <option key={id} value={id}>{platform.label}</option>)}
                </select>
              </label>
              <label className="admin-field notif-grow">
                <span>Handle</span>
                <input type="text" value={account.handle} placeholder="rivercity_creamery" onChange={(event) => setAccount({ ...account, handle: event.target.value })} />
              </label>
            </div>
            <label className="admin-field">
              <span>Profile address {platforms[account.platform]?.hasProfile ? '(optional: made from the handle)' : ''}</span>
              <input type="url" value={account.url} placeholder="https://" onChange={(event) => setAccount({ ...account, url: event.target.value })} />
            </label>
            <div className="notif-add-row">
              <label className="admin-field notif-grow">
                <span>Followers</span>
                <input type="number" min="0" value={account.followers ?? ''} onChange={(event) => setAccount({ ...account, followers: event.target.value })} />
              </label>
              <label className="admin-field notif-grow">
                <span>Who runs it</span>
                <input type="text" value={account.managedBy} placeholder="Austin" onChange={(event) => setAccount({ ...account, managedBy: event.target.value })} />
              </label>
            </div>
            <label className="admin-field">
              <span>Notes (staff only, no passwords)</span>
              <input type="text" value={account.notes} onChange={(event) => setAccount({ ...account, notes: event.target.value })} />
            </label>
            <label className="notif-check">
              <input type="checkbox" checked={account.showOnSite} onChange={(event) => setAccount({ ...account, showOnSite: event.target.checked })} />
              Show on the website
            </label>
            <div className="notif-actions">
              <button type="submit" className="button button-primary">{accountId ? 'Save' : 'Add account'}</button>
              <button type="button" className="button" onClick={() => setAccount(null)}>Cancel</button>
            </div>
          </form>
        ) : null}

        {!accounts.length ? <p className="empty-state">No accounts yet.</p> : null}
        <ul className="notif-rules">
          {accounts.map((entry, index) => (
            <li key={entry._id} className={entry.showOnSite ? '' : 'is-off'}>
              <div className="notif-rule-main">
                <strong>{entry.label || label(entry.platform)}{entry.handle ? ` · @${entry.handle}` : ''}</strong>
                <span className="notif-tags">
                  {entry.showOnSite ? <span className="notif-tag is-team">On website</span> : <span className="notif-tag">Hidden</span>}
                  {entry.followers !== null && entry.followers !== undefined ? <span className="notif-tag">{Number(entry.followers).toLocaleString()} followers</span> : null}
                </span>
                <small>
                  <a href={entry.url} target="_blank" rel="noreferrer">{entry.url}</a>
                  {entry.managedBy ? ` · Run by ${entry.managedBy}` : ''}
                </small>
                {entry.notes ? <small>{entry.notes}</small> : null}
              </div>
              <div className="notif-row-actions">
                <button type="button" className="admin-link-button" disabled={index === 0} onClick={() => moveAccount(index, -1)} aria-label="Move up">↑</button>
                <button type="button" className="admin-link-button" disabled={index === accounts.length - 1} onClick={() => moveAccount(index, 1)} aria-label="Move down">↓</button>
                <button type="button" className="admin-link-button" onClick={() => { setAccountId(entry._id); setAccount({ ...blankAccount, ...entry, followers: entry.followers ?? '' }); }}>Edit</button>
                <button type="button" className="admin-link-button" onClick={() => removeAccount(entry)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="admin-card">
        <div className="notif-head">
          <div>
            <h2>Post planner</h2>
            <p className="notif-sub">
              Plan posts with photos and captions. Mark one Ready with a date and a person, and they get a task to post it that day. Posting itself happens in each app: copy the caption here.
            </p>
          </div>
          {!post ? <button type="button" className="button button-primary" onClick={() => startPost(null)}>+ New post</button> : null}
        </div>

        {post ? (
          <form className="notif-form" onSubmit={savePost}>
            <h3>{postId ? 'Edit post' : 'New post'}</h3>
            <label className="admin-field">
              <span>Title (for us)</span>
              <input type="text" value={post.title} maxLength={120} placeholder="Holiday flavors are here" onChange={(event) => setPost({ ...post, title: event.target.value })} />
            </label>
            <fieldset className="notif-fieldset">
              <legend>Where</legend>
              <span className="notif-chips">
                {Object.entries(platforms).filter(([id]) => !['yelp', 'other'].includes(id)).map(([id, platform]) => (
                  <label key={id} className={`notif-chip${post.platforms.includes(id) ? ' is-on' : ''}`}>
                    <input type="checkbox" checked={post.platforms.includes(id)} onChange={() => togglePlatform(id)} />
                    {platform.label}
                  </label>
                ))}
              </span>
            </fieldset>
            <label className="admin-field">
              <span>Caption</span>
              <textarea rows={5} value={post.caption} onChange={(event) => setPost({ ...post, caption: event.target.value })} />
            </label>
            <label className="admin-field">
              <span>Hashtags</span>
              <input type="text" value={post.hashtags} placeholder="#missoula #icecream #steelbarrelcreamery" onChange={(event) => setPost({ ...post, hashtags: event.target.value })} />
            </label>
            <p className="social-limits">
              {captionLength} characters
              {post.platforms.map((platform) => {
                const limit = platforms[platform]?.captionLimit;
                return limit ? <span key={platform} className={captionLength > limit ? 'is-over' : ''}> · {label(platform)} {captionLength > limit ? `over by ${captionLength - limit}` : `${limit - captionLength} left`}</span> : null;
              })}
            </p>
            <MediaManager media={post.media} onChange={(media) => setPost({ ...post, media })} authHeaders={authHeaders} canEdit showTraining={false} />
            <div className="notif-add-row">
              <label className="admin-field">
                <span>When</span>
                <input type="datetime-local" value={post.plannedAt} onChange={(event) => setPost({ ...post, plannedAt: event.target.value })} />
              </label>
              <label className="admin-field">
                <span>Who posts it</span>
                <select value={post.assigneeId} onChange={(event) => setPost({ ...post, assigneeId: event.target.value })}>
                  <option value="">Nobody yet</option>
                  {people.team.map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}
                  {people.groups.length ? (
                    <optgroup label="Groups">
                      {people.groups.map((group) => <option key={group._id} value={`group:${group._id}`}>{group.name}</option>)}
                    </optgroup>
                  ) : null}
                </select>
              </label>
              <label className="admin-field">
                <span>Status</span>
                <select value={post.status} onChange={(event) => setPost({ ...post, status: event.target.value })}>
                  {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
            </div>
            {post.status === 'Posted' ? (
              <fieldset className="notif-fieldset">
                <legend>Links to the live posts (optional)</legend>
                {post.platforms.map((platform) => (
                  <label key={platform} className="admin-field">
                    <span>{label(platform)}</span>
                    <input type="url" value={post.postedLinks?.[platform] || ''} placeholder="https://" onChange={(event) => setPost({ ...post, postedLinks: { ...post.postedLinks, [platform]: event.target.value } })} />
                  </label>
                ))}
              </fieldset>
            ) : null}
            <label className="admin-field">
              <span>Notes</span>
              <input type="text" value={post.notes} onChange={(event) => setPost({ ...post, notes: event.target.value })} />
            </label>
            <div className="notif-actions">
              <button type="submit" className="button button-primary">{postId ? 'Save' : 'Add post'}</button>
              <button type="button" className="button" onClick={() => setPost(null)}>Cancel</button>
            </div>
          </form>
        ) : null}

        <div className="setup-filters" role="tablist" aria-label="Posts">
          {[['upcoming', 'Scheduled'], ['ideas', 'Ideas and drafts'], ['posted', 'Posted']].map(([value, text]) => (
            <button key={value} type="button" role="tab" aria-selected={view === value} className={`notif-day${view === value ? ' is-on' : ''}`} onClick={() => setView(value)}>
              {text} ({groupsOfPosts[value].length})
            </button>
          ))}
        </div>

        {!shown.length ? <p className="empty-state">{view === 'upcoming' ? 'Nothing scheduled. Give a post a date to see it here.' : view === 'ideas' ? 'No ideas yet.' : 'Nothing posted yet.'}</p> : null}
        <ul className="social-posts">
          {shown.map((entry) => {
            const late = entry.status !== 'Posted' && entry.plannedAt && new Date(entry.plannedAt).getTime() < now;
            const cover = entry.media?.[0];
            return (
              <li key={entry._id} className="social-post">
                {cover ? (
                  cover.type === 'video' ? <video src={cover.url} muted playsInline className="social-cover" /> : <img src={cover.url} alt="" className="social-cover" />
                ) : <span className="social-cover social-cover-empty" aria-hidden="true">✎</span>}
                <div className="social-post-main">
                  <div className="social-post-head">
                    <strong>{entry.title}</strong>
                    <span className={`social-status ${STATUS_CLASS[entry.status] || ''}`}>{entry.status}</span>
                    {late ? <span className="social-status is-late">Overdue</span> : null}
                  </div>
                  <small>
                    {entry.platforms.map(label).join(', ') || 'No platform yet'}
                    {entry.plannedAt ? ` · ${when(entry.status === 'Posted' && entry.postedAt ? entry.postedAt : entry.plannedAt)}` : ''}
                    {entry.assigneeId ? ` · ${personName(entry.assigneeId)}` : ''}
                    {entry.media?.length > 1 ? ` · ${entry.media.length} photos/videos` : ''}
                  </small>
                  {entry.caption ? <p className="social-caption">{entry.caption}</p> : null}
                  {entry.status === 'Posted' && Object.keys(entry.postedLinks || {}).length ? (
                    <small>
                      {Object.entries(entry.postedLinks).map(([platform, url]) => (
                        <a key={platform} href={url} target="_blank" rel="noreferrer" className="social-live-link">View on {label(platform)} ↗</a>
                      ))}
                    </small>
                  ) : null}
                  <div className="notif-row-actions">
                    {entry.caption || entry.hashtags ? <button type="button" className="admin-link-button" onClick={() => copyCaption(entry)}>Copy caption</button> : null}
                    {entry.status !== 'Posted'
                      ? entry.platforms.map((platform) => accountFor(platform) ? (
                          <a key={platform} className="admin-link-button" href={accountFor(platform).url} target="_blank" rel="noreferrer">Open {label(platform)} ↗</a>
                        ) : null)
                      : null}
                    {entry.status !== 'Posted' ? <button type="button" className="admin-link-button" onClick={() => setStatus(entry, 'Posted')}>Mark posted</button> : null}
                    <button type="button" className="admin-link-button" onClick={() => startPost(entry)}>Edit</button>
                    <button type="button" className="admin-link-button" onClick={() => removePost(entry)}>Delete</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export default SocialsPanel;
