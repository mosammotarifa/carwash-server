const { body, validationResult } = require("express-validator");
const { PAYMENT_STATUSES } = require("../utils/constants");

const VALID_PAYMENT_STATUSES = Object.values(PAYMENT_STATUSES);

const handleValidationErrors = (message) => (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).send({
      success: false,
      message,
      errors: errors.array(),
    });
  }
  next();
};

const validateCreateCheckout = [
  body("bookingId")
    .trim()
    .notEmpty()
    .withMessage("bookingId is required")
    .isMongoId()
    .withMessage("Please provide a valid bookingId"),
  body("currency")
    .optional()
    .trim()
    .isLength({ min: 3, max: 3 })
    .withMessage("currency must be a 3-letter ISO code")
    .toLowerCase(),
  body("successUrl")
    .optional()
    .trim()
    .isURL({ require_tld: false })
    .withMessage("successUrl must be a valid URL"),
  body("cancelUrl")
    .optional()
    .trim()
    .isURL({ require_tld: false })
    .withMessage("cancelUrl must be a valid URL"),
  handleValidationErrors("Checkout validation failed"),
];

const validateVerifySession = [
  (req, res, next) => {
    const rawId = req.body?.sessionId || req.body?.checkoutSessionId;
    if (typeof rawId !== "string" || rawId.trim() === "") {
      return res.status(400).send({
        success: false,
        message: "sessionId or checkoutSessionId is required",
      });
    }
    next();
  },
];

const validateUpdatePaymentStatus = [
  (req, res, next) => {
    const nextStatus = req.body?.status ?? req.body?.paymentStatus;
    if (!nextStatus || !VALID_PAYMENT_STATUSES.includes(nextStatus)) {
      return res.status(400).send({
        success: false,
        message: `status must be one of: ${VALID_PAYMENT_STATUSES.join(", ")}`,
      });
    }
    next();
  },
  body("note").optional().trim(),
  handleValidationErrors("Payment status validation failed"),
];

const validateRefund = [
  body("amount")
    .optional()
    .isFloat({ min: 0.01 })
    .withMessage("Refund amount must be greater than 0"),
  body("reason").optional().trim(),
  handleValidationErrors("Refund validation failed"),
];

module.exports = {
  validateCreateCheckout,
  validateVerifySession,
  validateUpdatePaymentStatus,
  validateRefund,
};
