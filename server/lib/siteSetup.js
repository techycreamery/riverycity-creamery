// "Site setup": everything this site runs on (hosting, database, code, payments,
// email, texting, accounting, domain), what's working and what still needs doing.
// Only reports whether settings exist, never their values.
const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const mongoose = require('mongoose');

const ROOT = path.join(__dirname, '..', '..');
const env = (name) => String(process.env[name] || '').trim();
const has = (name) => Boolean(env(name));
const DEFAULT_SECRETS = { ADMIN_TOKEN_SECRET: 'river-city-admin-secret' };

function siteHost() {
  try {
    return new URL(env('PUBLIC_SITE_URL')).hostname;
  } catch {
    return '';
  }
}
const isLocal = (host) => !host || ['localhost', '127.0.0.1', '::1'].includes(host) || host.endsWith('.localhost');

function git(args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: ROOT, timeout: 4000 }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
  });
}

async function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// One item: status is ready | todo | warning | off | info.
const item = (fields) => ({ status: 'info', details: [], todo: [], links: [], ...fields });

async function hosting() {
  const vercel = readJson(path.join(ROOT, 'client', 'vercel.json'));
  const apiRewrite = vercel?.rewrites?.find((rule) => String(rule.source).startsWith('/api'));
  let apiTarget = '';
  try {
    apiTarget = apiRewrite ? new URL(apiRewrite.destination).hostname : '';
  } catch {
    apiTarget = '';
  }
  const onRender = env('RENDER') === 'true';
  const host = siteHost();
  const website = item({
    id: 'vercel',
    group: 'Hosting',
    name: 'Website (Vercel)',
    status: vercel ? 'info' : 'todo',
    details: [
      vercel ? 'client/vercel.json is set up: the site is served by Vercel and /api requests go to the API.' : 'No client/vercel.json found.',
      apiTarget ? `API requests are sent to ${apiTarget}` : ''
    ].filter(Boolean),
    todo: [
      'In Vercel, check the project builds from the client folder and that steelbarrelcreamery.com is added under Domains.',
      'Add VITE_STRIPE_PUBLISHABLE_KEY in Vercel > Settings > Environment Variables (the checkout needs it).'
    ],
    links: [{ label: 'Vercel dashboard', url: 'https://vercel.com/dashboard' }]
  });
  const api = item({
    id: 'render',
    group: 'Hosting',
    name: 'API server (Render)',
    status: onRender ? 'ready' : 'info',
    details: [
      onRender ? `Running on Render${env('RENDER_SERVICE_NAME') ? ` as ${env('RENDER_SERVICE_NAME')}` : ''}.` : 'This copy is running on this computer, not on Render.',
      apiTarget.endsWith('onrender.com') ? `The website expects it at ${apiTarget}.` : ''
    ].filter(Boolean),
    todo: onRender
      ? []
      : [
          'Deploy the server folder to Render (Node, start command "npm start") at the address the website expects.',
          'Copy every setting from server/.env into Render > Environment (never commit .env).',
          'Set PUBLIC_SITE_URL to https://steelbarrelcreamery.com on Render.'
        ],
    links: [{ label: 'Render dashboard', url: 'https://dashboard.render.com' }]
  });
  return [website, api];
}

