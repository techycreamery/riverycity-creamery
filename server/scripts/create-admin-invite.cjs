// Makes a one-time link for someone to set their back office password.
//   node scripts/create-admin-invite.cjs admin@steelbarrelcreamery.com "Owner Name" owner
// Run it on the machine that runs the API (it writes to the same saved data), with
// the API stopped or running. The link is good for 7 days and works once.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');
const staffUsers = require('../lib/staffUsers');

async function main() {
  const [email, name = '', role = 'owner'] = process.argv.slice(2);
  if (!email) {
    console.error('Usage: node scripts/create-admin-invite.cjs EMAIL "NAME" [owner|manager|staff]');
    process.exit(1);
  }
  if (process.env.MONGODB_URI) {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 4000 }).catch(() => {
      console.log('MongoDB is not reachable; saving to the local data folder instead.');
    });
  }
  const existing = (await staffUsers.list()).find((user) => user.email === email.trim().toLowerCase());
  const { token } = existing ? await staffUsers.newSetupLink(existing._id) : await staffUsers.invite({ email, name: name || email, role });
  const base = (process.env.SETUP_LINK_BASE || process.env.PUBLIC_SITE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  console.log(`${existing ? 'New setup link' : 'Invited'} ${email.trim().toLowerCase()} (${existing ? existing.role : role}):`);
  console.log(`${base}/admin/setup?token=${token}`);
  await mongoose.disconnect().catch(() => {});
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
