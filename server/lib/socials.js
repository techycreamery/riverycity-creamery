// Social media: the shop's accounts (shown in the website footer) and a planner
// for posts (caption, photos/videos, platforms, date, who posts it, status).
// Nothing is posted automatically: the planner reminds someone to post, gives
// them the caption to copy, and records the link once it's live.
const store = require('./store');
const media = require('./media');

const accounts = store.collection('social_accounts');
const posts = store.collection('social_posts');

const PLATFORMS = {
  instagram: { label: 'Instagram', host: ['instagram.com'], profile: (handle) => `https://www.instagram.com/${handle}`, captionLimit: 2200 },
  facebook: { label: 'Facebook', host: ['facebook.com', 'fb.com'], profile: (handle) => `https://www.facebook.com/${handle}`, captionLimit: 63206 },
  tiktok: { label: 'TikTok', host: ['tiktok.com'], profile: (handle) => `https://www.tiktok.com/@${handle}`, captionLimit: 2200 },
  x: { label: 'X (Twitter)', host: ['x.com', 'twitter.com'], profile: (handle) => `https://x.com/${handle}`, captionLimit: 280 },
  threads: { label: 'Threads', host: ['threads.net', 'threads.com'], profile: (handle) => `https://www.threads.net/@${handle}`, captionLimit: 500 },
  youtube: { label: 'YouTube', host: ['youtube.com', 'youtu.be'], profile: (handle) => `https://www.youtube.com/@${handle}`, captionLimit: 5000 },
  pinterest: { label: 'Pinterest', host: ['pinterest.com'], profile: (handle) => `https://www.pinterest.com/${handle}`, captionLimit: 500 },
  google: { label: 'Google Business', host: ['google.com', 'g.page', 'maps.app.goo.gl', 'goo.gl'], profile: null, captionLimit: 1500 },
  yelp: { label: 'Yelp', host: ['yelp.com'], profile: null, captionLimit: 5000 },
  other: { label: 'Other', host: null, profile: null, captionLimit: 5000 }
};
const POST_STATUSES = ['Idea', 'Draft', 'Ready', 'Posted'];

const userError = (message, status = 400) => Object.assign(new Error(message), { status });

function cleanUrl(value, platform) {
  const text = String(value || '').trim();
  if (!text) return '';
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw userError('Enter a valid web address.');
  }
  if (url.protocol !== 'https:') throw userError('The address must start with https://');
  const hosts = PLATFORMS[platform]?.host;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  if (hosts && !hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
    throw userError(`That doesn't look like a ${PLATFORMS[platform].label} address.`);
  }
  return url.toString();
}

function cleanAccount(input, existing = {}) {
  const platform = input.platform ?? existing.platform;
  if (!PLATFORMS[platform]) throw userError('Choose a platform.');
  const handle = String(input.handle ?? existing.handle ?? '').trim().replace(/^@/, '').slice(0, 80);
  if (handle && !/^[A-Za-z0-9._-]+$/.test(handle)) throw userError('Handles can only use letters, numbers, dots, dashes and underscores.');
  let url = cleanUrl(input.url ?? existing.url, platform);
  if (!url && handle && PLATFORMS[platform].profile) url = PLATFORMS[platform].profile(handle);
  if (!url) throw userError('Add the profile address or a handle.');
  const followers = input.followers ?? existing.followers;
  return {
    platform,
    handle,
    url,
    label: String(input.label ?? existing.label ?? '').trim().slice(0, 60),
    showOnSite: input.showOnSite === undefined ? existing.showOnSite !== false : Boolean(input.showOnSite),
    followers: followers === '' || followers === null || followers === undefined ? null : Math.max(0, Math.round(Number(followers) || 0)),
    followersUpdatedAt: followers !== undefined && followers !== existing.followers ? new Date().toISOString() : existing.followersUpdatedAt || null,
    managedBy: String(input.managedBy ?? existing.managedBy ?? '').trim().slice(0, 80),
    notes: String(input.notes ?? existing.notes ?? '').slice(0, 1000),
    sort: Number.isFinite(Number(input.sort ?? existing.sort)) ? Number(input.sort ?? existing.sort) : Date.now()
  };
}

async function listAccounts() {
  return (await accounts.list()).sort((a, b) => (a.sort || 0) - (b.sort || 0));
}

// The accounts the website shows (no notes or follower counts).
async function publicAccounts() {
  return (await listAccounts())
    .filter((account) => account.showOnSite !== false)
    .map((account) => ({ platform: account.platform, label: account.label || PLATFORMS[account.platform].label, handle: account.handle, url: account.url }));
}

