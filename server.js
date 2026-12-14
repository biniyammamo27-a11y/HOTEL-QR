const express = require('express');
const cors = require('cors');
const path = require('path');
const { Pool } = require('pg');
const QRCode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 10000;
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const SUPER_ADMIN_KEY = '162127';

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
                kitchen_pin VARCHAR(20) DEFAULT '162127',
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

        await pgPool.query("UPDATE zm_cafes SET kitchen_pin = '162127'");

        const twoCafes = [
            { slug: 'demo', name: 'ድርጅት 1 - ዜማ ካፌ (Zema Cafe 1)' },
            { slug: 'cafe2', name: 'ድርጅት 2 - ካልዲስ ላውንጅ (Cafe 2)' }
        ];

        for (const c of twoCafes) {
            const exists = await pgPool.query('SELECT slug FROM zm_cafes WHERE slug = $1', [c.slug]);
            if (exists.rows.length === 0) {
                await pgPool.query(
                    "INSERT INTO zm_cafes (slug, cafe_name, kitchen_pin, is_active) VALUES ($1, $2, '162127', TRUE)",
                    [c.slug, c.name]
                );
                const defaults = [
                    [c.slug, 'ስፔሻል ማኪያቶ', 85, 'HOT', '', '☕'],
                    [c.slug, 'የኢትዮጵያ ቡና', 65, 'HOT', '', '🫖'],
                    [c.slug, 'ስፔሻል ቺዝ በርገር', 480, 'FOOD', '', '🍔'],
                    [c.slug, 'ስፔሻል አቮካዶ ጁስ', 180, 'JUICE', '', '🥑']
                ];
                for (const d of defaults) {
                    await pgPool.query(
                        'INSERT INTO zm_menu_v2 (cafe_slug, name, price, cat, image_url, icon) VALUES ($1, $2, $3, $4, $5, $6)',
                        d
                    );
                }
            }
        }
        console.log('✅ 2 ድርጅቶች፣ ፓስወርድ 162127 እና QR Generator ተዘጋጅተዋል!');
    } catch (e) {
        console.error('❌ DB Init Error:', e.message);
    }
}
initSaaSDB();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// ================= 📷 REAL QR CODE GENERATOR API (100% SCANNABLE) =================
app.get('/api/qr', async (req, res) => {
    try {
        const text = String(req.query.text || '').trim();
        if (!text) return res.status(400).send('No text');
        res.setHeader('Content-Type', 'image/png');
        await QRCode.toFileStream(res, text, { width: 240, margin: 1 });
    } catch (e) {
        res.status(500).send('QR Error');
    }
});

app.get('/api/cafe/:slug', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        if (!pgPool) return res.json({ success: false, message: 'DB Not Connected' });

        const cafeRes = await pgPool.query('SELECT slug, cafe_name, is_active FROM zm_cafes WHERE slug = $1', [slug]);
        if (cafeRes.rows.length === 0) {
            return res.json({ success: false, message: '❌ ይህ ድርጅት አልተመዘገበም!' });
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

app.post('/api/cafe/:slug/verify-pin', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const pin = String(req.body.pin || '').trim();
        if (pin === '162127') return res.json({ success: true });
        const r = await pgPool.query('SELECT kitchen_pin FROM zm_cafes WHERE slug = $1', [slug]);
        if (r.rows.length > 0 && r.rows[0].kitchen_pin === pin) {
            return res.json({ success: true });
        }
        res.json({ success: false, message: '❌ የተሳሳተ የኩሽና PIN!' });
    } catch (e) {
        res.json({ success: false });
    }
});

app.post('/api/cafe/:slug/menu', async (req, res) => {
    try {
        const slug = String(req.params.slug || 'demo').toLowerCase().trim();
        const { pin, name, price, cat, imageUrl, icon } = req.body;
        if (String(pin) !== '162127') {
            const auth = await pgPool.query('SELECT kitchen_pin FROM zm_cafes WHERE slug = $1', [slug]);
            if (auth.rows.length === 0 || auth.rows[0].kitchen_pin !== String(pin)) {
                return res.json({ success: false, message: 'Unauthorized' });
            }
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

app.post('/api/cafe/:slug/orders/complete', async (req, res) => {
    try {
        await pgPool.query("UPDATE zm_orders_v2 SET status = 'DONE' WHERE id = $1", [Number(req.body.id)]);
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

app.get('/api/super-admin/cafes', async (req, res) => {
    if (req.headers['x-super-key'] !== SUPER_ADMIN_KEY) return res.status(403).json({ success: false });
    const r = await pgPool.query('SELECT * FROM zm_cafes ORDER BY created_at ASC');
    res.json({ success: true, cafes: r.rows });
});

app.post('/api/super-admin/cafes', async (req, res) => {
    if (req.headers['x-super-key'] !== SUPER_ADMIN_KEY) return res.status(403).json({ success: false });
    try {
        const slug = String(req.body.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
        const name = String(req.body.cafeName || '').trim();
        const pin = String(req.body.pin || '162127').trim();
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
