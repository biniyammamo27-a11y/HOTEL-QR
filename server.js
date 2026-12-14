const express = require('express');
const cors = require('cors');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 10000;
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const SUPER_ADMIN_KEY = (process.env.SUPER_ADMIN_KEY || 'bini2026').trim();

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

const pgPool = DATABASE_URL ? new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
}) : null;

async function initSaaSDB() {
    if (!pgPool) {
        console.log('⚠️ DATABASE_URL የለም፤ Neon PostgreSQL ያገናኙ!');
        return;
    }
    try {
        await pgPool.query(`
            CREATE TABLE IF NOT EXISTS zm_cafes (
                slug VARCHAR(50) PRIMARY KEY,
                cafe_name VARCHAR(100) NOT NULL,
                kitchen_pin VARCHAR(20) DEFAULT '1234',
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
            CREATE TABLE IF NOT EXISTS zm_menu_v2 (
                id SERIAL PRIMARY KEY,
                cafe_slug VARCHAR(50) NOT NULL,
                name TEXT NOT NULL,
                price NUMERIC(10,2) NOT NULL,
                cat VARCHAR(20) NOT NULL,
                image_url TEXT DEFAULT '',
                icon VARCHAR(20) DEFAULT '🍽️'
            );
            CREATE TABLE IF NOT EXISTS zm_orders_v2 (
                id SERIAL PRIMARY KEY,
                cafe_slug VARCHAR(50) NOT NULL,
                table_num VARCHAR(20) NOT NULL,
                items_text TEXT NOT NULL,
                total_text VARCHAR(50) NOT NULL,
                time_str VARCHAR(20) NOT NULL,
                status VARCHAR(20) DEFAULT 'PENDING',
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);

        const demoCheck = await pgPool.query("SELECT slug FROM zm_cafes WHERE slug = 'demo'");
        if (demoCheck.rows.length === 0) {
            await pgPool.query(
                "INSERT INTO zm_cafes (slug, cafe_name, kitchen_pin, is_active) VALUES ('demo', 'ዜማ ካፌ (Zema Cafe)', '1234', TRUE)"
            );
            const defaults = [
                ['demo', 'ስፔሻል ማኪያቶ', 85, 'HOT', '', '☕'],
                ['demo', 'የኢትዮጵያ ቡና', 65, 'HOT', '', '🫖'],
                ['demo', 'ስፔሻል ቺዝ በርገር', 480, 'FOOD', '', '🍔'],
                ['demo', 'ስፔሻል አቮካዶ ጁስ', 180, 'JUICE', '', '🥑']
            ];
            for (const d of defaults) {
                await pgPool.query(
                    'INSERT INTO zm_menu_v2 (cafe_slug, name, price, cat, image_url, icon) VALUES ($1, $2, $3, $4, $5, $6)',
                    d
                );
            }
        }
        console.log('✅ ZemaMenu Multi-Cafe SaaS DB ተገናኝቷል!');
    } catch (e) {
        console.error('❌ DB Init Error:', e.message);
    }
}
initSaaSDB();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// 1. የካፌውን መረጃና ሜኑ ማንበቢያ
app.get('/api/cafe/:slug', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        if (!pgPool) return res.json({ success: false, message: 'DB Not Connected' });

        const cafeRes = await pgPool.query('SELECT slug, cafe_name, is_active FROM zm_cafes WHERE slug = $1', [slug]);
        if (cafeRes.rows.length === 0) {
            return res.json({ success: false, message: '❌ ይህ ካፌ በሲስተሙ ውስጥ አልተመዘገበም!' });
        }
        const cafe = cafeRes.rows[0];
        if (!cafe.is_active) {
            return res.json({ success: false, suspended: true, cafeName: cafe.cafe_name });
        }

        const menuRes = await pgPool.query('SELECT * FROM zm_menu_v2 WHERE cafe_slug = $1 ORDER BY id ASC', [slug]);
        res.json({ success: true, cafeName: cafe.cafe_name, items: menuRes.rows });
    } catch (e) {
        res.json({ success: false });
    }
});

// 2. የኩሽና PIN ማረጋገጫ
app.post('/api/cafe/:slug/verify-pin', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const pin = String(req.body.pin || '').trim();
        const r = await pgPool.query('SELECT kitchen_pin FROM zm_cafes WHERE slug = $1', [slug]);
        if (r.rows.length > 0 && r.rows[0].kitchen_pin === pin) {
            return res.json({ success: true });
        }
        res.json({ success: false, message: '❌ የተሳሳተ የኩሽና PIN!' });
    } catch (e) {
        res.json({ success: false });
    }
});

// 3. አዲስ ምግብና ፎቶ መጨመሪያ
app.post('/api/cafe/:slug/menu', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const { pin, name, price, cat, imageUrl, icon } = req.body;
        const auth = await pgPool.query('SELECT kitchen_pin FROM zm_cafes WHERE slug = $1', [slug]);
        if (auth.rows.length === 0 || auth.rows[0].kitchen_pin !== String(pin)) {
            return res.json({ success: false, message: 'Unauthorized' });
        }
        await pgPool.query(
            'INSERT INTO zm_menu_v2 (cafe_slug, name, price, cat, image_url, icon) VALUES ($1, $2, $3, $4, $5, $6)',
            [slug, String(name), Number(price), String(cat || 'FOOD'), String(imageUrl || ''), String(icon || '🍽️')]
        );
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

// 4. ትዕዛዝ መላኪያ
app.post('/api/cafe/:slug/orders', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const { table, text, total } = req.body;
        const timeStr = new Date().toLocaleTimeString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            hour: '2-digit',
            minute: '2-digit'
        });
        await pgPool.query(
            'INSERT INTO zm_orders_v2 (cafe_slug, table_num, items_text, total_text, time_str) VALUES ($1, $2, $3, $4, $5)',
            [slug, String(table || '1'), String(text), String(total), timeStr]
        );
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

// 5. የኩሽና ትዕዛዞችን ማንበቢያ
app.get('/api/cafe/:slug/orders', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const r = await pgPool.query(
            "SELECT * FROM zm_orders_v2 WHERE cafe_slug = $1 AND status = 'PENDING' ORDER BY id DESC",
            [slug]
        );
        res.json({ success: true, orders: r.rows });
    } catch (e) {
        res.json({ success: false, orders: [] });
    }
});

// 6. ትዕዛዝ ሲስተናገድ መዝጊያ
app.post('/api/cafe/:slug/orders/complete', async (req, res) => {
    try {
        await pgPool.query("UPDATE zm_orders_v2 SET status = 'DONE' WHERE id = $1", [Number(req.body.id)]);
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

// ================= 👑 SUPER ADMIN (SUBSCRIPTION & NEW CAFES) =================
app.get('/api/super-admin/cafes', async (req, res) => {
    if (req.headers['x-super-key'] !== SUPER_ADMIN_KEY) return res.status(403).json({ success: false });
    const r = await pgPool.query('SELECT * FROM zm_cafes ORDER BY created_at DESC');
    res.json({ success: true, cafes: r.rows });
});

app.post('/api/super-admin/cafes', async (req, res) => {
    if (req.headers['x-super-key'] !== SUPER_ADMIN_KEY) return res.status(403).json({ success: false });
    try {
        const slug = String(req.body.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
        const name = String(req.body.cafeName || '').trim();
        const pin = String(req.body.pin || '1234').trim();
        if (!slug || !name) return res.json({ success: false, message: 'ስም እና መለያ ያስገቡ!' });
        await pgPool.query(
            'INSERT INTO zm_cafes (slug, cafe_name, kitchen_pin, is_active) VALUES ($1, $2, $3, TRUE)',
            [slug, name, pin]
        );
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false, message: 'ይህ መለያ ቀድሞ ተይዟል!' });
    }
});

app.post('/api/super-admin/toggle', async (req, res) => {
    if (req.headers['x-super-key'] !== SUPER_ADMIN_KEY) return res.status(403).json({ success: false });
    await pgPool.query('UPDATE zm_cafes SET is_active = NOT is_active WHERE slug = $1', [req.body.slug]);
    res.json({ success: true });
});

app.listen(PORT, () => console.log(`🚀 ZemaMenu SaaS running on ${PORT}`));
