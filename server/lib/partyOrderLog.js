const fs = require('fs');
const path = require('path');

// A plain file copy of every party-night order, one JSON object per line, so the
// orders survive a server restart even without MongoDB. Not committed (see .gitignore).
const LOG_PATH = process.env.PARTY_ORDER_LOG || path.join(__dirname, '..', 'data', 'party-orders.jsonl');

function append(order) {
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    fs.appendFileSync(LOG_PATH, `${JSON.stringify({ ...order, savedAt: new Date().toISOString() })}\n`);
  } catch (error) {
    // The order is already saved; a failed file copy must not fail the customer's order.
    console.error('Could not write the party order log:', error.message);
  }
}

module.exports = { append, LOG_PATH };

// Every order in the log, newest first. A damaged line is skipped, not fatal.
function readAll() {
  let text = '';
  try {
    text = fs.readFileSync(LOG_PATH, 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .reverse();
}

module.exports.readAll = readAll;
