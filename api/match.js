// Vercel function for /api/match. Same logic as the Docker server (see server.js).
module.exports = require('../server').vercelHandler;
