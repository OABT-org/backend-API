/**
 * Dev utility — promote a user to admin role.
 * Usage: node scripts/promote-admin.js <userId>
 *
 * Reads MONGO_URI from environment (via .env) so it targets the correct database.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const userId = process.argv[2];
if (!userId) {
  console.error('Usage: node scripts/promote-admin.js <userId>');
  process.exit(1);
}

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('MONGO_URI is not set. Copy .env.example to .env and fill in the value.');
  process.exit(1);
}

console.log(`Connecting to: ${MONGO_URI.replace(/:\/\/.*@/, '://***@')}`); // hide credentials in log

mongoose.connect(MONGO_URI)
  .then(async () => {
    const result = await mongoose.connection.collection('users').updateOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { $set: { role: 'admin' } }
    );
    if (result.matchedCount === 1) {
      console.log(`User ${userId} promoted to admin.`);
    } else {
      console.log(`No user found with id ${userId}.`);
    }
    process.exit(0);
  })
  .catch((e) => {
    console.error('Failed:', e.message);
    process.exit(1);
  });
