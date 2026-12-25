import mongoose from "mongoose";

const webhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    event: { type: String, required: true, trim: true, maxlength: 100 },
    reference: { type: String, trim: true, maxlength: 255, default: null },
    status: { type: String, enum: ["received", "processed", "failed"], default: "received", index: true },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const WebhookEvent = mongoose.model("WebhookEvent", webhookEventSchema);

export default WebhookEvent;
