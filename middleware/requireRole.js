import { User } from "../models/userModel.js";

// Usage: requireRole("staff", "admin")
export const requireRole = (...allowedRoles) => async (req, res, next) => {
  try {
    if (!req.session || !req.session.userId) return res.redirect("/login");

    const user = await User.findByPk(req.session.userId);
    if (!user) return res.redirect("/login");

    if (!allowedRoles.includes(user.role)) {
      return res.status(403).send("You do not have permission to view this page.");
    }

    req.user = user;
    next();
  } catch (error) {
    console.error(error);
    res.status(500).send("Error checking permission");
  }
};