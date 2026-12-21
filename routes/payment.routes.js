const express = require("express");
const {
  createCheckoutSession,
  verifyCheckoutSession,
  updatePaymentStatus,
  getPayments,
  getPaymentById,
  refundPayment,
  getPaymentStats,
} = require("../controllers/payment.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const {
  validateCreateCheckout,
  validateVerifySession,
  validateUpdatePaymentStatus,
  validateRefund,
} = require("../middlewares/payment.validation");
const { ROLES } = require("../utils/constants");

const paymentRouter = express.Router();

paymentRouter.post(
  "/create-checkout",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  validateCreateCheckout,
  createCheckoutSession,
);

paymentRouter.post(
  "/verify-session",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  validateVerifySession,
  verifyCheckoutSession,
);

paymentRouter.get(
  "/my",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  getPayments,
);

paymentRouter.get(
  "/branch",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  getPayments,
);

paymentRouter.get(
  "/stats",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getPaymentStats,
);

paymentRouter.get(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getPayments,
);

paymentRouter.get(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getPaymentById,
);

paymentRouter.patch(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateUpdatePaymentStatus,
  updatePaymentStatus,
);

paymentRouter.put(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateUpdatePaymentStatus,
  updatePaymentStatus,
);

paymentRouter.post(
  "/:id/refund",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateRefund,
  refundPayment,
);

module.exports = { paymentRouter };