async function domain() {
  const host = siteHost();
  const name = 'steelbarrelcreamery.com';
  const lookups = await withTimeout(
    Promise.allSettled([dns.resolve4(name), dns.resolveCname(`www.${name}`), dns.resolveMx(name), dns.resolveTxt(`_dmarc.${name}`)]),
    5000
  );
  const [a, www, mx, dmarc] = lookups || [];
  const addresses = a?.status === 'fulfilled' ? a.value : [];
  const pointsToVercel = addresses.some((ip) => ip.startsWith('76.76.21.') || ip.startsWith('216.198.79.'));
  const todo = [];
  if (!lookups) todo.push('Could not look up the domain from this computer. Try again later.');
  else {
    if (!addresses.length) todo.push(`Point ${name} at Vercel: add the A record Vercel shows under Domains.`);
    else if (!pointsToVercel) todo.push(`${name} doesn't point at Vercel yet (it points to ${addresses.join(', ')}). Use the records Vercel shows under Domains.`);
    if (www?.status !== 'fulfilled') todo.push(`Add a www CNAME record so www.${name} works too.`);
    if (mx?.status !== 'fulfilled' || !mx.value.length) todo.push('No mail (MX) records: replies to hello@ and orders@ have nowhere to go. Set up email hosting (for example Google Workspace) for the domain.');
    if (dmarc?.status !== 'fulfilled') todo.push('Add a DMARC record (_dmarc) to protect the domain from spoofing.');
  }
  if (host && !isLocal(host) && host !== name && host !== `www.${name}`) todo.push(`PUBLIC_SITE_URL is set to ${host}, not ${name}, so links in emails, texts and payment pages go to the wrong site. Change it to https://${name}.`);
  if (isLocal(host)) todo.push('PUBLIC_SITE_URL points to this computer, so links in emails and texts only work here. Set it to https://steelbarrelcreamery.com when the site goes live.');
  return [
    item({
      id: 'domain',
      group: 'Domain',
      name: 'Domain and DNS',
      status: todo.length ? 'todo' : 'ready',
      details: [
        addresses.length ? `${name} → ${addresses.join(', ')}${pointsToVercel ? ' (Vercel)' : ''}` : `${name} has no web address yet.`,
        mx?.status === 'fulfilled' && mx.value.length ? `Mail: ${mx.value.map((record) => record.exchange).join(', ')}` : '',
        `Links in emails and texts use: ${env('PUBLIC_SITE_URL') || 'not set'}`
      ].filter(Boolean),
      todo
    })
  ];
}

async function database() {
  const state = mongoose.connection.readyState;
  const connected = state === 1;
  let host = '';
  try {
    host = new URL(env('MONGODB_URI').replace(/^mongodb(\+srv)?:/, 'https:')).hostname;
  } catch {
    host = '';
  }
  return [
    item({
      id: 'mongodb',
      group: 'Data',
      name: 'Database (MongoDB Atlas)',
      status: connected ? 'ready' : 'todo',
      details: [
        connected ? `Connected${host ? ` to ${host}` : ''}.` : has('MONGODB_URI') ? `MONGODB_URI is set${host ? ` (${host})` : ''} but this server isn't connected.` : 'MONGODB_URI is not set.',
        connected ? '' : 'Right now orders, customers, tasks and settings are saved as files in server/data on this computer.'
      ].filter(Boolean),
      todo: connected
        ? []
        : [
            'In MongoDB Atlas, check the database user and password in MONGODB_URI, and allow the server’s address under Network Access (Render needs 0.0.0.0/0 or its outbound IPs).',
            'Use "Check database" below to test the connection.',
            'Automatic emails and texts only send once the database is connected.',
            'Before launch, move the data saved in server/data into the database.'
          ],
      links: [{ label: 'MongoDB Atlas', url: 'https://cloud.mongodb.com' }],
      check: 'mongodb'
    })
  ];
}

async function code() {
  const remote = await git(['remote', 'get-url', 'origin']);
  const changes = await git(['status', '--porcelain']);
  const last = await git(['log', '-1', '--format=%cr']);
  const ahead = await git(['rev-list', '--count', '@{u}..HEAD']);
  const pending = changes === null ? null : changes ? changes.split('\n').length : 0;
  const repo = remote ? remote.replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '').replace(/\/\/[^@/]+@/, '//') : '';
  const todo = [];
  if (pending) todo.push(`${pending} files have changes that aren't saved to GitHub yet. Commit and push them so Vercel and Render get the latest site.`);
  if (Number(ahead) > 0) todo.push(`${ahead} commits haven't been pushed.`);
  return [
    item({
      id: 'github',
      group: 'Code',
      name: 'Code (GitHub)',
      status: remote === null && changes === null ? 'info' : todo.length ? 'todo' : 'ready',
      details: [repo ? `Repository: ${repo}` : 'No GitHub repository found from this server.', last ? `Last commit: ${last}` : ''].filter(Boolean),
      todo,
      links: repo ? [{ label: 'Open repository', url: repo }] : []
    })
  ];
}

