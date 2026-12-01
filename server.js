const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { connect } = require('@tidbcloud/serverless');
if (!process.env.VERCEL) {
  require('dotenv').config({ path: path.join(__dirname, '.env') });
}

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'aling_bebang_secret_key_2026';

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// TiDB Database connection
const db = connect({
  host: process.env.DB_HOST,
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'aling_bebang_store'
});

// ================= AUTHENTICATION ENDPOINTS ================= //

// POST /api/auth/register - Customer registration
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, full_name, phone, office_room, role } = req.body;
    if (!username || !password || !full_name) {
      return res.status(400).json({ success: false, error: 'Username, password, and full name are required' });
    }

    if (password.length < 4) {
      return res.status(400).json({ success: false, error: 'Password must be at least 4 characters long' });
    }

    // Check if username exists
    const existing = await db.execute('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [username.trim()]);
    if (existing && existing.length > 0) {
      return res.status(409).json({ success: false, error: 'Username is already registered. Please login.' });
    }

    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);
    const userRole = (role === 'admin') ? 'admin' : 'customer';

    await db.execute(`
      INSERT INTO users (username, password_hash, full_name, phone, office_room, role)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [username.trim(), password_hash, full_name.trim(), phone || '', office_room || '', userRole]);

    const userRow = await db.execute(
      'SELECT id, username, full_name, phone, office_room, role, created_at FROM users WHERE username = ?',
      [username.trim()]
    );
    const user = userRow[0];

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      success: true,
      message: 'Account created successfully!',
      token,
      user
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/auth/login - Customer / Admin login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Username and password are required' });
    }

    const cleanUser = username.trim().toLowerCase();
    const compactUser = cleanUser.replace(/[\s_\-]+/g, '');

    // Flexible username matching: exact, compact, or admin alias
    const rows = await db.execute(
      `SELECT * FROM users 
       WHERE LOWER(username) = ? 
          OR LOWER(username) = ? 
          OR (LOWER(username) = 'alingbebang' AND ? IN ('admin', 'alingbebang', 'aling bebang'))
       LIMIT 1`,
      [cleanUser, compactUser, cleanUser]
    );

    if (!rows || rows.length === 0) {
      console.log(`[LOGIN FAILED] User not found: "${username}"`);
      return res.status(401).json({ success: false, error: 'User account not found. Please sign up or check username.' });
    }

    const user = rows[0];
    const isMatch = (await bcrypt.compare(password, user.password_hash)) ||
                    (await bcrypt.compare(password.trim(), user.password_hash));

    if (!isMatch) {
      console.log(`[LOGIN FAILED] Wrong password for user: "${user.username}"`);
      return res.status(401).json({ success: false, error: 'Invalid password. Please check your password.' });
    }

    console.log(`[LOGIN SUCCESS] User "${user.username}" (${user.role}) logged in.`);

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      message: 'Logged in successfully!',
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        phone: user.phone,
        office_room: user.office_room,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/auth/me - Verify current logged-in user
app.get('/api/auth/me', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'No authorization token' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    const rows = await db.execute(
      'SELECT id, username, full_name, phone, office_room, role FROM users WHERE id = ?',
      [decoded.id]
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User does not exist' });
    }

    res.json({ success: true, user: rows[0] });
  } catch (err) {
    res.status(401).json({ success: false, error: 'Invalid or expired session token' });
  }
});

// ================= STORE API ENDPOINTS ================= //

// GET /api/categories - with live product count
app.get('/api/categories', async (req, res) => {
  try {
    const categories = await db.execute(`
      SELECT c.id, c.slug, c.name, c.icon, c.display_order,
             COUNT(p.id) as item_count
      FROM categories c
      LEFT JOIN products p ON c.slug = p.category_slug AND p.is_active = 1
      GROUP BY c.id, c.slug, c.name, c.icon, c.display_order
      ORDER BY c.display_order ASC
    `);

    const totalProducts = await db.execute(`
      SELECT COUNT(*) as total FROM products WHERE is_active = 1
    `);

    res.json({
      success: true,
      total_items: totalProducts[0]?.total || 0,
      categories: categories.map(c => ({
        ...c,
        item_count: Number(c.item_count)
      }))
    });
  } catch (err) {
    console.error('Error fetching categories:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/products - list products with optional filters
app.get('/api/products', async (req, res) => {
  try {
    const { category, search } = req.query;
    let query = 'SELECT * FROM products WHERE is_active = 1';
    const params = [];

    if (category && category !== 'all') {
      query += ' AND category_slug = ?';
      params.push(category);
    }

    if (search && search.trim() !== '') {
      query += ' AND (LOWER(name) LIKE ? OR LOWER(description) LIKE ?)';
      const term = `%${search.toLowerCase().trim()}%`;
      params.push(term, term);
    }

    query += ' ORDER BY id ASC';

    const products = await db.execute(query, params);
    res.json({
      success: true,
      count: products.length,
      products: products.map(p => ({
        ...p,
        price: Number(p.price),
        stock: Number(p.stock)
      }))
    });
  } catch (err) {
    console.error('Error fetching products:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper to resolve or dynamically create category
async function resolveOrCreateCategory(categoryInput) {
  if (!categoryInput || !categoryInput.trim()) {
    return 'general';
  }
  const cleanInput = categoryInput.trim();

  // Try finding by slug or by name (case-insensitive)
  const existing = await db.execute(
    'SELECT slug FROM categories WHERE LOWER(slug) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1',
    [cleanInput, cleanInput]
  );
  if (existing && existing.length > 0) {
    return existing[0].slug;
  }

  // Generate a clean slug
  let slug = cleanInput.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) slug = 'cat-' + Date.now();

  const slugCheck = await db.execute('SELECT slug FROM categories WHERE slug = ?', [slug]);
  if (slugCheck && slugCheck.length > 0) {
    return slugCheck[0].slug;
  }

  // Insert new category
  const maxOrder = await db.execute('SELECT MAX(display_order) as m FROM categories');
  const nextOrder = (maxOrder[0]?.m || 0) + 1;

  await db.execute(
    'INSERT INTO categories (slug, name, icon, display_order) VALUES (?, ?, ?, ?)',
    [slug, cleanInput, '📦', nextOrder]
  );

  return slug;
}

// POST /api/products - add new product
app.post('/api/products', async (req, res) => {
  try {
    const { category, category_slug, name, price, unit, emoji, image, stock, tag, description } = req.body;
    const catInput = category || category_slug;

    if (!catInput || !name || price === undefined) {
      return res.status(400).json({ success: false, error: 'category, name, and price are required' });
    }

    const resolvedCategorySlug = await resolveOrCreateCategory(catInput);

    await db.execute(`
      INSERT INTO products (category_slug, name, price, unit, emoji, image, stock, tag, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      resolvedCategorySlug,
      name,
      parseFloat(price),
      unit || 'pcs',
      emoji || '📦',
      image || null,
      parseInt(stock || '0', 10),
      tag || '',
      description || ''
    ]);

    res.status(201).json({ success: true, message: 'Product added successfully' });
  } catch (err) {
    console.error('Error adding product:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/products/:id - update product or stock
app.put('/api/products/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { category, category_slug, name, price, stock, unit, emoji, image, tag, description, is_active } = req.body;

    const updates = [];
    const params = [];

    if (category !== undefined || category_slug !== undefined) {
      const resolvedCategorySlug = await resolveOrCreateCategory(category || category_slug);
      updates.push('category_slug = ?');
      params.push(resolvedCategorySlug);
    }

    if (name !== undefined) { updates.push('name = ?'); params.push(name); }
    if (price !== undefined) { updates.push('price = ?'); params.push(parseFloat(price)); }
    if (stock !== undefined) { updates.push('stock = ?'); params.push(parseInt(stock, 10)); }
    if (unit !== undefined) { updates.push('unit = ?'); params.push(unit); }
    if (emoji !== undefined) { updates.push('emoji = ?'); params.push(emoji); }
    if (image !== undefined) { updates.push('image = ?'); params.push(image); }
    if (tag !== undefined) { updates.push('tag = ?'); params.push(tag); }
    if (description !== undefined) { updates.push('description = ?'); params.push(description); }
    if (is_active !== undefined) { updates.push('is_active = ?'); params.push(is_active ? 1 : 0); }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, error: 'No fields to update' });
    }

    params.push(id);
    await db.execute(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, params);

    res.json({ success: true, message: 'Product updated successfully' });
  } catch (err) {
    console.error('Error updating product:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/products/:id - soft delete
app.delete('/api/products/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.execute('UPDATE products SET is_active = 0 WHERE id = ?', [id]);
    res.json({ success: true, message: 'Product removed' });
  } catch (err) {
    console.error('Error deleting product:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/orders - Checkout & place order
app.post('/api/orders', async (req, res) => {
  try {
    const { items, payment_method, tendered_amount, user_id, customer_name } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'No items in order' });
    }

    // Calculate subtotal & check stock
    let total = 0;
    const orderItemsToInsert = [];

    for (const item of items) {
      const prodRows = await db.execute('SELECT * FROM products WHERE id = ?', [item.id]);
      if (!prodRows || prodRows.length === 0) {
        return res.status(404).json({ success: false, error: `Product ID ${item.id} not found` });
      }

      const prod = prodRows[0];
      if (prod.stock < item.quantity) {
        return res.status(400).json({
          success: false,
          error: `Insufficient stock for ${prod.name}. Only ${prod.stock} available.`
        });
      }

      const lineTotal = Number(prod.price) * item.quantity;
      total += lineTotal;
      orderItemsToInsert.push({
        product_id: prod.id,
        name: prod.name,
        price: Number(prod.price),
        quantity: item.quantity,
        line_total: lineTotal
      });
    }

    const tendered = parseFloat(tendered_amount || total || 0);
    const change = 0;
    
    // Clean XXX-XXX-XXX alphanumeric transaction reference code
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let orderNo = '';
    while (true) {
      let code = '';
      for (let i = 0; i < 9; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const candidate = `${code.slice(0, 3)}-${code.slice(3, 6)}-${code.slice(6, 9)}`;
      const existing = await db.execute('SELECT id FROM orders WHERE order_no = ?', [candidate]);
      if (!existing || existing.length === 0) {
        orderNo = candidate;
        break;
      }
    }
    const orderStatus = payment_method === 'lista' ? 'unpaid' : 'paid';

    // Create Order
    await db.execute(`
      INSERT INTO orders (order_no, payment_method, subtotal, total_amount, tendered_amount, change_amount, status, user_id, customer_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [orderNo, payment_method || 'cash', total, total, tendered, change, orderStatus, user_id || null, customer_name || 'Guest']);

    const orderRow = await db.execute('SELECT id FROM orders WHERE order_no = ?', [orderNo]);
    const orderId = orderRow[0]?.id;

    // Insert order items & decrement stock
    for (const oi of orderItemsToInsert) {
      await db.execute(`
        INSERT INTO order_items (order_id, product_id, product_name, price, quantity, line_total)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [orderId, oi.product_id, oi.name, oi.price, oi.quantity, oi.line_total]);

      await db.execute(`
        UPDATE products SET stock = stock - ? WHERE id = ?
      `, [oi.quantity, oi.product_id]);
    }

    res.status(201).json({
      success: true,
      order_no: orderNo,
      total_amount: total,
      tendered_amount: tendered,
      change_amount: change,
      payment_method,
      status: orderStatus,
      customer_name: customer_name || 'Guest'
    });
  } catch (err) {
    console.error('Error processing order:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/orders - list recent orders with items (Transaction Logs)
app.get('/api/orders', async (req, res) => {
  try {
    const orders = await db.execute(`
      SELECT * FROM orders ORDER BY id DESC LIMIT 50
    `);

    // Fetch items for each order
    for (const order of orders) {
      const items = await db.execute(`
        SELECT product_name, price, quantity, line_total
        FROM order_items
        WHERE order_id = ?
      `, [order.id]);
      order.items = items;
    }

    res.json({ success: true, orders });
  } catch (err) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/admin/users - list registered users with their total debts (lista)
app.get('/api/admin/users', async (req, res) => {
  try {
    const users = await db.execute(`
      SELECT u.id, u.username, u.full_name, u.role, u.created_at,
             COALESCE(SUM(CASE WHEN o.payment_method = 'lista' AND (o.status = 'unpaid' OR o.status = 'confirmed') THEN o.total_amount ELSE 0 END), 0) AS total_debt,
             COUNT(DISTINCT o.id) AS total_orders
      FROM users u
      LEFT JOIN orders o ON u.id = o.user_id
      WHERE u.role != 'admin' OR u.role IS NULL
      GROUP BY u.id, u.username, u.full_name, u.role, u.created_at
      ORDER BY total_debt DESC, u.full_name ASC
    `);

    res.json({
      success: true,
      users: users.map(u => ({
        ...u,
        total_debt: Number(u.total_debt),
        total_orders: Number(u.total_orders)
      }))
    });
  } catch (err) {
    console.error('Error fetching admin users:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/admin/users/:id/debts - detailed debts of a user
app.get('/api/admin/users/:id/debts', async (req, res) => {
  try {
    const { id } = req.params;
    const userRows = await db.execute('SELECT id, username, full_name, role FROM users WHERE id = ?', [id]);
    if (!userRows || userRows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const user = userRows[0];
    const orders = await db.execute(`
      SELECT * FROM orders 
      WHERE user_id = ? AND payment_method = 'lista'
      ORDER BY id DESC
    `, [id]);

    for (const order of orders) {
      const items = await db.execute(`
        SELECT product_name, price, quantity, line_total
        FROM order_items
        WHERE order_id = ?
      `, [order.id]);
      order.items = items;
    }

    let totalUnpaid = 0;
    orders.forEach(o => {
      if (o.status === 'unpaid' || o.status === 'confirmed') {
        totalUnpaid += Number(o.total_amount);
      }
    });

    res.json({
      success: true,
      user,
      total_unpaid: totalUnpaid,
      orders
    });
  } catch (err) {
    console.error('Error fetching user debts:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/user/:id/history - Customer purchase history and tab (utang) breakdown
app.get('/api/user/:id/history', async (req, res) => {
  try {
    const { id } = req.params;
    const userRows = await db.execute('SELECT id, username, full_name, role FROM users WHERE id = ?', [id]);
    if (!userRows || userRows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const user = userRows[0];
    const orders = await db.execute(`
      SELECT * FROM orders 
      WHERE user_id = ? 
      ORDER BY id DESC
    `, [id]);

    for (const order of orders) {
      const items = await db.execute(`
        SELECT product_name, price, quantity, line_total
        FROM order_items
        WHERE order_id = ?
      `, [order.id]);
      order.items = items;
    }

    let totalSpent = 0;
    let totalUnpaidDebt = 0;
    let totalPaid = 0;

    orders.forEach(o => {
      const amt = Number(o.total_amount) || 0;
      totalSpent += amt;
      if (o.payment_method === 'lista' && (o.status === 'unpaid' || o.status === 'confirmed')) {
        totalUnpaidDebt += amt;
      } else {
        totalPaid += amt;
      }
    });

    res.json({
      success: true,
      user,
      summary: {
        total_spent: totalSpent,
        total_unpaid_debt: totalUnpaidDebt,
        total_paid: totalPaid,
        orders_count: orders.length
      },
      orders
    });
  } catch (err) {
    console.error('Error fetching user history:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/admin/orders/:id/settle - mark order as paid
app.post('/api/admin/orders/:id/settle', async (req, res) => {
  try {
    const { id } = req.params;
    await db.execute('UPDATE orders SET status = "paid" WHERE id = ?', [id]);
    res.json({ success: true, message: 'Order marked as paid' });
  } catch (err) {
    console.error('Error settling order:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/admin/users/:id/settle-all - mark all unpaid debts of user as paid
app.post('/api/admin/users/:id/settle-all', async (req, res) => {
  try {
    const { id } = req.params;
    await db.execute('UPDATE orders SET status = "paid" WHERE user_id = ? AND payment_method = "lista"', [id]);
    res.json({ success: true, message: 'All tab debts marked as settled' });
  } catch (err) {
    console.error('Error settling all debts:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Start Express Server (only when running locally, not on Vercel Serverless)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`TiDB Cloud Database connected: ${process.env.DB_NAME || 'aling_bebang_store'}`);
  });
}

module.exports = app;
