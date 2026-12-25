import mongoose from "mongoose";

const downloadSchema = new mongoose.Schema(
  {
    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      required: true,
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["success", "failed"],
      default: "success",
      index: true,
    },
    downloadedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    request: {
      userAgent: {
        type: String,
        trim: true,
        maxlength: 500,
        default: null,
      },
    },
  },
  { timestamps: true }
);

downloadSchema.index({ purchase: 1, downloadedAt: -1 });

const Download = mongoose.model("Download", downloadSchema);

export default Download;
