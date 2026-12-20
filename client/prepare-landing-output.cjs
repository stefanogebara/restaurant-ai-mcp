const fs = require('node:fs');
const path = require('node:path');

const dist = path.join(__dirname, 'dist');
const app = path.join(dist, 'index.html');

// The home page is a route of the React app again (the Liquid Glass landing,
// December 2026), so index.html stays the app. The rewrites in vercel.json
// still point every other path at /app.html: keep that copy.
fs.copyFileSync(app, path.join(dist, 'app.html'));
