const express = require('express');
const session = require('express-session');
const path = require('path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production'? { rejectUnauthorized: false } : false
});

app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(session({
  secret: process.env.SESSION_SECRET || 'emmietechug-secret-key-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

app.get('/ads.txt', (req, res) => {
  res.type('text/plain');
  res.send(`google.com, ${process.env.ADSENSE_PUB_ID || 'pub-0000000000000000'}, DIRECT, f08c47fec0942fa0
facebook.com, ${process.env.META_APP_ID || '000000000000000'}, DIRECT, c3e8a5c9d7b4f2a1`);
});

app.get('/manifest.json', (req, res) => {
  res.json({
    "name": "EmmieTechUg Agency Jobs",
    "short_name": "EmmieTechUg",
    "start_url": "/",
    "display": "standalone",
    "background_color": "#ffffff",
    "theme_color": "#2563eb",
    "icons": [
      { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
      { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
    ]
  });
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript');
  res.send(`self.addEventListener('install',e=>self.skipWaiting());self.addEventListener('fetch',e=>e.respondWith(fetch(e.request).catch(()=>caches.match(e.request))));`);
});

app.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM jobs WHERE status = $1 ORDER BY created_at DESC', ['active']);
    res.render('index', { jobs: rows, session: req.session });
  } catch (err) {
    res.render('index', { jobs: [], error: 'Failed to load jobs', session: req.session });
  }
});

app.get('/job/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM jobs WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).render('404');
    res.render('job-detail', { job: rows[0], session: req.session });
  } catch (err) {
    res.status(500).send('Server error');
  }
});

app.get('/apply/:id', async (req, res) => {
  const whatsappNumber = process.env.WHATSAPP_NUMBER || '256700000000';
  const { rows } = await pool.query('SELECT title, company FROM jobs WHERE id = $1', [req.params.id]);
  const text = rows.length? `Hello EmmieTechUg, I want to apply for: ${rows[0].title} at ${rows[0].company}` : 'Hello EmmieTechUg, I want to apply for a job';
  res.redirect(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`);
});

function requireAuth(req, res, next) {
  if (req.session && req.session.admin) return next();
  res.redirect('/admin/login');
}

app.get('/admin/login', (req, res) => {
  res.render('admin-login', { error: null });
});

app.post('/admin/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await pool.query('SELECT * FROM admins WHERE username = $1', [username]);
    if (rows.length && await bcrypt.compare(password, rows[0].password_hash)) {
      req.session.admin = username;
      res.redirect('/admin/dashboard');
    } else {
      res.render('admin-login', { error: 'Invalid credentials' });
    }
  } catch (err) {
    res.render('admin-login', { error: 'Login failed' });
  }
});

app.get('/admin/dashboard', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM jobs ORDER BY created_at DESC');
  res.render('admin-dashboard', { jobs: rows, admin: req.session.admin });
});

app.post('/admin/job/add', requireAuth, async (req, res) => {
  const { title, company, location, salary, description, type } = req.body;
  await pool.query(
    'INSERT INTO jobs(title, company, location, salary, description, type, status, created_at) VALUES($1,$2,$3,$4,$5,$6,$7,NOW())',
    [title, company, location, salary, description, type, 'active']
  );
  res.redirect('/admin/dashboard');
});

app.post('/admin/job/toggle/:id', requireAuth, async (req, res) => {
  await pool.query('UPDATE jobs SET status = CASE WHEN status = $1 THEN $2 ELSE $1 END WHERE id = $3', ['active', 'inactive', req.params.id]);
  res.redirect('/admin/dashboard');
});

app.post('/admin/job/delete/:id', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM jobs WHERE id = $1', [req.params.id]);
  res.redirect('/admin/dashboard');
});

app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

app.get('/init-db', async (req, res) => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS jobs (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        company VARCHAR(255) NOT NULL,
        location VARCHAR(255),
        salary VARCHAR(100),
        description TEXT,
        type VARCHAR(50),
        status VARCHAR(20) DEFAULT 'active',
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS admins (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL
      );
    `);
    const hash = await bcrypt.hash('emmie2026', 10);
    await pool.query('INSERT INTO admins(username, password_hash) VALUES($1, $2) ON CONFLICT DO NOTHING', ['admin', hash]);
    res.send('DB initialized. Login: admin / emmie2026. DELETE /init-db route now.');
  } catch (err) {
    res.status(500).send('DB init failed: ' + err.message);
  }
});

