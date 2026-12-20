const { Schema, model } = require('mongoose');

const serviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
  },
  { timestamps: true }
);

module.exports = model('Service', serviceSchema);