async function services() {
  const list = [];
  // Stripe
  const live = env('STRIPE_SECRET_KEY').startsWith('sk_live') || env('STRIPE_SECRET_KEY').startsWith('rk_live');
  const stripeTodo = [];
  if (!has('STRIPE_SECRET_KEY')) stripeTodo.push('Add STRIPE_SECRET_KEY.');
  else if (!live) stripeTodo.push('Stripe is in test mode, so no real payments are taken. Switch to the live secret key (and live publishable key on Vercel) for launch.');
  if (!has('STRIPE_WEBHOOK_SECRET')) stripeTodo.push('Add a webhook in Stripe pointing at https://steelbarrelcreamery.com/api/stripe/webhook and put its signing secret in STRIPE_WEBHOOK_SECRET (subscriptions renew on their own then).');
  list.push(item({
    id: 'stripe', group: 'Payments', name: 'Payments (Stripe)',
    status: !has('STRIPE_SECRET_KEY') ? 'todo' : stripeTodo.length ? 'warning' : 'ready',
    details: [has('STRIPE_SECRET_KEY') ? `Key added (${live ? 'live' : 'test'} mode).` : 'No key.', has('STRIPE_WEBHOOK_SECRET') ? 'Webhook set up.' : 'No webhook.'],
    todo: stripeTodo,
    links: [{ label: 'Stripe dashboard', url: 'https://dashboard.stripe.com' }]
  }));

  // SendGrid
  const senders = ['ORDERS', 'MARKETING', 'SUPPORT'].map((kind) => [kind.toLowerCase(), env(`SENDGRID_FROM_EMAIL_${kind}`) || env('SENDGRID_FROM_EMAIL')]);
  const emailTodo = [];
  if (!has('SENDGRID_API_KEY')) emailTodo.push('Add SENDGRID_API_KEY.');
  for (const [kind, address] of senders) if (!address) emailTodo.push(`Add a from address for ${kind} email (SENDGRID_FROM_EMAIL_${kind.toUpperCase()}).`);
  const marketingFrom = senders[1][1];
  if (marketingFrom && marketingFrom.endsWith('@steelbarrelcreamery.com')) emailTodo.push('Optional: send marketing from its own subdomain (e.g. news.steelbarrelcreamery.com) to protect order email delivery.');
  if (!has('SENDGRID_MARKETING_GROUP_ID')) emailTodo.push('Add the unsubscribe group id (SENDGRID_MARKETING_GROUP_ID).');
  if (!has('SENDGRID_WEBHOOK_PUBLIC_KEY')) emailTodo.push('Set up the SendGrid event webhook and add SENDGRID_WEBHOOK_PUBLIC_KEY.');
  if (!has('BUSINESS_POSTAL_ADDRESS')) emailTodo.push('Add BUSINESS_POSTAL_ADDRESS (required in marketing email).');
  list.push(item({
    id: 'sendgrid', group: 'Messaging', name: 'Email (SendGrid)',
    status: !has('SENDGRID_API_KEY') ? 'todo' : emailTodo.some((step) => !step.startsWith('Optional')) ? 'warning' : 'ready',
    details: [has('SENDGRID_API_KEY') ? 'Key added.' : 'No key.', ...senders.filter(([, address]) => address).map(([kind, address]) => `${kind[0].toUpperCase()}${kind.slice(1)} email from ${address}`)],
    todo: emailTodo,
    links: [{ label: 'SendGrid', url: 'https://app.sendgrid.com' }]
  }));

  // Twilio
  const twilioAuth = has('TWILIO_AUTH_TOKEN') || (has('TWILIO_API_KEY_SID') && has('TWILIO_API_KEY_SECRET'));
  const twilioTodo = [];
  if (!has('TWILIO_ACCOUNT_SID') || !twilioAuth) twilioTodo.push('Add TWILIO_ACCOUNT_SID and an API key (TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET).');
  if (!has('TWILIO_MESSAGING_SERVICE_SID') && !has('TWILIO_FROM_NUMBER')) twilioTodo.push('Add the Messaging Service SID (TWILIO_MESSAGING_SERVICE_SID) once your A2P 10DLC campaign is approved. Texts can’t send without it.');
  if (!has('TWILIO_INBOUND_WEBHOOK_URL')) twilioTodo.push('Set the incoming-message webhook so STOP and HELP replies are handled.');
  if (!has('TWILIO_AUTH_TOKEN')) twilioTodo.push('Add TWILIO_AUTH_TOKEN. Twilio signs STOP/HELP replies and delivery reports with it; without it they are refused.');
  list.push(item({
    id: 'twilio', group: 'Messaging', name: 'Texts (Twilio)',
    status: !has('TWILIO_ACCOUNT_SID') ? 'todo' : twilioTodo.length ? 'warning' : 'ready',
    details: [has('TWILIO_ACCOUNT_SID') && twilioAuth ? 'Account and API key added.' : 'Account not connected.', has('TWILIO_MESSAGING_SERVICE_SID') ? 'Messaging Service added.' : has('TWILIO_FROM_NUMBER') ? 'Sending number added.' : 'No sending number or Messaging Service.', `Delivery reports: ${require('./smsDelivery').statusUrl()} (Messaging Service → Integration → Delivery Status Callback).`],
    todo: twilioTodo,
    links: [{ label: 'Twilio console', url: 'https://console.twilio.com' }]
  }));

  // The master switch
  const sending = env('NOTIFICATIONS_ENABLED') === 'true';
  list.push(item({
    id: 'sending', group: 'Messaging', name: 'Automatic email and text sending',
    status: sending ? (mongoose.connection.readyState === 1 ? 'ready' : 'warning') : 'off',
    details: [sending ? 'Switched on (NOTIFICATIONS_ENABLED=true).' : 'Switched off. Nothing is emailed or texted automatically; the back office opens your Mail or Messages app instead.'],
    todo: sending
      ? mongoose.connection.readyState === 1 ? [] : ['It’s on, but order emails and reminders also need the database connected.']
      : ['When email (and texting) is ready, set NOTIFICATIONS_ENABLED=true and restart the server.']
  }));

  // QuickBooks
  let qb = null;
  try {
    qb = await require('./quickbooks').status();
  } catch {
    qb = null;
  }
  list.push(item({
    id: 'quickbooks', group: 'Accounting', name: 'Accounting (QuickBooks Online)',
    status: qb?.connected ? 'ready' : 'todo',
    details: [qb?.connected ? `Connected to ${qb.companyName || 'your company'} (${qb.environment}).` : qb?.configured ? 'App keys added; not connected yet.' : 'Not set up.'],
    todo: qb?.connected ? [] : qb?.configured ? ['Open Connections and click Connect to QuickBooks.'] : ['Create an app at developer.intuit.com, add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET, then connect from Connections.'],
    links: [{ label: 'Intuit developer', url: 'https://developer.intuit.com/app/developer/dashboard' }]
  }));
  const googleOn = Boolean(env('GOOGLE_CLIENT_ID'));
  list.push(item({
    id: 'google-signin', group: 'Sign-in', name: 'Sign in with Google',
    status: googleOn ? 'ready' : 'todo',
    details: [
      googleOn ? 'On. Customers and back-office users see a "Sign in with Google" button.' : 'Off. The Google buttons stay hidden until it is set up.',
      env('GOOGLE_STAFF_DOMAIN') ? `Back-office Google sign-in is limited to @${env('GOOGLE_STAFF_DOMAIN')} accounts.` : 'Any Google account whose email matches a back-office user can sign in to the back office.'
    ],
    todo: googleOn ? [] : [
      'In Google Cloud Console, create an OAuth client ID of type "Web application".',
      'Under Authorized JavaScript origins add https://steelbarrelcreamery.com (and http://localhost:3000 and http://127.0.0.1:3000 for testing).',
      'Put the client ID in GOOGLE_CLIENT_ID (optional: GOOGLE_STAFF_DOMAIN=steelbarrelcreamery.com) and restart the server.'
    ],
    links: [{ label: 'Google Cloud credentials', url: 'https://console.cloud.google.com/apis/credentials' }]
  }));
  return list;
}

