import RateLimitEntry from "../models/rateLimitEntry.model.js";

export class MongoRateLimitStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.windowMs = 15 * 60 * 1000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async increment(key) {
    await RateLimitEntry.init();
    const now = new Date();
    const resetAt = new Date(now.getTime() + this.windowMs);
    const expired = {
      $lte: [{ $ifNull: ["$resetAt", new Date(0)] }, now],
    };
    const update = [
      {
        $set: {
          key: { $literal: `${this.prefix}:${key}` },
          totalHits: {
            $cond: [
              expired,
              1,
              { $add: [{ $ifNull: ["$totalHits", 0] }, 1] },
            ],
          },
          resetAt: { $cond: [expired, resetAt, "$resetAt"] },
        },
      },
    ];
    let entry;
    try {
      entry = await RateLimitEntry.findOneAndUpdate(
        { key: `${this.prefix}:${key}` },
        update,
        {
          upsert: true,
          returnDocument: "after",
          timestamps: false,
          updatePipeline: true,
        }
      ).lean();
    } catch (error) {
      if (error?.code !== 11000) throw error;
      entry = await RateLimitEntry.findOneAndUpdate(
        { key: `${this.prefix}:${key}` },
        update,
        {
          returnDocument: "after",
          timestamps: false,
          updatePipeline: true,
        }
      ).lean();
    }
    if (!entry) {
      throw new Error("The shared rate-limit store did not return its updated counter.");
    }
    return {
      totalHits: entry.totalHits,
      resetTime: entry.resetAt,
    };
  }

  async decrement(key) {
    await RateLimitEntry.updateOne(
      { key: `${this.prefix}:${key}` },
      [
        {
          $set: {
            totalHits: {
              $max: [
                0,
                { $subtract: [{ $ifNull: ["$totalHits", 0] }, 1] },
              ],
            },
          },
        },
      ],
      { timestamps: false, updatePipeline: true }
    );
  }

  async resetKey(key) {
    await RateLimitEntry.deleteOne({ key: `${this.prefix}:${key}` });
  }

  async get(key) {
    const entry = await RateLimitEntry.findOne({
      key: `${this.prefix}:${key}`,
      resetAt: { $gt: new Date() },
    }).lean();
    if (!entry) return undefined;
    return { totalHits: entry.totalHits, resetTime: entry.resetAt };
  }

  async shutdown() {}
}
