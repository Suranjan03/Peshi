// Vercel function for /api/case. Same logic as the Docker server (see server.js).
module.exports = require('../server').vercelHandler;
