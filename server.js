const express = require('express');
const cors = require('cors');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 10000;
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const pgPool = DATABASE_URL ? new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
}) : null;

let memMenu = [
    { id: 1, name: 'ስፔሻል ማኪያቶ', price: 85, cat: 'HOT', icon: '☕' },
    { id: 2, name: 'የኢትዮጵያ ቡና', price: 65, cat: 'HOT', icon: '🫖' },
    { id: 3, name: 'ስፔሻል ቺዝ በርገር', price: 480, cat: 'FOOD', icon: '🍔' },
    { id: 4, name: 'ክለብ ሳንድዊች', price: 390, cat: 'FOOD', icon: '🥪' },
    { id: 5, name: 'ስፔሻል አቮካዶ ጁስ', price: 180, cat: 'JUICE', icon: '🥑' },
    { id: 6, name: 'ፍሬሽ ማንጎ ጁስ', price: 160, cat: 'JUICE', icon: '🥭' }
];
let memOrders = [];

async function initDB() {
    if (!pgPool) {
        console.log('⚠️ DATABASE_URL የለም፤ በጊዜያዊ ሚሞሪ እየሰራ ነው።');
        return;
    }
    try {
        await pgPool.query(`
            CREATE TABLE IF NOT EXISTS zm_menu (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL,
                price NUMERIC(10,2) NOT NULL,
                cat VARCHAR(20) NOT NULL,
                icon VARCHAR(20) DEFAULT '🍽️'
            );
            CREATE TABLE IF NOT EXISTS zm_orders (
                id SERIAL PRIMARY KEY,
                table_num VARCHAR(20) NOT NULL,
                items_text TEXT NOT NULL,
                total_text VARCHAR(50) NOT NULL,
                time_str VARCHAR(20) NOT NULL,
                status VARCHAR(20) DEFAULT 'PENDING',
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);
        const check = await pgPool.query('SELECT COUNT(*) FROM zm_menu');
        if (Number(check.rows[0].count) === 0) {
            for (const m of memMenu) {
                await pgPool.query(
                    'INSERT INTO zm_menu (name, price, cat, icon) VALUES ($1, $2, $3, $4)',
                    [m.name, m.price, m.cat, m.icon]
                );
            }
        }
        console.log('✅ ZemaMenu ከ Neon PostgreSQL ጋር ተገናኝቷል!');
    } catch (e) {
        console.error('❌ Neon DB Error:', e.message);
    }
}
initDB();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// 1. ሜኑ ማንበቢያ
app.get('/api/menu', async (req, res) => {
    try {
        if (pgPool) {
            const r = await pgPool.query('SELECT * FROM zm_menu ORDER BY id ASC');
            return res.json({ success: true, items: r.rows });
        }
        res.json({ success: true, items: memMenu });
    } catch (e) {
        res.json({ success: true, items: memMenu });
    }
});

// 2. አዲስ ምግብ መጨመሪያ
app.post('/api/menu', async (req, res) => {
    try {
        const { name, price, cat, icon } = req.body;
        if (!name || !price) return res.json({ success: false });
        if (pgPool) {
            await pgPool.query(
                'INSERT INTO zm_menu (name, price, cat, icon) VALUES ($1, $2, $3, $4)',
                [String(name), Number(price), String(cat || 'FOOD'), String(icon || '🍽️')]
            );
        } else {
            memMenu.push({ id: Date.now(), name, price: Number(price), cat, icon });
        }
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

// 3. ትዕዛዝ መላኪያ (ከደንበኛ ስልክ ወደ ኩሽና)
app.post('/api/orders', async (req, res) => {
    try {
        const { table, text, total } = req.body;
        const timeStr = new Date().toLocaleTimeString('en-US', {
            timeZone: 'Africa/Addis_Ababa',
            hour: '2-digit',
            minute: '2-digit'
        });
        if (pgPool) {
            await pgPool.query(
                'INSERT INTO zm_orders (table_num, items_text, total_text, time_str) VALUES ($1, $2, $3, $4)',
                [String(table || '1'), String(text), String(total), timeStr]
            );
        } else {
            memOrders.unshift({ id: Date.now(), table_num: table, items_text: text, total_text: total, time_str: timeStr });
        }
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

// 4. ለኩሽና ስክሪን ትዕዛዞችን ማሳያ
app.get('/api/orders', async (req, res) => {
    try {
        if (pgPool) {
            const r = await pgPool.query("SELECT * FROM zm_orders WHERE status = 'PENDING' ORDER BY id DESC");
            return res.json({ success: true, orders: r.rows });
        }
        res.json({ success: true, orders: memOrders });
    } catch (e) {
        res.json({ success: true, orders: memOrders });
    }
});

// 5. ትዕዛዝ ሲስተናገድ መዝጊያ
app.post('/api/orders/complete', async (req, res) => {
    try {
        const id = Number(req.body.id);
        if (pgPool) {
            await pgPool.query("UPDATE zm_orders SET status = 'DONE' WHERE id = $1", [id]);
        } else {
            memOrders = memOrders.filter(o => o.id !== id);
        }
        res.json({ success: true });
    } catch (e) {
        res.json({ success: false });
    }
});

app.listen(PORT, () => console.log(`☕ ZemaMenu Server running on port ${PORT}`));
