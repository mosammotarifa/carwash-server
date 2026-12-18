const express = require("express");
const {
  getAdminDashboard,
  getBranchDashboard,
  getCustomerDashboard,
} = require("../controllers/dashboard.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const { ROLES } = require("../utils/constants");

const dashboardRouter = express.Router();

dashboardRouter.get(
  "/admin",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  getAdminDashboard,
);
dashboardRouter.get(
  "/branch",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  getBranchDashboard,
);
dashboardRouter.get(
  "/customer",
  verifyToken,
  verifyRole(ROLES.CUSTOMER),
  getCustomerDashboard,
);

module.exports = { dashboardRouter };
