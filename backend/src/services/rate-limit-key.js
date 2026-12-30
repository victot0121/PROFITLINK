import crypto from "node:crypto";
import { ipKeyGenerator } from "express-rate-limit";

export const hashedClientAddressKey = (req) => {
  const address = req.ip || req.socket.remoteAddress || "127.0.0.1";
  return crypto
    .createHash("sha256")
    .update(ipKeyGenerator(address))
    .digest("hex");
};
