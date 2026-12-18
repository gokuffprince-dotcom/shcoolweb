import mongoose from 'mongoose';

let isConnected = false;

export async function connectDatabase() {
  const uri = process.env.MONGO_URI?.trim();
  if (!uri) {
    console.warn('[ScholarGrid API] MONGO_URI is empty in node/.env. Add your MongoDB connection string and restart.');
    return false;
  }

  try {
    await mongoose.connect(uri);
    isConnected = true;
    console.log('[ScholarGrid API] Connected to MongoDB successfully.');
    return true;
  } catch (err) {
    isConnected = false;
    console.error('[ScholarGrid API] MongoDB connection failed:', err.message);
    return false;
  }
}

export function isDatabaseReady() {
  return isConnected && mongoose.connection.readyState === 1;
}
