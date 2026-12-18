import mongoose from 'mongoose';

const schoolSchema = new mongoose.Schema(
  {
    schoolCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    city: { type: String, default: 'Main City', trim: true },
    principalName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    plan: {
      type: String,
      enum: ['Starter', 'Growth', 'District'],
      default: 'Growth',
    },
    status: {
      type: String,
      enum: ['Active', 'Trial', 'Suspended'],
      default: 'Active',
    },
  },
  { timestamps: true }
);

export default mongoose.model('School', schoolSchema);
