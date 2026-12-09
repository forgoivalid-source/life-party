const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'life-party-admin-2025';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'life-party-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 }
}));

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Нужно войти' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.isAdmin) return res.status(403).json({ error: 'Доступ запрещен' });
  next();
}

app.post('/api/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Заполните все поля' });
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(400).json({ error: 'Email уже занят' });
  const hash = await bcrypt.hash(password, 10);
  const info = db.prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)').run(name, email, hash);
  req.session.userId = Number(info.lastInsertRowid);
  res.json({ ok: true });
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(400).json({ error: 'Неверные данные' });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(400).json({ error: 'Неверные данные' });
  req.session.userId = user.id;
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.session.userId);
  res.json({ user: user || null });
});

app.get('/api/events', (req, res) => {
  const events = db.prepare('SELECT * FROM events ORDER BY event_date ASC').all();
  res.json(events);
});

app.get('/api/posts', (req, res) => {
  const posts = db.prepare('SELECT * FROM posts ORDER BY created_at DESC').all();
  res.json(posts);
});

app.get('/api/wheel', (req, res) => {
  const slots = db.prepare('SELECT * FROM wheel_slots').all();
  res.json(slots);
});

app.post('/api/wheel/spin', requireAuth, (req, res) => {
  const slots = db.prepare('SELECT * FROM wheel_slots').all();
  if (slots.length === 0) return res.status(400).json({ error: 'Колесо пустое' });
  const totalWeight = slots.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * totalWeight;
  let chosen = slots[0];
  for (const slot of slots) {
    if (r < slot.weight) { chosen = slot; break; }
    r -= slot.weight;
  }
  db.prepare('INSERT INTO wheel_spins (user_id, slot_id, prize) VALUES (?, ?, ?)').run(
    req.session.userId, chosen.id, chosen.prize
  );
  res.json({ slot: chosen });
});

app.post('/api/promo/check', (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'Введите промокод' });
  const promo = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code.toUpperCase());
  if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
  if (promo.uses >= promo.max_uses) return res.status(400).json({ error: 'Промокод исчерпан' });
  res.json({ discount: promo.discount, code: promo.code });
});

app.post('/api/tickets', requireAuth, (req, res) => {
  const { event_id, promo_code } = req.body;
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(event_id);
  if (!event) return res.status(404).json({ error: 'Мероприятие не найдено' });

  let discount = 0;
  let promo = null;
  if (promo_code) {
    promo = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(promo_code.toUpperCase());
    if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
    if (promo.uses >= promo.max_uses) return res.status(400).json({ error: 'Промокод исчерпан' });
    discount = promo.discount;
  }

  const pricePaid = Math.round(event.price * (100 - discount) / 100);

  const tx = db.transaction(() => {
    const info = db.prepare('INSERT INTO tickets (user_id, event_id, promo_id, price_paid) VALUES (?, ?, ?, ?)').run(
      req.session.userId, event.id, promo ? promo.id : null, pricePaid
    );
    if (promo) db.prepare('UPDATE promo_codes SET uses = uses + 1 WHERE id = ?').run(promo.id);
    return Number(info.lastInsertRowid);
  });
  const ticketId = tx();
  res.json({ ok: true, ticketId, pricePaid });
});

app.get('/api/my/tickets', requireAuth, (req, res) => {
  const tickets = db.prepare(`
    SELECT t.*, e.title as event_title, e.event_date, p.code as promo_code
    FROM tickets t
    JOIN events e ON e.id = t.event_id
    LEFT JOIN promo_codes p ON p.id = t.promo_id
    WHERE t.user_id = ?
    ORDER BY t.created_at DESC
  `).all(req.session.userId);
  res.json(tickets);
});

app.post('/api/admin/login', (req, res) => {
  const { key } = req.body;
  if (key !== ADMIN_KEY) return res.status(403).json({ error: 'Неверный ключ' });
  req.session.isAdmin = true;
  res.json({ ok: true });
});