function storage() {
  const onRender = env('RENDER') === 'true';
  return [
    item({
      id: 'aws',
      group: 'Files',
      name: 'Photo and video storage (AWS S3)',
      status: 'todo',
      details: [
        'Not used yet. Product, equipment and training photos and videos are saved on the server’s own disk (server/data/media).',
        onRender ? 'On Render that disk is wiped every time the site is redeployed.' : 'That works on this computer, but on Render the disk is wiped every time the site is redeployed.'
      ],
      todo: [
        'Before uploading real photos and videos on the live site, either add a Render persistent disk for server/data, or set up an AWS S3 bucket (or Cloudflare R2) for uploads. Ask Claude to switch uploads over once the bucket exists.'
      ],
      links: [{ label: 'AWS console', url: 'https://console.aws.amazon.com/s3' }]
    })
  ];
}

function security() {
  const todo = [];
  const weak = (name) => !has(name) || env(name) === DEFAULT_SECRETS[name] || env(name).length < 24;
  if (weak('ADMIN_TOKEN_SECRET')) todo.push('Set ADMIN_TOKEN_SECRET to a long random value (it signs back-office logins).');
  if (!has('COMMUNICATION_TOKEN_SECRET') || env('COMMUNICATION_TOKEN_SECRET').length < 24) todo.push('Set COMMUNICATION_TOKEN_SECRET to a long random value (it signs unsubscribe and preference links).');
  if (!has('CONNECTIONS_SECRET_KEY')) todo.push('Optional: set CONNECTIONS_SECRET_KEY to its own random value so saved API keys aren’t tied to the login secret.');
  if (!has('ADMIN_PASSWORD') || env('ADMIN_PASSWORD') === 'admin123') todo.push('The server login in .env uses the default password. Change ADMIN_PASSWORD.');
  return [
    item({
      id: 'secrets',
      group: 'Security',
      name: 'Secrets and logins',
      status: todo.some((step) => !step.startsWith('Optional')) ? 'todo' : 'ready',
      details: ['Checks that the signing secrets are set and not left at their defaults. Values are never shown.'],
      todo
    })
  ];
}

