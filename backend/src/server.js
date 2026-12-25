import dotenv from "dotenv";
import dns from "node:dns";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("./.env", import.meta.url));
dotenv.config({ path: envPath });
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import app from "./app.js";
import connectDB from "./config/database.js";

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET) {
  console.error("Server startup failed: JWT_SECRET is not configured.");
  process.exit(1);
}

const paystackMode = process.env.PAYSTACK_MODE?.trim().toLowerCase();
if (paystackMode && !["test", "live"].includes(paystackMode)) {
  console.error("Server startup failed: PAYSTACK_MODE must be test or live.");
  process.exit(1);
}
if (
  paystackMode === "live" &&
  (!process.env.PAYSTACK_SECRET_KEY?.trim() ||
    !process.env.PAYSTACK_WEBHOOK_SECRET?.trim())
) {
  console.error("Server startup failed: live Paystack credentials are incomplete.");
  process.exit(1);
}

if (process.env.REFERRAL_ATTRIBUTION_SECRET?.trim() === "") {
  delete process.env.REFERRAL_ATTRIBUTION_SECRET;
}

const startServer = async () => {
    try{

    await connectDB();

    app.listen(PORT, () => {
      console.log("--------------------------------");
      console.log("       PROFITLINK BACKEND");
      console.log("--------------------------------");
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log("--------------------------------");
    }); 

    }catch(error){
      console.error("Server startup failed:", error.message);
      process.exit(1);
    }
}


startServer();