const Database = require('better-sqlite3');
const path = require('path');

let db;

function getDB() {
  if (!db) {
    db = new Database(path.join(__dirname, 'restaurant.db'));
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDB() {
  const db = getDB();

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      state TEXT DEFAULT 'MAIN_MENU',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      price REAL NOT NULL,
      category TEXT NOT NULL,
      available INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      total REAL DEFAULT 0,
      scheduled_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_item_id INTEGER NOT NULL,
      quantity INTEGER DEFAULT 1,
      price REAL NOT NULL,
      name TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      type TEXT DEFAULT 'text',
      metadata TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      reference TEXT UNIQUE NOT NULL,
      amount REAL NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id)
    );
  `);

  // Seed menu items if empty
  const count = db.prepare('SELECT COUNT(*) as c FROM menu_items').get();
  if (count.c === 0) {
    const insert = db.prepare(
      'INSERT INTO menu_items (name, description, price, category) VALUES (?, ?, ?, ?)'
    );
    const items = [
      ['Jollof Rice', 'Smoky Nigerian jollof rice cooked to perfection', 1500, 'Main Dishes'],
      ['Fried Rice', 'Colorful fried rice with vegetables and spices', 1800, 'Main Dishes'],
      ['Egusi Soup + Eba', 'Thick melon seed soup served with eba', 2000, 'Main Dishes'],
      ['Pepper Soup', 'Spicy Nigerian pepper soup with assorted meat', 1800, 'Main Dishes'],
      ['Grilled Chicken', 'Tender grilled chicken with herb marinade', 3000, 'Main Dishes'],
      ['Beef Burger', 'Juicy beef patty with fresh veggies and sauce', 2200, 'Main Dishes'],
      ['Fish & Chips', 'Golden battered fish with crispy chips', 2800, 'Main Dishes'],
      ['French Fries', 'Crispy golden fries with seasoning', 800, 'Sides'],
      ['Garden Salad', 'Fresh mixed greens with light dressing', 600, 'Sides'],
      ['Coleslaw', 'Creamy coleslaw with carrots and cabbage', 500, 'Sides'],
      ['Fried Plantain', 'Sweet caramelized plantain slices (dodo)', 700, 'Sides'],
      ['Coca-Cola', 'Cold Coca-Cola (50cl)', 400, 'Drinks'],
      ['Orange Juice', 'Freshly squeezed orange juice', 600, 'Drinks'],
      ['Water', 'Chilled bottled water (75cl)', 200, 'Drinks'],
      ['Chapman', 'Refreshing Nigerian cocktail drink', 800, 'Drinks'],
    ];
    items.forEach(item => insert.run(...item));
  }
}

module.exports = { getDB, initDB };