function cleanPost(input, existing = {}) {
  const platforms = Array.isArray(input.platforms ?? existing.platforms) ? (input.platforms ?? existing.platforms).filter((platform) => PLATFORMS[platform]) : [];
  const status = input.status ?? existing.status ?? 'Idea';
  if (!POST_STATUSES.includes(status)) throw userError('Choose a status.');
  const title = String(input.title ?? existing.title ?? '').trim().slice(0, 120);
  const caption = String(input.caption ?? existing.caption ?? '').slice(0, 63206);
  if (!title && !caption.trim()) throw userError('Give the post a title or a caption.');
  if (['Ready', 'Posted'].includes(status) && !platforms.length) throw userError('Choose where it goes.');
  const plannedRaw = input.plannedAt ?? existing.plannedAt ?? '';
  let plannedAt = '';
  if (plannedRaw) {
    const date = new Date(plannedRaw);
    if (Number.isNaN(date.getTime())) throw userError('Choose a valid date and time.');
    plannedAt = date.toISOString();
  }
  const postedLinks = {};
  const linksInput = input.postedLinks ?? existing.postedLinks ?? {};
  for (const platform of platforms) {
    if (linksInput[platform]) postedLinks[platform] = cleanUrl(linksInput[platform], platform);
  }
  const tooLong = platforms.filter((platform) => caption.length > PLATFORMS[platform].captionLimit);
  if (tooLong.length) throw userError(`The caption is too long for ${tooLong.map((platform) => `${PLATFORMS[platform].label} (${PLATFORMS[platform].captionLimit} characters)`).join(', ')}.`);
  return {
    title: title || caption.trim().split('\n')[0].slice(0, 60),
    caption,
    hashtags: String(input.hashtags ?? existing.hashtags ?? '').slice(0, 1000),
    platforms,
    plannedAt,
    status,
    assigneeId: String(input.assigneeId ?? existing.assigneeId ?? ''),
    media: media.cleanList(input.media ?? existing.media),
    postedLinks,
    postedAt: status === 'Posted' ? existing.postedAt || new Date().toISOString() : null,
    notes: String(input.notes ?? existing.notes ?? '').slice(0, 2000)
  };
}

const fullCaption = (post) => [post.caption.trim(), post.hashtags.trim()].filter(Boolean).join('\n\n');

// Keeps one task per post so whoever posts it gets a reminder on the day.
async function syncTask(post, actor) {
  const automation = require('./automation');
  const tasks = store.collection('tasks');
  const linked = post.taskId ? await tasks.get(post.taskId) : null;
  const wanted = post.status === 'Ready' && post.plannedAt && post.assigneeId;
  if (!wanted) {
    if (linked && automation.taskIsOpen(linked)) await tasks.update(linked._id, { status: 'Complete', completedAt: new Date().toISOString() });
    return '';
  }
  const where = post.platforms.map((platform) => PLATFORMS[platform].label).join(', ');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.BUSINESS_TIMEZONE || 'America/Denver' }).format(new Date(post.plannedAt));
  const time = new Date(post.plannedAt).toLocaleTimeString('en-US', { timeZone: process.env.BUSINESS_TIMEZONE || 'America/Denver', hour: 'numeric', minute: '2-digit' });
  const fields = {
    title: `Post to ${where}: ${post.title}`.slice(0, 200),
    notes: `Planned for ${time}. Open Socials in the back office to copy the caption and photos, then mark it Posted.`,
    dueDate: day,
    ...(await automation.resolveAssignee(post.assigneeId)),
    socialPostId: post._id
  };
  if (linked && automation.taskIsOpen(linked)) {
    await tasks.update(linked._id, fields);
    return linked._id;
  }
  const task = await tasks.insert({ status: 'Open', ...fields, createdBy: actor.name, createdById: actor.id });
  const recipients = task.assigneeId ? [task.assigneeId] : (await automation.getGroup(task.groupId))?.memberIds || [];
  await automation.notify(recipients, {
    type: 'task',
    title: `${actor.name} asked you to post to ${where}`,
    body: post.title,
    link: { tab: 'Socials', postId: post._id },
    fromId: actor.id,
    fromName: actor.name
  });
  return task._id;
}

module.exports = { accounts, posts, PLATFORMS, POST_STATUSES, cleanAccount, listAccounts, publicAccounts, cleanPost, fullCaption, syncTask, userError };