app.listen(PORT, () => {
  console.log('EmmieTechUg Agency running on port ' + PORT);
});

<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>EmmieTechUg Agency - Find Jobs in Uganda</title>
  <meta name="description" content="EmmieTechUg connects Ugandan talent with top companies. Apply via WhatsApp.">
  <link rel="manifest" href="/manifest.json">
  <meta name="theme-color" content="#2563eb">
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-gray-50">
  <nav class="bg-blue-600 text-white p-4 shadow-lg">
    <div class="max-w-6xl mx-auto flex justify-between items-center">
      <a href="/" class="text-2xl font-bold">EmmieTechUg</a>
      <div>
        <% if (typeof session!== 'undefined' && session.admin) { %>
          <a href="/admin/dashboard" class="mr-4">Dashboard</a>
          <a href="/logout">Logout</a>
        <% } else { %>
          <a href="/admin/login">Admin</a>
        <% } %>
      </div>
    </div>
  </nav>
  <main class="max-w-6xl mx-auto p-4">
    <%- body %>
  </main>
  <footer class="bg-gray-800 text-white text-center p-6 mt-12">
    <p>&copy; 2026 EmmieTechUg Agency. Connecting Uganda to Opportunity.</p>
  </footer>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js');
    }
  </script>
</body>
</html>

   <%- include('layout', { body: `
<div class="text-center py-12 bg-gradient-to-r from-blue-600 to-blue-800 text-white rounded-lg mb-8">
  <h1 class="text-4xl font-bold mb-2">Find Your Next Job in Uganda</h1>
  <p class="text-xl">Powered by EmmieTechUg Agency</p>
</div>
<div class="grid md:grid-cols-2 lg:grid-cols-3 gap-6 mt-8">
  <% if (jobs.length === 0) { %>
    <p class="col-span-3 text-center text-gray-500">No active jobs yet. Check back soon.</p>
  <% } %>
  <% jobs.forEach(job => { %>
    <div class="bg-white rounded-lg shadow-md p-6 hover:shadow-xl transition">
      <div class="flex justify-between items-start mb-2">
        <h2 class="text-xl font-bold text-blue-700"><%= job.title %></h2>
        <span class="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded"><%= job.type %></span>
      </div>
      <p class="text-gray-600 font-semibold"><%= job.company %></p>
      <p class="text-gray-500 text-sm mb-3">📍 <%= job.location %> | 💰 <%= job.salary %></p>
      <p class="text-gray-700 text-sm mb-4"><%= job.description.substring(0, 120) %>...</p>
      <div class="flex gap-2">
        <a href="/job/<%= job.id %>" class="flex-1 bg-gray-200 text-gray-800 text-center py-2 rounded hover:bg-gray-300">Details</a>
        <a href="/apply/<%= job.id %>" class="flex-1 bg-green-500 text-white text-center py-2 rounded hover:bg-green-600">WhatsApp Apply</a>
      </div>
    </div>
  <% }) %>
</div>
` }) %>

  <%- include('layout', { body: `
<div class="bg-white rounded-lg shadow-lg p-8 mt-6">
  <a href="/" class="text-blue-600 mb-4 inline-block">← Back to Jobs</a>
  <div class="flex justify-between items-start mb-4">
    <div>
      <h1 class="text-3xl font-bold text-blue-700"><%= job.title %></h1>
      <p class="text-xl text-gray-600 mt-1"><%= job.company %></p>
    </div>
    <span class="bg-blue-100 text-blue-800 px-3 py-1 rounded-full"><%= job.type %></span>
  </div>
  <div class="flex gap-6 text-gray-600 mb-6 border-b pb-4">
    <p>📍 <%= job.location %></p>
    <p>💰 <%= job.salary %></p>
    <p>🗓️ Posted: <%= new Date(job.created_at).toDateString() %></p>
  </div>
  <div class="prose max-w-none">
    <h3 class="text-lg font-bold mb-2">Job Description</h3>
    <p class="whitespace-pre-wrap"><%= job.description %></p>
  </div>
  <a href="/apply/<%= job.id %>" class="block w-full md:w-1/2 mx-auto bg-green-500 text-white text-center py-3 rounded-lg text-lg font-bold mt-8 hover:bg-green-600">
    Apply via WhatsApp Now
  </a>
</div>
` }) %>

  <%- include('layout', { body: `
<div class="max-w-md mx-auto bg-white rounded-lg shadow-lg p-8 mt-12">
  <h1 class="text-2xl font-bold text-center mb-6">EmmieTechUg Admin</h1>
  <% if (error) { %><p class="bg-red-100 text-red-700 p-3 rounded mb-4"><%= error %></p><% } %>
  <form method="POST" action="/admin/login">
    <input name="username" placeholder="Username" class="w-full border p-3 rounded mb-4" required>
    <input name="password" type="password" placeholder="Password" class="w-full border p-3 rounded mb-6" required>
    <button class="w-full bg-blue-600 text-white py-3 rounded font-bold hover:bg-blue-700">Login</button>
  </form>
</div>
` }) %>

  <%- include('layout', { body: `
<div class="flex justify-between items-center mb-6">
  <h1 class="text-3xl font-bold">Admin Dashboard</h1>
  <p>Welcome, <%= admin %></p>
</div>
<div class="bg-white rounded-lg shadow p-6 mb-8">
  <h2 class="text-xl font-bold mb-4">Post New Job</h2>
  <form method="POST" action="/admin/job/add" class="grid md:grid-cols-2 gap-4">
    <input name="title" placeholder="Job Title" class="border p-2 rounded" required>
    <input name="company" placeholder="Company Name" class="border p-2 rounded" required>
    <input name="location" placeholder="Location e.g. Kampala" class="border p-2 rounded" required>
    <input name="salary" placeholder="Salary e.g. 2M - 3M UGX" class="border p-2 rounded" required>
    <select name="type" class="border p-2 rounded" required>
      <option>Full-time</option><option>Part-time</option><option>Contract</option><option>Remote</option>
    </select>
    <textarea name="description" placeholder="Job Description" class="border p-2 rounded md:col-span-2" rows="4" required></textarea>
    <button class="bg-blue-600 text-white py-2 rounded md:col-span-2 font-bold hover:bg-blue-700">Post Job</button>
  </form>
</div>
<div class="bg-white rounded-lg shadow p-6">
  <h2 class="text-xl font-bold mb-4">All Jobs</h2>
  <div class="overflow-x-auto">
    <table class="w-full text-sm">
      <thead class="bg-gray-100">
        <tr><th class="p-2 text-left">Title</th><th>Company</th><th>Status</th><th>Actions</th></tr>
      </thead>
      <tbody>
        <% jobs.forEach(job => { %>
          <tr class="border-b">
            <td class="p-2 font-semibold"><%= job.title %></td>
            <td class="p-2"><%= job.company %></td>
            <td class="p-2"><span class="px-2 py-1 rounded text-xs <%= job.status === 'active'? 'bg-green-100 text-green-800' : 'bg-gray-200' %>"><%= job.status %></span></td>
            <td class="p-2 flex gap-2">
              <form method="POST" action="/admin/job/toggle/<%= job.id %>">
                <button class="bg-yellow-500 text-white px-2 py-1 rounded text-xs"><%= job.status === 'active'? 'Hide' : 'Show' %></button>
              </form>
              <form method="POST" action="/admin/job/delete/<%= job.id %>" onsubmit="return confirm('Delete this job?')">
                <button class="bg-red-500 text-white px-2 py-1 rounded text-xs">Delete</button>
              </form>
            </td>
          </tr>
        <% }) %>
      </tbody>
    </table>
  </div>
</div>
` }) %>

  <%- include('layout', { body: `
<div class="text-center py-20">
  <h1 class="text-6xl font-bold text-blue-600">404</h1>
  <p class="text-xl mt-4">Job not found</p>
  <a href="/" class="text-blue-600 mt-6 inline-block">← Back to Jobs</a>
</div>
` }) %>

  
