
import express from "express";
import { register, login, getMe } from "../controllers/auth.controller.js";
import { protect } from "../middlewares/auth.middleware.js";


const router = express.Router();

// User registration
router.post("/register", register);

// User login
router.post("/login", login);

// Get current user
router.get("/me", protect, getMe);

export default router;
