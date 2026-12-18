import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { isDatabaseReady } from '../config/db.js';

const PERSISTENT_FALLBACK_SEED =
  process.env.MONGO_URI?.trim() || 'scholargrid-local-erp-signing-seed';
const FALLBACK_JWT_SECRET = crypto
  .createHash('sha256')
  .update(`scholargrid:${PERSISTENT_FALLBACK_SEED}`)
  .digest('hex');

export function getJwtSecret() {
  return process.env.JWT_SECRET?.trim() || FALLBACK_JWT_SECRET;
}

export function signAuthToken(payload) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '30d' });
}

export function requireDatabase(req, res, next) {
  if (!isDatabaseReady()) {
    return res.status(503).json({
      error: 'Database not connected. Please set MONGO_URI in node/.env and restart the Node server.',
    });
  }
  return next();
}

export function requireAuth(allowedRoles = []) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication token missing.' });
    }

    try {
      const decoded = jwt.verify(token, getJwtSecret());
      if (allowedRoles.length > 0 && !allowedRoles.includes(decoded.role)) {
        return res.status(403).json({ error: 'Access denied for this portal role.' });
      }
      req.user = decoded;
      return next();
    } catch {
      return res.status(401).json({ error: 'Session expired or invalid token.' });
    }
  };
}

export function asCleanString(val, maxLen = 200) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}
