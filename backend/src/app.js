import "./config/load-env.js";
import express from "express"
import cors from "cors"
import helmet from "helmet"
import morgan from "morgan"
import cookieParser from "cookie-parser"
import { rateLimit } from "express-rate-limit"
import { MongoRateLimitStore } from "./services/mongo-rate-limit.store.js"
import { hashedClientAddressKey } from "./services/rate-limit-key.js"

import healthRoutes from "./routes/health.routes.js"

import { notFound } from "./middlewares/notFound.middleware.js";
import { errorHandler } from "./middlewares/error.middleware.js";

import authRoutes from "./routes/auth.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import vendorRoutes from "./routes/vendor.routes.js";
import productRoutes from "./routes/product.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import purchaseRoutes from "./routes/purchase.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import webhookRoutes from "./routes/webhook.routes.js";
import affiliateRoutes from "./routes/affiliate.routes.js";
import referralRoutes from "./routes/referral.routes.js";
import commissionRoutes from "./routes/commission.routes.js";
import withdrawalRoutes from "./routes/withdrawal.routes.js";

const app = express()
const trustProxyHops = process.env.TRUST_PROXY_HOPS?.trim();
if (trustProxyHops !== undefined && trustProxyHops !== "") {
  if (!/^\d+$/.test(trustProxyHops)) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
  }
  app.set("trust proxy", Number(trustProxyHops));
}

// Security headers ---  this middleware helps to secure the app by setting various HTTP headers
app.use(helmet());

// Frontend communication -- -- this middleware allows cross-origin requests from the frontend
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true
  })
);


// Request parsing  ---- this middleware parses incoming requests with JSON payloads and URL-encoded data
// this middleware limits the size of incoming requests to 1MB to prevent large payloads from overwhelming the server
app.use(
  express.json({
    limit: "1mb",
    verify: (req, res, buffer) => {
      if (req.originalUrl === "/api/webhooks/paystack") {
        req.rawBody = Buffer.from(buffer);
      }
    },
  })
);
// this middleware parses incoming requests with URL-encoded payloads, allowing the server to handle form submissions and other URL-encoded data
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());


// Development logging --- this middleware logs HTTP requests in the development environment, providing detailed information about each request for debugging purposes
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}


const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: hashedClientAddressKey,
  validate: { keyGeneratorIpFallback: false },
  store: new MongoRateLimitStore("api"),
});

app.use("/api", apiLimiter);

// API routes
app.use("/api/health", healthRoutes);

// Authentication routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/vendors", vendorRoutes);
app.use("/api/products", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/purchases", purchaseRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/api/affiliates", affiliateRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/commissions", commissionRoutes);
app.use("/api/withdrawals", withdrawalRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;