const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'data.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    event_date TEXT NOT NULL,
    price INTEGER NOT NULL,
    image_url TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS wheel_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    prize TEXT,
    color TEXT DEFAULT '#ff6b6b',
    weight INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS promo_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    discount INTEGER NOT NULL,
    max_uses INTEGER DEFAULT 100,
    uses INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    promo_id INTEGER,
    price_paid INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (promo_id) REFERENCES promo_codes(id)
  );

  CREATE TABLE IF NOT EXISTS wheel_spins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    slot_id INTEGER NOT NULL,
    prize TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

const eventCount = db.prepare('SELECT COUNT(*) as c FROM events').get().c;
if (eventCount === 0) {
  db.prepare('INSERT INTO events (title, description, event_date, price, image_url) VALUES (?, ?, ?, ?, ?)').run(
    'Лайф Пати',
    'Большая вечеринка для тех, кому 14+',
    '2025-08-15T19:00',
    1500,
    ''
  );
}

const slotCount = db.prepare('SELECT COUNT(*) as c FROM wheel_slots').get().c;
if (slotCount === 0) {
  const insert = db.prepare('INSERT INTO wheel_slots (label, prize, color, weight) VALUES (?, ?, ?, ?)');
  insert.run('Скидка 10%', 'PROMO10', '#ff6b6b', 5);
  insert.run('Скидка 20%', 'PROMO20', '#4ecdc4', 3);
  insert.run('Бесплатный билет', 'FREE', '#ffe66d', 1);
  insert.run('Пусто', null, '#95a5a6', 10);
  insert.run('Мерч', 'MERCH', '#a29bfe', 2);
}

const postCount = db.prepare('SELECT COUNT(*) as c FROM posts').get().c;
if (postCount === 0) {
  db.prepare('INSERT INTO posts (title, content) VALUES (?, ?)').run(
    'Добро пожаловать на Лайф Пати!',
    'Скоро здесь будет много интересного.'
  );
}

module.exports = db;
