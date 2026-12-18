const express = require("express");
const {
  createCheckoutSession,
  getPayments,
  getPaymentById,
  refundPayment,
  getPaymentStats,
} = require("../controllers/payment.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const {
  validateCreateCheckout,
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

paymentRouter.post(
  "/:id/refund",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateRefund,
  refundPayment,
);

module.exports = { paymentRouter };
