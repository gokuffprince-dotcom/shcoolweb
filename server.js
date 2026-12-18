import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { connectDatabase, isDatabaseReady } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import platformRoutes from './routes/platformRoutes.js';
import schoolRoutes from './routes/schoolRoutes.js';
import studentRoutes from './routes/studentRoutes.js';

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const CLIENT_ORIGINS = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        CLIENT_ORIGINS.includes('*') ||
        CLIENT_ORIGINS.includes(origin) ||
        LOCAL_ORIGIN_PATTERN.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    dbConnected: isDatabaseReady(),
    port: PORT,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api/school', schoolRoutes);
app.use('/api/student', studentRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

async function start() {
  await connectDatabase();
  app.listen(PORT, () => {
    console.log(`[ScholarGrid API] Running on http://localhost:${PORT}`);
    console.log(`[ScholarGrid API] Allowing frontend origins: ${CLIENT_ORIGINS.join(', ')}`);
  });
}

start();
