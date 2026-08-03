const mongoose = require('mongoose');
const userId = process.argv[2];
if (!userId) { console.error('Usage: node promote-admin.js <userId>'); process.exit(1); }

mongoose.connect('mongodb://127.0.0.1:27017/own-a-book')
  .then(async () => {
    const result = await mongoose.connection.collection('users').updateOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { $set: { role: 'admin' } }
    );
    console.log(result.matchedCount === 1 ? 'promoted' : 'not_found');
    process.exit(0);
  })
  .catch(e => { console.error(e.message); process.exit(1); });
