// Preview by default. Queue only a specifically approved campaign with --queue.
require('dotenv').config();
const fs = require('fs');
const mongoose = require('mongoose');
const { Preference } = require('../models/Communication');
const { queue, emailConfigured } = require('../lib/communications');
async function main() {
  const [campaign, file, flag] = process.argv.slice(2);
  if (!/^[a-z0-9_-]{1,80}$/.test(campaign || '') || !file || (flag && flag !== '--queue')) throw new Error('Usage: node scripts/marketing-email.cjs campaign-id campaign.json [--queue]');
  const content = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof content.subject !== 'string' || !content.subject.trim() || content.subject.length > 200 || typeof content.text !== 'string' || !content.text.trim()) throw new Error('Campaign needs subject and text.');
  if (!process.env.MONGODB_URI) throw new Error('Persistent MongoDB is required.');
  await mongoose.connect(process.env.MONGODB_URI);
  const recipients = await Preference.find({ marketingEmail: true, verifiedAt: { $ne: null }, emailBlocked: false, marketingBlocked: false });
  console.log(`${recipients.length} verified, opted-in recipients. ${flag ? 'Queueing campaign.' : 'Preview only; nothing queued or sent.'}`);
  if (flag) {
    if (!emailConfigured('marketing')) throw new Error('Configure the SendGrid marketing sender first.');
    if (!process.env.SENDGRID_MARKETING_GROUP_ID || !process.env.BUSINESS_POSTAL_ADDRESS) throw new Error('Configure marketing unsubscribe group and business postal address first.');
    for (const recipient of recipients) await queue({ key: `campaign:${campaign}:${recipient._id}`, email: recipient.email, kind: 'marketing', subject: content.subject, text: content.text });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
