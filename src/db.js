const mongoose = require('mongoose');
const models = require('./models');

const connect = async (uri) => {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  // Bảo đảm các unique index đã có trước khi nhận request.
  await Promise.all(Object.values(models).map((model) => model.init()));
};

const disconnect = () => mongoose.disconnect();

module.exports = { connect, disconnect };
