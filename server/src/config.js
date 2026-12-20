// Reads settings from the environment once, so the rest of the code never touches process.env.
const config = {
  port: Number(process.env.API_PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/incident-desk',
};

module.exports = config;
