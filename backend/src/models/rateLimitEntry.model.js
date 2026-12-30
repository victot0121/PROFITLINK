import mongoose from "mongoose";

const rateLimitEntrySchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      maxlength: 512,
    },
    totalHits: { type: Number, required: true, min: 0 },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false }
);

rateLimitEntrySchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

const RateLimitEntry = mongoose.model("RateLimitEntry", rateLimitEntrySchema);

export default RateLimitEntry;