app.get('/api/admin/check', (req, res) => {
  res.json({ isAdmin: !!req.session.isAdmin });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.isAdmin = false;
  res.json({ ok: true });
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const totalTickets = db.prepare('SELECT COUNT(*) as c FROM tickets').get().c;
  const totalRevenue = db.prepare('SELECT COALESCE(SUM(price_paid), 0) as s FROM tickets').get().s;

  const byPromo = db.prepare(`
    SELECT p.id, p.code, p.discount, p.uses, p.max_uses,
           COUNT(t.id) as tickets_sold,
           COALESCE(SUM(t.price_paid), 0) as revenue
    FROM promo_codes p
    LEFT JOIN tickets t ON t.promo_id = p.id
    GROUP BY p.id
    ORDER BY tickets_sold DESC
  `).all();

  const withoutPromo = db.prepare(`
    SELECT COUNT(*) as tickets_sold, COALESCE(SUM(price_paid), 0) as revenue
    FROM tickets WHERE promo_id IS NULL
  `).get();

  const byEvent = db.prepare(`
    SELECT e.id, e.title,
           COUNT(t.id) as tickets_sold,
           COALESCE(SUM(t.price_paid), 0) as revenue
    FROM events e
    LEFT JOIN tickets t ON t.event_id = e.id
    GROUP BY e.id
    ORDER BY tickets_sold DESC
  `).all();

  res.json({ totalTickets, totalRevenue, byPromo, withoutPromo, byEvent });
});

app.post('/api/admin/events', requireAdmin, (req, res) => {
  const { title, description, event_date, price, image_url } = req.body;
  const info = db.prepare('INSERT INTO events (title, description, event_date, price, image_url) VALUES (?, ?, ?, ?, ?)').run(
    title, description || '', event_date, price, image_url || ''
  );
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/events/:id', requireAdmin, (req, res) => {
  const { title, description, event_date, price, image_url } = req.body;
  db.prepare('UPDATE events SET title = ?, description = ?, event_date = ?, price = ?, image_url = ? WHERE id = ?').run(
    title, description || '', event_date, price, image_url || '', req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/events/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM events WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/posts', requireAdmin, (req, res) => {
  const { title, content } = req.body;
  const info = db.prepare('INSERT INTO posts (title, content) VALUES (?, ?)').run(title, content);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/posts/:id', requireAdmin, (req, res) => {
  const { title, content } = req.body;
  db.prepare('UPDATE posts SET title = ?, content = ? WHERE id = ?').run(title, content, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/admin/posts/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/wheel', requireAdmin, (req, res) => {
  const { label, prize, color, weight } = req.body;
  const info = db.prepare('INSERT INTO wheel_slots (label, prize, color, weight) VALUES (?, ?, ?, ?)').run(
    label, prize || null, color || '#ff6b6b', weight || 1
  );
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/wheel/:id', requireAdmin, (req, res) => {
  const { label, prize, color, weight } = req.body;
  db.prepare('UPDATE wheel_slots SET label = ?, prize = ?, color = ?, weight = ? WHERE id = ?').run(
    label, prize || null, color || '#ff6b6b', weight || 1, req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/wheel/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM wheel_slots WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/promos', requireAdmin, (req, res) => {
  const promos = db.prepare('SELECT * FROM promo_codes ORDER BY created_at DESC').all();
  res.json(promos);
});

app.post('/api/admin/promos', requireAdmin, (req, res) => {
  const { code, discount, max_uses } = req.body;
  try {
    const info = db.prepare('INSERT INTO promo_codes (code, discount, max_uses) VALUES (?, ?, ?)').run(
      code.toUpperCase(), discount, max_uses || 100
    );
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (e) {
    res.status(400).json({ error: 'Такой промокод уже есть' });
  }
});

app.delete('/api/admin/promos/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM promo_codes WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
