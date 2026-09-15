import express from "express";
import { askAssistant } from "../controllers/aiAssistantController.js";
import { requireAdmin } from "../middleware/roleMiddleware.js";

const router = express.Router();

router.post("/assistant", requireAdmin, askAssistant);

export default router;