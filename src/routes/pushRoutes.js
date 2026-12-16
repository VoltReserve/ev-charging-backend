import express from "express";
import {
  getPublicKey,
  subscribe,
  unsubscribe,
} from "../controllers/pushController.js";
import { authenticate } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/vapid-public-key", getPublicKey);
router.post("/subscribe", authenticate, subscribe);
router.delete("/subscribe", authenticate, unsubscribe);

export default router;
