// Protects staff pages. Redirects to /login if nobody is logged in.
export const requireLogin = (req, res, next) => {
  if (!req.session || !req.session.userId) return res.redirect("/login");
  next();
};