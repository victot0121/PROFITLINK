import "./config/load-env.js";

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV?.trim().toLowerCase() === "test") {
  console.error("Server startup failed: server.js cannot run in test mode.");
  process.exit(1);
}

const [
  { default: app },
  { default: connectDB },
  { getFinancialCurrency },
  { validatePaystackApiConfiguration },
] = await Promise.all([
  import("./app.js"),
  import("./config/database.js"),
  import("./config/financial-currency.js"),
  import("./services/paystack.service.js"),
]);

if (!process.env.JWT_SECRET) {
  console.error("Server startup failed: JWT_SECRET is not configured.");
  process.exit(1);
}

if (!getFinancialCurrency()) {
  console.error(
    "Server startup failed: purchase and payment currency configuration is invalid."
  );
  process.exit(1);
}

try {
  validatePaystackApiConfiguration();
} catch {
  console.error("Server startup failed: Paystack API configuration is invalid.");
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