async function overview() {
  const sections = await Promise.all([hosting(), domain(), database(), code(), services()]);
  const items = [...sections.flat(), ...storage(), ...security()];
  return {
    items,
    counts: items.reduce((all, entry) => ({ ...all, [entry.status]: (all[entry.status] || 0) + 1 }), {}),
    checkedAt: new Date().toISOString()
  };
}

// Tries a fresh connection to the database without touching the running one.
async function checkDatabase() {
  if (!has('MONGODB_URI')) return { ok: false, message: 'MONGODB_URI is not set.' };
  const connection = mongoose.createConnection(env('MONGODB_URI'), { serverSelectionTimeoutMS: 8000 });
  try {
    await connection.asPromise();
    await connection.db.admin().ping();
    return { ok: true, message: 'Connected. Restart the server to start using the database.' };
  } catch (error) {
    const text = String(error.message || 'Could not connect.').replace(/mongodb(\+srv)?:\/\/[^\s]+/g, '[database address]');
    let hint = '';
    if (/auth|password|credential/i.test(text)) hint = ' The username or password in MONGODB_URI looks wrong.';
    else if (/whitelist|IP|timed out|ECONNREFUSED|Server selection/i.test(text)) hint = ' Atlas may be blocking this computer: add its IP under Network Access.';
    else if (/ENOTFOUND|querySrv/i.test(text)) hint = ' The cluster address in MONGODB_URI could not be found.';
    return { ok: false, message: `${text.slice(0, 200)}${hint}` };
  } finally {
    connection.close().catch(() => {});
  }
}

module.exports = { overview, checkDatabase };
