import express from "express";
import { index, store, toggleService } from "../controllers/tableController.js";
import { requireRole } from "../middleware/requireRole.js";

const router = express.Router();

// Admin only
router.get("/", requireRole("admin"), index);
router.post("/", requireRole("admin"), store);
router.post("/:id/service", requireRole("admin"), toggleService);

export default router;