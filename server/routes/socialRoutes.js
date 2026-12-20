// Socials: the shop's social accounts and the post planner (owners and managers),
// plus /api/socials, the public list the website footer shows.
const express = require('express');
const socials = require('../lib/socials');
const { can, actorName } = require('../lib/adminAuth');

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (!error.status) console.error('Socials error:', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong. Try again.' });
  }
};
const actor = (req) => ({ id: req.admin.id, name: actorName(req) });

const admin = express.Router();

admin.get('/socials', can('marketing.manage'), handle(async (req, res) => {
  const posts = (await socials.posts.list()).sort((a, b) => String(a.plannedAt || '9999').localeCompare(String(b.plannedAt || '9999')) || String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json({
    accounts: await socials.listAccounts(),
    posts,
    platforms: Object.fromEntries(Object.entries(socials.PLATFORMS).map(([id, platform]) => [id, { label: platform.label, captionLimit: platform.captionLimit, hasProfile: Boolean(platform.profile) }])),
    statuses: socials.POST_STATUSES
  });
}));

admin.post('/social-accounts', can('marketing.manage'), handle(async (req, res) => {
  res.status(201).json({ account: await socials.accounts.insert({ ...socials.cleanAccount(req.body || {}), createdBy: actorName(req) }) });
}));
admin.patch('/social-accounts/:id', can('marketing.manage'), handle(async (req, res) => {
  const current = await socials.accounts.get(req.params.id);
  if (!current) throw socials.userError('Account not found.', 404);
  res.json({ account: await socials.accounts.update(current._id, socials.cleanAccount(req.body || {}, current)) });
}));
admin.delete('/social-accounts/:id', can('marketing.manage'), handle(async (req, res) => {
  await socials.accounts.remove(req.params.id);
  res.json({ ok: true });
}));

admin.post('/social-posts', can('marketing.manage'), handle(async (req, res) => {
  let post = await socials.posts.insert({ ...socials.cleanPost(req.body || {}), createdBy: actorName(req), createdById: req.admin.id });
  const taskId = await socials.syncTask(post, actor(req));
  if (taskId !== (post.taskId || '')) post = await socials.posts.update(post._id, { taskId });
  res.status(201).json({ post });
}));
admin.patch('/social-posts/:id', can('marketing.manage'), handle(async (req, res) => {
  const current = await socials.posts.get(req.params.id);
  if (!current) throw socials.userError('Post not found.', 404);
  let post = await socials.posts.update(current._id, socials.cleanPost(req.body || {}, current));
  const taskId = await socials.syncTask(post, actor(req));
  if (taskId !== (post.taskId || '')) post = await socials.posts.update(post._id, { taskId });
  res.json({ post });
}));
admin.delete('/social-posts/:id', can('marketing.manage'), handle(async (req, res) => {
  const current = await socials.posts.get(req.params.id);
  if (current) {
    await socials.syncTask({ ...current, status: 'Idea' }, actor(req));
    await socials.posts.remove(current._id);
  }
  res.json({ ok: true });
}));

const publicRoutes = express.Router();
publicRoutes.get('/socials', handle(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ accounts: await socials.publicAccounts() });
}));

module.exports = { admin, publicRoutes };
