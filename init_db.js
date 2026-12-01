const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

async function initDatabase() {
  console.log(`Connecting to TiDB cluster at ${process.env.DB_HOST}:${process.env.DB_PORT}...`);
  console.log(`User: ${process.env.DB_USER}`);
  
  // Connection without database specified first to create database
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '4000', 10),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true
    }
  });

  console.log('Connected successfully to TiDB!');

  const dbName = process.env.DB_NAME || 'aling_bebang_store';
  console.log(`Creating database: ${dbName}...`);
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  await connection.query(`USE \`${dbName}\`;`);
  console.log(`Switched to database: ${dbName}`);

  // Create Categories Table
  console.log('Creating categories table...');
  await connection.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id INT AUTO_INCREMENT PRIMARY KEY,
      slug VARCHAR(50) NOT NULL UNIQUE,
      name VARCHAR(100) NOT NULL,
      icon VARCHAR(20) NOT NULL,
      display_order INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Create Products Table
  console.log('Creating products table...');
  await connection.query(`
    CREATE TABLE IF NOT EXISTS products (
      id INT AUTO_INCREMENT PRIMARY KEY,
      category_slug VARCHAR(50) NOT NULL,
      name VARCHAR(150) NOT NULL,
      price DECIMAL(10, 2) NOT NULL,
      unit VARCHAR(50) NOT NULL DEFAULT 'pc',
      emoji VARCHAR(20) NOT NULL DEFAULT '📦',
      stock INT NOT NULL DEFAULT 0,
      tag VARCHAR(50) DEFAULT 'Popular',
      description TEXT,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_category (category_slug),
      FOREIGN KEY (category_slug) REFERENCES categories(slug) ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Create Orders Table
  console.log('Creating orders table...');
  await connection.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_no VARCHAR(50) NOT NULL UNIQUE,
      payment_method VARCHAR(50) NOT NULL,
      subtotal DECIMAL(10, 2) NOT NULL,
      total_amount DECIMAL(10, 2) NOT NULL,
      tendered_amount DECIMAL(10, 2) DEFAULT 0,
      change_amount DECIMAL(10, 2) DEFAULT 0,
      status VARCHAR(30) DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Create Order Items Table
  console.log('Creating order_items table...');
  await connection.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      product_id INT,
      product_name VARCHAR(150) NOT NULL,
      price DECIMAL(10, 2) NOT NULL,
      quantity INT NOT NULL,
      line_total DECIMAL(10, 2) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Seed Initial Categories
  console.log('Seeding categories...');
  const initialCategories = [
    { slug: 'snacks', name: 'Chips & Snacks', icon: '🍟', display_order: 1 },
    { slug: 'drinks', name: 'Cold Drinks & Beverages', icon: '🥤', display_order: 2 },
    { slug: 'noodles', name: 'Instant Noodles & Meals', icon: '🍜', display_order: 3 },
    { slug: 'coffee', name: 'Coffee, Milk & Hot Drinks', icon: '☕', display_order: 4 },
    { slug: 'canned', name: 'Canned Goods', icon: '🥫', display_order: 5 },
    { slug: 'essentials', name: 'Rice & Fresh Eggs', icon: '🍚', display_order: 6 },
    { slug: 'cleaning', name: 'Toiletries & Soap', icon: '🧼', display_order: 7 }
  ];

  for (const cat of initialCategories) {
    await connection.query(`
      INSERT INTO categories (slug, name, icon, display_order)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE name = VALUES(name), icon = VALUES(icon), display_order = VALUES(display_order);
    `, [cat.slug, cat.name, cat.icon, cat.display_order]);
  }

  // Seed Initial Products
  console.log('Seeding initial products...');
  const initialProducts = [
    {
      category_slug: 'noodles',
      name: 'Pancit Canton (Chilimansi)',
      price: 18.00,
      unit: 'pack',
      emoji: '🍜',
      stock: 24,
      tag: 'Bestseller',
      description: 'Lucky Me! Chilimansi flavor instant noodles'
    },
    {
      category_slug: 'snacks',
      name: 'Piattos Cheese',
      price: 18.00,
      unit: 'pack',
      emoji: '🥔',
      stock: 12,
      tag: 'Crispy',
      description: "Jack 'n Jill hexagonal cheese potato chips"
    },
    {
      category_slug: 'drinks',
      name: 'Coca-Cola (Cold Bottle)',
      price: 15.00,
      unit: 'bottle',
      emoji: '🥤',
      stock: 18,
      tag: 'Ice Cold',
      description: 'Refreshing cold soda bottle'
    },
    {
      category_slug: 'coffee',
      name: 'Kopiko Blanca 3-in-1',
      price: 14.00,
      unit: 'sachet',
      emoji: '☕',
      stock: 40,
      tag: 'Creamy',
      description: 'Creamy white coffee morning mix'
    },
    {
      category_slug: 'canned',
      name: 'Purefoods Corned Beef',
      price: 45.00,
      unit: 'can (150g)',
      emoji: '🥫',
      stock: 8,
      tag: 'Classic',
      description: 'Premium shredded corned beef'
    },
    {
      category_slug: 'cleaning',
      name: 'Safeguard White Soap',
      price: 25.00,
      unit: 'bar',
      emoji: '🧼',
      stock: 15,
      tag: 'Fresh',
      description: 'Germ protection family bar soap'
    },
    {
      category_slug: 'essentials',
      name: 'Dinorado Rice (1 Kilo)',
      price: 54.00,
      unit: 'kg',
      emoji: '🍚',
      stock: 50,
      tag: 'Premium',
      description: 'Soft and fragrant premium white rice'
    },
    {
      category_slug: 'essentials',
      name: 'Fresh Eggs (Large)',
      price: 9.00,
      unit: 'pc',
      emoji: '🥚',
      stock: 30,
      tag: 'Farm Fresh',
      description: 'Fresh poultry farm egg'
    },
    {
      category_slug: 'cleaning',
      name: 'Sunsilk Pink Shampoo',
      price: 8.00,
      unit: 'twin sachet',
      emoji: '🧴',
      stock: 35,
      tag: 'Twin Pack',
      description: 'Smooth & manageable hair care'
    },
    {
      category_slug: 'drinks',
      name: 'Royal Tru-Orange (Cold Bottle)',
      price: 15.00,
      unit: 'bottle',
      emoji: '🍊',
      stock: 10,
      tag: 'Ice Cold',
      description: 'Crisp orange flavored soft drink'
    },
    {
      category_slug: 'snacks',
      name: 'Boy Bawang Garlic Cornicks',
      price: 12.00,
      unit: 'pack',
      emoji: '🌽',
      stock: 20,
      tag: 'Crunchy',
      description: 'Crispy fried garlic corn nuts'
    },
    {
      category_slug: 'coffee',
      name: 'Bear Brand Fortified Milk',
      price: 15.00,
      unit: 'sachet (33g)',
      emoji: '🥛',
      stock: 25,
      tag: 'Healthy',
      description: 'Powdered milk with Iron & Zinc'
    },
    {
      category_slug: 'canned',
      name: '555 Sardines in Tomato Sauce',
      price: 24.00,
      unit: 'can',
      emoji: '🐟',
      stock: 16,
      tag: 'Budget',
      description: 'Sardines cooked in rich tomato sauce'
    },
    {
      category_slug: 'cleaning',
      name: 'Tide Laundry Detergent',
      price: 14.00,
      unit: 'sachet',
      emoji: '🧺',
      stock: 30,
      tag: 'Clean',
      description: 'Tough stain fighting laundry powder'
    },
    {
      category_slug: 'snacks',
      name: 'Ice Candy (Mango / Chocolate)',
      price: 5.00,
      unit: 'pc',
      emoji: '🍦',
      stock: 14,
      tag: 'Frozen',
      description: 'Homemade sweet frozen treat'
    },
    {
      category_slug: 'drinks',
      name: 'Tube Ice Pack',
      price: 5.00,
      unit: 'pack',
      emoji: '🧊',
      stock: 20,
      tag: 'Ice Cold',
      description: 'Purified bagged ice for beverages'
    }
  ];

  for (const prod of initialProducts) {
    // Check if exists
    const [existing] = await connection.query(
      'SELECT id FROM products WHERE name = ?',
      [prod.name]
    );

    if (existing.length === 0) {
      await connection.query(`
        INSERT INTO products (category_slug, name, price, unit, emoji, stock, tag, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [prod.category_slug, prod.name, prod.price, prod.unit, prod.emoji, prod.stock, prod.tag, prod.description]);
    }
  }

  const [prodCount] = await connection.query('SELECT COUNT(*) as cnt FROM products');
  const [catCount] = await connection.query('SELECT COUNT(*) as cnt FROM categories');

  console.log(`Setup complete! Categories in DB: ${catCount[0].cnt}, Products in DB: ${prodCount[0].cnt}`);
  await connection.end();
}

initDatabase().catch(err => {
  console.error('Database setup failed:', err);
  process.exit(1);
});
