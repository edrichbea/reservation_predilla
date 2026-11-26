import express from "express";
import {
  index,
  createForm,
  store,
  updateStatus,
  checkStatus,
  cancelOwn,
  reports,
  editForm,
  updateBooking,
} from "../controllers/reservationController.js";
import { requireRole } from "../middleware/requireRole.js";

const router = express.Router();

// Public: customers book online, check, and cancel their own booking
router.get("/new", createForm);
router.get("/check", checkStatus);
router.post("/", store);
router.post("/cancel", cancelOwn);

// Admin only
router.get("/reports", requireRole("admin"), reports);

// Staff and admin
router.get("/", requireRole("staff", "admin"), index);
router.post("/:id/status", requireRole("staff", "admin"), updateStatus);
router.get("/:id/edit", requireRole("staff", "admin"), editForm);
router.post("/:id/edit", requireRole("staff", "admin"), updateBooking);

export default router;