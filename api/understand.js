// Vercel function for /api/understand. Same logic as the Docker server (see server.js).
module.exports = require('../server').vercelHandler;
